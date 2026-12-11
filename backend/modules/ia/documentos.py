import asyncio
import io
import logging
import os
import re
import subprocess
import tempfile
import time

from core.db import abrir_db

logger = logging.getLogger("ia_docs")
# SUPUESTO: ruta de descarga con sesión (deducida de RUTA_ARCHIVOS en seace_cliente.py)
RUTA_DESCARGA = "archivo/archivos-publico/descargar-archivo-contrato/{id}"
MAX_BYTES = 30 * 1024 * 1024
MAX_PAG_OCR = 40
_TR = str.maketrans("áéíóúü", "aeiouu")


class DocError(Exception):
    pass


def norm(s: str) -> str:
    return (s or "").lower().translate(_TR)


# ======================= LADO WORKER (corre en el contenedor worker-ia) =======================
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


def _word_a_pdf(b: bytes) -> bytes:
    """Word (.doc o .docx) -> PDF con LibreOffice.
    Ese PDF es la fuente única: de él salen el texto por página (chat) y la vista (visor)."""
    ext = "doc" if b[:4] == b"\xd0\xcf\x11\xe0" else "docx"
    with tempfile.TemporaryDirectory() as d:
        src = os.path.join(d, f"in.{ext}")
        with open(src, "wb") as f:
            f.write(b)
        try:
            subprocess.run(
                ["soffice", "--headless", "--norestore", f"-env:UserInstallation=file://{d}/perfil",
                 "--convert-to", "pdf", "--outdir", d, src],
                check=True, timeout=180, capture_output=True)
        except FileNotFoundError:
            raise DocError("El conversor de Word no está instalado en el servidor.")
        except subprocess.SubprocessError:
            raise DocError("No se pudo convertir el Word a PDF.")
        out = os.path.join(d, "in.pdf")
        if not os.path.isfile(out):
            raise DocError("No se pudo convertir el Word a PDF.")
        with open(out, "rb") as f:
            return f.read()

def _sql(sql: str, params=()):
    con = abrir_db()
    try:
        return con.execute(sql, params)
    finally:
        con.close()


def _prog(id_archivo: int, fase=None, pag=None, total=None) -> None:
    sets, args = ["actualizado_en=now()"], []
    for col, val in (("fase", fase), ("pag", pag), ("total", total)):
        if val is not None:
            sets.append(f"{col}=?")
            args.append(val)
    _sql(f"UPDATE ia_cola SET {', '.join(sets)} WHERE id_archivo=?", (*args, id_archivo))


def _ocr_paginas(b: bytes, idxs: list[int], pags: list[str], id_archivo: int) -> None:
    try:
        import pypdfium2 as pdfium
        import pytesseract
    except ImportError:
        raise DocError("El lector de documentos escaneados no está instalado en el servidor.")
    _prog(id_archivo, fase="ocr", pag=0, total=len(idxs))
    pdf = pdfium.PdfDocument(b)
    for k, i in enumerate(idxs, 1):
        try:
            img = pdf[i].render(scale=2.5).to_pil().convert("L")
            pags[i] = pytesseract.image_to_string(img, lang="spa", config="--oem 1", timeout=90).strip()
        except pytesseract.TesseractNotFoundError:
            raise DocError("Falta instalar Tesseract en el servidor.")
        except Exception as e:
            logger.warning("OCR página %s falló: %s", i + 1, e)
        _prog(id_archivo, pag=k)


def _procesar(id_archivo: int, id_contrato: int) -> None:
    _prog(id_archivo, fase="descargando")
    b = _descargar(id_archivo)
    vista = None
    if b[:4] == b"\xd0\xcf\x11\xe0" or b[:2] == b"PK":   # Word (.doc u .docx) -> PDF
        _prog(id_archivo, fase="convirtiendo")
        b = _word_a_pdf(b)
        vista = b                                          # el visor mostrará este mismo PDF
    _prog(id_archivo, fase="leyendo")
    pags = _extraer(b)
    vacias = [i for i, p in enumerate(pags) if len(p) < 40]
    if vacias and len(vacias) >= max(1, int(len(pags) * 0.3)):   # escaneado (o casi)
        _ocr_paginas(b, vacias[:MAX_PAG_OCR], pags, id_archivo)
    texto = "\n\n".join(f"[Pág. {i}]\n{p}" for i, p in enumerate(pags, 1) if p)
    estado = "ok" if len(texto.strip()) >= 80 else "sin_texto_ocr"
    _sql(
        """INSERT INTO ia_documentos (id_archivo, id_contrato, paginas, texto, estado, vista)
           VALUES (?,?,?,?,?,?)
           ON CONFLICT (id_archivo) DO UPDATE SET paginas=EXCLUDED.paginas, texto=EXCLUDED.texto,
                estado=EXCLUDED.estado, vista=EXCLUDED.vista""",
        (id_archivo, id_contrato, len(pags), texto if estado == "ok" else "", estado, vista))


