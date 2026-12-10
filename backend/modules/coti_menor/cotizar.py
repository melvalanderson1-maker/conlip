import base64
import json
import logging
import os
import re
import threading
import time
from curl_cffi import CurlMime
from core.http_seace import http
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field

from core.rnp_token import MSG_CAIDA, RnpError, authorization, caida, invalidar
from core import rnp_credenciales as cred
from core.db import abrir_db
from core.seguridad import auditar, ip_cliente, requiere_permiso

logger = logging.getLogger("cotizar")
router = APIRouter(prefix="/api/cotizar", tags=["cotizar"])
COTIZAR = requiere_permiso("menor:cotizar")
BASE = "https://prod6.seace.gob.pe/v1/s8uit-services"
ORIGEN = "https://prod6.seace.gob.pe"


_ip_cache = {"v": ""}


def _ip_terminal() -> str:
    """IP que el portal manda en 'client-s8uit'. Usa SEACE_TERMINAL_IP del .env o detecta la IP pública."""
    ip = os.getenv("SEACE_TERMINAL_IP", "").strip()
    if ip:
        return ip
    if not _ip_cache["v"]:
        try:
            _ip_cache["v"] = http.get("https://api.ipify.org", timeout=10).text.strip()
        except Exception:
            _ip_cache["v"] = ""
    return _ip_cache["v"]


def _hdr_escritura(auth: str, id_contrato: int) -> dict:
    return {"accept": "application/json, text/plain, */*", "accept-language": "es-ES,es;q=0.9,en;q=0.8",
            "content-type": "application/json", "authorization": auth, "origin": ORIGEN,
            "cache-control": "no-cache", "pragma": "no-cache",
            "client-s8uit": json.dumps({"terminal": _ip_terminal()}, separators=(",", ":")),
            "referer": f"{ORIGEN}/cotizacion/cotizaciones/{id_contrato}/registrar-cotizacion"}


def _get(empresa_id: int, ruta: str, params: dict, id_contrato: int):
    """GET a SEACE con el token de la empresa.
    Si la sesión murió (401/403 'sesión'), renueva UNA vez; si vuelve a morir es otra sesión y se avisa."""
    for intento in range(2):
        try:
            auth = authorization(empresa_id)
        except RnpError as e:
            raise HTTPException(409, str(e))
        try:
            r = http.get(
                f"{BASE}/{ruta}", params=params, impersonate="chrome", timeout=30,
                headers={"accept": "application/json, text/plain, */*", "authorization": auth, "origin": ORIGEN,
                         "referer": f"{ORIGEN}/cotizacion/cotizaciones/{id_contrato}/registrar-cotizacion"})
        except Exception:
            raise HTTPException(502, "No se pudo conectar con SEACE.")
        muerta = r.status_code == 401 or (r.status_code == 403 and "sesi" in (r.text or "").lower())
        if muerta:
            if intento == 0:
                invalidar(empresa_id)
                continue
            caida(empresa_id, MSG_CAIDA)
            raise HTTPException(409, MSG_CAIDA)
        if r.status_code != 200:
            logger.warning("SEACE %s en %s | params=%s | body=%s", r.status_code, ruta, params, (r.text or "")[:400])
            raise HTTPException(502, f"SEACE respondió {r.status_code}.")
        try:
            return r.json()
        except Exception:
            raise HTTPException(502, "Respuesta inesperada de SEACE.")
    raise HTTPException(502, "No se pudo renovar la sesión en SEACE.")

def _ruc_empresa(eid: int) -> str:
    cl = _claims(authorization(eid))
    return cl.get("nroDocumento") or (cred.obtener(eid) or {}).get("ruc") or ""


def _upsert_seace(eid: int, id_contrato: int, id_cot: int, estado: str) -> None:
    """Registra una cotización que existe en SEACE (creada desde el portal). No pisa 'enviada' ni los autores."""
    con = abrir_db()
    try:
        con.execute(
            """INSERT INTO cotizaciones_seace (empresa_id, id_contrato, id_cotizacion, estado)
               VALUES (?,?,?,?)
               ON CONFLICT (empresa_id, id_contrato) DO UPDATE SET
                   id_cotizacion=EXCLUDED.id_cotizacion,
                   estado=CASE WHEN cotizaciones_seace.estado='enviada' THEN 'enviada' ELSE EXCLUDED.estado END""",
            (eid, id_contrato, id_cot, estado))
    finally:
        con.close()


