import json
import os

from fastapi import APIRouter, Depends, HTTPException

from core.db import abrir_db
from core.seguridad import requiere_permiso, solo_superadmin
from modules.coti_menor import seace_cliente as sc
from modules.coti_menor.filtros import cargar_filtros, condicion, etiquetar
from modules.coti_menor.instancia import cliente, cliente_visor
from modules.coti_menor.sesion_db import sesion
import threading
import time as _t

router = APIRouter(prefix="/api", tags=["coti-menor"])
VER = Depends(requiere_permiso("menor:ver"))

COLS = ("id_contrato,codigo,anio,objeto,descripcion,entidad,fec_publica,fec_ini_cot,"
        "fec_fin_cot,id_estado,estado,relevante,enriquecido,archivos_json,resultado")


@router.get("/sesion", dependencies=[VER])
def sesion_estado():
    return sesion.estado()


@router.post("/sesion/iniciar", dependencies=[Depends(solo_superadmin)])
def sesion_iniciar():
    if not os.getenv("SEACE_RUC") or not os.getenv("SEACE_CLAVE"):
        raise HTTPException(400, "Faltan SEACE_RUC / SEACE_CLAVE en el .env del backend")
    ok, error = cliente.login(forzar=True)
    if not ok:
        sc.logger.error(f"Login SEACE falló: {error}")
        raise HTTPException(502, "No se pudo iniciar sesión en SEACE. Revisa los logs del backend.")
    return sesion.estado()


_st = {"t": 0.0, "v": None}
_st_lock = threading.Lock()


@router.get("/stats", dependencies=[VER])
def stats():
    with _st_lock:
        if _st["v"] is not None and _t.time() - _st["t"] < 5:
            return _st["v"]
        con = abrir_db()
        try:
            total = con.execute("SELECT COUNT(*) FROM contratos").fetchone()[0]
            rel = con.execute("SELECT COUNT(*) FROM contratos WHERE relevante=1").fetchone()[0]
            por = {str(r[0]): r[1] for r in con.execute(
                "SELECT id_estado, COUNT(*) FROM contratos GROUP BY id_estado")}
        finally:
            con.close()
        _st.update(t=_t.time(), v={"total": total, "relevantes": rel, "por_estado": por})
        return _st["v"]


