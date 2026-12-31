"""Das PDF wird in einem eigenen Prozess gelesen, mit Speicher- und Zeitgrenze.

Ein PDF mit einer Seite und wenigen Kilobyte kann ausgepackt Hunderttausende
Zeichen enthalten, und fuer jedes legt pdfminer ein Objekt an. Die Seitengrenze
sieht davon nichts. Lief das im Serverprozess, nahm es ihn mit. Siehe F-63.
"""

from __future__ import annotations

import re
import sys
import time
import zlib
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.errors import ErrorCode
from app.pdf import leser
from app.pdf.chunking import chunk_document
from app.pdf.extract import extract_pages
from app.rag import ingest as ingest_modul
from app.rag.ingest import IngestionError

FIXTURES = Path(__file__).parent / "fixtures"


def pdf_mit_inhalt(inhalt: bytes) -> bytes:
    """Eine Seite mit genau diesem Inhalt, gepackt. Von Hand, weil reportlab
    die Zeichenbefehle selbst schreibt."""
    gepackt = zlib.compress(inhalt, 9)
    objekte = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(gepackt)
        + gepackt
        + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    aus = bytearray(b"%PDF-1.4\n")
    stellen = []
    for nummer, objekt in enumerate(objekte, start=1):
        stellen.append(len(aus))
        aus += b"%d 0 obj\n" % nummer + objekt + b"\nendobj\n"
    xref = len(aus)
    aus += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objekte) + 1)
    aus += b"".join(b"%010d 00000 n \n" % s for s in stellen)
    aus += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
        len(objekte) + 1,
        xref,
    )
    return bytes(aus)


