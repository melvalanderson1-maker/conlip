import base64
import json
import logging
import os
import threading
import time

from core.http_seace import http

from core import rnp_credenciales as cred
from core.db import abrir_db

logger = logging.getLogger("rnp_token")
SERV = "https://prod6.seace.gob.pe/v1/s8uit-services"
BASE = f"{SERV}/seguridadproveedor/seguridad"
ORIGEN = "https://prod6.seace.gob.pe"

MARGEN = 45           # seg: un token con menos vida que esto ya no se usa
ENFRIAR = 45          # seg mínimos entre dos logins de la misma empresa
RENOVAR_ANTES = 90    # seg: el latido renueva si al token le quedan menos
INACTIVIDAD = 1800    # seg sin uso real: la sesión se deja caducar sola
MSG_CAIDA = ("Tu sesión en SEACE se cerró porque se inició otra con el mismo RUC "
             "(¿tienes el portal de SEACE abierto?). Ciérrala y pulsa Conectar.")


class RnpError(Exception):
    pass


def _expira(token: str) -> float:
    try:
        p = token.split(".")[1]
        p += "=" * (-len(p) % 4)
        return float(json.loads(base64.urlsafe_b64decode(p))["exp"])
    except Exception:
        return 0.0


def _sql(sql: str, params=()) -> None:
    con = abrir_db()
    try:
        con.execute(sql, params)
    finally:
        con.close()


def _fila(empresa_id: int):
    con = abrir_db()
    try:
        con.execute("INSERT INTO rnp_tokens (empresa_id) VALUES (?) ON CONFLICT (empresa_id) DO NOTHING",
                    (empresa_id,))
        return con.execute(
            "SELECT token_cifrado, expira_en, error, ultimo_uso, ultimo_login FROM rnp_tokens WHERE empresa_id=?",
            (empresa_id,)).fetchone()
    finally:
        con.close()


def _leer_vigente(empresa_id: int) -> str | None:
    r = _fila(empresa_id)
    if r and r["token_cifrado"] and r["expira_en"] > time.time() + MARGEN:
        tok = cred.descifrar(r["token_cifrado"])
        return f"Bearer {tok}" if tok else None
    return None


def _guardar(empresa_id: int, token: str) -> None:
    _sql("UPDATE rnp_tokens SET token_cifrado=?, expira_en=?, error='' WHERE empresa_id=?",
         (cred.cifrar(token), _expira(token), empresa_id))
    avisar(empresa_id)


def _tocar(empresa_id: int) -> None:
    """Marca uso real (cotizar, verificar). El latido NO cuenta como uso."""
    _sql("UPDATE rnp_tokens SET ultimo_uso=? WHERE empresa_id=?", (time.time(), empresa_id))


def invalidar(empresa_id: int) -> None:
    _sql("UPDATE rnp_tokens SET token_cifrado=NULL, expira_en=0 WHERE empresa_id=?", (empresa_id,))


def caida(empresa_id: int, motivo: str) -> None:
    """La sesión se perdió: se borra el token y queda el motivo para mostrarlo."""
    _sql("UPDATE rnp_tokens SET token_cifrado=NULL, expira_en=0, error=? WHERE empresa_id=?",
         (motivo[:300], empresa_id))
    avisar(empresa_id)


