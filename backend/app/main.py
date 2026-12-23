"""FastAPI-Anwendung."""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api import chat, notebooks, sources

logger = logging.getLogger(__name__)

app = FastAPI(title="NotebookLM-Klon", version="0.1.0")

app.include_router(notebooks.router)
app.include_router(sources.router)
app.include_router(chat.router)


@app.exception_handler(Exception)
async def unhandled_exception(request: Request, exc: Exception) -> JSONResponse:
    """Letzte Instanz: nach aussen nichts ueber den Fehler verraten.

    Ohne diesen Handler liefert FastAPI im Debug-Betrieb einen Traceback aus -
    inklusive Dateipfaden und Bibliotheksversionen.
    """
    logger.exception("Unbehandelter Fehler bei %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"code": "internal_error", "message": "Unerwarteter Fehler."},
    )


@app.get("/api/health", tags=["meta"])
def health() -> dict[str, str]:
    return {"status": "ok"}