def textbombe(zeichen: int, zeilenabstand: int = 10) -> bytes:
    zeile = b"(" + b"wort " * 20 + b") Tj T*\n"
    kopf = b"BT /F1 8 Tf %d TL 20 820 Td\n" % zeilenabstand
    return pdf_mit_inhalt(kopf + zeile * (zeichen // 100) + b"ET")


def _speicher_mb(feld: str) -> int:
    status = Path("/proc/self/status").read_text()
    return int(re.search(rf"^{feld}:\s+(\d+)", status, re.M).group(1)) // 1024


def einstellungen(**abweichend) -> SimpleNamespace:
    return SimpleNamespace(
        **{
            "supabase_storage_bucket": "sources",
            "max_pages_per_pdf": 400,
            "max_chunks_per_pdf": 8000,
            "pdf_memory_limit_mb": 600,
            "pdf_timeout_seconds": 60,
            "chunk_max_chars": 600,
            "chunk_overlap_chars": 100,
            **abweichend,
        }
    )


class ServiceDouble:
    """Nimmt jeden Schreibvorgang auf `sources` an."""

    def table(self, _name):
        return self

    def update(self, _payload):
        return self

    def eq(self, *_a):
        return self

    def execute(self):
        return SimpleNamespace(data=[])


def _einlesen(monkeypatch, daten: bytes, **abweichend):
    """`_run` bis zum Einbetten. Zurueck kommen die Texte, die dort ankaemen."""
    texte: list[str] = []

    class Angekommen(Exception):
        pass

    def einbetten(inhalte, *_a, **_k):
        texte.extend(inhalte)
        raise Angekommen

    monkeypatch.setattr(ingest_modul, "_download", lambda *_a, **_k: daten)
    monkeypatch.setattr(ingest_modul, "_embed", einbetten)
    with pytest.raises(Angekommen):
        ingest_modul._run(
            service=ServiceDouble(),
            settings=einstellungen(**abweichend),
            source_id="s1",
            notebook_id="n1",
            storage_path="pfad.pdf",
        )
    return texte


def test_ein_kleines_pdf_mit_riesigem_text_nimmt_den_server_nicht_mit(monkeypatch):
    bombe = textbombe(600_000)
    assert len(bombe) < 10_000, "Der Witz ist, dass die Datei winzig ist"

    Path("/proc/self/clear_refs").write_text("5")  # setzt die Spitze zurueck
    vorher = _speicher_mb("VmRSS")
    with pytest.raises(IngestionError) as abbruch:
        _einlesen(monkeypatch, bombe, pdf_memory_limit_mb=300)

    assert _speicher_mb("VmHWM") - vorher < 50, "Der Serverprozess hat mitgelesen"
    assert abbruch.value.code == "pdf_too_complex"


def test_ein_entpackter_riesenblock_ohne_text_auch_nicht(monkeypatch):
    """Dieselbe Falle ohne ein einziges Zeichen: 400 MB Leerraum in 400 kB."""
    with pytest.raises(IngestionError) as abbruch:
        _einlesen(monkeypatch, pdf_mit_inhalt(b" " * 400_000_000), pdf_memory_limit_mb=300)
    assert abbruch.value.code is ErrorCode.PDF_TOO_COMPLEX


def test_danach_wird_das_naechste_dokument_normal_gelesen(monkeypatch):
    """Und zwar mit demselben Ergebnis wie beim Lesen im selben Prozess."""
    with pytest.raises(IngestionError):
        _einlesen(monkeypatch, textbombe(600_000), pdf_memory_limit_mb=300)

    daten = (FIXTURES / "rag.pdf").read_bytes()
    gelesen = _pdf_lesen(daten)
    assert gelesen.chunks == chunk_document(extract_pages(daten))
    assert gelesen.seiten == len(extract_pages(daten))
    assert _einlesen(monkeypatch, daten) == [c.content for c in gelesen.chunks]


def test_viel_text_unter_den_grenzen_geht_durch(monkeypatch):
    """Die Gegenprobe: Die Grenze soll Bomben treffen, keine dichten Seiten.
    20 000 Zeichen sind rund das Dreifache der vollsten Berichtsseite."""
    texte = _einlesen(monkeypatch, textbombe(20_000, zeilenabstand=4))
    assert sum(len(t) for t in texte) >= 19_000


def test_zu_viele_textstellen_werden_vor_dem_einbetten_abgelehnt(monkeypatch):
    """Jede Textstelle kostet beim Einbetten Geld."""
    daten = (FIXTURES / "rag.pdf").read_bytes()
    anzahl = len(_einlesen(monkeypatch, daten))
    assert len(_einlesen(monkeypatch, daten, max_chunks_per_pdf=anzahl)) == anzahl

    with pytest.raises(IngestionError) as abbruch:
        _einlesen(monkeypatch, daten, max_chunks_per_pdf=anzahl - 1)
    assert abbruch.value.code is ErrorCode.PDF_TOO_COMPLEX


# --- was mit dem Prozess passiert ---------------------------------------


def _pdf_lesen(daten: bytes, *, sekunden: int = 60, on_page=lambda *_: None):
    return leser.pdf_lesen(
        daten,
        leser.Grenzen(
            max_seiten=400,
            max_chunks=8000,
            chunk_max_chars=600,
            chunk_overlap_chars=100,
            speicher_mb=600,
            sekunden=sekunden,
        ),
        on_start=lambda _n: None,
        on_page=on_page,
    )


@pytest.fixture
def gestartet(monkeypatch) -> list:
    """Jeder gestartete Leser, damit ein Test sein Ende pruefen kann."""
    prozesse: list = []
    echt = leser.subprocess.Popen

    def merken(*a, **k):
        prozesse.append(echt(*a, **k))
        return prozesse[-1]

    monkeypatch.setattr(leser.subprocess, "Popen", merken)
    return prozesse


def _ersetzt_durch(monkeypatch, programm: str) -> None:
    """Startet statt des Lesers dieses Programm."""
    echt = leser.subprocess.Popen
    monkeypatch.setattr(
        leser.subprocess,
        "Popen",
        lambda _befehl, **k: echt([sys.executable, "-c", programm], **k),
    )


def test_ein_haengender_leser_wird_beendet(monkeypatch, gestartet):
    _ersetzt_durch(monkeypatch, "import sys, time; sys.stdin.buffer.read(); time.sleep(60)")
    beginn = time.monotonic()
    with pytest.raises(leser.PdfAbgelehntError) as abbruch:
        _pdf_lesen(b"egal", sekunden=1)

    assert abbruch.value.code == "pdf_too_complex"
    assert time.monotonic() - beginn < 10
    assert gestartet[0].poll() is not None, "Der Prozess laeuft noch"


def test_ein_fehler_im_rueckruf_beendet_den_leser(gestartet):
    def kaputt(_fertig, _gesamt):
        raise RuntimeError("Rueckruf")

    with pytest.raises(RuntimeError, match="Rueckruf"):
        _pdf_lesen((FIXTURES / "multipage.pdf").read_bytes(), on_page=kaputt)
    assert gestartet[0].poll() is not None, "Der Prozess laeuft noch"


def test_ein_absturz_des_lesers_gilt_nicht_als_fehler_des_dokuments(monkeypatch):
    """Sonst liesse sich ein einwandfreies PDF nach einer Stoerung nie mehr
    wiederholen. Dasselbe gilt, wenn das System den Prozess abraeumt."""
    for programm in ("raise SystemExit(1)", "import os; os.kill(os.getpid(), 9)"):
        with monkeypatch.context() as m:
            _ersetzt_durch(m, programm)
            with pytest.raises(RuntimeError, match="ohne Ergebnis"):
                _pdf_lesen(b"egal")


def test_eine_uferlose_antwort_wird_nicht_gelesen(monkeypatch):
    monkeypatch.setattr(leser, "MAX_ANTWORT", 1000)
    _ersetzt_durch(monkeypatch, "import sys; sys.stdin.buffer.read(); print('x' * 5000)")
    with pytest.raises(leser.PdfAbgelehntError) as abbruch:
        _pdf_lesen(b"egal")
    assert abbruch.value.code == "pdf_too_complex"


def test_der_leser_bekommt_keine_schluessel(monkeypatch, gestartet):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "geheim")
    umgebung: list[bytes] = []

    def nachsehen(_fertig, _gesamt):
        umgebung.append(Path(f"/proc/{gestartet[0].pid}/environ").read_bytes())

    _pdf_lesen((FIXTURES / "gross.pdf").read_bytes(), on_page=nachsehen)
    assert umgebung and b"PYTHONPATH" in umgebung[0]
    assert b"geheim" not in umgebung[0]