@router.get("/contratos")
def listar(q: str = "", estado: int | None = None, objeto: str = "", relevante: bool = False,
           resultado: str = "", cot: str = "", mias: bool = False, filtro_id: int | None = None,
           page: int = 1, page_size: int = 25, bandeja: str = "", yo: dict = VER):
    page_size = min(max(page_size, 1), 100)
    q, objeto = q.strip()[:100], objeto.strip()[:60]
    eid = yo.get("empresa_id")
    where, args = [], []
    if estado is not None:
        where.append("id_estado=?")
        args.append(estado)
    if relevante:
        where.append("relevante=1")
    if resultado == "ADJUDICADO":
        where.append("resultado IN ('ADJUDICADO','MIXTO')")
    elif resultado == "DESIERTO":
        where.append("resultado IN ('DESIERTO','MIXTO')")
    if cot in ("borrador", "enviada"):
        if not eid:
            where.append("1=0")
        else:
            sub = "SELECT id_contrato FROM cotizaciones_seace WHERE empresa_id=? AND estado=?"
            args += [eid, cot]
            if mias:
                sub += " AND (creado_por=? OR actualizado_por=? OR enviada_por=?)"
                args += [yo["usuario"]] * 3
            where.append(f"id_contrato IN ({sub})")
    if filtro_id:
        if not eid:
            where.append("1=0")
        else:
            c0 = abrir_db()
            try:
                fls = cargar_filtros(c0, yo, None if filtro_id == -1 else filtro_id)
            finally:
                c0.close()
            sql_f, args_f = condicion(fls)      # -1 = todas mis líneas (se unen con OR)
            where.append(sql_f)
            args += args_f
    if objeto:
        where.append("objeto ILIKE ?")
        args.append(f"{objeto}%")
    if q:
        where.append("(codigo ILIKE ? OR descripcion ILIKE ? OR entidad ILIKE ? OR objeto ILIKE ?)")
        args += [f"%{q}%"] * 4
    if bandeja in ("seguimiento", "descartado"):
        where.append("id_contrato IN (SELECT id_contrato FROM marcas_contrato WHERE usuario_id=? AND tipo=?)")
        args += [yo["id"], bandeja]
    else:
        where.append("id_contrato NOT IN (SELECT id_contrato FROM marcas_contrato "
                     "WHERE usuario_id=? AND tipo='descartado')")
        args.append(yo["id"])
    w = ("WHERE " + " AND ".join(where)) if where else ""
    con = abrir_db()
    try:
        total = con.execute(f"SELECT COUNT(*) FROM contratos {w}", args).fetchone()[0]
        rows = con.execute(
            f"SELECT {COLS} FROM contratos {w} ORDER BY fec_publica DESC NULLS LAST LIMIT ? OFFSET ?",
            args + [page_size, (max(page, 1) - 1) * page_size],
        ).fetchall()
        info = {}
        ids = [r["id_contrato"] for r in rows]
        if eid and ids:
            filas = con.execute(
                """SELECT t.*, u.nombre AS por_nombre FROM (
                       SELECT id_contrato, estado, total, actualizado_en, id_cotizacion,
                              CASE WHEN estado='enviada' AND enviada_por<>'' THEN enviada_por
                                   WHEN actualizado_por<>'' THEN actualizado_por
                                   ELSE creado_por END AS por
                       FROM cotizaciones_seace WHERE empresa_id=? AND id_contrato = ANY(?)
                   ) t LEFT JOIN usuarios u ON u.usuario = t.por""",
                (eid, ids)).fetchall()
            for x in filas:
                info[x["id_contrato"]] = {
                    "estado": x["estado"], "id_cotizacion": x["id_cotizacion"],
                    "total": float(x["total"] or 0), "por": x["por"] or "",
                    "por_nombre": x["por_nombre"] or x["por"] or "Portal SEACE",
                    "actualizado_en": x["actualizado_en"].isoformat() if x["actualizado_en"] else None,
                    "es_mia": (x["por"] or "") == yo["usuario"],
                }
        asig = {}
        if eid and ids:
            for x in con.execute(
                """SELECT a.id_contrato, a.asignado_a AS para_id, a.estado,
                          COALESCE(NULLIF(ua.nombre,''), ua.usuario) AS para_nombre
                   FROM asignaciones a JOIN usuarios ua ON ua.id = a.asignado_a
                   WHERE ua.empresa_id=? AND a.id_contrato = ANY(?)
                   ORDER BY a.creado_en""", (eid, ids)).fetchall():
                asig.setdefault(x["id_contrato"], []).append(
                    {"para_id": x["para_id"], "para_nombre": x["para_nombre"], "estado": x["estado"]})
        etiq = etiquetar(yo, [dict(r) for r in rows]) if eid else {}
        marcas = {}
        if ids:
            for m in con.execute(
                    "SELECT id_contrato, tipo FROM marcas_contrato WHERE usuario_id=? AND id_contrato = ANY(?)",
                    (yo["id"], ids)).fetchall():
                marcas[m["id_contrato"]] = m["tipo"]
        return {"total": total, "page": page, "page_size": page_size,
                "items": [{**{k: v for k, v in dict(r).items() if k != "archivos_json"},
                           "n_archivos": (len(json.loads(r["archivos_json"])) if r["archivos_json"] else None),
                           "cot": info.get(r["id_contrato"]),
                           "asig": asig.get(r["id_contrato"], []),
                           "lineas": etiq.get(r["id_contrato"], []),
                           "marca": marcas.get(r["id_contrato"], "")}
                          for r in rows]}
    finally:
        con.close()

_det_t: dict[int, float] = {}   # id_contrato -> última vez que se pidió el detalle
DET_TTL = 600


def _detalle_desactualizado(id_contrato: int, id_estado: int, completo: dict | None) -> bool:
    if completo is None:
        return True
    if _t.time() - _det_t.get(id_contrato, 0) < DET_TTL:
        return False
    if id_estado == 4:   # culminado: solo vale la pena si aún no tiene resultado
        items = completo.get("uitContratoItemProjectionList") or []
        return not any(i.get("nomEstadoCotiza") for i in items)
    return True          # vigente / en evaluación: renueva cada 10 min