def _buscar_cot_seace(eid: int, id_contrato: int):
    """Busca en SEACE si ya hay cotización (borrador) para este contrato, igual que el portal."""
    try:
        comp = _get(eid, "contratacion/contrataciones/obtener-completo", {"id_contrato": id_contrato}, id_contrato)
        nro, anio = comp.get("nroDescripcion"), comp.get("anio")
        if not nro:
            return None
        res = _get(eid, "contratacion/contrataciones/buscador",
                   {"anio": anio, "ruc": _ruc_empresa(eid), "cotizaciones_enviadas": "false",
                    "invitaciones_por_cotizar": "false", "palabra_clave": nro, "orden": 2,
                    "page": 1, "page_size": 5}, id_contrato)
        for f in res.get("data") or []:
            if f.get("idContrato") == id_contrato and f.get("idCotizacion"):
                estado = "borrador" if f.get("idEstadoCotiza") == 1 else "enviada"
                _upsert_seace(eid, id_contrato, f["idCotizacion"], estado)
                logger.info("cot detectada en SEACE contrato=%s -> %s (%s)", id_contrato, f["idCotizacion"], estado)
                return f["idCotizacion"]
    except Exception:
        logger.exception("No se pudo buscar la cotización en SEACE contrato=%s", id_contrato)
    return None


def _cot_local(eid: int, id_contrato: int):
    """idCotizacion de esta empresa y contrato: primero tu tabla; si no está, se busca en SEACE."""
    val = None
    con = abrir_db()
    try:
        r = con.execute(
            "SELECT id_cotizacion FROM cotizaciones_seace WHERE empresa_id=? AND id_contrato=?",
            (eid, id_contrato)).fetchone()
        val = r["id_cotizacion"] if r and r["id_cotizacion"] else None
    except Exception:
        logger.exception("cot_local falló empresa=%s contrato=%s", eid, id_contrato)
    finally:
        con.close()
    return val or _buscar_cot_seace(eid, id_contrato)

@router.get("/detalle/{id_contrato}")
def detalle(id_contrato: int, id_cotizacion: int | None = None, yo: dict = Depends(COTIZAR)):
    # La empresa sale SIEMPRE del usuario autenticado, nunca de lo que mande el navegador
    eid = yo["empresa_id"]
    if not id_cotizacion:
        id_cotizacion = _cot_local(eid, id_contrato)
    p = {"id_contrato": id_contrato}
    if id_cotizacion:
        p["id_cotizacion"] = id_cotizacion
    det = _get(eid, "cotizacion/cotizaciones/listar-completo", p, id_contrato)
    # Si SEACE ya dice que hay cotización y aún no la pedimos con su id, se vuelve a pedir (trae precios/valores guardados)
    cot = det.get("uitCotizacionCompletaProjection") or {}
    if cot.get("idCotizacion") and cot.get("idCotizacion") != id_cotizacion:
        det = _get(eid, "cotizacion/cotizaciones/listar-completo",
                   {"id_contrato": id_contrato, "id_cotizacion": cot["idCotizacion"]}, id_contrato)
    comp = _get(eid, "contratacion/contrataciones/obtener-completo", {"id_contrato": id_contrato}, id_contrato)
    local = {}
    con = abrir_db()
    try:
        r = con.execute(
            "SELECT fec_vigencia, correo, celular FROM cotizaciones_seace WHERE empresa_id=? AND id_contrato=?",
            (eid, id_contrato)).fetchone()
        if r:
            local = {"fec_vigencia": r["fec_vigencia"], "correo": r["correo"], "celular": r["celular"]}
    except Exception:
        local = {}
    finally:
        con.close()
    return {"detalle_cotizacion": det, "datos_contrato": comp, "local": local}




# ---------------------------------------------------------------------------
# Guardar borrador (cotización por paquete): replica lo que hace el portal SEACE
# ---------------------------------------------------------------------------
class ItemIn(BaseModel):
    idContratoItem: int
    precioUnitario: float = Field(gt=0, lt=1_000_000_000)


class RtmIn(BaseModel):
    idContratoRtmValor: int
    valor: str = Field(default="", max_length=300)


class BorradorIn(BaseModel):
    idContrato: int
    fecVigencia: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    nomCorreo: str = Field(default="", max_length=120)
    numCelular: str = Field(default="", max_length=20)
    items: list[ItemIn] = Field(min_length=1, max_length=200)
    rtm: list[RtmIn] = Field(default_factory=list, max_length=100)


def _claims(auth: str) -> dict:
    try:
        p = auth.split(" ", 1)[1].split(".")[1]
        p += "=" * (-len(p) % 4)
        return json.loads(base64.urlsafe_b64decode(p))
    except Exception:
        return {}


