import logging
import mimetypes
import os
import threading
import time
from collections import OrderedDict
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from core.seguridad import requiere_permiso_archivo
from modules.coti_menor.instancia import cliente_visor

logger = logging.getLogger("archivos")
router = APIRouter(
    prefix="/api", tags=["archivos"],
    dependencies=[Depends(requiere_permiso_archivo("menor:archivos"))],
)

RUTA_DESCARGA = "archivo/archivos-publico/descargar-archivo-contrato/{id_archivo}"
INLINE_OK = {"application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"}
MAX_MEM = int(os.getenv("CACHE_ARCHIVOS_MB", "128")) * 1024 * 1024
MAX_UNO = MAX_MEM // 4
TTL = 6 * 3600

_cache: "OrderedDict[int, tuple[bytes, str, float]]" = OrderedDict()
_total = 0
_mx = threading.Lock()
_candados: dict[int, threading.Lock] = {}


def _quitar(id_archivo: int) -> None:
    global _total
    e = _cache.pop(id_archivo, None)
    if e:
        _total -= len(e[0])


def _leer(id_archivo: int):
    with _mx:
        e = _cache.get(id_archivo)
        if e and time.time() - e[2] < TTL:
            _cache.move_to_end(id_archivo)
            return e[0], e[1]
        if e:
            _quitar(id_archivo)
    return None


def _guardar(id_archivo: int, contenido: bytes, mime: str) -> None:
    global _total
    if len(contenido) > MAX_UNO:
        return
    with _mx:
        _quitar(id_archivo)
        _cache[id_archivo] = (contenido, mime, time.time())
        _total += len(contenido)
        while _total > MAX_MEM and _cache:
            _quitar(next(iter(_cache)))


def _obtener(id_archivo: int, nombre: str):
    hit = _leer(id_archivo)
    if hit:
        return hit
    with _mx:
        candado = _candados.setdefault(id_archivo, threading.Lock())
    try:
        with candado:                       # 2 personas, 1 sola petición a SEACE
            hit = _leer(id_archivo)
            if hit:
                return hit
            try:
                res = cliente_visor.get_bytes(RUTA_DESCARGA.format(id_archivo=id_archivo))
            except Exception as e:
                logger.error(f"SEACE no respondió para archivo {id_archivo}: {e}")
                raise HTTPException(status_code=502, detail="SEACE no respondió")
            if res is None:
                raise HTTPException(status_code=404, detail="Archivo no encontrado en SEACE")
            contenido, mime = res
            mime = (mime or "").split(";")[0].strip().lower()
            if "json" in mime or not contenido:
                logger.error(f"SEACE devolvió JSON/vacío para archivo {id_archivo}: {contenido[:300]!r}")
                raise HTTPException(status_code=502, detail="SEACE no devolvió el archivo")
            if mime in ("", "application/octet-stream"):
                mime = mimetypes.guess_type(nombre)[0] or "application/pdf"
            _guardar(id_archivo, contenido, mime)
            return contenido, mime
    finally:
        with _mx:
            _candados.pop(id_archivo, None)


@router.get("/archivo/{id_archivo}")
def ver_archivo(id_archivo: int, nombre: str = Query("requerimiento.pdf", max_length=200)):
    contenido, mime = _obtener(id_archivo, nombre)
    disp = "inline" if mime in INLINE_OK else "attachment"
    return Response(
        content=contenido, media_type=mime,
        headers={"Content-Disposition": f"{disp}; filename*=UTF-8''{quote(nombre)}",
                 "Cache-Control": "private, max-age=86400"},
    )


@router.post("/archivo/{id_archivo}/precalentar", status_code=204)
def precalentar(id_archivo: int, nombre: str = Query("requerimiento.pdf", max_length=200)):
    _obtener(id_archivo, nombre)
    return Response(status_code=204)