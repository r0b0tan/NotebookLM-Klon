"""Mehrere Dokumente gleichzeitig: eingelesen wird nacheinander (F-51).

**Der Fall ist gemessen, nicht ausgedacht.** Drei Geschaeftsberichte der
Deutschen Bahn (312, 318 und 355 Seiten) gleichzeitig hochgeladen, am laufenden
System mit echtem Anbieter: Zwei von drei gingen nach drei Minuten mit
``embedding_failed`` verloren. Im Log stand::

    openai.RateLimitError: 429 - Rate limit reached for text-embedding-3-small
    on tokens per min (TPM): Limit 1000000, Used 996586, Requested 11626.
    Please try again in 493ms.

Die drei Berichte haben zusammen 1,55 Mio. Token (nachgezaehlt an den
gespeicherten Textstellen), das Limit liegt bei 1,0 Mio. je Minute. Die Laeufe
haben sich das Kontingent gegenseitig weggenommen.

Geprueft wird deshalb, was das verhindert: dass nie mehr Dokumente zugleich
eingelesen werden als erlaubt. Und die drei Folgen, die eine Warteschlange
selbst mitbringt -- sie darf nichts verschlucken, die uebrige API nicht
blockieren und nicht als "abgebrochen" gelten, nur weil sie wartet.

Angestossen wird ueber ``BackgroundTask``, also auf demselben Weg wie im
Betrieb. Ein direkter Aufruf der Funktion pruefte an Starlette vorbei: Ob eine
Aufgabe in einem Thread oder in der Ereignisschleife landet, entscheidet sich
genau dort.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Awaitable, Callable
from types import SimpleNamespace

import anyio
import pytest
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from app.api import sources as sources_modul
from app.config import Settings

#: So lange bleibt das Doppel im Einlesen stehen. Lang genug, dass sich eine
#: Ueberlappung zeigt, kurz genug fuer einen Unit-Lauf.
VERWEILDAUER = 0.1

#: Kein Test hier darf haengen bleiben, auch nicht der, der es nachweist.
NOTBREMSE = 20


def _settings(**ueberschreibungen) -> Settings:
    werte = {
        "SUPABASE_URL": "http://127.0.0.1:54321",
        "SUPABASE_ANON_KEY": "anon",
        "SUPABASE_SERVICE_ROLE_KEY": "service",
        "SUPABASE_JWT_SECRET": "geheim",
        # Ausdruecklich, damit eine .env auf der Maschine nichts verschiebt.
        "INGESTION_CONCURRENCY": 1,
        "INGESTION_TIMEOUT_SECONDS": 600,
    }
    werte.update(ueberschreibungen)
    return Settings(**werte)  # type: ignore[arg-type]


class Einlesedoppel:
    """Steht fuer `ingest_source` und schreibt mit, wer wann darin war."""

    def __init__(self) -> None:
        self._sperre = threading.Lock()
        self._drin = 0
        self.hoechststand = 0
        self.begonnen: list[str] = []
        self.beendet: list[str] = []
        #: Gesetzt heisst: durchlaufen. Geloescht heisst: im Einlesen stehen
        #: bleiben, bis der Test es freigibt.
        self.weiter = threading.Event()
        self.weiter.set()
        self.scheitert = False

    def __call__(self, *, source_id: str, **_: object) -> None:
        with self._sperre:
            self._drin += 1
            self.hoechststand = max(self.hoechststand, self._drin)
            self.begonnen.append(source_id)
        try:
            time.sleep(VERWEILDAUER)
            self.weiter.wait(NOTBREMSE)
            if self.scheitert:
                raise RuntimeError("Einlesen gescheitert")
        finally:
            with self._sperre:
                self._drin -= 1
                self.beendet.append(source_id)


class ServiceDoppel:
    """Zeichnet auf, welche Quellen ueber den Service-Client geaendert wurden."""

    def __init__(self) -> None:
        self.geaendert: list[str] = []

    def table(self, _name: str) -> ServiceDoppel:
        return self

    def update(self, _werte: dict) -> ServiceDoppel:
        return self

    def eq(self, _spalte: str, wert: str) -> ServiceDoppel:
        self.geaendert.append(wert)
        return self

    def execute(self) -> SimpleNamespace:
        return SimpleNamespace(data=[])


@pytest.fixture
def einlesen(monkeypatch) -> Einlesedoppel:
    doppel = Einlesedoppel()
    monkeypatch.setattr(sources_modul, "ingest_source", doppel)
    return doppel


@pytest.fixture
def service(monkeypatch) -> ServiceDoppel:
    doppel = ServiceDoppel()
    monkeypatch.setattr(sources_modul, "service_client", lambda _s: doppel)
    return doppel


def _anstossen(
    anzahl: int,
    einstellungen: Settings,
    waehrenddessen: Callable[[], Awaitable[None]] | None = None,
    *,
    doppel: Einlesedoppel | None = None,
) -> None:
    """Stoesst `anzahl` Einlesevorgaenge zugleich an und wartet sie ab.

    `waehrenddessen` laeuft, waehrend der erste Vorgang im Einlesen steht und
    die uebrigen angestossen sind.
    """

    async def ablauf() -> None:
        with anyio.fail_after(NOTBREMSE):
            async with anyio.create_task_group() as gruppe:
                for i in range(anzahl):
                    gruppe.start_soon(
                        BackgroundTask(
                            sources_modul._ingest_in_background,
                            einstellungen,
                            f"quelle-{i}",
                            "notizbuch",
                            f"pfad-{i}.pdf",
                        )
                    )
                if waehrenddessen is None or doppel is None:
                    return
                try:
                    while not doppel.begonnen:
                        await anyio.sleep(0.01)
                    await waehrenddessen()
                finally:
                    doppel.weiter.set()

    anyio.run(ablauf)


def _alte_zeile(source_id: str, status: str = "pending") -> dict:
    """Eine Quelle, die laengst ueber der Frist liegt."""
    return {
        "id": source_id,
        "status": status,
        "error_code": None,
        "updated_at": "2020-01-01T00:00:00+00:00",
    }


# --- die Grenze -----------------------------------------------------------


def test_drei_dokumente_werden_nie_gleichzeitig_eingelesen(einlesen, service):
    """Der gemessene Fehlerfall: drei Berichte auf einmal."""
    _anstossen(3, _settings())

    assert einlesen.hoechststand == 1, (
        f"{einlesen.hoechststand} Dokumente wurden gleichzeitig eingelesen. Sie "
        "teilen sich das Token-Kontingent des Einbettungsmodells und nehmen es "
        "einander weg."
    )


def test_trotzdem_kommt_jedes_dokument_an_die_reihe(einlesen, service):
    """Abgrenzung nach oben: Eine Grenze, die nichts durchlaesst, haelt auch."""
    _anstossen(3, _settings())

    assert sorted(einlesen.beendet) == ["quelle-0", "quelle-1", "quelle-2"]


def test_eine_hoehere_grenze_laesst_genau_so_viele_hinein(einlesen, service):
    """Die Gegenprobe zur Sonde (F-45), und zugleich der Test der Einstellung.

    Eine Sonde, die immer 1 meldet, bestuende den ersten Test, ohne etwas zu
    messen. Und mehr als die eingestellten zwei duerfen es auch nicht sein.
    """
    _anstossen(5, _settings(INGESTION_CONCURRENCY=2))

    assert einlesen.hoechststand == 2


def test_ein_gescheitertes_dokument_haelt_die_folgenden_nicht_auf(einlesen, service):
    """Sonst legte ein kaputtes PDF alle Uploads bis zum Neustart still."""
    einlesen.scheitert = True
    _anstossen(3, _settings())

    assert sorted(einlesen.beendet) == ["quelle-0", "quelle-1", "quelle-2"]


@pytest.mark.parametrize("wert", [0, -1])
def test_eine_grenze_unter_eins_faellt_beim_start_auf(wert):
    """Mit null Plaetzen wartete jede Quelle fuer immer, ohne jede Meldung."""
    with pytest.raises(ValueError, match="INGESTION_CONCURRENCY"):
        _settings(INGESTION_CONCURRENCY=wert)


# --- Warten darf die uebrige API nichts kosten ----------------------------


def test_wartende_dokumente_blockieren_die_api_nicht(einlesen, service):
    """Synchrone Endpunkte teilen sich 40 Threads -- auch Liste und Status.

    Wartete jedes Dokument in einem davon, stuende bei vierzig ausgewaehlten
    Dateien die ganze Anwendung, bis das erste fertig ist.
    """
    einlesen.weiter.clear()
    geantwortet: list[bool] = []

    async def endpunkt_rufen() -> None:
        await anyio.sleep(0.2)
        with anyio.move_on_after(3):
            geantwortet.append(await run_in_threadpool(lambda: True))

    _anstossen(45, _settings(), endpunkt_rufen, doppel=einlesen)

    assert geantwortet == [True], "Kein Thread mehr frei fuer einen einfachen Endpunkt"
    assert len(einlesen.beendet) == 45


# --- Warten ist kein Abbruch ----------------------------------------------


def test_der_waechter_haelt_wartende_nicht_fuer_abgebrochen(einlesen, service):
    """Hinter grossen Berichten wartet eine Quelle laenger als die Frist.

    Die dritte Zeile ist die Gegenprobe: Sie ist genauso alt, aber dieser
    Prozess weiss nichts von ihr -- so sieht eine Quelle nach einem Neustart
    aus, und die *muss* freigegeben werden.
    """
    einlesen.weiter.clear()
    einstellungen = _settings()
    ergebnis: dict[str, dict] = {}

    async def nachsehen() -> None:
        zeilen = await run_in_threadpool(
            sources_modul._abgebrochene_freigeben,
            einstellungen,
            [
                _alte_zeile("quelle-0", "processing"),
                _alte_zeile("quelle-1"),
                _alte_zeile("aus-einem-toten-prozess"),
            ],
        )
        ergebnis.update({z["id"]: z for z in zeilen})

    _anstossen(2, einstellungen, nachsehen, doppel=einlesen)

    assert ergebnis["quelle-0"]["status"] == "processing"
    assert ergebnis["quelle-1"]["status"] == "pending"
    assert ergebnis["aus-einem-toten-prozess"]["error_code"] == "ingestion_interrupted"
    assert service.geaendert == ["aus-einem-toten-prozess"]


@pytest.mark.parametrize("scheitert", [False, True])
def test_nach_dem_einlesen_ist_der_waechter_wieder_zustaendig(einlesen, service, scheitert):
    """Bliebe die Vormerkung stehen, waere die Quelle nie wieder zu befreien."""
    einlesen.scheitert = scheitert
    einstellungen = _settings()
    _anstossen(1, einstellungen)

    zeilen = sources_modul._abgebrochene_freigeben(einstellungen, [_alte_zeile("quelle-0")])

    assert zeilen[0]["error_code"] == "ingestion_interrupted"
