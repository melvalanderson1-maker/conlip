import json
import re
import time
from collections import Counter

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core import rnp_credenciales as cred
from core.db import abrir_db
from core.seguridad import requiere_permiso

router = APIRouter(prefix="/api/menor/filtros", tags=["filtros-menor"])
VER = requiere_permiso("menor:ver")
OBJETOS = {"", "Bien", "Servicio", "Obra", "Consult"}
MAX_POR_EMPRESA = 40
# Misma normalización en Python y en SQL: minúsculas y sin tildes
COL = "translate(lower(COALESCE(descripcion,'')),'áéíóúü','aeiouu')"
_TR = str.maketrans("áéíóúü", "aeiouu")


def norm(s: str) -> str:
    return (s or "").lower().translate(_TR)


def _limpiar(lista: list[str]) -> list[str]:
    out: list[str] = []
    vistos: set[str] = set()
    for t in lista or []:
        t = re.sub(r"[%_\\]", " ", str(t)).strip()[:60]
        if len(t) >= 2 and t.lower() not in vistos:
            vistos.add(t.lower())
            out.append(t)
    return out[:30]


def condicion(filtros: list[dict]) -> tuple[str, list]:
    """SQL (para WHERE sobre 'contratos') que une las líneas con OR. Cada línea: (alguna palabra) AND NOT excluidas AND tipo."""
    bloques, args = [], []
    for f in filtros:
        p = []
        inc = [norm(t) for t in (f.get("incluir") or []) if t.strip()]
        if inc:
            p.append("(" + " OR ".join([f"{COL} LIKE ?"] * len(inc)) + ")")
            args += [f"%{t}%" for t in inc]
        for t in (f.get("excluir") or []):
            if t.strip():
                p.append(f"{COL} NOT LIKE ?")
                args.append(f"%{norm(t)}%")
        if f.get("objeto"):
            p.append("objeto ILIKE ?")
            args.append(f"{f['objeto']}%")
        if p:
            bloques.append("(" + " AND ".join(p) + ")")
    if not bloques:
        return "1=0", []
    return "(" + " OR ".join(bloques) + ")", args


def cargar_filtros(con, yo: dict, id_filtro: int | None = None) -> list[dict]:
    """Líneas de mi empresa que puedo ver (compartidas o mías). Con id_filtro, solo esa."""
    eid = yo.get("empresa_id")
    if not eid:
        return []
    sql = ("SELECT f.id, f.nombre, f.incluir, f.excluir, f.objeto, f.compartido, f.usuario_id, "
           "COALESCE(NULLIF(u.nombre,''), u.usuario, '') AS autor "
           "FROM filtros_menor f LEFT JOIN usuarios u ON u.id = f.usuario_id "
           "WHERE f.empresa_id=? AND (f.compartido=1 OR f.usuario_id=?)")
    args: list = [eid, yo["id"]]
    if id_filtro:
        sql += " AND f.id=?"
        args.append(id_filtro)
    out = []
    for r in con.execute(sql + " ORDER BY f.nombre", args).fetchall():
        out.append({"id": r["id"], "nombre": r["nombre"], "incluir": list(r["incluir"] or []),
                    "excluir": list(r["excluir"] or []), "objeto": r["objeto"],
                    "compartido": r["compartido"], "autor": r["autor"],
                    "es_mio": r["usuario_id"] == yo["id"] or yo.get("rol") == "admin"})
    return out


def etiquetar(yo: dict, rows: list[dict]) -> dict:
    """{id_contrato: [{id, nombre}]}: a qué líneas de negocio pertenece cada contrato de la página."""
    if not yo.get("empresa_id") or not rows:
        return {}
    con = abrir_db()
    try:
        filtros = cargar_filtros(con, yo)
    finally:
        con.close()
    pre = [(f, [norm(t) for t in f["incluir"] if t.strip()], [norm(t) for t in f["excluir"] if t.strip()])
           for f in filtros]
    out: dict = {}
    for r in rows:
        d = norm(r.get("descripcion") or "")
        obj = (r.get("objeto") or "").lower()
        hit = []
        for f, inc, exc in pre:
            if inc and not any(t in d for t in inc):
                continue
            if not inc and not f["objeto"]:
                continue
            if any(t in d for t in exc):
                continue
            if f["objeto"] and not obj.startswith(f["objeto"].lower()):
                continue
            hit.append({"id": f["id"], "nombre": f["nombre"]})
        if hit:
            out[r["id_contrato"]] = hit
    return out


