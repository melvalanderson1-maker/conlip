import os

from cryptography.fernet import Fernet, InvalidToken

from core.db import abrir_db

_key = os.getenv("SEACE_CRED_KEY", "")
if not _key:
    raise RuntimeError("Falta SEACE_CRED_KEY en el .env (genera una con Fernet.generate_key())")
_fernet = Fernet(_key.encode())


def guardar(empresa_id: int, ruc: str, clave: str, quien: str) -> None:
    cifrada = _fernet.encrypt(clave.encode()).decode()
    con = abrir_db()
    try:
        con.execute(
            """INSERT INTO rnp_credenciales (empresa_id, ruc, clave_cifrada, estado, vinculada_por)
               VALUES (?,?,?,'pendiente',?)
               ON CONFLICT (empresa_id) DO UPDATE SET
                 ruc=EXCLUDED.ruc, clave_cifrada=EXCLUDED.clave_cifrada, estado='pendiente',
                 intentos_fallidos=0, ultimo_error='', vinculada_por=EXCLUDED.vinculada_por,
                 actualizada_en=now()""",
            (empresa_id, ruc, cifrada, quien))
        con.execute("UPDATE rnp_tokens SET token_cifrado=NULL, expira_en=0 WHERE empresa_id=?", (empresa_id,))
    finally:
        con.close()

def obtener(empresa_id: int) -> dict | None:
    """SOLO para uso interno del gestor de sesiones. Nunca se devuelve por la API."""
    con = abrir_db()
    try:
        r = con.execute("SELECT ruc, clave_cifrada, estado FROM rnp_credenciales WHERE empresa_id=?",
                        (empresa_id,)).fetchone()
    finally:
        con.close()
    if not r:
        return None
    try:
        return {"ruc": r["ruc"], "clave": _fernet.decrypt(r["clave_cifrada"].encode()).decode(),
                "estado": r["estado"]}
    except InvalidToken:
        return None


def estado(empresa_id: int) -> dict:
    con = abrir_db()
    try:
        r = con.execute("SELECT ruc, estado, ultimo_error, actualizada_en FROM rnp_credenciales "
                        "WHERE empresa_id=?", (empresa_id,)).fetchone()
    finally:
        con.close()
    if not r:
        return {"vinculada": False}
    ruc = r["ruc"]
    return {"vinculada": True, "ruc_enmascarado": ruc[:2] + "*******" + ruc[-2:],
            "estado": r["estado"], "error": r["ultimo_error"]}


def quitar(empresa_id: int) -> None:
    con = abrir_db()
    try:
        con.execute("DELETE FROM rnp_credenciales WHERE empresa_id=?", (empresa_id,))
    finally:
        con.close()


def cifrar(texto: str) -> str:
    return _fernet.encrypt(texto.encode()).decode()


def descifrar(texto: str) -> str | None:
    try:
        return _fernet.decrypt(texto.encode()).decode()
    except InvalidToken:
        return None


def marcar_ok(empresa_id: int) -> None:
    con = abrir_db()
    try:
        con.execute("UPDATE rnp_credenciales SET estado='verificada', intentos_fallidos=0, ultimo_error='' "
                    "WHERE empresa_id=?", (empresa_id,))
    finally:
        con.close()


def marcar_fallo(empresa_id: int, mensaje: str) -> int:
    """Suma un fallo; al tercero la credencial queda bloqueada para no hacer bloquear la cuenta en SEACE."""
    con = abrir_db()
    try:
        r = con.execute(
            "UPDATE rnp_credenciales SET intentos_fallidos=intentos_fallidos+1, ultimo_error=?, "
            "estado=CASE WHEN intentos_fallidos+1>=3 THEN 'bloqueada' ELSE 'error' END "
            "WHERE empresa_id=? RETURNING intentos_fallidos", (mensaje[:200], empresa_id)).fetchone()
    finally:
        con.close()
    return r[0] if r else 0