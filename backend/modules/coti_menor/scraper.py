import random
import threading
import time

from core.db import abrir_db
from modules.coti_menor import seace_cliente as sc
from modules.coti_menor.instancia import cliente, cliente_sync


def _hilo_nuevos() -> None:
    con = abrir_db()
    while True:
        try:
            sc.ciclo_rapido(cliente, con)
        except Exception as e:
            sc.logger.error(f"[nuevos] {e}")
            try:
                con.close()
            except Exception:
                pass
            con = abrir_db()
        time.sleep(random.uniform(*sc.POLL_NUEVOS_SEG))


def bucle() -> None:
    threading.Thread(target=_hilo_nuevos, daemon=True, name="nuevos").start()
    con = abrir_db()
    ultima = 0.0   # UNA vez: fuerza la foto al arrancar. Después déjalo en time.time()
    while True:
        try:
            sc.ciclo_lento(cliente_sync, con)
            if time.time() - ultima > sc.RECONCILIAR_CADA_HORAS * 3600:
                sc.reconciliar(cliente_sync, con)
                ultima = time.time()
        except Exception as e:
            sc.logger.error(f"[mantenimiento] {e}")
            try:
                con.close()
            except Exception:
                pass
            con = abrir_db()
        time.sleep(random.uniform(*sc.VERIFICAR_CADA_SEG))