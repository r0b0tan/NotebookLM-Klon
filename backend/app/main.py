"""FastAPI-Anwendung."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.api import chat, notebooks, sources
from app.config import Settings, get_settings
from app.frontend import oberflaeche_einhaengen, verzeichnis_aus_umgebung

logger = logging.getLogger(__name__)


@asynccontextmanager
async def beim_start(_: FastAPI) -> AsyncIterator[None]:
    """Liest die Einstellungen, bevor die erste Anfrage kommt.

    Sonst liest sie erst der erste Endpunkt, der sie braucht: Die Anwendung
    startet dann auch mit einem Tippfehler, ``/api/health`` meldet 200, und jede
    Anfrage mit Inhalt scheitert.
    """
    get_settings()
    yield


app = FastAPI(title="NotebookLM-Klon", version="0.1.0", lifespan=beim_start)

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


class PublicConfig(BaseModel):
    """Die oeffentlichen Supabase-Werte fuer das Frontend.

    Beide sind per Definition oeffentlich: Die URL steht in jeder Anfrage, und
    der Anon-Key ist dafuer gemacht, im Browser zu liegen - er gewaehrt ohne
    gueltiges Nutzer-Token nichts, weil Row Level Security dahinter steht. Der
    Service-Role-Key taucht hier **nicht** auf und darf es nie.

    Warum ueberhaupt ein Endpunkt und keine Konstante im Bundle: Sonst muesste
    das Frontend je Umgebung neu gebaut werden, und die Werte lagen doppelt im
    Repository. So gibt es eine Quelle - die .env des Backends.
    """

    supabase_url: str
    supabase_anon_key: str
    #: "openai" oder "fake". Kein Geheimnis, sondern eine Eigenschaft der
    #: laufenden Instanz: Sie sagt, ob Antworten von einem echten Modell
    #: stammen oder von einem deterministischen Double.
    #:
    #: Hier, weil ein Browserlauf gegen eine *schon laufende* Anwendung
    #: (PLAYWRIGHT_BASE_URL) sonst nicht feststellen kann, ob er gerade das
    #: kostenpflichtige Modell befragt. Genau das ist am 27.12. passiert, und
    #: ein blosses Ja-Flag im Testaufruf haette es nicht verhindert -- es waere
    #: aus einer Shell in die naechste gewandert, wie schon bei F-13. Die
    #: Instanz wird deshalb selbst gefragt.
    llm_provider: str
    #: Obergrenzen des Uploads, damit die Oberflaeche eine zu grosse oder zu
    #: lange Datei nennen kann, statt sie erst hochzuladen und dann abzuweisen.
    #:
    #: Sie werden hier *genannt* und nicht im Frontend gewusst: Die Pruefung
    #: bleibt im Backend, wo sie hingehoert. Stuenden die Zahlen zusaetzlich im
    #: Bundle, waeren es zwei Wahrheiten, von denen eine veraltet, ohne dass es
    #: auffaellt -- derselbe Fall wie der QA-Katalog in F-38.
    max_upload_bytes: int
    max_pages_per_pdf: int


@app.get("/api/config", response_model=PublicConfig, tags=["meta"])
def public_config(settings: Annotated[Settings, Depends(get_settings)]) -> PublicConfig:
    return PublicConfig(
        supabase_url=settings.supabase_url,
        supabase_anon_key=settings.supabase_anon_key,
        llm_provider=settings.llm_provider,
        max_upload_bytes=settings.max_upload_bytes,
        max_pages_per_pdf=settings.max_pages_per_pdf,
    )


# Zuletzt, nach allen Routern: Die Oberflaeche beantwortet den Rest und darf
# den API-Routen nicht vorgreifen. Siehe app/frontend.py - dort steht auch,
# warum die Reihenfolge allein als Absicherung nicht genuegt.
oberflaeche_einhaengen(app, verzeichnis_aus_umgebung())
