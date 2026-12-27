"""Tests fuer die Auslieferung des Angular-Bundles durch FastAPI.

Geprueft wird die **echte** Anwendung aus `app.main`, nicht eine im Test
zusammengesetzte. Das ist der Kern dieser Datei: Die Gefahr liegt nicht in der
Hilfsfunktion, sondern in der Reihenfolge, in der `app.main` sie einhaengt. Ein
Test, der sich seine eigene FastAPI-Instanz baut und die Oberflaeche selbst
anhaengt, bliebe gruen, waehrend die ausgelieferte Anwendung jede API-Anfrage
mit HTML beantwortet. Deshalb wird das Modul mit gesetzter Umgebungsvariable
neu geladen.

Das Bundle wird dabei nachgestellt, nicht gebaut: Diese Tests duerfen keinen
`ng build` voraussetzen, sonst laufen sie im Backend-Job der CI nicht.
"""

from __future__ import annotations

import importlib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.frontend import UMGEBUNGSVARIABLE

#: Erkennungszeichen der nachgestellten index.html. Kommt in keiner anderen
#: Antwort vor und trennt damit "Oberflaeche ausgeliefert" von "irgendetwas mit
#: Status 200".
MARKE = "<!-- angular-bundle -->"

BUNDLE_DATEI = "main-ABC123.js"
BUNDLE_INHALT = "console.log('bundle');"


def _bundle_anlegen(wurzel: Path) -> Path:
    verzeichnis = wurzel / "browser"
    verzeichnis.mkdir(parents=True)
    (verzeichnis / "index.html").write_text(f"<!doctype html>\n{MARKE}\n", encoding="utf-8")
    (verzeichnis / BUNDLE_DATEI).write_text(BUNDLE_INHALT, encoding="utf-8")
    return verzeichnis


@pytest.fixture
def anwendung(monkeypatch):
    """Laedt `app.main` mit einem gesetzten Bundle-Verzeichnis neu."""
    geladen: list[object] = []

    def _bauen(verzeichnis: Path) -> TestClient:
        monkeypatch.setenv(UMGEBUNGSVARIABLE, str(verzeichnis))
        import app.main

        modul = importlib.reload(app.main)
        geladen.append(modul)
        return TestClient(modul.app)

    yield _bauen

    # Den Zustand nicht in andere Testdateien tragen: ohne Variable neu laden,
    # also in den Zustand "nur API" zurueck.
    monkeypatch.delenv(UMGEBUNGSVARIABLE, raising=False)
    import app.main

    importlib.reload(app.main)


@pytest.fixture
def klient(tmp_path, anwendung) -> TestClient:
    return anwendung(_bundle_anlegen(tmp_path))


# --- Die Oberflaeche wird ausgeliefert -------------------------------------


def test_wurzel_liefert_die_anwendung(klient):
    antwort = klient.get("/")
    assert antwort.status_code == 200
    assert MARKE in antwort.text


def test_tieflink_liefert_die_anwendung(klient):
    """Nach F5 auf `/notizbuecher/<id>` muss die Anwendung kommen, nicht 404.

    Diesen Pfad gibt es nur im Angular-Router; der Server kennt ihn nicht.
    Antwortet er mit 404, ist die Anwendung nach jedem Neuladen kaputt -- und
    genau so verhielte sich `StaticFiles(html=True)` allein.
    """
    antwort = klient.get("/notizbuecher/0f1d2c3b-4a59-4687-8b2c-1d2e3f405162")
    assert antwort.status_code == 200
    assert MARKE in antwort.text


def test_vorhandene_datei_wird_unveraendert_ausgeliefert(klient):
    antwort = klient.get(f"/{BUNDLE_DATEI}")
    assert antwort.status_code == 200
    assert antwort.text == BUNDLE_INHALT
    # Nach oben abgegrenzt: Die Datei darf nicht durch den Fallback ersetzt
    # worden sein. Ohne diese Zeile waere der Test auch gruen, wenn jede
    # Anfrage die index.html bekaeme.
    assert MARKE not in antwort.text


# --- Die API wird nicht verschluckt ----------------------------------------


def test_bekannter_api_pfad_bleibt_api(klient):
    antwort = klient.get("/api/health")
    assert antwort.status_code == 200
    assert antwort.json() == {"status": "ok"}


