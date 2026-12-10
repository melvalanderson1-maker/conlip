from dotenv import load_dotenv
load_dotenv()

from modules.coti_menor import seace_cliente as sc
from modules.coti_menor.instancia import cliente

print(sc.RUTA_DETALLE)
for id_ in (117863, 117792):
    print(id_, sc.consultar_estado(cliente, {"id_contrato": id_, "codigo": "x", "anio": 2026}))