def _msg(r) -> str:
    try:
        return str(r.json().get("message") or "")[:200]
    except Exception:
        return ""


def _post(empresa_id: int, ruta: str, cuerpo: dict, id_contrato: int):
    """POST a SEACE con el token de la empresa. Si la sesión murió, renueva UNA vez (no se procesó nada)."""
    for intento in range(2):
        try:
            auth = authorization(empresa_id)
        except RnpError as e:
            raise HTTPException(409, str(e))
        try:
            r = http.post(
                f"{BASE}/{ruta}", json=cuerpo, impersonate="chrome", timeout=45,
                headers=_hdr_escritura(auth, id_contrato))
        except Exception:
            # Puede haberse creado igual: antes de reintentar se consulta SEACE (anti-duplicado)
            raise HTTPException(502, "SEACE no respondió. Revisa si el borrador se creó antes de reintentar.")
        muerta = r.status_code == 401 or (r.status_code == 403 and "sesi" in (r.text or "").lower())
        if muerta:
            if intento == 0:
                invalidar(empresa_id)
                continue
            caida(empresa_id, MSG_CAIDA)
            raise HTTPException(409, MSG_CAIDA)
        if r.status_code not in (200, 201):
            logger.warning("SEACE %s en POST %s | enviado=%s | respuesta=%s", r.status_code, ruta,
                           json.dumps(cuerpo, ensure_ascii=False)[:1500], (r.text or "")[:400])
            raise HTTPException(502, f"SEACE rechazó el guardado ({r.status_code}). {_msg(r)}".strip())
        try:
            return r.json()
        except Exception:
            raise HTTPException(502, "Respuesta inesperada de SEACE. Revisa el portal antes de reintentar.")
    raise HTTPException(502, "No se pudo renovar la sesión en SEACE.")


def _put(empresa_id: int, ruta: str, params: dict, cuerpo: dict, id_contrato: int):
    """PUT a SEACE (editar). Si la sesión murió, renueva UNA vez."""
    for intento in range(2):
        try:
            auth = authorization(empresa_id)
        except RnpError as e:
            raise HTTPException(409, str(e))
        try:
            r = http.put(
                f"{BASE}/{ruta}", params=params, json=cuerpo, impersonate="chrome", timeout=45,
                headers=_hdr_escritura(auth, id_contrato))
        except Exception:
            raise HTTPException(502, "SEACE no respondió al actualizar el borrador.")
        muerta = r.status_code == 401 or (r.status_code == 403 and "sesi" in (r.text or "").lower())
        if muerta:
            if intento == 0:
                invalidar(empresa_id)
                continue
            caida(empresa_id, MSG_CAIDA)
            raise HTTPException(409, MSG_CAIDA)
        if r.status_code not in (200, 201):
            logger.warning("SEACE %s en PUT %s | enviado=%s | respuesta=%s", r.status_code, ruta,
                           json.dumps(cuerpo, ensure_ascii=False)[:1500], (r.text or "")[:400])
            raise HTTPException(502, f"SEACE rechazó la actualización ({r.status_code}). {_msg(r)}".strip())
        try:
            return r.json()
        except Exception:
            raise HTTPException(502, "Respuesta inesperada de SEACE al actualizar.")
    raise HTTPException(502, "No se pudo renovar la sesión en SEACE.")


def _registrar_local(eid: int, id_contrato: int, id_cot, id_invita, d: BorradorIn, total: float, usuario: str) -> None:
    con = abrir_db()
    try:
        con.execute(
            """INSERT INTO cotizaciones_seace (empresa_id, id_contrato, id_cotizacion, id_contrato_invita,
                   estado, fec_vigencia, correo, celular, total, creado_por, actualizado_por)
               VALUES (?,?,?,?,'borrador',?,?,?,?,?,?)
               ON CONFLICT (empresa_id, id_contrato) DO UPDATE SET
                   id_cotizacion=EXCLUDED.id_cotizacion, id_contrato_invita=EXCLUDED.id_contrato_invita,
                   fec_vigencia=EXCLUDED.fec_vigencia, correo=EXCLUDED.correo, celular=EXCLUDED.celular,
                   total=EXCLUDED.total, actualizado_por=EXCLUDED.actualizado_por,
                   creado_por=COALESCE(NULLIF(cotizaciones_seace.creado_por,''), EXCLUDED.creado_por),
                   actualizado_en=now()""",
            (eid, id_contrato, id_cot, id_invita, d.fecVigencia, d.nomCorreo, d.numCelular, total, usuario, usuario))
    finally:
        con.close()


def _n(x: float):
    """Entero si no tiene decimales (como manda el portal: 42, no 42.0)."""
    return int(x) if float(x).is_integer() else x