def _login(empresa_id: int) -> str:
    c = cred.obtener(empresa_id)
    if not c:
        raise RnpError("Tu cuenta no tiene un RNP vinculado.")
    logger.info("Login RNP empresa=%s ruc=%s***%s | mismo RUC que el scraper (SEACE_RUC): %s",
                empresa_id, c["ruc"][:2], c["ruc"][-2:], "SI" if c["ruc"] == os.getenv("SEACE_RUC", "") else "no")
    cab = {"accept": "application/json, text/plain, */*", "content-type": "application/json",
           "origin": ORIGEN, "referer": f"{ORIGEN}/auth-proveedor/"}
    try:
        r = http.post(f"{BASE}/validausuariornp", json={"username": c["ruc"], "password": c["clave"]},
                      headers=cab, impersonate="chrome", timeout=30)
    except Exception:
        raise RnpError("No se pudo conectar con SEACE. Inténtalo de nuevo en un momento.")
    if r.status_code != 200:
        # Error de SEACE o de red: NO cuenta como clave incorrecta
        raise RnpError(f"SEACE respondió {r.status_code}. Inténtalo de nuevo en un momento.")
    try:
        d = r.json()
    except Exception:
        raise RnpError("Respuesta inesperada de SEACE.")
    if not d.get("respuesta") or not d.get("token"):
        n = cred.marcar_fallo(empresa_id, "RUC o clave RNP incorrectos.")
        raise RnpError("RUC o clave RNP incorrectos."
                       + (" Quedó bloqueado tras 3 intentos: vuelve a vincularlo." if n >= 3 else ""))
    token = d["token"]
    auth = f"Bearer {token}"
    # Pasos que hace el portal después de aceptar los términos (si fallan, no es grave)
    h2 = {**cab, "authorization": auth}
    try:
        http.get(f"{BASE}/twofactor/config/check/2005/ROL_GENERAL_2FA", headers=h2,
                 impersonate="chrome", timeout=15)
        http.post(f"{BASE}/twofactor/auditoria-1fa", headers=h2, impersonate="chrome", timeout=15,
                  json={"idApp": 2005, "codUsuario": c["ruc"], "valDocUsuario": c["ruc"],
                        "tipDocUsuario": "02", "success": True})
    except Exception:
        pass
    cred.marcar_ok(empresa_id)
    _guardar(empresa_id, token)
    return auth


def _conectar(empresa_id: int, forzar: bool = False) -> str:
    """Único punto que hace login: uno por empresa a la vez y con enfriamiento."""
    clave = 7_000_000 + empresa_id
    con = abrir_db()
    try:
        con.execute("SELECT pg_advisory_lock(?)", (clave,))
        try:
            r = _fila(empresa_id)
            reciente = time.time() - (r["ultimo_login"] or 0) < ENFRIAR
            t = _leer_vigente(empresa_id)
            if t and (not forzar or reciente):
                return t              # otro ya lo hizo mientras esperábamos
            if reciente:
                # Hicimos login hace segundos y el token ya no sirve: otra sesión lo mató. No reintentar.
                caida(empresa_id, MSG_CAIDA)
                raise RnpError(MSG_CAIDA)
            _sql("UPDATE rnp_tokens SET ultimo_login=? WHERE empresa_id=?", (time.time(), empresa_id))
            return _login(empresa_id)
        finally:
            con.execute("SELECT pg_advisory_unlock(?)", (clave,))
    finally:
        con.close()


def authorization(empresa_id: int) -> str:
    """'Bearer ...' vigente de la empresa; hace login solo si hace falta."""
    est = cred.estado(empresa_id)
    if not est.get("vinculada"):
        raise RnpError("Tu cuenta no tiene un RNP vinculado.")
    if est.get("estado") == "bloqueada":
        raise RnpError("El RNP está bloqueado por intentos fallidos. Vuelve a vincularlo con la clave correcta.")
    t = _leer_vigente(empresa_id)
    if t:
        _tocar(empresa_id)
        if est.get("estado") != "verificada":
            cred.marcar_ok(empresa_id)
        return t
    return _conectar(empresa_id)


def estado_sesion(empresa_id: int) -> dict:
    r = _fila(empresa_id)
    seg = int((r["expira_en"] or 0) - time.time())
    conectada = bool(r["token_cifrado"]) and seg > 0
    return {"conectada": conectada, "expira_en": seg if conectada else 0,
            "sesion_error": "" if conectada else (r["error"] or "")}


def renovar_si_hace_falta(empresa_id: int) -> None:
    """Latido: renueva el token antes de que venza, solo si se usó en los últimos 30 min."""
    est = cred.estado(empresa_id)
    if not est.get("vinculada") or est.get("estado") == "bloqueada":
        return
    r = _fila(empresa_id)
    seg = (r["expira_en"] or 0) - time.time()
    if not r["token_cifrado"] or seg <= 0 or seg > RENOVAR_ANTES:
        return
    if time.time() - (r["ultimo_uso"] or 0) > INACTIVIDAD:
        return
    _conectar(empresa_id, forzar=True)


