import asyncio
import json
import logging
from typing import AsyncIterator

import httpx

from core import ia as crm_ia   # misma configuración que el panel CRM → Automatizaciones

logger = logging.getLogger("ia_cliente")
LIMITES_CHARS = {"gemini": 150_000, "anthropic": 150_000, "openrouter": 60_000, "groq": 24_000}
_HTTP = httpx.Timeout(90.0, connect=15.0)


class ErrorIA(Exception):
    pass


async def configuracion() -> dict:
    return await asyncio.to_thread(crm_ia.config)


async def disponible() -> bool:
    return bool((await configuracion()).get("clave"))


def limite_chars(proveedor: str) -> int:
    return LIMITES_CHARS.get(proveedor, 24_000)


def _texto_sistema(system: list[dict]) -> str:
    return "\n\n".join(b["text"] for b in system)


def _error_http(codigo: int, cuerpo: str) -> ErrorIA:
    logger.warning("Proveedor de IA respondió %s: %s", codigo, cuerpo[:300])
    c = cuerpo.lower()
    if codigo == 413 or "too large" in c or "too many tokens" in c or "reduce the length" in c:
        return ErrorIA("Este documento es demasiado grande para el plan de tu proveedor de IA. "
                       "Cambia a Gemini en CRM → Automatizaciones.")
    if codigo == 429:
        return ErrorIA("Se alcanzó el límite del plan del proveedor de IA. Espera un minuto e inténtalo de nuevo.")
    if codigo in (401, 403):
        return ErrorIA("La clave de IA no es válida o no tiene permiso. Revísala en CRM → Automatizaciones.")
    if codigo == 404:
        return ErrorIA("El modelo de IA no existe. Elige otro en CRM → Automatizaciones.")
    if codigo >= 500:
        return ErrorIA("El proveedor de IA tuvo un problema. Inténtalo de nuevo.")
    return ErrorIA("El proveedor de IA rechazó la solicitud.")


async def _eventos(r: httpx.Response):
    async for linea in r.aiter_lines():
        if linea.startswith("data:"):
            d = linea[5:].strip()
            if d and d != "[DONE]":
                try:
                    yield json.loads(d)
                except ValueError:
                    continue


async def _abrir(cli: httpx.AsyncClient, url: str, cuerpo: dict, cab: dict):
    req = cli.build_request("POST", url, json=cuerpo, headers=cab)
    r = await cli.send(req, stream=True)
    if r.status_code != 200:
        txt = (await r.aread()).decode("utf-8", "ignore")
        await r.aclose()
        raise _error_http(r.status_code, txt)
    return r


async def _gemini(c, system, msgs, max_tokens):
    cuerpo = {"systemInstruction": {"parts": [{"text": _texto_sistema(system)}]},
              "contents": [{"role": "user" if m["role"] == "user" else "model",
                            "parts": [{"text": m["content"]}]} for m in msgs],
              "generationConfig": {"maxOutputTokens": max_tokens, "temperature": 0.3}}
    if c["modelo"].startswith("gemini-2.5-flash"):
        cuerpo["generationConfig"]["thinkingConfig"] = {"thinkingBudget": 0}
    url = (f"https://generativelanguage.googleapis.com/v1beta/models/{c['modelo']}"
           f":streamGenerateContent?alt=sse")
    uso = [0, 0]
    async with httpx.AsyncClient(timeout=_HTTP) as cli:
        r = await _abrir(cli, url, cuerpo, {"x-goog-api-key": c["clave"].strip()})
        try:
            async for ev in _eventos(r):
                for cand in ev.get("candidates") or []:
                    for p in (cand.get("content") or {}).get("parts") or []:
                        if p.get("text"):
                            yield "t", p["text"]
                u = ev.get("usageMetadata") or {}
                uso = [u.get("promptTokenCount", uso[0]), u.get("candidatesTokenCount", uso[1])]
        finally:
            await r.aclose()
    yield "uso", tuple(uso)


async def _compatible(url, c, system, msgs, max_tokens):
    cuerpo = {"model": c["modelo"], "max_tokens": max_tokens, "temperature": 0.3, "stream": True,
              "stream_options": {"include_usage": True},
              "messages": [{"role": "system", "content": _texto_sistema(system)}] + msgs}
    uso = [0, 0]
    async with httpx.AsyncClient(timeout=_HTTP) as cli:
        r = await _abrir(cli, url, cuerpo, {"Authorization": f"Bearer {c['clave'].strip()}"})
        try:
            async for ev in _eventos(r):
                for ch in ev.get("choices") or []:
                    t = (ch.get("delta") or {}).get("content")
                    if t:
                        yield "t", t
                u = ev.get("usage") or {}
                if u:
                    uso = [u.get("prompt_tokens", 0), u.get("completion_tokens", 0)]
        finally:
            await r.aclose()
    yield "uso", tuple(uso)


async def _anthropic(c, system, msgs, max_tokens):
    cuerpo = {"model": c["modelo"], "max_tokens": max_tokens, "stream": True,
              "system": system, "messages": msgs}      # system con cache_control: preguntas repetidas más baratas
    cab = {"x-api-key": c["clave"].strip(), "anthropic-version": "2023-06-01"}
    uso = [0, 0]
    async with httpx.AsyncClient(timeout=_HTTP) as cli:
        r = await _abrir(cli, "https://api.anthropic.com/v1/messages", cuerpo, cab)
        try:
            async for ev in _eventos(r):
                tipo = ev.get("type")
                if tipo == "content_block_delta" and (ev.get("delta") or {}).get("text"):
                    yield "t", ev["delta"]["text"]
                elif tipo == "message_start":
                    uso[0] = ((ev.get("message") or {}).get("usage") or {}).get("input_tokens", 0)
                elif tipo == "message_delta":
                    uso[1] = (ev.get("usage") or {}).get("output_tokens", uso[1])
        finally:
            await r.aclose()
    yield "uso", tuple(uso)


async def generar(system: list[dict], mensajes: list[dict], cfg: dict, max_tokens: int = 1800) -> AsyncIterator[tuple]:
    """Emite ("t", texto) mientras escribe y al final ("uso", (tokens_in, tokens_out)).
    Usa el proveedor, el modelo y la clave guardados en CRM → Automatizaciones."""
    if not cfg.get("clave"):
        raise ErrorIA("La IA no está configurada. El superadmin debe guardar la clave en CRM → Automatizaciones.")
    p = cfg["proveedor"]
    try:
        if p == "gemini":
            g = _gemini(cfg, system, mensajes, max_tokens)
        elif p == "anthropic":
            g = _anthropic(cfg, system, mensajes, max_tokens)
        elif p == "groq":
            g = _compatible("https://api.groq.com/openai/v1/chat/completions", cfg, system, mensajes, max_tokens)
        else:
            g = _compatible("https://openrouter.ai/api/v1/chat/completions", cfg, system, mensajes, max_tokens)
        async for item in g:
            yield item
    except httpx.TimeoutException:
        raise ErrorIA("El proveedor de IA tardó demasiado en responder. Inténtalo de nuevo.")
    except httpx.HTTPError as e:
        logger.warning("Error de red con el proveedor de IA: %s", e)
        raise ErrorIA("No se pudo conectar con el proveedor de IA.")