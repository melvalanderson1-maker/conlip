import logging
import os
import time

from core import rnp_credenciales as cred
from core.db import abrir_db
from modules.coti_menor.seace_auth import _restante

logger = logging.getLogger("rnp_sesiones")
LOGIN_URL = "https://prod6.seace.gob.pe/auth-proveedor/"
BUSCADOR_URL = "https://prod6.seace.gob.pe/buscador-publico/contrataciones"
MAX_CONTEXTOS = int(os.getenv("RNP_MAX_CONTEXTOS", "8"))
INACTIVIDAD = 600       # se cierra a los 10 min sin uso
RENOVAR_ANTES = 90      # segundos


class Ctx:
    """Un contexto de navegador (cookies propias) por empresa."""

    def __init__(self, browser):
        self.ctx = browser.new_context(locale="es-PE")
        self.page = self.ctx.new_page()
        self.auth = None
        self.version = 0
        self.page.on("request", self._req)

    def _req(self, req):
        if "s8uit-services" not in req.url:
            return
        a = req.headers.get("authorization")
        if a and a != self.auth:
            self.auth = a
            self.version += 1

    def esperar(self, antes: int, seg: int) -> bool:
        for _ in range(seg * 2):
            if self.version != antes:
                return True
            self.page.wait_for_timeout(500)
        return False

    def login(self, ruc: str, clave: str) -> None:
        p, antes = self.page, self.version
        p.goto(LOGIN_URL, wait_until="networkidle", timeout=60000)
        p.get_by_placeholder("Ingrese su RUC").fill(ruc)
        p.locator('input[type="password"]').fill(clave)
        p.get_by_role("button", name="Acceder", exact=True).click()
        try:
            acepto = p.get_by_role("button", name="Acepto", exact=True)
            acepto.wait_for(timeout=15000)
            for _ in range(10):
                ver = p.get_by_role("button", name="Ver más")
                if ver.count() == 0:
                    break
                ver.first.click()
                p.wait_for_timeout(300)
            p.locator("mat-checkbox label").click()
            acepto.click()
        except Exception:
            pass
        if not self.esperar(antes, 15):
            p.goto(BUSCADOR_URL, wait_until="networkidle", timeout=60000)
            if not self.esperar(antes, 10):
                raise RuntimeError("login sin token")

    def cerrar(self) -> None:
        try:
            self.ctx.close()
        except Exception:
            pass


def _sql(sql: str, params=()):
    con = abrir_db()
    try:
        return con.execute(sql, params).fetchall()
    finally:
        con.close()


def _publicar(eid: int, auth: str) -> None:
    exp = time.time() + _restante({"authorization": auth})
    _sql("UPDATE rnp_tokens SET token_cifrado=?, expira_en=?, orden=FALSE, error='' WHERE empresa_id=?",
         (cred.cifrar(auth), exp, eid))


def _error(eid: int, msg: str) -> None:
    _sql("UPDATE rnp_tokens SET token_cifrado=NULL, expira_en=0, orden=FALSE, error=? WHERE empresa_id=?",
         (msg, eid))


def _cerrar(activos: dict, eid: int) -> None:
    x = activos.pop(eid, None)
    if x:
        x.cerrar()
    _sql("UPDATE rnp_tokens SET token_cifrado=NULL, expira_en=0 WHERE empresa_id=?", (eid,))


def _login(browser, activos: dict, usos: dict, eid: int) -> None:
    c = cred.obtener(eid)
    if not c or c["estado"] == "bloqueada":
        _error(eid, "El RNP no está vinculado o está bloqueado.")
        return
    if eid in activos:
        _cerrar(activos, eid)
    if len(activos) >= MAX_CONTEXTOS:
        libres = sorted((usos.get(k, 0), k) for k in activos if time.time() - usos.get(k, 0) > 60)
        if not libres:
            _error(eid, "Hay muchas sesiones abiertas en este momento. Inténtalo en un minuto.")
            return
        _cerrar(activos, libres[0][1])
    x = Ctx(browser)
    try:
        x.login(c["ruc"], c["clave"])
    except Exception:
        x.cerrar()
        n = cred.marcar_fallo(eid, "No se pudo iniciar sesión con el RNP. Revisa el RUC y la clave.")
        _error(eid, "No se pudo iniciar sesión con el RNP. Revisa el RUC y la clave."
                    + (" Quedó bloqueado tras 3 intentos." if n >= 3 else ""))
        logger.warning("Login RNP fallido empresa=%s intentos=%s", eid, n)
        return
    activos[eid] = x
    cred.marcar_ok(eid)
    _publicar(eid, x.auth)
    logger.info("Sesión RNP abierta empresa=%s (activas=%s)", eid, len(activos))


def _renovar(browser, activos: dict, usos: dict, eid: int) -> None:
    x = activos[eid]
    antes = x.version
    ok = False
    try:
        x.page.goto(BUSCADOR_URL, wait_until="networkidle", timeout=60000)
        ok = x.esperar(antes, 10) and "auth-proveedor" not in x.page.url
    except Exception as e:
        logger.warning("Renovación empresa=%s falló: %s", eid, e)
    if ok:
        _publicar(eid, x.auth)
    else:
        _login(browser, activos, usos, eid)


def bucle() -> None:
    from playwright.sync_api import sync_playwright
    activos: dict[int, Ctx] = {}
    with sync_playwright() as p:
        _px = os.getenv("SEACE_PROXY", "").strip().replace("socks5h://", "socks5://")
        browser = p.chromium.launch(headless=True, **({"proxy": {"server": _px}} if _px else {}))
        logger.info("Gestor de sesiones RNP iniciado (máx. %s contextos)", MAX_CONTEXTOS)
        while True:
            if not browser.is_connected():
                raise RuntimeError("Se cerró el navegador: el worker se reinicia")
            try:
                filas = _sql("SELECT empresa_id, orden, ultimo_uso FROM rnp_tokens "
                             "WHERE orden OR ultimo_uso > ?", (time.time() - INACTIVIDAD,))
                usos = {f["empresa_id"]: f["ultimo_uso"] for f in filas}
                for f in filas:
                    if f["orden"]:
                        _login(browser, activos, usos, f["empresa_id"])
                for eid in list(activos):
                    if eid not in usos:
                        _cerrar(activos, eid)
                        logger.info("Sesión RNP cerrada por inactividad empresa=%s", eid)
                    elif _restante({"authorization": activos[eid].auth}) < RENOVAR_ANTES:
                        _renovar(browser, activos, usos, eid)
            except Exception:
                logger.exception("Error en el gestor de sesiones RNP")
            time.sleep(2)