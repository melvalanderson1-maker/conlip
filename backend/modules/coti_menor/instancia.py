from modules.coti_menor.seace_cliente import SeaceClient

cliente = SeaceClient()                                    # hilo "nuevos"
cliente_visor = SeaceClient(pausa_min=0.3, pausa_max=0.8)  # personas (detalle y archivos)
cliente_sync = SeaceClient(pausa_min=2.0, pausa_max=4.0)   # foto completa y verificación