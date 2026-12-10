import logging
import os
import threading
import time

from core.db import abrir_db
from modules.coti_menor.seace_auth import sesion as _local

logger = logging.getLogger("seace_sesion_db")
VIVO_SEG = 60  # si el worker no da señal en este tiempo, se considera caído


def asegurar_tabla() -> None:
    con = abrir_db()
    try:
        con.execute(
            """CREATE TABLE IF NOT EXISTS seace_sesion (
                 id INT PRIMARY KEY,
                 "authorization" TEXT,
                 expira_en DOUBLE PRECISION DEFAULT 0,
                 activa BOOLEAN DEFAULT FALSE,
                 error TEXT DEFAULT '',
                 orden BOOLEAN DEFAULT FALSE,
                 latido DOUBLE PRECISION DEFAULT 0)"""
        )
        con.execute("INSERT INTO seace_sesion (id) VALUES (1) ON CONFLICT (id) DO NOTHING")
        con.commit()
    finally:
        con.close()


class SesionRemota:
    """Lado API: misma interfaz que SesionNavegador, pero lee/escribe en la base."""

    _cache: tuple = (0.0, {})

    def _fila(self) -> dict:
        t, v = SesionRemota._cache
        if time.time() - t < 3:
            return v
        try:
            con = abrir_db()
            try:
                r = con.execute(
                    'SELECT "authorization", expira_en, activa, error, orden, latido '
                    'FROM seace_sesion WHERE id=1').fetchone()
                v = dict(r) if r else {}
            finally:
                con.close()
        except Exception:
            return {}
        SesionRemota._cache = (time.time(), v)
        return v

    def obtener(self) -> dict:
        r = self._fila()
        ahora = time.time()
        if r.get("authorization") and (r.get("expira_en") or 0) > ahora and ahora - (r.get("latido") or 0) < VIVO_SEG:
            return {"authorization": r["authorization"]}
        return {}

    def estado(self) -> dict:
        r = self._fila()
        ahora = time.time()
        viva = ahora - (r.get("latido") or 0) < VIVO_SEG
        seg = (r.get("expira_en") or 0) - ahora
        return {
            "activa": bool(viva and r.get("activa") and seg > 0),
            "expira_en": int(max(seg, 0)) if viva else 0,
            "error": (r.get("error") or "") if viva else "El worker de Coti Menor no responde",
        }

    def iniciar(self, timeout: float = 120):
        asegurar_tabla()
        con = abrir_db()
        try:
            con.execute("UPDATE seace_sesion SET orden=TRUE, error='' WHERE id=1")
            con.commit()
        finally:
            con.close()
        fin = time.time() + timeout
        while time.time() < fin:
            time.sleep(1)
            if not self._fila().get("orden"):
                e = self.estado()
                return e["activa"], e["error"]
        return False, "Tiempo agotado esperando el login de SEACE"


# ---------------- lado worker ----------------
def _publicar() -> None:
    auth = _local.obtener()
    est = _local.estado()
    txt = auth.get("authorization")
    expira = time.time() + est["expira_en"] if (txt and est["activa"]) else 0
    con = abrir_db()
    try:
        con.execute(
            'UPDATE seace_sesion SET "authorization"=?, expira_en=?, activa=?, error=?, latido=? WHERE id=1',
            (txt, expira, bool(est["activa"]), est["error"], time.time()))
        con.commit()
    finally:
        con.close()


def _publicar_siempre() -> None:
    while True:
        try:
            _publicar()
        except Exception as e:
            logger.warning("No se pudo publicar la sesión: %s", e)
        time.sleep(5)


def bucle_sesion() -> None:
    asegurar_tabla()
    threading.Thread(target=_publicar_siempre, daemon=True, name="sesion-publicar").start()
    while True:
        try:
            con = abrir_db()
            try:
                r = con.execute("SELECT orden FROM seace_sesion WHERE id=1").fetchone()
            finally:
                con.close()
            if r and r["orden"]:
                logger.info("Orden de login recibida desde la plataforma")
                _local.iniciar()
                _publicar()
                con = abrir_db()
                try:
                    con.execute("UPDATE seace_sesion SET orden=FALSE WHERE id=1")
                    con.commit()
                finally:
                    con.close()
        except Exception as e:
            logger.error("bucle_sesion: %s", e)
        time.sleep(2)


# La API (SESION_REMOTA=1) usa la sesión de la base; el worker y tu PC usan la local.
sesion = SesionRemota() if os.getenv("SESION_REMOTA") == "1" else _local