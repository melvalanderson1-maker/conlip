from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from core import rnp_credenciales as cred
from core.db import abrir_db
from core.seguridad import auditar, ip_cliente, requiere_permiso, solo_titular

from core.rnp_token import (RnpError, avisar, comprobar_si_toca, estado_sesion, iniciar_vigilante,
                            invalidar, renovar_si_hace_falta, verificar_sesion)

router = APIRouter(prefix="/api/rnp", tags=["rnp"])
COTIZAR = requiere_permiso("menor:cotizar")

iniciar_vigilante()   # hilo que renueva/comprueba la sesión y avisa por WebSocket


class VincularIn(BaseModel):
    ruc: str = Field(pattern=r"^\d{11}$")
    clave: str = Field(min_length=1, max_length=100)


def _doc_empresa(empresa_id: int) -> dict:
    con = abrir_db()
    try:
        r = con.execute("SELECT doc_tipo, doc_numero FROM empresas WHERE id=? AND activo=1",
                        (empresa_id,)).fetchone()
    finally:
        con.close()
    if not r:
        raise HTTPException(404, "Cuenta no encontrada")
    return dict(r)


def _titular_cotizador(yo: dict) -> dict:
    if "menor:cotizar" not in yo["permisos"]:
        raise HTTPException(403, "Tu plan no incluye cotizar")
    return yo


def _estado_completo(yo: dict) -> dict:
    eid = yo["empresa_id"]
    e = _doc_empresa(eid)
    titular = yo["rol"] == "admin" or yo.get("empresa_tipo") == "persona"
    base = cred.estado(eid)
    ses = estado_sesion(eid) if base.get("vinculada") else {"conectada": False, "expira_en": 0, "sesion_error": ""}
    return {**base, **ses, "puede_vincular": e["doc_tipo"] == "RUC" and titular}


@router.get("/estado")
def estado(yo: dict = Depends(COTIZAR)):
    return _estado_completo(yo)


@router.post("/latido")
def latido(yo: dict = Depends(COTIZAR)):
    """Lo llama la plataforma cada 45 s: renueva la sesión si se está usando y devuelve el estado."""
    try:
        renovar_si_hace_falta(yo["empresa_id"])
        comprobar_si_toca(yo["empresa_id"])
    except RnpError:
        pass
    return _estado_completo(yo)


@router.post("/vincular")
def vincular(d: VincularIn, request: Request, yo: dict = Depends(solo_titular)):
    _titular_cotizador(yo)
    e = _doc_empresa(yo["empresa_id"])
    if e["doc_tipo"] != "RUC":
        raise HTTPException(403, "Solo las cuentas registradas con RUC pueden integrar el RNP")
    if d.ruc != e["doc_numero"]:
        raise HTTPException(400, "El RUC del RNP debe ser el mismo con el que se registró la cuenta")
    cred.guardar(yo["empresa_id"], d.ruc, d.clave, yo["usuario"])
    avisar(yo["empresa_id"])
    auditar("rnp_vinculado", yo["usuario"], ip_cliente(request), f"empresa {yo['empresa_id']}")
    return {"ok": True, "estado": "pendiente"}


@router.delete("/vincular")
def desvincular(request: Request, yo: dict = Depends(solo_titular)):
    _titular_cotizador(yo)
    cred.quitar(yo["empresa_id"])
    invalidar(yo["empresa_id"])
    avisar(yo["empresa_id"])
    auditar("rnp_quitado", yo["usuario"], ip_cliente(request), f"empresa {yo['empresa_id']}")
    return {"ok": True}


@router.post("/probar")
def probar(yo: dict = Depends(solo_titular)):
    """Conectar / Verificar: deja la sesión viva y comprobada contra SEACE."""
    _titular_cotizador(yo)
    try:
        verificar_sesion(yo["empresa_id"])   # el token nunca sale del servidor
    except RnpError as e:
        raise HTTPException(409, str(e))
    return {"ok": True}