@router.get("/contratos/{id_contrato}", dependencies=[VER])
def detalle(id_contrato: int):
    con = abrir_db()
    try:
        r = con.execute("SELECT * FROM contratos WHERE id_contrato=?", (id_contrato,)).fetchone()
    finally:
        con.close()
    if not r:
        raise HTTPException(404, "Contrato no encontrado")
    d = dict(r)
    archivos = json.loads(d["archivos_json"]) if d.get("archivos_json") else None
    completo = json.loads(d["detalle_json"]) if d.get("detalle_json") else None
    guardar = {}

    if archivos is None:
        try:
            archivos = sc.listar_archivos(cliente_visor, id_contrato, intentos=2)
            if archivos:
                guardar["archivos_json"] = json.dumps(archivos, ensure_ascii=False)
        except Exception as e:
            sc.logger.warning(f"No se pudieron traer archivos de {id_contrato}: {e}")
            archivos = []

    if _detalle_desactualizado(id_contrato, d.get("id_estado") or 0, completo):
        try:
            nuevo = cliente_visor.get_json(sc.RUTA_DETALLE.format(id=id_contrato), intentos=2)
            _det_t[id_contrato] = _t.time()
            if nuevo:
                completo = nuevo
                guardar["detalle_json"] = json.dumps(nuevo, ensure_ascii=False)
                guardar["resultado"] = sc.resultado_de(nuevo) or "SIN_RESULTADO"
                p_nuevo = nuevo.get("uitContratoCompletoProjection") or {}
                if p_nuevo.get("idEstadoContrato") not in (None, d.get("id_estado")):
                    d["id_estado"] = p_nuevo["idEstadoContrato"]
                    d["estado"] = p_nuevo.get("nomEstadoContrato") or d.get("estado")
                    guardar["id_estado"] = d["id_estado"]
                    guardar["estado"] = d["estado"]
        except Exception as e:
            sc.logger.warning(f"No se pudo traer el detalle de {id_contrato}: {e}")

    columnas = {"archivos_json", "detalle_json", "id_estado", "estado", "resultado"}   # lista fija: sin inyección
    for campo, valor in guardar.items():
        if campo not in columnas:
            continue
        c2 = abrir_db()
        try:
            c2.execute(f"UPDATE contratos SET {campo}=? WHERE id_contrato=?", (valor, id_contrato))
        finally:
            c2.close()

    comp = completo or {}
    p = comp.get("uitContratoCompletoProjection") or {}
    d["archivos"] = archivos
    d["area_usuaria"] = p.get("nomAreaUsuaria")
    d["tipo_invitacion"] = p.get("nomTipoInvitacion")
    d["nro_descripcion"] = p.get("nroDescripcion")
    d["cronograma"] = [
        {"etapa": e.get("nomEtapaContrato"),
         "inicio": sc.parse_fecha(e.get("fecIni")), "fin": sc.parse_fecha(e.get("fecFin"))}
        for e in comp.get("uitContratoEtapaProjectionList") or []
    ]
    d["items"] = [
        {"n": i + 1, "cubso": it.get("codCubso"), "descripcion": it.get("nomCubso"),
         "detalle": it.get("descripcionItem"), "cantidad": it.get("cantidad"),
         "unidad": it.get("nomUnidadMedida"),
         "lugar": it.get("nomDistritoExt") or it.get("nomDistrito"),
         "resultado": it.get("nomEstadoCotiza"),
         "ruc": it.get("codRuc"), "razon_social": it.get("nomRazonSocial"),
         "precio_total": it.get("precioTotal"), "moneda": it.get("nomMoneda")}
        for i, it in enumerate(comp.get("uitContratoItemProjectionList") or [])
    ]
    for k in ("raw_json", "detalle_json", "archivos_json"):
        d.pop(k, None)
    return d