def _tomar():
    r = _sql(
        """UPDATE ia_cola SET estado='procesando', actualizado_en=now()
           WHERE id_archivo = (SELECT id_archivo FROM ia_cola WHERE estado='pendiente'
                               ORDER BY creado_en LIMIT 1 FOR UPDATE SKIP LOCKED)
           RETURNING id_archivo, id_contrato""").fetchone()
    return dict(r) if r else None


def bucle() -> None:
    logger.info("Worker IA listo")
    while True:
        try:
            _sql("UPDATE ia_cola SET estado='pendiente' WHERE estado='procesando' "
                 "AND actualizado_en < now() - interval '5 minutes'")
            job = _tomar()
        except Exception as e:
            logger.warning("Worker IA esperando la base de datos: %s", e)
            time.sleep(5)
            continue
        if not job:
            time.sleep(1.5)
            continue
        ida = job["id_archivo"]
        try:
            _procesar(ida, job["id_contrato"])
            _sql("DELETE FROM ia_cola WHERE id_archivo=?", (ida,))
        except DocError as e:
            _sql("UPDATE ia_cola SET estado='error', error=? WHERE id_archivo=?", (str(e), ida))
        except Exception:
            logger.exception("No se pudo leer el documento %s", ida)
            _sql("UPDATE ia_cola SET estado='error', error=? WHERE id_archivo=?",
                 ("No se pudo leer el documento.", ida))


# ======================= LADO API =======================
def _estado_sync(id_archivo: int, id_contrato: int) -> dict:
    con = abrir_db()
    try:
        d = con.execute("SELECT paginas, estado FROM ia_documentos WHERE id_archivo=?", (id_archivo,)).fetchone()
        if d and d["estado"] in ("ok", "sin_texto_ocr"):
            return {"estado": d["estado"], "paginas": d["paginas"]}
        q = con.execute("SELECT estado, fase, pag, total, error, "
                        "EXTRACT(EPOCH FROM now()-creado_en) AS edad "
                        "FROM ia_cola WHERE id_archivo=?", (id_archivo,)).fetchone()
        if q and q["estado"] == "error":
            con.execute("DELETE FROM ia_cola WHERE id_archivo=?", (id_archivo,))
            raise DocError(q["error"])
        if not q:
            con.execute("INSERT INTO ia_cola (id_archivo, id_contrato) VALUES (?,?) ON CONFLICT DO NOTHING",
                        (id_archivo, id_contrato))
            return {"estado": "procesando", "fase": "en_cola", "pag": 0, "total": 0}
        if q["estado"] == "pendiente" and q["edad"] > 90:
            con.execute("DELETE FROM ia_cola WHERE id_archivo=?", (id_archivo,))
            raise DocError("El servicio de lectura de documentos no responde. Avisa al administrador.")
        return {"estado": "procesando", "fase": q["fase"], "pag": q["pag"], "total": q["total"]}
    finally:
        con.close()


async def estado(id_archivo: int, id_contrato: int) -> dict:
    """Estado de la lectura. Si no existe, la encola para el worker-ia (el front consulta cada 1,5 s)."""
    return await asyncio.to_thread(_estado_sync, id_archivo, id_contrato)


def _fila_ok(id_archivo: int):
    con = abrir_db()
    try:
        r = con.execute("SELECT id_archivo, paginas, texto, estado FROM ia_documentos WHERE id_archivo=?",
                        (id_archivo,)).fetchone()
        return dict(r) if r and r["estado"] == "ok" else None
    finally:
        con.close()


async def listo(id_archivo: int):
    return await asyncio.to_thread(_fila_ok, id_archivo)


def vista(id_archivo: int):
    con = abrir_db()
    try:
        r = con.execute("SELECT vista FROM ia_documentos WHERE id_archivo=?", (id_archivo,)).fetchone()
        return bytes(r["vista"]) if r and r["vista"] else None
    finally:
        con.close()


def recortar(texto: str, pregunta: str, lim: int) -> str:
    """RAG ligero: si el documento no cabe, se eligen las páginas que más coinciden con la pregunta."""
    if len(texto) <= lim:
        return texto
    bloques = [b for b in re.split(r"(?=\[Pág\. \d+\])", texto) if b.strip()]
    if len(bloques) < 3:
        bloques = [texto[i:i + 3000] for i in range(0, len(texto), 3000)]
    claves = set(re.findall(r"[a-zñ]{4,}", norm(pregunta)))
    punt = sorted(((sum(norm(b).count(k) for k in claves), -i) for i, b in enumerate(bloques)), reverse=True)
    elegidos, total = set(), 0
    for i in [0, 1] + [-p[1] for p in punt]:
        if i in elegidos or i >= len(bloques):
            continue
        if total + len(bloques[i]) > lim:
            continue
        elegidos.add(i)
        total += len(bloques[i])
    return ("\n\n".join(bloques[i] for i in sorted(elegidos))
            + "\n\n[AVISO: el documento es largo; se incluyeron solo las partes más relevantes para esta pregunta.]")