def _guardar_borrador(d: BorradorIn, eid: int, yo: dict, request: Request) -> dict:
    id_c = d.idContrato
    # 1) SEACE manda: si ya hay cotización para este contrato, se EDITA (no se crea otra)
    id_local = _cot_local(eid, id_c)
    pa = {"id_contrato": id_c}
    if id_local:
        pa["id_cotizacion"] = id_local
    det = _get(eid, "cotizacion/cotizaciones/listar-completo", pa, id_c)
    existente = det.get("uitCotizacionCompletaProjection")
    editar = bool(existente and existente.get("idCotizacion"))
    if det.get("idTipoCotizacion") != 1:
        raise HTTPException(409, "Esta contratación es por ítem. El guardado por ítem aún no está conectado.")

    # 2) Los ítems salen de SEACE, no del navegador: se valida y se recalculan los totales
    items_s = det.get("uitContratoItemCotizacionProjectionList") or []
    precios = {i.idContratoItem: i.precioUnitario for i in d.items}
    if len(precios) != len(d.items) or set(precios) != {i["idContratoItem"] for i in items_s}:
        raise HTTPException(400, "Debes cotizar todos los ítems del paquete, con precio mayor a 0.")
    lista, total = [], 0.0
    for it in items_s:
        pu = round(precios[it["idContratoItem"]], 2)
        pt = round(pu * (it.get("cantidad") or 0), 2)
        total += pt
        lista.append({"idContratoItem": it["idContratoItem"], "precioTotal": _n(pt), "precioUnitario": _n(pu),
                      "tipoProceso": (it.get("tipoProceso") or "U") if editar else "C",
                      "idCotizacionItem": it.get("idCotizacionItem") if editar else None})
    total = round(total, 2)

    valores = {r.idContratoRtmValor: r.valor.strip() for r in d.rtm}
    rtm = []
    for r in det.get("uitContratoRtmCotizacionProjectionList") or []:
        if r.get("nomRtm") == "Precio":
            valor = f"{total:.2f}"
        else:
            valor = valores.get(r["idContratoRtmValor"], "")
            # SEACE espera solo el número en el plazo ("7"), no "7 días calendario"
            if re.search(r"plazo", r.get("nomRtm") or "", re.I):
                m = re.search(r"\d+", valor)
                if m:
                    valor = m.group(0)
        rtm.append({"idContratoRtmValor": r["idContratoRtmValor"],
                    "tipoProceso": (r.get("tipoProceso") or "U") if editar else "C",
                    "valor": valor,
                    "idCotizacionRtm": r.get("idCotizacionRtm") if editar else None})

    # 3) Datos del proveedor: salen del token de SEACE (igual que el portal), no del navegador
    cl = _claims(authorization(eid))
    ruc = cl.get("nroDocumento") or (cred.obtener(eid) or {}).get("ruc") or ""
    if not ruc:
        raise HTTPException(409, "No se pudo identificar el RUC del proveedor. Vuelve a conectar el RNP.")
    cuerpo = {
        "fecVigencia": None, "idContrato": id_c,
        "idContratoInvita": existente.get("idContratoInvita") if editar else None,
        "precioTotal": _n(total),
        "uitContratoInvitaRequest": {"codRuc": ruc, "dirDomicilio": "", "nomCorreo": cl.get("email") or "",
                                     "nomRazonSocial": cl.get("nombreCompleto") or ""},
        "uitCotizacionItemRequestList": lista,
        "uitCotizacionRtmRequestList": rtm,
    }
    if editar:
        cuerpo.update({"desBienComentario": None, "nomCorreo": None, "numCelular": None})
        id_exist = existente["idCotizacion"]
        res = _put(eid, "cotizacion/cotizaciones/editar-por-paquete", {"id_cotizacion": id_exist}, cuerpo, id_c)
        id_cot = res.get("idCotizacion") or id_exist
    else:
        res = _post(eid, "cotizacion/cotizaciones/registrar-por-paquete", cuerpo, id_c)
        id_cot = res.get("idCotizacion")
        if not id_cot:
            logger.warning("registrar-por-paquete sin idCotizacion: %s", str(res)[:300])
            raise HTTPException(502, "SEACE no devolvió el número de cotización. Revisa el portal antes de reintentar.")
    _registrar_local(eid, id_c, id_cot, res.get("idContratoInvita") or (existente or {}).get("idContratoInvita"),
                     d, total, yo["usuario"])
    auditar("cotizacion_borrador", yo["usuario"], ip_cliente(request),
            f"empresa {eid} contrato {id_c} cotizacion {id_cot} total {total} {'editado' if editar else 'creado'}")
    return {"idCotizacion": id_cot, "idContratoInvita": res.get("idContratoInvita"), "total": total}

