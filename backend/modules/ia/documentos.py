import asyncio
import io
import logging

from core.db import abrir_db

logger = logging.getLogger("ia_docs")
# SUPUESTO: ruta de descarga con sesión (deducida de RUTA_ARCHIVOS en seace_cliente.py)
RUTA_DESCARGA = "archivo/archivos-publico/descargar-archivo-contrato/{id}"
MAX_BYTES = 30 * 1024 * 1024
_SEM = asyncio.Semaphore(3)            # máximo 3 extracciones a la vez
_LOCKS: dict[int, asyncio.Lock] = {}


class DocError(Exception):
    pass


def _paginas_pdf(b: bytes) -> list[str]:
    from pypdf import PdfReader
    r = PdfReader(io.BytesIO(b))
    if r.is_encrypted:
        try:
            r.decrypt("")
        except Exception:
            raise DocError("El PDF está protegido con contraseña.")
    return [(p.extract_text() or "").strip() for p in r.pages]


def _paginas_docx(b: bytes) -> list[str]:
    from docx import Document
    d = Document(io.BytesIO(b))
    partes = [p.text for p in d.paragraphs if p.text.strip()]
    for t in d.tables:
        for fila in t.rows:
            partes.append(" | ".join(c.text.strip() for c in fila.cells))
    return ["\n".join(partes)]


def _extraer(b: bytes) -> list[str]:
    if b[:4] == b"%PDF":
        return _paginas_pdf(b)
    if b[:2] == b"PK":
        return _paginas_docx(b)
    raise DocError("Formato no soportado (solo PDF y Word).")


def _descargar(id_archivo: int) -> bytes:
    from modules.coti_menor.instancia import cliente_visor
    try:
        r = cliente_visor.get_bytes(RUTA_DESCARGA.format(id=id_archivo))
    except Exception as e:
        logger.warning("Descarga fallida id=%s: %s", id_archivo, e)
        raise DocError("No se pudo descargar el documento desde SEACE (¿sesión SEACE activa?).")
    if not r:
        raise DocError("SEACE no entregó el archivo.")
    if len(r[0]) > MAX_BYTES:
        raise DocError("El archivo es demasiado grande para analizarlo.")
    return r[0]


def _leer(id_archivo: int):
    con = abrir_db()
    try:
        r = con.execute("SELECT id_archivo, paginas, texto, estado FROM ia_documentos WHERE id_archivo=?",
                        (id_archivo,)).fetchone()
        return dict(r) if r else None
    finally:
        con.close()


def _procesar(id_archivo: int, id_contrato: int) -> dict:
    pags = _extraer(_descargar(id_archivo))
    texto = "\n\n".join(f"[Pág. {i}]\n{p}" for i, p in enumerate(pags, 1) if p)
    estado = "ok" if len(texto.strip()) >= 80 else "sin_texto"
    con = abrir_db()
    try:
        con.execute(
            """INSERT INTO ia_documentos (id_archivo, id_contrato, paginas, texto, estado)
               VALUES (?,?,?,?,?)
               ON CONFLICT (id_archivo) DO UPDATE SET paginas=EXCLUDED.paginas, texto=EXCLUDED.texto,
                    estado=EXCLUDED.estado""",
            (id_archivo, id_contrato, len(pags), texto if estado == "ok" else "", estado))
    finally:
        con.close()
    return {"id_archivo": id_archivo, "paginas": len(pags), "texto": texto, "estado": estado}


async def preparar(id_archivo: int, id_contrato: int) -> dict:
    """Devuelve el documento ya leído; si no está en caché, lo descarga y extrae en un hilo aparte."""
    fila = await asyncio.to_thread(_leer, id_archivo)
    if fila:
        return fila
    lock = _LOCKS.setdefault(id_archivo, asyncio.Lock())
    async with lock:
        fila = await asyncio.to_thread(_leer, id_archivo)
        if fila:
            return fila
        async with _SEM:
            return await asyncio.to_thread(_procesar, id_archivo, id_contrato)