import base64
import json
import sys
import time

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from core.http_seace import http

URL = "https://prod6.seace.gob.pe/v1/s8uit-services/cotizacion/cotizaciones/listar-completo"


def con_bearer(t: str) -> str:
    t = t.strip()
    return t if t.lower().startswith("bearer ") else f"Bearer {t}"


def claims(auth: str) -> dict:
    p = auth.split(" ", 1)[1].split(".")[1]
    p += "=" * (-len(p) % 4)
    d = json.loads(base64.urlsafe_b64decode(p))
    for k in ("refreshToken", "email", "nombreCompleto", "nroDocumento", "username", "sub"):
        d.pop(k, None)
    return d


def probar(nombre: str, auth: str) -> None:
    print(f"\n== {nombre} ==")
    c = claims(auth)
    resta = int(c.get("exp", 0) - time.time())
    print("claims:", c)
    print("vence en (seg):", resta, "<-- VENCIDO, copia uno nuevo" if resta <= 0 else "")
    h = {"accept": "application/json, text/plain, */*", "authorization": auth,
         "origin": "https://prod6.seace.gob.pe",
         "referer": "https://prod6.seace.gob.pe/cotizacion/cotizaciones/118467/registrar-cotizacion"}
    r = http.get(URL, params={"id_contrato": 118467}, headers=h, impersonate="chrome", timeout=30)
    print("RESULTADO:", r.status_code, r.text[:150])


# ---- 1) Token de nuestro backend ----
try:
    from core.db import abrir_db
    from core.rnp_token import RnpError, authorization

    con = abrir_db()
    try:
        filas = con.execute("SELECT empresa_id, estado FROM rnp_credenciales").fetchall()
    finally:
        con.close()
    print("RNP vinculados:", [(f[0], f[1]) for f in filas])

    if not filas:
        print("Este script lee otra base de datos que la API. Salta a la prueba 2.")
    else:
        eid = int(sys.argv[1]) if len(sys.argv) > 1 else filas[0][0]
        try:
            a1 = authorization(eid)   # 1ra vez: hace login
            a2 = authorization(eid)   # 2da vez: lee el guardado (donde estaba el bug)
            print("1ra lectura empieza con 'Bearer ':", a1.startswith("Bearer "))
            print("2da lectura empieza con 'Bearer ':", a2.startswith("Bearer "))
            probar("TOKEN DE NUESTRO BACKEND (2da lectura)", a2)
        except RnpError as e:
            print("RnpError:", e)
except Exception as e:
    print("No se pudo probar el backend:", repr(e))

# ---- 2) Token del navegador (opcional) ----
nav = input("\nPega el token del navegador (Enter para omitir): ").strip()
if nav:
    probar("TOKEN DEL NAVEGADOR", con_bearer(nav))