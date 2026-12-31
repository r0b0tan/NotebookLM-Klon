"""Die Seitengrenze greift, bevor teure Arbeit anfaengt.

Frueher stand die Pruefung *nach* der vollstaendigen Extraktion. Ein
Geschaeftsbericht mit 318 Seiten wurde dadurch erst nach rund 70 Sekunden und
3 GB Arbeitsspeicher abgelehnt -- mit demselben Ergebnis, das nach 0,27
Sekunden festgestanden haette. Auf einer offen erreichbaren Instanz ist das
nicht nur unhoeflich, sondern eine Einladung.

Deshalb wird hier nicht geprueft, *dass* abgelehnt wird -- das tat die alte
Fassung auch --, sondern **dass dabei nicht extrahiert wurde**. Eine
Zusicherung nur auf den Fehlercode waere gegen die alte Fassung gruen
gewesen und haette nichts bewiesen.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from app.errors import DAUERHAFTE_FEHLER, ErrorCode
from app.pdf import leser
from app.pdf.extract import PdfExtractionError, seitenzahl
from app.rag import ingest as ingest_modul
from app.rag.ingest import IngestionError

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture
def mehrseitig() -> bytes:
    return (FIXTURES / "multipage.pdf").read_bytes()


class EinstellungenDouble:
    """Nur die Felder, die `_run` bis zur Seitenpruefung anfasst."""

    def __init__(self, grenze: int) -> None:
        self.max_pages_per_pdf = grenze
        self.supabase_storage_bucket = "sources"
        self.chunk_max_chars = 600
        self.chunk_overlap_chars = 100
        self.max_chunks_per_pdf = 8000
        self.pdf_memory_limit_mb = 600
        self.pdf_timeout_seconds = 60


# --- seitenzahl() selbst ------------------------------------------------


def test_seitenzahl_zaehlt_richtig(mehrseitig):
    import io

    from pypdf import PdfReader

    erwartet = len(PdfReader(io.BytesIO(mehrseitig)).pages)
    assert seitenzahl(mehrseitig) == erwartet
    assert erwartet > 1, "Die Fixture muss mehrere Seiten haben, sonst misst der Test nichts"


def test_seitenzahl_nimmt_auch_einen_pfad():
    assert seitenzahl(FIXTURES / "multipage.pdf") == seitenzahl(
        (FIXTURES / "multipage.pdf").read_bytes()
    )


def test_seitenzahl_meldet_unlesbares_pdf():
    with pytest.raises(PdfExtractionError):
        seitenzahl(b"keine PDF-Datei")


def test_seitenzahl_extrahiert_nicht(monkeypatch, mehrseitig):
    """Der billige Weg darf nicht heimlich der teure sein."""

    def verboten(*_a, **_k):
        raise AssertionError("seitenzahl() hat extrahiert")

    monkeypatch.setattr("app.pdf.extract.pdfplumber.open", verboten)
    assert seitenzahl(mehrseitig) > 0


# --- die Reihenfolge in der Verarbeitung --------------------------------


def _im_selben_prozess(data, grenzen, *, on_start, on_page):
    """Die Arbeit des Lesers ohne seinen Prozess, damit ein Double darin wirkt."""
    return leser._lesen(data, grenzen, lambda _nachricht: None)


def _run_mit(monkeypatch, daten: bytes, grenze: int, extrahiert: list[bool]):
    monkeypatch.setattr(ingest_modul, "_download", lambda *_a, **_k: daten)
    monkeypatch.setattr(ingest_modul, "pdf_lesen", _im_selben_prozess)

    def gezaehlt(*a, **k):
        extrahiert.append(True)
        raise AssertionError("haette nicht extrahieren duerfen")

    monkeypatch.setattr(leser, "extract_pages", gezaehlt)
    return ingest_modul._run(
        service=object(),
        settings=EinstellungenDouble(grenze),
        source_id="s1",
        notebook_id="n1",
        storage_path="pfad.pdf",
    )


def test_ueber_der_grenze_wird_nicht_extrahiert(monkeypatch, mehrseitig):
    extrahiert: list[bool] = []
    with pytest.raises(IngestionError) as abbruch:
        _run_mit(monkeypatch, mehrseitig, grenze=1, extrahiert=extrahiert)

    assert abbruch.value.code is ErrorCode.TOO_MANY_PAGES
    assert extrahiert == [], "Die Grenze muss vor der Extraktion greifen"


def test_unter_der_grenze_wird_extrahiert(monkeypatch, mehrseitig):
    """Gegenprobe nach oben: Die Grenze darf nicht alles abweisen."""
    extrahiert: list[bool] = []
    with pytest.raises(AssertionError, match="haette nicht extrahieren duerfen"):
        _run_mit(monkeypatch, mehrseitig, grenze=9999, extrahiert=extrahiert)
    assert extrahiert == [True]


def test_kaputte_datei_behaelt_ihren_code(monkeypatch):
    extrahiert: list[bool] = []
    with pytest.raises(IngestionError) as abbruch:
        _run_mit(monkeypatch, b"keine PDF-Datei", grenze=1, extrahiert=extrahiert)
    assert abbruch.value.code is ErrorCode.PDF_UNREADABLE, (
        "Ein unlesbares PDF darf nicht als 'zu viele Seiten' durchgehen"
    )


# --- welche Fehler dauerhaft sind ---------------------------------------


def test_dauerhafte_fehler_sind_eigenschaften_des_dokuments():
    assert ErrorCode.TOO_MANY_PAGES in DAUERHAFTE_FEHLER
    assert ErrorCode.NOT_A_PDF in DAUERHAFTE_FEHLER
    assert ErrorCode.PDF_ENCRYPTED in DAUERHAFTE_FEHLER
    assert ErrorCode.NO_EXTRACTABLE_TEXT in DAUERHAFTE_FEHLER
    # Dieselben Bytes bleiben beim zweiten Lesen beschaedigt. Stoerungen beim
    # Laden der Datei haben einen eigenen Code (`upload_failed`).
    assert ErrorCode.PDF_UNREADABLE in DAUERHAFTE_FEHLER


def test_oberflaeche_und_backend_kennen_dieselben_dauerhaften_fehler():
    """Die Liste steht zweimal: hier wird sie durchgesetzt, in der Oberflaeche
    entscheidet sie ueber den Knopf "Erneut verarbeiten". Laufen sie
    auseinander, bietet die Oberflaeche einen Versuch an, den das Backend mit
    409 ablehnt."""
    quelle = (
        Path(__file__).parents[2] / "frontend/src/app/seiten/quellenstatus.ts"
    ).read_text(encoding="utf-8")
    block = re.search(r"const DAUERHAFT = new Set\(\[(.*?)\]\)", quelle, re.S)
    assert block, "Die Liste DAUERHAFT ist nicht mehr zu finden"
    assert set(re.findall(r"'(\w+)'", block.group(1))) == {c.value for c in DAUERHAFTE_FEHLER}


def test_voruebergehende_fehler_duerfen_wiederholt_werden():
    assert ErrorCode.INGESTION_INTERRUPTED not in DAUERHAFTE_FEHLER
    assert ErrorCode.EMBEDDING_FAILED not in DAUERHAFTE_FEHLER
    assert ErrorCode.UPLOAD_FAILED not in DAUERHAFTE_FEHLER
    assert ErrorCode.EMBEDDINGS_OUTDATED not in DAUERHAFTE_FEHLER


def test_jeder_dauerhafte_fehler_hat_einen_text():
    from app.errors import MESSAGES

    for code in DAUERHAFTE_FEHLER:
        assert MESSAGES.get(code), f"{code} hat keinen Text fuer die Oberflaeche"
    assert MESSAGES.get(ErrorCode.RETRY_POINTLESS)


# --- Die Fixtures gegen die konfigurierte Grenze ---------------------------
#
# Die Tests oben setzen die Grenze selbst (1 bzw. 9999) und pruefen die
# Mechanik. Das ist richtig so -- ein Test, der "400" festnagelt, waere nur
# eine zweite Kopie der Konfiguration. Die Folge ist aber, dass **kein** Test
# den konfigurierten Wert kennt. Genau daran ging QA-15 still kaputt: E-30 hob
# die Grenze von 200 auf 400, `gross.pdf` hat 200 Seiten, und der Handfall
# "Zu viele Seiten | gross.pdf" war damit unbrauchbar, ohne dass irgendetwas
# rot wurde. Niemand fuehrt einen Handprueffall aus, um zu erfahren, dass er
# falsch ist (F-38).
#
# Die beiden folgenden Tests schliessen nicht den Fall, sondern die Luecke:
# Sie pruefen den **Abstand** zwischen Fixture und Grenze, in beide
# Richtungen. Wer die Grenze verschiebt, bekommt sie rot auf den Tisch.


def _standardgrenze() -> int:
    """Der eingebaute Standardwert, ohne eine `.env` zu lesen.

    `Settings()` zu bauen braeuchte Supabase-Variablen -- diese Datei laeuft
    aber im Unit-Lauf, ohne Umgebung. Das Feld selbst traegt den Wert.
    """
    from app.config import Settings

    return int(Settings.model_fields["max_pages_per_pdf"].default)


def test_die_fixture_fuer_zu_viele_seiten_liegt_ueber_der_grenze(fixture_path):
    from pypdf import PdfReader

    grenze = _standardgrenze()
    seiten = len(PdfReader(str(fixture_path("zu_viele_seiten.pdf"))).pages)
    assert seiten > grenze, (
        f"`zu_viele_seiten.pdf` hat {seiten} Seiten, die Grenze steht auf "
        f"{grenze}. Damit laesst sich QA-15 nicht mehr pruefen: Das Dokument "
        "wird angenommen statt abgewiesen. ZU_VIELE_SEITEN in "
        "`make_fixtures.py` anheben und die Fixtures neu erzeugen."
    )


def test_das_grosse_dokument_liegt_unter_der_grenze(fixture_path):
    """Die Gegenrichtung, und genauso noetig.

    `gross.pdf` traegt die Fundstelle auf Seite 180 fuer E-18 und **muss**
    eingelesen werden koennen. Faellt es ueber die Grenze, scheitert nicht
    dieser Test, sondern der Browsertest -- mit einer Meldung ueber eine
    nicht gerenderte Seite, aus der niemand die Ursache liest.
    """
    from pypdf import PdfReader

    grenze = _standardgrenze()
    seiten = len(PdfReader(str(fixture_path("gross.pdf"))).pages)
    assert seiten <= grenze, (
        f"`gross.pdf` hat {seiten} Seiten und faellt damit ueber die Grenze "
        f"von {grenze}. Der Durchlauf bis zur Fundstelle auf Seite 180 ist "
        "dann nicht mehr pruefbar."
    )
