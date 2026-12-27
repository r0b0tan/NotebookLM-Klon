"""Auslieferung des gebauten Angular-Bundles durch FastAPI.

Warum ueberhaupt hier und nicht im Webserver davor: Ein Container, ein
Artefakt, eine URL, keine CORS-Konfiguration -- siehe E-09. Caddy terminiert
TLS und reicht weiter, mehr nicht.

**Die Falle an dieser Konstruktion** ist die Reihenfolge. Eine Catch-all-Route
`/{pfad:path}`, die vor den API-Routern haengt, beantwortet auch
`/api/notebooks` mit `index.html` -- mit Status 200. Das Frontend bekaeme dann
HTML, wo es JSON erwartet, und meldete "unerwarteter Fehler" statt des echten
Problems. Deshalb wird hier zuletzt eingehaengt, und deshalb lehnt der
Fallback alles unter `/api/` ausdruecklich ab, statt sich auf die Reihenfolge
zu verlassen. Beides sichert `tests/test_frontend.py` ab.

**Warum nicht `StaticFiles(html=True)` allein:** Es liefert bei einem
unbekannten Pfad keine `index.html` mit 200, sondern eine `404.html` mit
Status 404 -- oder nichts (`starlette/staticfiles.py`, Zweig `if self.html`
nach der Verzeichnispruefung). Fuer einen Tieflink wie `/notizbuecher/<id>`,
den der Angular-Router aufloesen soll, ist das genau falsch: Nach jedem Neuladen
staende dort 404. Die Dateiauslieferung uebernimmt `StaticFiles` trotzdem --
samt ihrer Sperre gegen Pfadausbrueche (`commonpath`-Pruefung in
`lookup_path`). Nachgebaut wird davon nichts.

**Warum die Konfiguration an `os.environ` haengt und nicht an `Settings`:**
Eingehaengt wird beim Import von `app.main`. Liefe das ueber `Settings`,
braeuchte schon der Import die vollstaendige Supabase-Konfiguration -- und die
Unit-Tests, die bewusst ohne sie laufen, koennten `app.main` nicht mehr
importieren. Genau diese Zusage sichert `tests/test_testumgebung.py` ab.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)

#: Umgebungsvariable mit dem Verzeichnis des gebauten Bundles.
UMGEBUNGSVARIABLE = "FRONTEND_DIST"


def verzeichnis_aus_umgebung() -> Path | None:
    """Das konfigurierte Bundle-Verzeichnis, oder `None`.

    Bewusst **ohne** Vorgabewert auf `frontend/dist/...`: Ein Vorgabewert
    machte das Verhalten davon abhaengig, ob jemand zufaellig einmal
    `ng build` aufgerufen hat. Dann lieferte das Backend auf einem
    Entwicklungsrechner ein moeglicherweise veraltetes Bundle aus, auf einem
    frischen Klon dagegen nichts -- bei identischem Code und identischer
    Konfiguration. Wer die Oberflaeche aus dem Backend heraus will, sagt es.
    Im Entwicklungsbetrieb macht das `ng serve`, im Container die Variable.
    """
    roh = os.environ.get(UMGEBUNGSVARIABLE, "").strip()
    return Path(roh) if roh else None


def _ist_index(pfad: str) -> bool:
    """Zeigt der angefragte Pfad auf eine index.html?"""
    return pfad.rsplit("/", 1)[-1] == "index.html"


def _ohne_cache(antwort: Response) -> Response:
    """Verbietet das Zwischenspeichern der Antwort.

    Die Bundles tragen einen Hash im Namen und duerfen beliebig lange im Cache
    liegen. Die index.html darf das nicht: Sie nennt diese Namen. Eine
    gecachte index.html verweist nach dem naechsten Deploy auf Dateien, die es
    nicht mehr gibt -- die Anwendung bliebe weiss, und zwar nur bei den
    Besuchern, die vorher schon da waren.
    """
    antwort.headers["cache-control"] = "no-cache"
    return antwort


def oberflaeche_einhaengen(app: FastAPI, verzeichnis: Path | None) -> bool:
    """Haengt die Auslieferung des Bundles ein. Gibt zurueck, ob das geschah.

    Ist `verzeichnis` `None`, passiert nichts und die Anwendung bleibt eine
    reine API -- das ist der Entwicklungsbetrieb mit `ng serve`.

    Zeigt die Variable dagegen ins Leere, ist das ein Konfigurationsfehler und
    kein Grund weiterzumachen: Ein Container, der startet und eine leere
    Oberflaeche ausliefert, ist teurer als einer, der gar nicht erst
    hochkommt. Der zweite faellt beim Deploy auf, der erste erst dem Nutzer.
    """
    if verzeichnis is None:
        logger.info("%s ist nicht gesetzt - es wird nur die API ausgeliefert.", UMGEBUNGSVARIABLE)
        return False

    index = verzeichnis / "index.html"
    if not index.is_file():
        raise RuntimeError(
            f"{UMGEBUNGSVARIABLE}={verzeichnis} enthaelt keine index.html. "
            "Entweder das Bundle fehlt (im Container: Build-Stufe pruefen), "
            f"oder die Variable zeigt auf das falsche Verzeichnis. Ohne {UMGEBUNGSVARIABLE} "
            "liefert das Backend nur die API aus - das ist der Entwicklungsbetrieb."
        )

    dateien = StaticFiles(directory=verzeichnis)

    @app.get("/{pfad:path}", include_in_schema=False)
    async def oberflaeche(request: Request, pfad: str) -> Response:
        """Vorhandene Datei, sonst `index.html` -- aber niemals fuer `/api/`."""
        # Nicht auf die Reihenfolge der Routen verlassen: Ein unbekannter
        # Pfad unter /api/ ist ein API-Fehler und wird als solcher
        # beantwortet, nicht mit der Oberflaeche.
        if pfad == "api" or pfad.startswith("api/"):
            return JSONResponse(
                status_code=404,
                content={"code": "not_found", "message": "Unbekannter Endpunkt."},
            )

        try:
            gefunden = await dateien.get_response(pfad, request.scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404:
                raise
        else:
            # Auch der direkte Aufruf von /index.html liefert die Index-Datei.
            # Er muss dieselbe Cache-Regel bekommen wie der Fallback darunter,
            # sonst haengt die Regel am Weg statt am Inhalt.
            return _ohne_cache(gefunden) if _ist_index(pfad) else gefunden

        return _ohne_cache(await dateien.get_response("index.html", request.scope))

    logger.info("Oberflaeche wird aus %s ausgeliefert.", verzeichnis)
    return True