CAMPO_ARCHIVO = "cotizacionArchivo"   # confirmado en tu otro proyecto
MAX_ARCHIVO = 50 * 1024 * 1024


def _escribir(metodo: str, empresa_id: int, ruta: str, id_contrato: int, params: dict | None = None,
              mp_factory=None, referer: str | None = None, timeout: int = 60):
    """POST/DELETE a SEACE (subir, eliminar, enviar). Si la sesión murió, renueva UNA vez."""
    for intento in range(2):
        try:
            auth = authorization(empresa_id)
        except RnpError as e:
            raise HTTPException(409, str(e))
        h = _hdr_escritura(auth, id_contrato)
        h.pop("content-type", None)   # sin body JSON; en multipart lo pone curl con su boundary
        if referer:
            h["referer"] = referer
        mp = mp_factory() if mp_factory else None
        try:
            kw = {"params": params, "impersonate": "chrome", "timeout": timeout, "headers": h}
            if mp is not None:
                kw["multipart"] = mp
            r = http.request(metodo, f"{BASE}/{ruta}", **kw)
        except Exception:
            logger.exception("Petición a SEACE falló: %s %s", metodo, ruta)
            raise HTTPException(502, "SEACE no respondió.")
        finally:
            if mp is not None:
                mp.close()
        muerta = r.status_code == 401 or (r.status_code == 403 and "sesi" in (r.text or "").lower())
        if muerta:
            if intento == 0:
                invalidar(empresa_id)
                continue
            caida(empresa_id, MSG_CAIDA)
            raise HTTPException(409, MSG_CAIDA)
        if r.status_code not in (200, 201):
            logger.warning("SEACE %s en %s %s | params=%s | respuesta=%s", r.status_code, metodo, ruta,
                           params, (r.text or "")[:400])
            raise HTTPException(502, f"SEACE rechazó la operación ({r.status_code}). {_msg(r)}".strip())
        try:
            return r.json()
        except Exception:
            return {"ok": True}
    raise HTTPException(502, "No se pudo renovar la sesión en SEACE.")


def _ref_cot(id_contrato: int, id_cot: int) -> str:
    return f"{ORIGEN}/cotizacion/cotizaciones/{id_contrato}/registrar-cotizacion?cotizacion={id_cot}"


def _detalle_cot(eid: int, id_contrato: int, id_cot: int) -> dict:
    return _get(eid, "cotizacion/cotizaciones/listar-completo",
                {"id_contrato": id_contrato, "id_cotizacion": id_cot}, id_contrato)


@router.post("/archivo/{id_contrato}/{id_contrato_archivo}")
def subir_archivo(id_contrato: int, id_contrato_archivo: int, request: Request,
                  archivo: UploadFile = File(...), yo: dict = Depends(COTIZAR)):
    eid = yo["empresa_id"]
    if not eid:
        raise HTTPException(403, "Tu usuario no pertenece a una empresa.")
    id_cot = _cot_local(eid, id_contrato)
    if not id_cot:
        raise HTTPException(409, "Primero guarda el borrador.")
    contenido = archivo.file.read(MAX_ARCHIVO + 1)
    if not contenido:
        raise HTTPException(400, "El archivo está vacío.")
    if len(contenido) > MAX_ARCHIVO:
        raise HTTPException(413, "El archivo supera los 50 MB.")
    det = _detalle_cot(eid, id_contrato, id_cot)
    if id_contrato_archivo not in {a["idContratoArchivo"] for a in det.get("contratoArchivoCotizacionProjectionList") or []}:
        raise HTTPException(400, "Ese documento no corresponde a esta contratación.")
    nombre = archivo.filename or "archivo"
    mime = archivo.content_type or "application/octet-stream"

    def _mp():
        m = CurlMime()
        m.addpart(name=CAMPO_ARCHIVO, content_type=mime, filename=nombre, data=contenido)
        return m

    res = _escribir("POST", eid, "archivo/archivos-cotizaciones/registrar-archivo-cotizacion", id_contrato,
                    params={"idCotizacion": id_cot, "idContratoArchivo": id_contrato_archivo},
                    mp_factory=_mp, referer=_ref_cot(id_contrato, id_cot), timeout=120)
    auditar("cotizacion_archivo", yo["usuario"], ip_cliente(request),
            f"empresa {eid} contrato {id_contrato} cotizacion {id_cot} doc {id_contrato_archivo} {nombre}")
    return res


