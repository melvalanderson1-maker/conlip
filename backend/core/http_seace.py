import logging
import os

from curl_cffi import requests as _rq

logger = logging.getLogger("seace_proxy")

PROXY_SEACE = os.getenv("SEACE_PROXY", "").strip()

if PROXY_SEACE:
    logger.info("SEACE: las peticiones salen por el proxy %s", PROXY_SEACE.split("@")[-1])
else:
    logger.info("SEACE: sin proxy, las peticiones salen directo desde este servidor")


class _Http:
    """Todas las llamadas a SEACE salen por SEACE_PROXY si está definido."""

    @staticmethod
    def _kw(kw: dict) -> dict:
        if PROXY_SEACE:
            kw.setdefault("proxies", {"http": PROXY_SEACE, "https": PROXY_SEACE})
        return kw

    def get(self, *a, **kw): return _rq.get(*a, **self._kw(kw))
    def post(self, *a, **kw): return _rq.post(*a, **self._kw(kw))
    def put(self, *a, **kw): return _rq.put(*a, **self._kw(kw))
    def delete(self, *a, **kw): return _rq.delete(*a, **self._kw(kw))
    def request(self, *a, **kw): return _rq.request(*a, **self._kw(kw))


http = _Http()