@router.get("/mayor/historial")
def historial_global(desde_id: int | None = None, limite: int = 50):
    """Sin desde_id: devuelve solo el último id (referencia). Con desde_id: los cambios posteriores."""
    con = abrir_db()
    try:
        if desde_id is None:
            r = con.execute("SELECT COALESCE(MAX(id), 0) FROM procesos_mayor_historial").fetchone()
            return {"ultimo_id": r[0], "items": []}
        rows = con.execute(
            """SELECT h.id, h.ocid, p.nomenclatura, p.entidad, h.tipo, h.detalle, h.creado_en
               FROM procesos_mayor_historial h JOIN procesos_mayor p USING (ocid)
               WHERE h.id > ? ORDER BY h.id LIMIT ?""",
            (desde_id, min(max(limite, 1), 200)),
        ).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            if isinstance(d.get("detalle"), str):
                d["detalle"] = json.loads(d["detalle"])
            items.append(d)
        return {"ultimo_id": items[-1]["id"] if items else desde_id, "items": items}
    finally:
        con.close()


@router.get("/mayor/procesos/{ocid}/historial")
def historial_proceso(ocid: str, limite: int = 30):
    con = abrir_db()
    try:
        rows = con.execute(
            """SELECT id, ocid, tipo, detalle, creado_en FROM procesos_mayor_historial
               WHERE ocid = ? ORDER BY id DESC LIMIT ?""",
            (ocid, min(max(limite, 1), 100)),
        ).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            if isinstance(d.get("detalle"), str):
                d["detalle"] = json.loads(d["detalle"])
            items.append(d)
        return {"items": items}
    finally:
        con.close()



import threading
import time as _t

_ev = {"t": 0.0, "ultimo": 0, "filas": []}
_ev_lock = threading.Lock()


def _eventos_recientes() -> dict:
    """Una sola consulta cada 4 s para todos los usuarios."""
    with _ev_lock:
        if _t.time() - _ev["t"] < 4:
            return _ev
        con = abrir_db()
        try:
            sc.asegurar_tabla_eventos(con)
            filas = con.execute(
                "SELECT id, tipo, cantidad, detalle FROM menor_eventos "
                "WHERE creado_en > now() - interval '15 minutes' ORDER BY id").fetchall()
            ult = con.execute("SELECT COALESCE(MAX(id),0) FROM menor_eventos").fetchone()[0]
        finally:
            con.close()
        _ev.update(t=_t.time(), ultimo=ult, filas=[dict(f) for f in filas])
        return _ev


@router.get("/menor/eventos", dependencies=[VER])
def eventos(desde_id: int | None = None):
    ev = _eventos_recientes()
    if desde_id is None:
        return {"ultimo_id": ev["ultimo"], "nuevos": 0, "evaluacion": 0, "culminado": 0, "ejemplos": []}
    out = {"ultimo_id": ev["ultimo"], "nuevos": 0, "evaluacion": 0, "culminado": 0, "ejemplos": []}
    for f in ev["filas"]:
        if f["id"] > desde_id and f["tipo"] in out:
            out[f["tipo"]] += f["cantidad"]
            if f["detalle"] and len(out["ejemplos"]) < 3:
                out["ejemplos"].append(f["detalle"])
    return out


from pydantic import BaseModel


class MarcaIn(BaseModel):
    tipo: str = ""   # 'seguimiento' | 'descartado' | '' (quitar)


@router.put("/menor/marcas/{id_contrato}")
def marcar(id_contrato: int, d: MarcaIn, yo: dict = VER):
    if d.tipo not in ("", "seguimiento", "descartado"):
        raise HTTPException(400, "Tipo inválido")
    con = abrir_db()
    try:
        if not d.tipo:
            con.execute("DELETE FROM marcas_contrato WHERE usuario_id=? AND id_contrato=?",
                        (yo["id"], id_contrato))
        else:
            con.execute(
                "INSERT INTO marcas_contrato (usuario_id, id_contrato, tipo) VALUES (?,?,?) "
                "ON CONFLICT (usuario_id, id_contrato) DO UPDATE SET tipo=EXCLUDED.tipo, creado_en=now()",
                (yo["id"], id_contrato, d.tipo))
    finally:
        con.close()
    return {"ok": True}