@router.delete("/archivo/{id_contrato}/{id_cotizacion_archivo}")
def eliminar_archivo(id_contrato: int, id_cotizacion_archivo: int, request: Request, yo: dict = Depends(COTIZAR)):
    eid = yo["empresa_id"]
    if not eid:
        raise HTTPException(403, "Tu usuario no pertenece a una empresa.")
    id_cot = _cot_local(eid, id_contrato)
    if not id_cot:
        raise HTTPException(409, "No hay borrador para este contrato.")
    det = _detalle_cot(eid, id_contrato, id_cot)
    if id_cotizacion_archivo not in {a.get("idCotizacionArchivo") for a in det.get("contratoArchivoCotizacionProjectionList") or []}:
        raise HTTPException(400, "Ese archivo no pertenece a esta cotización.")
    res = _escribir("DELETE", eid, f"archivo/archivos-cotizaciones/eliminar-archivo-cotizacion/{id_cotizacion_archivo}",
                    id_contrato, referer=_ref_cot(id_contrato, id_cot), timeout=30)
    auditar("cotizacion_archivo_eliminado", yo["usuario"], ip_cliente(request),
            f"empresa {eid} contrato {id_contrato} cotizacion {id_cot} archivo {id_cotizacion_archivo}")
    return res


@router.post("/enviar/{id_contrato}")
def enviar_cotizacion(id_contrato: int, request: Request, yo: dict = Depends(COTIZAR)):
    eid = yo["empresa_id"]
    if not eid:
        raise HTTPException(403, "Tu usuario no pertenece a una empresa.")
    con = abrir_db()
    try:
        r = con.execute("SELECT estado FROM cotizaciones_seace WHERE empresa_id=? AND id_contrato=?",
                        (eid, id_contrato)).fetchone()
    finally:
        con.close()
    if r and r["estado"] == "enviada":
        raise HTTPException(409, "Esta cotización ya fue enviada.")
    id_cot = _cot_local(eid, id_contrato)
    if not id_cot:
        raise HTTPException(409, "Primero guarda el borrador.")
    # Se valida contra SEACE (no contra el navegador): todos los documentos deben estar subidos
    det = _detalle_cot(eid, id_contrato, id_cot)
    faltan = [a for a in det.get("contratoArchivoCotizacionProjectionList") or [] if not a.get("idCotizacionArchivo")]
    if faltan:
        raise HTTPException(409, "Faltan documentos por subir: " + ", ".join(a.get("nomTipoArchivo") or "" for a in faltan))
    res = _escribir("POST", eid, "cotizacion/cotizaciones/enviar-cotizacion", id_contrato,
                    params={"id_cotizacion": id_cot, "id_contrato": id_contrato},
                    referer=_ref_cot(id_contrato, id_cot), timeout=45)
    con = abrir_db()
    try:
        con.execute("UPDATE cotizaciones_seace SET estado='enviada', enviada_por=?, enviada_en=now(), "
                    "actualizado_por=?, actualizado_en=now() WHERE empresa_id=? AND id_contrato=?",
                    (yo["usuario"], yo["usuario"], eid, id_contrato))
    finally:
        con.close()
    auditar("cotizacion_enviada", yo["usuario"], ip_cliente(request),
            f"empresa {eid} contrato {id_contrato} cotizacion {id_cot}")
    return {"ok": True, "idCotizacion": id_cot, "respuesta": res}


@router.get("/archivo/{id_contrato}/{id_cotizacion_archivo}")
def abrir_archivo(id_contrato: int, id_cotizacion_archivo: int, yo: dict = Depends(COTIZAR)):
    eid = yo["empresa_id"]
    if not eid:
        raise HTTPException(403, "Tu usuario no pertenece a una empresa.")
    id_cot = _cot_local(eid, id_contrato)
    if not id_cot:
        raise HTTPException(409, "No hay borrador para este contrato.")
    det = _detalle_cot(eid, id_contrato, id_cot)
    fila = next((a for a in det.get("contratoArchivoCotizacionProjectionList") or []
                 if a.get("idCotizacionArchivo") == id_cotizacion_archivo), None)
    if not fila:
        raise HTTPException(400, "Ese archivo no pertenece a esta cotización.")
    for intento in range(2):
        try:
            auth = authorization(eid)
        except RnpError as e:
            raise HTTPException(409, str(e))
        h = _hdr_escritura(auth, id_contrato)
        h.pop("content-type", None)
        h["referer"] = _ref_cot(id_contrato, id_cot)
        try:
            r = http.get(f"{BASE}/archivo/archivos-cotizaciones/descargar-archivo-cotizacion/{id_cotizacion_archivo}",
                         impersonate="chrome", timeout=60, headers=h)
        except Exception:
            logger.exception("Descarga de archivo de cotización falló")
            raise HTTPException(502, "SEACE no respondió al descargar el archivo.")
        if r.status_code == 401 or (r.status_code == 403 and "sesi" in (r.text or "").lower()):
            if intento == 0:
                invalidar(eid)
                continue
            caida(eid, MSG_CAIDA)
            raise HTTPException(409, MSG_CAIDA)
        if r.status_code != 200 or not r.content:
            logger.warning("SEACE %s al descargar archivo cot %s | %s", r.status_code,
                           id_cotizacion_archivo, (r.text or "")[:200])
            raise HTTPException(502, f"SEACE no entregó el archivo ({r.status_code}).")
        mime = (r.headers.get("content-type") or fila.get("desMimeCot") or "application/octet-stream").split(";")[0].strip()
        return Response(content=r.content, media_type=mime)
    raise HTTPException(502, "No se pudo renovar la sesión en SEACE.")


