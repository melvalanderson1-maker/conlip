import importlib
import os
import threading

# nombre -> (módulo, función, variable de entorno que lo apaga con "0")
REGISTRO = {
    "vencimientos":     ("core.vencimientos", "bucle", None),
    "automatizaciones": ("core.automatizaciones", "bucle", "AUTOMATIZACIONES"),
    "recordatorios":    ("core.recordatorios", "bucle", "RECORDATORIOS"),
    "menor":            ("modules.coti_menor.scraper", "bucle", "SCRAPER"),
    "mayor":            ("modules.coti_mayor.scraper", "bucle", "SCRAPER_MAYOR"),
    "sync-mayor":       ("modules.coti_mayor.scraper", "bucle_sync", "SYNC_MAYOR"),
    "refresco-mayor":   ("modules.coti_mayor.refresco", "bucle_refresco", "REFRESCO_MAYOR"),
    "sesion-menor":     ("modules.coti_menor.sesion_db", "bucle_sesion", None),
    "sesion-rnp":       ("modules.coti_menor.rnp_sesiones", "bucle", None),

}


def lanzar(nombres) -> list[threading.Thread]:
    hilos = []
    for n in (x.strip() for x in nombres):
        if not n:
            continue
        if n not in REGISTRO:
            raise SystemExit(f"Worker desconocido: {n}. Opciones: {', '.join(REGISTRO)}")
        modulo, funcion, flag = REGISTRO[n]
        if flag and os.getenv(flag, "1") != "1":
            continue
        f = getattr(importlib.import_module(modulo), funcion)
        t = threading.Thread(target=f, daemon=True, name=n)
        t.start()
        hilos.append(t)
    return hilos