def test_unbekannter_api_pfad_bleibt_json(klient):
    """Der Fallback darf `/api/` nicht beantworten.

    Das ist die eigentliche Falle: Haengt die Catch-all-Route vor den Routern
    oder ohne diese Abgrenzung, bekommt das Frontend auf jeden API-Fehler HTML
    mit Status 200 und meldet "unerwarteter Fehler" statt der Ursache.
    """
    antwort = klient.get("/api/gibtsnicht")
    assert antwort.status_code == 404
    assert antwort.headers["content-type"].startswith("application/json")
    assert MARKE not in antwort.text
    assert antwort.json()["code"] == "not_found"


def test_api_ohne_weiteren_pfad_bleibt_json(klient):
    """Auch `/api` selbst, nicht nur `/api/...`."""
    antwort = klient.get("/api")
    assert antwort.status_code == 404
    assert MARKE not in antwort.text


# --- Sperren ---------------------------------------------------------------


def test_pfadausbruch_liefert_die_anwendung_statt_fremder_datei(tmp_path, anwendung):
    """Ein Ausbruch aus dem Bundle-Verzeichnis darf nichts preisgeben."""
    verzeichnis = _bundle_anlegen(tmp_path)
    (tmp_path / "geheim.txt").write_text("SERVICE_ROLE_KEY=nicht-ausliefern", encoding="utf-8")
    klient = anwendung(verzeichnis)

    antwort = klient.get("/%2e%2e%2fgeheim.txt")

    assert "nicht-ausliefern" not in antwort.text
    assert MARKE in antwort.text


def test_index_wird_nicht_gecacht_das_bundle_schon(klient):
    """Die index.html nennt gehashte Dateinamen und darf nicht im Cache liegen.

    Sonst verweist sie nach dem naechsten Deploy auf Bundles, die es nicht mehr
    gibt -- und zwar nur bei den Besuchern, die vorher schon da waren.
    """
    index = klient.get("/notizbuecher")
    assert index.headers.get("cache-control") == "no-cache"

    # Derselbe Inhalt auf dem anderen Weg: /index.html ist eine vorhandene
    # Datei und wird nicht ueber den Fallback ausgeliefert. Haengt die Regel am
    # Weg statt am Inhalt, bekommt genau diese Kopie keinen Schutz -- und ein
    # Cache darf nach dem Deploy die alte Datei weiterverwenden.
    direkt = klient.get("/index.html")
    assert MARKE in direkt.text
    assert direkt.headers.get("cache-control") == "no-cache"

    # Gegenprobe nach oben: Die Sperre gilt der index.html, nicht allem.
    datei = klient.get(f"/{BUNDLE_DATEI}")
    assert datei.headers.get("cache-control") != "no-cache"


# --- Fehlkonfiguration und Entwicklungsbetrieb -----------------------------


def test_ohne_variable_bleibt_es_eine_reine_api(monkeypatch):
    """Entwicklungsbetrieb: `ng serve` liefert die Oberflaeche, nicht FastAPI."""
    monkeypatch.delenv(UMGEBUNGSVARIABLE, raising=False)
    import app.main

    modul = importlib.reload(app.main)
    klient = TestClient(modul.app)

    assert klient.get("/api/health").status_code == 200
    assert klient.get("/notizbuecher").status_code == 404


def test_leeres_verzeichnis_laesst_die_anwendung_nicht_starten(tmp_path, monkeypatch):
    """Ein falsch gesetztes Verzeichnis muss laut scheitern.

    Ein Container, der hochkommt und eine leere Oberflaeche ausliefert, faellt
    erst dem Nutzer auf. Einer, der nicht startet, faellt beim Deploy auf.
    """
    # Erst importieren, dann die Variable setzen. Andersherum laedt der Import
    # das Modul bereits mit dem fehlenden Bundle, der RuntimeError entsteht
    # ausserhalb von `pytest.raises`, und der Test faellt um - aber nur, wenn er
    # allein in einem frischen Prozess laeuft. Ein Test, dessen Ausgang davon
    # abhaengt, welcher Test vorher lief, prueft nicht mehr, was er behauptet.
    monkeypatch.delenv(UMGEBUNGSVARIABLE, raising=False)
    import app.main

    importlib.reload(app.main)

    monkeypatch.setenv(UMGEBUNGSVARIABLE, str(tmp_path / "gibtsnicht"))
    with pytest.raises(RuntimeError, match="index.html"):
        importlib.reload(app.main)

    # Den Modulzustand nicht kaputt zuruecklassen.
    monkeypatch.delenv(UMGEBUNGSVARIABLE, raising=False)
    importlib.reload(app.main)