_CACHE: dict = {}


def _invalidar(eid: int) -> None:
    for k in [k for k in _CACHE if k[1] == eid]:
        _CACHE.pop(k, None)


class FiltroIn(BaseModel):
    nombre: str = Field(min_length=2, max_length=60)
    incluir: list[str] = Field(default_factory=list, max_length=50)
    excluir: list[str] = Field(default_factory=list, max_length=50)
    objeto: str = Field(default="", max_length=20)
    compartido: bool = True


class PreviaIn(BaseModel):
    incluir: list[str] = Field(default_factory=list, max_length=50)
    excluir: list[str] = Field(default_factory=list, max_length=50)
    objeto: str = Field(default="", max_length=20)


@router.get("")
def listar_filtros(yo: dict = Depends(VER)):
    eid = yo.get("empresa_id")
    if not eid:
        return []
    clave = ("lista", eid, yo["id"])
    hit = _CACHE.get(clave)
    if hit and time.time() - hit[0] < 45:
        return hit[1]
    con = abrir_db()
    try:
        filtros = cargar_filtros(con, yo)
        for f in filtros:
            sql, args = condicion([f])
            f["conteo"] = con.execute(
                f"SELECT COUNT(*) FROM contratos WHERE id_estado=2 AND {sql}", args).fetchone()[0]
    finally:
        con.close()
    _CACHE[clave] = (time.time(), filtros)
    return filtros


@router.post("/previa")
def previa(d: PreviaIn, yo: dict = Depends(VER)):
    """Vista previa en vivo: cuántos contratos coinciden y 4 ejemplos."""
    inc, exc = _limpiar(d.incluir), _limpiar(d.excluir)
    if d.objeto not in OBJETOS or not (inc or d.objeto):
        return {"vigentes": 0, "total": 0, "ejemplos": []}
    sql, args = condicion([{"incluir": inc, "excluir": exc, "objeto": d.objeto}])
    con = abrir_db()
    try:
        vig = con.execute(f"SELECT COUNT(*) FROM contratos WHERE id_estado=2 AND {sql}", args).fetchone()[0]
        tot = con.execute(f"SELECT COUNT(*) FROM contratos WHERE {sql}", args).fetchone()[0]
        ej = con.execute(
            f"SELECT descripcion FROM contratos WHERE id_estado=2 AND {sql} "
            f"ORDER BY fec_publica DESC NULLS LAST LIMIT 4", args).fetchall()
    finally:
        con.close()
    return {"vigentes": vig, "total": tot, "ejemplos": [(r["descripcion"] or "")[:110] for r in ej]}


STOP = set("""para con por una uno unos unas los las del que sus como mas pero sin sobre entre desde hasta
adquisicion adquisiciones servicio servicios contratacion suministro compra compras provision institucion
instituciones entidad area oficina sede sedes gobierno regional municipalidad distrital provincial nacional
unidad unidades gestion local educativa educativo ambientes jurisdiccion cumplimiento atencion requerimiento
personal trabajadores etapa proceso periodo anual mensual ejercicio fiscal convenio colectivo""".split())


def _terminos(docs: list[str]) -> list[str]:
    cnt: Counter = Counter()
    for d in docs:
        toks = [t if t not in STOP else None for t in re.findall(r"[a-zñ]{3,}", norm(d))]
        vistos = set()
        for i, t in enumerate(toks):
            if not t:
                continue
            if len(t) >= 5:
                vistos.add(t)
            if i + 1 < len(toks) and toks[i + 1]:
                vistos.add(f"{t} {toks[i + 1]}")
        cnt.update(vistos)
    minimo = 2 if len(docs) >= 6 else 1
    cand = [(k, v) for k, v in cnt.items() if v >= minimo]
    cand.sort(key=lambda kv: (-(kv[1] * (1.6 if " " in kv[0] else 1)), -len(kv[0])))
    out: list[str] = []
    for k, _ in cand:
        if any(k in o or o in k for o in out):
            continue
        out.append(k)
        if len(out) >= 14:
            break
    return out


