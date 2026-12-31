"""Der Fortschritt beim Einlesen: gezaehlt, gedrosselt, monoton.

Grosse Dokumente dauern. Gemessen an einem Dokument mit 318 Seiten und viel
Vektorgrafik: rund 50 Sekunden allein fuer das Extrahieren, das Einbetten von
2853 Textstellen kommt dazu. Vorher stand in der Oberflaeche die ganze Zeit
nur "wird verarbeitet …", und nach 90 Sekunden behauptete sie, die
Verarbeitung haenge.

Geprueft wird hier nicht, *dass* Zahlen geschrieben werden, sondern die vier
Eigenschaften, an denen eine ehrliche Anzeige haengt:

* Der Nenner steht fest, **bevor** die lange Phase beginnt -- sonst gaebe es
  waehrend der teuersten Minute keinen Balken.
* Es wird **gedrosselt** geschrieben. Ein Schreibvorgang je Seite waere bei
  318 Seiten teurer als die Geduld, die er erkauft.
* Der Zaehler laeuft **monoton**. Ein Balken, der zurueckspringt, ist
  schlimmer als keiner.
* Ein misslungener Schreibvorgang **bricht das Einlesen nicht ab**. Ein
  Dokument wegen einer Fortschrittsmeldung zu verlieren, waere grotesk.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from app.errors import ErrorCode
from app.pdf.extract import extract_pages
from app.rag import ingest as ingest_modul
from app.rag.ingest import FORTSCHRITT_LEER, Fortschritt, IngestionError

FIXTURES = Path(__file__).parent / "fixtures"


# --- Doubles ------------------------------------------------------------


class TabelleDouble:
    """Nimmt `update(...).eq(...).execute()` entgegen und merkt sich die Nutzlast."""

    def __init__(self, protokoll: list[dict], sprengen: bool = False) -> None:
        self._protokoll = protokoll
        self._sprengen = sprengen
        self._payload: dict | None = None

    def update(self, payload: dict):
        self._payload = payload
        return self

    def eq(self, _spalte: str, _wert: str):
        return self

    def execute(self):
        if self._sprengen:
            raise RuntimeError("Datenbank nicht erreichbar")
        self._protokoll.append(dict(self._payload or {}))
        return self


class ServiceDouble:
    def __init__(self, sprengen: bool = False) -> None:
        self.schreibvorgaenge: list[dict] = []
        self._sprengen = sprengen

    def table(self, name: str):
        assert name == "sources"
        return TabelleDouble(self.schreibvorgaenge, self._sprengen)


class EinstellungenDouble:
    def __init__(self, grenze: int = 9999) -> None:
        self.max_pages_per_pdf = grenze
        self.supabase_storage_bucket = "sources"
        self.chunk_max_chars = 1000
        self.chunk_overlap_chars = 100
        self.embedding_dimensions = 3
        self.max_chunks_per_pdf = 8000
        self.pdf_memory_limit_mb = 600
        self.pdf_timeout_seconds = 60


# --- extract_pages meldet je Seite --------------------------------------


def test_on_page_meldet_jede_seite_aufsteigend():
    gemeldet: list[tuple[int, int]] = []
    seiten = extract_pages(
        FIXTURES / "folgefrage.pdf",
        on_page=lambda fertig, gesamt: gemeldet.append((fertig, gesamt)),
    )

    assert len(gemeldet) == len(seiten)
    assert gemeldet == [(n, len(seiten)) for n in range(1, len(seiten) + 1)]


def test_on_page_ist_freiwillig():
    """Ohne Rueckruf muss alles unveraendert funktionieren."""
    ohne = extract_pages(FIXTURES / "folgefrage.pdf")
    mit = extract_pages(FIXTURES / "folgefrage.pdf", on_page=lambda _f, _g: None)
    assert [p.text for p in ohne] == [p.text for p in mit]


def test_ein_fehler_im_rueckruf_bleibt_sichtbar():
    """Stilles Schlucken erzeugte einen stehenden Balken ohne auffindbare Ursache."""

    def kaputt(_fertig: int, _gesamt: int) -> None:
        raise ZeroDivisionError("Fehler des Aufrufers")

    with pytest.raises(Exception) as abbruch:
        extract_pages(FIXTURES / "folgefrage.pdf", on_page=kaputt)
    assert "Fehler des Aufrufers" in str(abbruch.value) or isinstance(
        abbruch.value.__cause__, ZeroDivisionError
    )


# --- Fortschritt: Drosselung und Monotonie ------------------------------


def test_meldungen_werden_gedrosselt():
    service = ServiceDouble()
    f = Fortschritt(service, "s1")
    f.phase("lesen", 318)
    for n in range(1, 319):
        f.melden(n, 318)

    zaehler = [s for s in service.schreibvorgaenge if "phase" not in s]
    assert len(zaehler) < 40, (
        f"318 Seiten duerfen nicht 318 Schreibvorgaenge ausloesen, waren {len(zaehler)}"
    )
    assert len(zaehler) >= 15, (
        f"Zu grob gedrosselt: {len(zaehler)} Schreibvorgaenge ergeben keinen fluessigen Balken"
    )


def test_der_letzte_stand_wird_immer_geschrieben():
    """Sonst bliebe der Balken kurz vor Schluss stehen."""
    service = ServiceDouble()
    f = Fortschritt(service, "s1")
    f.phase("lesen", 318)
    for n in range(1, 319):
        f.melden(n, 318)

    assert service.schreibvorgaenge[-1]["phase_fertig"] == 318


def test_auch_bei_unguenstiger_gesamtzahl_kommt_der_letzte_stand_an():
    """Eine Gesamtzahl, die nicht durch die Schrittweite teilbar ist."""
    service = ServiceDouble()
    f = Fortschritt(service, "s1")
    f.phase("einbetten", 2853)
    for n in range(64, 2854, 64):
        f.melden(min(n, 2853), 2853)
    f.melden(2853, 2853)

    assert service.schreibvorgaenge[-1]["phase_fertig"] == 2853


def test_der_zaehler_laeuft_monoton():
    """Ein Balken, der zurueckspringt, ist schlimmer als keiner.

    Durchgesetzt wird das von der Drosselung, nicht von der Monotonie-Sperre:
    Ein Rueckwaertssprung hat einen negativen Abstand zum letzten Stand und
    liegt damit immer unter der Schwelle. Eine Mutationsprobe hat das gezeigt
    -- die Sperre zu entfernen liess diesen Test gruen. Er bleibt trotzdem
    stehen, weil er die *Eigenschaft* zusichert und nicht die Zeile, die sie
    erzeugt. Was die Sperre daneben noch leistet, steht im naechsten Test.
    """
    service = ServiceDouble()
    f = Fortschritt(service, "s1")
    f.phase("lesen", 100)
    f.melden(50, 100)
    f.melden(20, 100)  # darf nichts schreiben
    f.melden(10, 100)

    staende = [s["phase_fertig"] for s in service.schreibvorgaenge if "phase_fertig" in s]
    assert staende == sorted(staende), f"Der Zaehler ist zurueckgesprungen: {staende}"
    assert 20 not in staende and 10 not in staende


def test_der_endstand_wird_nicht_doppelt_geschrieben():
    """Das ist die Stelle, an der die Monotonie-Sperre wirklich greift.

    Der letzte Stand einer Phase wird immer geschrieben, auch wenn er unter
    der Drosselschwelle liegt -- sonst bliebe der Balken kurz vor Schluss
    stehen. Genau diese Ausnahme macht ihn aber wiederholbar: Meldet der
    Aufrufer denselben Endstand ein zweites Mal, faellt er erneut durch die
    Drosselung hindurch. Ohne die Sperre waere das ein zweiter, voellig
    nutzloser Schreibvorgang.
    """
    service = ServiceDouble()
    f = Fortschritt(service, "s1")
    f.phase("lesen", 10)
    f.melden(10, 10)
    f.melden(10, 10)
    f.melden(10, 10)

    staende = [s for s in service.schreibvorgaenge if "phase" not in s]
    assert len(staende) == 1, (
        f"Derselbe Endstand wurde {len(staende)}-mal geschrieben"
    )


def test_phase_setzt_name_und_zaehler_in_einem_schreibvorgang():
    """Getrennt geschrieben zeigte die Oberflaeche kurz den neuen Namen mit
    dem alten Zaehlerstand -- also einen Balken zur falschen Phase."""
    service = ServiceDouble()
    Fortschritt(service, "s1").phase("einbetten", 2853)

    assert len(service.schreibvorgaenge) == 1
    assert service.schreibvorgaenge[0] == {
        "phase": "einbetten",
        "phase_fertig": 0,
        "phase_gesamt": 2853,
    }


def test_eine_phase_ohne_gesamtzahl_schreibt_null():
    """Beim Speichern gibt es nichts zu zaehlen. Dann lieber kein Balken."""
    service = ServiceDouble()
    Fortschritt(service, "s1").phase("speichern")
    assert service.schreibvorgaenge[0]["phase_gesamt"] is None


def test_der_zaehler_beginnt_bei_jeder_phase_neu():
    """Der Stand der vorigen Phase darf die naechste nicht drosseln.

    Der Wert 400 ist bewusst gewaehlt: Die Schwelle der zweiten Phase liegt
    bei 2853 // 20 = 142. Wuerde der alte Stand von 318 stehenbleiben, waere
    der Abstand 400 - 318 = 82 und die Meldung fiele unter die Drosselung --
    der Balken der zweiten Phase bliebe also laenger auf null stehen, als er
    muesste. Wird zurueckgesetzt, ist der Abstand 400 und die Meldung kommt
    durch. Dieselbe Zusicherung ohne diese Zahl waere gegen beide Fassungen
    gruen.
    """
    service = ServiceDouble()
    f = Fortschritt(service, "s1")
    f.phase("lesen", 318)
    f.melden(318, 318)
    f.phase("einbetten", 2853)
    f.melden(400, 2853)

    letzter = service.schreibvorgaenge[-1]
    assert letzter["phase_fertig"] == 400, (
        "Nach dem Phasenwechsel darf der alte Stand nicht weiterzaehlen"
    )
    assert letzter["phase_gesamt"] == 2853


def test_ein_misslungener_schreibvorgang_bricht_nichts_ab():
    f = Fortschritt(ServiceDouble(sprengen=True), "s1")
    f.phase("lesen", 10)
    f.melden(10, 10)  # darf nicht werfen


# --- die Reihenfolge in _run --------------------------------------------


def _run_mit(monkeypatch, pfad: Path, service, grenze: int = 9999):
    """Laesst `_run` bis zur ersten gelesenen Seite laufen und bricht dort ab.

    Der Abbruch ist der Punkt des Tests: Was bis dahin geschrieben wurde,
    steht dem Balken waehrend der langen Phase zur Verfuegung.
    """
    monkeypatch.setattr(ingest_modul, "_download", lambda *_a, **_k: pfad.read_bytes())

    def halt(*_a, **_k):
        raise RuntimeError("Haltepunkt nach der ersten Seite")

    monkeypatch.setattr(Fortschritt, "melden", halt)
    with pytest.raises(RuntimeError, match="Haltepunkt"):
        ingest_modul._run(
            service=service,
            settings=EinstellungenDouble(grenze),
            source_id="s1",
            notebook_id="n1",
            storage_path="pfad.pdf",
        )


def test_die_seitenzahl_steht_vor_dem_extrahieren_fest(monkeypatch):
    """Ohne Nenner kein Balken -- und zwar waehrend der teuersten Minute."""
    service = ServiceDouble()
    _run_mit(monkeypatch, FIXTURES / "multipage.pdf", service)

    seitenzahlen = [s["page_count"] for s in service.schreibvorgaenge if "page_count" in s]
    assert seitenzahlen, "page_count wurde vor dem Extrahieren nicht gesetzt"
    assert seitenzahlen[0] == 2


def test_die_lesephase_beginnt_vor_dem_extrahieren(monkeypatch):
    service = ServiceDouble()
    _run_mit(monkeypatch, FIXTURES / "multipage.pdf", service)

    phasen = [s["phase"] for s in service.schreibvorgaenge if "phase" in s]
    assert phasen == ["lesen"]
    gestartet = next(s for s in service.schreibvorgaenge if s.get("phase") == "lesen")
    assert gestartet["phase_gesamt"] == 2


def test_eine_abgelehnte_quelle_meldet_keinen_fortschritt(monkeypatch):
    """Ueber der Seitengrenze wird nichts angefangen, also auch nichts angezeigt."""
    service = ServiceDouble()
    monkeypatch.setattr(
        ingest_modul, "_download", lambda *_a, **_k: (FIXTURES / "multipage.pdf").read_bytes()
    )
    with pytest.raises(IngestionError) as abbruch:
        ingest_modul._run(
            service=service,
            settings=EinstellungenDouble(grenze=1),
            source_id="s1",
            notebook_id="n1",
            storage_path="pfad.pdf",
        )

    assert abbruch.value.code is ErrorCode.TOO_MANY_PAGES
    assert service.schreibvorgaenge == []


# --- das Einbetten meldet je Stapel -------------------------------------


class ModellDouble:
    def __init__(self, dimensionen: int = 3) -> None:
        self.aufrufe = 0
        self._d = dimensionen

    def embed_documents(self, texte: list[str]) -> list[list[float]]:
        self.aufrufe += 1
        return [[0.1] * self._d for _ in texte]


def test_on_batch_meldet_nach_jedem_stapel(monkeypatch):
    modell = ModellDouble()
    monkeypatch.setattr(ingest_modul, "get_embeddings", lambda _s: modell)
    gemeldet: list[tuple[int, int]] = []

    texte = [f"t{i}" for i in range(150)]
    ingest_modul._embed(
        texte, EinstellungenDouble(), on_batch=lambda f, g: gemeldet.append((f, g))
    )

    assert len(gemeldet) == modell.aufrufe
    assert gemeldet[-1] == (150, 150), "Der letzte Stand muss die Gesamtzahl sein"
    assert [f for f, _ in gemeldet] == sorted(f for f, _ in gemeldet)
    assert all(f <= 150 for f, _ in gemeldet), "Der Stand darf die Gesamtzahl nie uebersteigen"


def test_on_batch_ist_freiwillig(monkeypatch):
    monkeypatch.setattr(ingest_modul, "get_embeddings", lambda _s: ModellDouble())
    assert len(ingest_modul._embed(["a", "b"], EinstellungenDouble())) == 2


# --- der Endstatus raeumt auf -------------------------------------------


def test_jeder_endstatus_raeumt_die_fortschrittsspalten():
    """Sonst zeigt die Oberflaeche den Balken einer laengst beendeten Phase."""
    assert FORTSCHRITT_LEER == {"phase": None, "phase_fertig": None, "phase_gesamt": None}


@pytest.mark.parametrize("ausgang", ["ready", "failed"])
def test_der_endstatus_setzt_die_spalten_zurueck(monkeypatch, ausgang):
    service = ServiceDouble()
    monkeypatch.setattr(ingest_modul, "_download", lambda *_a, **_k: b"egal")

    if ausgang == "ready":
        monkeypatch.setattr(
            ingest_modul,
            "_run",
            lambda **_k: ingest_modul.IngestionResult("s1", page_count=2, chunk_count=3),
        )
    else:
        def scheitert(**_k):
            raise IngestionError(ErrorCode.NO_EXTRACTABLE_TEXT)

        monkeypatch.setattr(ingest_modul, "_run", scheitert)

    try:
        ingest_modul.ingest_source(
            service=service,
            settings=EinstellungenDouble(),
            source_id="s1",
            notebook_id="n1",
            storage_path="pfad.pdf",
        )
    except IngestionError:
        pass

    letzter = service.schreibvorgaenge[-1]
    assert letzter["status"] == ausgang
    assert letzter["phase"] is None
    assert letzter["phase_fertig"] is None
    assert letzter["phase_gesamt"] is None
