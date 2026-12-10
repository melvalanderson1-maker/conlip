import logging
import sys
import time

from dotenv import load_dotenv
load_dotenv()  # antes de importar core / modules

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(threadName)s] %(message)s")

from core.db import abrir_db
from core.procesos import lanzar

if __name__ == "__main__":
    nombres = sys.argv[1:]
    if not nombres:
        raise SystemExit("Uso: python worker.py mayor | sync-mayor | refresco-mayor | menor | vencimientos ...")
    for _ in range(30):  # espera a que la base esté lista
        try:
            abrir_db().close()
            break
        except Exception:
            time.sleep(2)
    hilos = lanzar(nombres)
    for h in hilos:
        h.join()  # si un hilo muere, el proceso termina y Coolify lo reinicia