def _fecha_iso(s):
    """'13/11/2026 09:30:00' -> '2026-11-13 09:30:00' (así la guarda tu scraper y así la lee el front)."""
    try:
        d, h = (s or "").split(" ")
        dd, mm, yy = d.split("/")
        return f"{yy}-{mm}-{dd} {h}"
    except Exception:
        return None


def _asegurar_contrato(f: dict, anio: int) -> None:
    """Si el contrato no está en tu tabla 'contratos', lo crea con lo que trae el buscador de SEACE."""
    from datetime import datetime
    pub = _fecha_iso(f.get("fecPublica"))
    con = abrir_db()
    try:
        con.execute(
            """INSERT INTO contratos (id_contrato, codigo, anio, objeto, descripcion, entidad, fec_publica,
                   fec_ini_cot, fec_fin_cot, id_estado, estado, primera_vez, relevante, enriquecido)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,0)
               ON CONFLICT (id_contrato) DO NOTHING""",
            (f["idContrato"], f.get("desContratacion"), int(pub[:4]) if pub else anio,
             f.get("nomObjetoContrato"), f.get("desObjetoContrato"), f.get("nomEntidad"), pub,
             _fecha_iso(f.get("fecIniCotizacion")), _fecha_iso(f.get("fecFinCotizacion")),
             f.get("idEstadoContrato"), f.get("nomEstadoContrato"),
             datetime.now().isoformat(sep=" ", timespec="seconds")))
    finally:
        con.close()


_SYNC: dict[int, dict] = {}
_SYNC_LOCK = threading.Lock()


def _sync_set(eid: int, **kw) -> None:
    with _SYNC_LOCK:
        _SYNC.setdefault(eid, {}).update(kw)


def _get_sync(eid: int, params: dict):
    """GET al buscador con reintentos y espera creciente (no martillar a SEACE)."""
    for n in range(3):
        try:
            return _get(eid, "contratacion/contrataciones/buscador", params, 0)
        except HTTPException as e:
            if n == 2 or e.status_code == 409:
                raise
            time.sleep(2 * (n + 1))