@router.get("/sugerir")
def sugerir(yo: dict = Depends(VER)):
    """Palabras clave a partir de lo que tu empresa ya cotizó y lo que tu RUC ha ganado."""
    eid = yo.get("empresa_id")
    if not eid:
        return {"terminos": [], "fuentes": {"cotizaciones": 0, "adjudicaciones": 0}}
    hit = _CACHE.get(("sug", eid))
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    docs_cot: list[str] = []
    docs_adj: list[str] = []
    con = abrir_db()
    try:
        for r in con.execute(
                "SELECT c.descripcion, c.detalle_json FROM cotizaciones_seace s "
                "JOIN contratos c ON c.id_contrato=s.id_contrato WHERE s.empresa_id=? "
                "ORDER BY s.actualizado_en DESC LIMIT 300", (eid,)).fetchall():
            docs_cot.append(r["descripcion"] or "")
            try:
                for it in (json.loads(r["detalle_json"] or "{}").get("uitContratoItemProjectionList") or []):
                    docs_cot.append(it.get("nomCubso") or "")
            except Exception:
                pass
        try:
            ruc = (cred.obtener(eid) or {}).get("ruc") or ""
            if ruc:
                for r in con.execute(
                        "SELECT descripcion FROM mayor_items WHERE proveedor_ruc=? AND descripcion IS NOT NULL "
                        "ORDER BY fecha_adjudicacion DESC NULLS LAST LIMIT 600", (ruc,)).fetchall():
                    docs_adj.append(r["descripcion"])
        except Exception:
            pass
    finally:
        con.close()
    res = {"terminos": _terminos(docs_cot + docs_adj),
           "fuentes": {"cotizaciones": len(docs_cot), "adjudicaciones": len(docs_adj)}}
    _CACHE[("sug", eid)] = (time.time(), res)
    return res


def _validar(d: FiltroIn):
    inc, exc = _limpiar(d.incluir), _limpiar(d.excluir)
    if d.objeto not in OBJETOS:
        raise HTTPException(400, "Tipo inválido")
    if not inc and not d.objeto:
        raise HTTPException(400, "Agrega al menos una palabra clave o un tipo.")
    return inc, exc


@router.post("")
def crear_filtro(d: FiltroIn, yo: dict = Depends(VER)):
    eid = yo.get("empresa_id")
    if not eid:
        raise HTTPException(403, "Tu usuario no pertenece a una empresa.")
    inc, exc = _validar(d)
    con = abrir_db()
    try:
        n = con.execute("SELECT COUNT(*) FROM filtros_menor WHERE empresa_id=?", (eid,)).fetchone()[0]
        if n >= MAX_POR_EMPRESA:
            raise HTTPException(409, f"Máximo {MAX_POR_EMPRESA} líneas por empresa.")
        nuevo = con.execute(
            "INSERT INTO filtros_menor (empresa_id, usuario_id, nombre, incluir, excluir, objeto, compartido) "
            "VALUES (?,?,?,?,?,?,?) RETURNING id",
            (eid, yo["id"], d.nombre.strip(), inc, exc, d.objeto, 1 if d.compartido else 0)).fetchone()
    finally:
        con.close()
    _invalidar(eid)
    return {"id": nuevo[0]}


@router.put("/{id_filtro}")
def editar_filtro(id_filtro: int, d: FiltroIn, yo: dict = Depends(VER)):
    eid = yo.get("empresa_id")
    inc, exc = _validar(d)
    con = abrir_db()
    try:
        r = con.execute("SELECT usuario_id FROM filtros_menor WHERE id=? AND empresa_id=?",
                        (id_filtro, eid)).fetchone()
        if not r:
            raise HTTPException(404, "Línea no encontrada")
        if r["usuario_id"] != yo["id"] and yo.get("rol") != "admin":
            raise HTTPException(403, "Solo quien la creó puede editarla")
        con.execute("UPDATE filtros_menor SET nombre=?, incluir=?, excluir=?, objeto=?, compartido=? WHERE id=?",
                    (d.nombre.strip(), inc, exc, d.objeto, 1 if d.compartido else 0, id_filtro))
    finally:
        con.close()
    _invalidar(eid)
    return {"id": id_filtro}


@router.delete("/{id_filtro}")
def borrar_filtro(id_filtro: int, yo: dict = Depends(VER)):
    eid = yo.get("empresa_id")
    con = abrir_db()
    try:
        r = con.execute("SELECT usuario_id FROM filtros_menor WHERE id=? AND empresa_id=?",
                        (id_filtro, eid)).fetchone()
        if not r:
            raise HTTPException(404, "Línea no encontrada")
        if r["usuario_id"] != yo["id"] and yo.get("rol") != "admin":
            raise HTTPException(403, "Solo quien la creó puede borrarla")
        con.execute("DELETE FROM filtros_menor WHERE id=?", (id_filtro,))
    finally:
        con.close()
    _invalidar(eid)
    return {"ok": True}