def _probe(auth: str) -> bool:
    """Prueba real contra la misma familia de rutas que usa Cotizar. True = sesión viva."""
    con = abrir_db()
    try:
        r = con.execute("SELECT id_contrato FROM contratos WHERE id_estado=2 "
                        "ORDER BY fec_publica DESC NULLS LAST LIMIT 1").fetchone()
    finally:
        con.close()
    if r:
        url, params = f"{SERV}/cotizacion/cotizaciones/listar-completo", {"id_contrato": r["id_contrato"]}
    else:
        url, params = f"{BASE}/twofactor/config/check/2005/ROL_GENERAL_2FA", None
    try:
        resp = http.get(url, params=params, impersonate="chrome", timeout=30,
                        headers={"accept": "application/json, text/plain, */*", "authorization": auth,
                                 "origin": ORIGEN, "referer": f"{ORIGEN}/cotizacion/contrataciones"})
    except Exception:
        raise RnpError("No se pudo conectar con SEACE. Inténtalo de nuevo en un momento.")
    if resp.status_code == 200:
        return True
    if resp.status_code == 401 or (resp.status_code == 403 and "sesi" in (resp.text or "").lower()):
        return False
    raise RnpError(f"SEACE respondió {resp.status_code}. Inténtalo de nuevo en un momento.")


def verificar_sesion(empresa_id: int) -> None:
    """Conecta si hace falta y comprueba que SEACE acepta el token. Deja la empresa conectada o lanza RnpError."""
    for _ in range(2):
        auth = authorization(empresa_id)
        _tocar(empresa_id)
        if _probe(auth):
            _sql("UPDATE rnp_tokens SET error='' WHERE empresa_id=?", (empresa_id,))
            return
        invalidar(empresa_id)
    caida(empresa_id, MSG_CAIDA)
    raise RnpError(MSG_CAIDA)




_ult_probe: dict[int, float] = {}
PROBAR_CADA = 120   # seg entre comprobaciones reales contra SEACE


def comprobar_si_toca(empresa_id: int) -> None:
    """Latido: cada 2 min confirma contra SEACE que la sesión sigue viva.
    Si otra sesión la cerró, queda Desconectado (sin reintentar login: no hay pelea de sesiones)."""
    est = cred.estado(empresa_id)
    if not est.get("vinculada") or est.get("estado") == "bloqueada":
        return
    r = _fila(empresa_id)
    if not r["token_cifrado"] or (r["expira_en"] or 0) <= time.time():
        return
    if time.time() - (r["ultimo_uso"] or 0) > INACTIVIDAD:
        return
    if time.time() - _ult_probe.get(empresa_id, 0) < PROBAR_CADA:
        return
    _ult_probe[empresa_id] = time.time()
    tok = cred.descifrar(r["token_cifrado"])
    if tok and not _probe(f"Bearer {tok}"):
        caida(empresa_id, MSG_CAIDA)




def avisar(empresa_id: int) -> None:
    """Avisa por WebSocket a los usuarios de la empresa que cambió el estado de su sesión SEACE."""
    try:
        from core.tiempo_real import gestor
        con = abrir_db()
        try:
            uids = [f[0] for f in con.execute(
                "SELECT id FROM usuarios WHERE empresa_id=? AND activo=1", (empresa_id,)).fetchall()]
        finally:
            con.close()
        gestor.notificar(uids, {"tipo": "rnp"})
    except Exception:
        logger.exception("No se pudo avisar el cambio de sesión RNP")


_prev: dict[int, bool] = {}
_vigilante: threading.Thread | None = None
VIGILAR_CADA = 15   # seg: solo lee la base local; a SEACE se consulta cada PROBAR_CADA


def _vigilar() -> None:
    """Un solo hilo en el servidor: renueva, comprueba contra SEACE y avisa los cambios por WebSocket."""
    time.sleep(20)   # deja que arranque la base de datos
    while True:
        try:
            con = abrir_db()
            try:
                filas = con.execute("SELECT empresa_id FROM rnp_tokens WHERE token_cifrado IS NOT NULL").fetchall()
            finally:
                con.close()
            for eid in {f[0] for f in filas} | {k for k, v in _prev.items() if v}:
                try:
                    renovar_si_hace_falta(eid)
                    comprobar_si_toca(eid)
                    ahora = estado_sesion(eid)["conectada"]
                    if eid in _prev and _prev[eid] != ahora:
                        avisar(eid)
                    _prev[eid] = ahora
                except RnpError:
                    pass
                except Exception:
                    logger.exception("Vigilante RNP: error con la empresa %s", eid)
        except Exception:
            logger.exception("Error en el vigilante de sesiones RNP")
        time.sleep(VIGILAR_CADA)


def iniciar_vigilante() -> None:
    global _vigilante
    if _vigilante and _vigilante.is_alive():
        return
    _vigilante = threading.Thread(target=_vigilar, daemon=True, name="rnp-vigilante")
    _vigilante.start()