def _sync_worker(eid: int, anio: int, completa: bool) -> None:
    """Corre en su propio hilo. Normal: solo lo nuevo. Completa: 3 años y todas las páginas."""
    try:
        _sync_set(eid, fase="conectando", pct=3, mensaje="Conectando con SEACE…")
        ruc = _ruc_empresa(eid)
        con = abrir_db()
        try:
            previas = {r["id_contrato"]: (r["estado"], r["id_cotizacion"]) for r in con.execute(
                "SELECT id_contrato, estado, id_cotizacion FROM cotizaciones_seace WHERE empresa_id=?",
                (eid,)).fetchall()}
        finally:
            con.close()
        anios = (anio, anio - 1, anio - 2) if completa else (anio,)
        vistos: set[int] = set()
        nuevas, tam = 0, 50
        for i, a in enumerate(anios):
            pag = 1
            while pag <= 40:
                base = 5 + int(85 * i / len(anios))
                _sync_set(eid, fase="buscando", pct=base,
                          mensaje=("Buscando novedades en tus cotizaciones…" if not completa
                                   else f"Revisando todas tus cotizaciones de {a}…"))
                res = _get_sync(eid, {"anio": a, "ruc": ruc, "cotizaciones_enviadas": "true",
                                      "invitaciones_por_cotizar": "false", "orden": 2,
                                      "page": pag, "page_size": tam})
                filas = res.get("data") or []
                total = max((res.get("pageable") or {}).get("totalElements", 0), 1)
                sin_cambio = 0
                for f in filas:
                    idc, idq = f.get("idContrato"), f.get("idCotizacion")
                    if not (idc and idq):
                        sin_cambio += 1
                        continue
                    if idc in vistos or (not completa and previas.get(idc) == ("enviada", idq)):
                        vistos.add(idc)
                        sin_cambio += 1
                        continue
                    vistos.add(idc)
                    _asegurar_contrato(f, a)
                    _upsert_seace(eid, idc, idq, "enviada")
                    previas[idc] = ("enviada", idq)
                    nuevas += 1
                    _sync_set(eid, fase="guardando", nuevas=nuevas,
                              pct=min(95, base + int(80 / len(anios) * min(pag * tam / total, 1))),
                              mensaje=f"Guardando novedades… {nuevas} encontradas hasta ahora")
                if not filas or pag * tam >= total:
                    break
                # Normal: página sin novedades = ya estás al día. Completa: un año repetido no aporta nada.
                if sin_cambio == len(filas) and (not completa or (i > 0 and pag == 1)):
                    break
                pag += 1
                time.sleep(0.35)
        con = abrir_db()
        try:
            en_total = con.execute("SELECT COUNT(*) FROM cotizaciones_seace WHERE empresa_id=? AND estado='enviada'",
                                   (eid,)).fetchone()[0]
        finally:
            con.close()
        if nuevas:
            msg = f"Listo: {nuevas} cotizaciones nuevas. Tienes {en_total} en total."
        else:
            msg = f"Ya estabas al día: no hay cotizaciones nuevas. Tienes {en_total} en total."
        _sync_set(eid, estado="ok", fase="listo", pct=100, encontradas=en_total, nuevas=nuevas,
                  mensaje=msg, fin=time.time())
    except HTTPException as e:
        _sync_set(eid, estado="error", fase="error", mensaje=str(e.detail), fin=time.time())
    except Exception:
        logger.exception("Sincronización con SEACE falló")
        _sync_set(eid, estado="error", fase="error",
                  mensaje="Ocurrió un problema al sincronizar. Inténtalo de nuevo en unos minutos.",
                  fin=time.time())


@router.post("/sincronizar")
def sincronizar(anio: int = 2026, completa: bool = False, yo: dict = Depends(COTIZAR)):
    """Inicia la sincronización en segundo plano (un hilo por empresa)."""
    eid = yo["empresa_id"]
    if not eid:
        raise HTTPException(403, "Tu usuario no pertenece a una empresa.")
    with _SYNC_LOCK:
        actual = _SYNC.get(eid, {})
        if actual.get("estado") == "corriendo":
            return dict(actual)
        # Enfriamiento: no martillar a SEACE (la completa siempre se permite)
        if (not completa and actual.get("estado") == "ok" and actual.get("fin")
                and time.time() - actual["fin"] < 15):
            return dict(actual)
        _SYNC[eid] = {"estado": "corriendo", "fase": "conectando", "pct": 1, "encontradas": 0, "nuevas": 0,
                      "mensaje": "Iniciando sincronización…", "inicio": time.time(), "fin": None}
    threading.Thread(target=_sync_worker, args=(eid, anio, completa), daemon=True,
                     name=f"sync_seace_{eid}").start()
    return dict(_SYNC[eid])


@router.get("/sincronizar/estado")
def sincronizar_estado(yo: dict = Depends(COTIZAR)):
    eid = yo["empresa_id"]
    with _SYNC_LOCK:
        return dict(_SYNC.get(eid) or {"estado": "inactivo", "fase": "", "pct": 0,
                                       "encontradas": 0, "nuevas": 0, "mensaje": ""})

@router.post("/borrador")
def guardar_borrador(d: BorradorIn, request: Request, yo: dict = Depends(COTIZAR)):
    eid = yo["empresa_id"]
    if not eid:
        raise HTTPException(403, "Tu usuario no pertenece a una empresa.")
    con = abrir_db()
    try:
        # Un solo guardado a la vez por empresa y contrato (doble clic, dos pestañas)
        ok = con.execute("SELECT pg_try_advisory_lock(?::int, ?::int)",
                         (eid, d.idContrato % 2_147_483_647)).fetchone()[0]
        if not ok:
            raise HTTPException(409, "Ya se está guardando este borrador. Espera unos segundos.")
        try:
            return _guardar_borrador(d, eid, yo, request)
        finally:
            con.execute("SELECT pg_advisory_unlock(?::int, ?::int)", (eid, d.idContrato % 2_147_483_647))
    finally:
        con.close()