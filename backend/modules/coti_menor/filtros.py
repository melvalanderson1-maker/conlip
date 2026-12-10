import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core.db import abrir_db
from core.seguridad import requiere_permiso

router = APIRouter(prefix="/api/menor/filtros", tags=["filtros-menor"])
VER = requiere_permiso("menor:ver")
OBJETOS = {"", "Bien", "Servicio", "Obra", "Consult"}
MAX_POR_EMPRESA = 40


def _limpiar(lista: list[str]) -> list[str]:
    """Quita comodines de LIKE y duplicados; mínimo 2 letras por término."""
    out: list[str] = []
    vistos: set[str] = set()
    for t in lista or []:
        t = re.sub(r"[%_\\]", " ", str(t)).strip()[:60]
        if len(t) >= 2 and t.lower() not in vistos:
            vistos.add(t.lower())
            out.append(t)
    return out[:30]


class FiltroIn(BaseModel):
    nombre: str = Field(min_length=2, max_length=60)
    incluir: list[str] = Field(default_factory=list, max_length=50)
    excluir: list[str] = Field(default_factory=list, max_length=50)
    objeto: str = Field(default="", max_length=20)
    compartido: bool = True


@router.get("")
def listar_filtros(yo: dict = Depends(VER)):
    eid = yo.get("empresa_id")
    if not eid:
        return []
    con = abrir_db()
    try:
        filas = con.execute(
            """SELECT f.id, f.nombre, f.incluir, f.excluir, f.objeto, f.compartido, f.usuario_id,
                      COALESCE(NULLIF(u.nombre,''), u.usuario, '') AS autor
               FROM filtros_menor f LEFT JOIN usuarios u ON u.id = f.usuario_id
               WHERE f.empresa_id=? AND (f.compartido=1 OR f.usuario_id=?)
               ORDER BY f.nombre""", (eid, yo["id"])).fetchall()
        return [{"id": r["id"], "nombre": r["nombre"], "incluir": list(r["incluir"] or []),
                 "excluir": list(r["excluir"] or []), "objeto": r["objeto"],
                 "compartido": r["compartido"], "autor": r["autor"],
                 "es_mio": r["usuario_id"] == yo["id"] or yo.get("rol") == "admin"} for r in filas]
    finally:
        con.close()


@router.post("")
def crear_filtro(d: FiltroIn, yo: dict = Depends(VER)):
    eid = yo.get("empresa_id")
    if not eid:
        raise HTTPException(403, "Tu usuario no pertenece a una empresa.")
    inc, exc = _limpiar(d.incluir), _limpiar(d.excluir)
    if d.objeto not in OBJETOS:
        raise HTTPException(400, "Tipo inválido")
    if not inc and not exc and not d.objeto:
        raise HTTPException(400, "Agrega al menos una palabra clave o un tipo.")
    con = abrir_db()
    try:
        n = con.execute("SELECT COUNT(*) FROM filtros_menor WHERE empresa_id=?", (eid,)).fetchone()[0]
        if n >= MAX_POR_EMPRESA:
            raise HTTPException(409, f"Máximo {MAX_POR_EMPRESA} plantillas por empresa.")
        nuevo = con.execute(
            "INSERT INTO filtros_menor (empresa_id, usuario_id, nombre, incluir, excluir, objeto, compartido) "
            "VALUES (?,?,?,?,?,?,?) RETURNING id",
            (eid, yo["id"], d.nombre.strip(), inc, exc, d.objeto, 1 if d.compartido else 0)).fetchone()
        return {"id": nuevo[0]}
    finally:
        con.close()


@router.delete("/{id_filtro}")
def borrar_filtro(id_filtro: int, yo: dict = Depends(VER)):
    eid = yo.get("empresa_id")
    con = abrir_db()
    try:
        r = con.execute("SELECT usuario_id FROM filtros_menor WHERE id=? AND empresa_id=?",
                        (id_filtro, eid)).fetchone()
        if not r:
            raise HTTPException(404, "Plantilla no encontrada")
        if r["usuario_id"] != yo["id"] and yo.get("rol") != "admin":
            raise HTTPException(403, "Solo quien la creó puede borrarla")
        con.execute("DELETE FROM filtros_menor WHERE id=?", (id_filtro,))
        return {"ok": True}
    finally:
        con.close()