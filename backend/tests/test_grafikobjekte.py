"""Die Extraktion baut keine Grafikobjekte -- und merkt es, wenn sie es doch tut.

pdfminer legt fuer jeden Strich, jedes Rechteck und jede Kurve ein
Layout-Objekt an; pdfplumber macht daraus ein Dictionary mit rund zwanzig
Schluesseln. `extract_words` liest davon nichts, es braucht nur `page.chars`.
Bei 400 Seiten mit viel Vektorgrafik sind das 480 000 Objekte, die gebaut und
sofort verworfen werden -- gemessen 69,3 gegen 52,9 Sekunden.

Das ist der einzige Beschleunigungsweg, der auf der Zielmaschine wirkt: zwei
vCPU, 4 GB (E-31). Er haengt aber an einem Interna von pdfplumber. Faellt das
weg, verliert der Betrieb **lautlos** ein Viertel seiner Geschwindigkeit --
ohne Fehler, ohne falsches Ergebnis, ohne Hinweis. Genau diese Sorte stiller
Verlust hat hier schon dreimal Zeit gekostet (F-20, F-28, F-29).

Dieser Test ist die Gegenmassnahme. Er prueft drei Dinge getrennt:

1. Den Haken gibt es ueberhaupt noch.
2. Er wirkt -- waehrend der Extraktion entstehen keine Grafikobjekte.
3. Er raeumt hinter sich auf, auch bei Fehlern und bei Ueberlappung.

Und, weil Geschwindigkeit nie gegen Richtigkeit gehen darf: dass das Ergebnis
mit und ohne Haken zeichengleich ist.
"""

from __future__ import annotations

import threading
from pathlib import Path

import pdfplumber
import pytest

from app.pdf import extract as extract_modul
from app.pdf.extract import (
    GRAFIK_HAKEN,
    PdfExtractionError,
    _ohne_grafikobjekte,
    extract_pages,
)

FIXTURES = Path(__file__).parent / "fixtures"


def _haken_klasse():
    return getattr(pdfplumber.page, GRAFIK_HAKEN[0], None)


@pytest.fixture(scope="module")
def mit_grafik(tmp_path_factory) -> Path:
    """Ein Dokument mit Text *und* reichlich Vektorgrafik.

    Die eingecheckten Fixtures sind fast alle reiner Text -- nachgezaehlt:
    nur `no_text.pdf` enthaelt ueberhaupt ein Grafikobjekt. Gegen sie waere
    die Zusicherung "es werden keine Grafikobjekte gebaut" auch dann gruen,
    wenn der Haken gar nicht griffe. Deshalb hier ein eigenes Dokument, das
    den Unterschied ueberhaupt erst messbar macht.
    """
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas

    pfad = tmp_path_factory.mktemp("grafik") / "mit_grafik.pdf"
    breite, hoehe = A4
    c = canvas.Canvas(str(pfad), pagesize=A4)
    for seite in range(2):
        c.setFont("Helvetica", 11)
        c.drawString(50, hoehe - 60, f"Kennzahlen Seite {seite + 1}")
        for i in range(150):
            c.line(50 + i, 100, 50 + i, 100 + (i % 40))
        for i in range(50):
            c.rect(50 + i * 8, 200, 6, 20, fill=0)
        c.showPage()
    c.save()
    return pfad


# --- 1. Gibt es den Haken noch? -----------------------------------------


def test_der_haken_existiert_noch():
    """Schlaegt an, wenn pdfplumber die Klasse oder die Methode umbenennt.

    Dann ist nicht der Betrieb kaputt, sondern dieser Test rot -- und jemand
    sieht nach, statt dass die Verarbeitung monatelang unbemerkt langsamer
    laeuft.
    """
    klasse = _haken_klasse()
    assert klasse is not None, (
        f"pdfplumber.page.{GRAFIK_HAKEN[0]} gibt es nicht mehr. "
        "Die Beschleunigung aus E-31 greift nicht; bitte neuen Haken suchen."
    )
    assert hasattr(klasse, GRAFIK_HAKEN[1]), (
        f"{GRAFIK_HAKEN[0]}.{GRAFIK_HAKEN[1]} gibt es nicht mehr. Siehe E-31."
    )
    assert callable(getattr(klasse, GRAFIK_HAKEN[1]))


def test_der_kontext_meldet_dass_er_gegriffen_hat():
    with _ohne_grafikobjekte() as gegriffen:
        assert gegriffen is True


# --- 2. Wirkt er? --------------------------------------------------------


def _mit_zaehler(monkeypatch) -> list[int]:
    """Zaehlt, wie oft pdfminer ein Grafikobjekt baut."""
    aufrufe: list[int] = []
    klasse = _haken_klasse()
    echtes = getattr(klasse, GRAFIK_HAKEN[1])

    def gezaehlt(self, *a, **k):
        aufrufe.append(1)
        return echtes(self, *a, **k)

    monkeypatch.setattr(klasse, GRAFIK_HAKEN[1], gezaehlt)
    return aufrufe


def test_waehrend_der_extraktion_entstehen_keine_grafikobjekte(monkeypatch, mit_grafik):
    """Zaehlt die Aufrufe statt die Laufzeit.

    Eine Zeitmessung waere die ehrlichere Zusicherung, aber auf geteilter
    Hardware nicht verlaesslich und im Regellauf zu teuer. Gezaehlt wird
    deshalb, was die Zeit kostet: der Bau der Objekte.
    """
    aufrufe = _mit_zaehler(monkeypatch)
    extract_pages(mit_grafik)
    assert aufrufe == [], (
        f"Es wurden {len(aufrufe)} Grafikobjekte gebaut, die niemand liest"
    )


def test_ohne_den_kontext_wuerden_sehr_wohl_welche_gebaut(monkeypatch, mit_grafik):
    """Gegenprobe nach oben.

    Ohne sie waere der Test davor auch gruen, wenn das Dokument gar keine
    Grafik enthielte -- die Zusicherung haette dann nichts bewiesen.
    """
    import io

    from app.pdf.extract import _extract_page, _normalize_rotation

    aufrufe = _mit_zaehler(monkeypatch)
    upright, rotations = _normalize_rotation(mit_grafik.read_bytes())
    with pdfplumber.open(io.BytesIO(upright)) as pdf:
        for n, page in enumerate(pdf.pages, start=1):
            _extract_page(page, n, rotations.get(n - 1, 0))

    assert len(aufrufe) >= 100, (
        f"Nur {len(aufrufe)} Grafikobjekte -- das Dokument misst zu wenig"
    )


def test_der_haken_aendert_den_text_nicht(mit_grafik):
    """An einem Dokument, in dem Text und Grafik dicht beieinander liegen."""
    import io

    from app.pdf.extract import _extract_page, _normalize_rotation

    mit = extract_pages(mit_grafik)
    upright, rotations = _normalize_rotation(mit_grafik.read_bytes())
    with pdfplumber.open(io.BytesIO(upright)) as pdf:
        ohne = [
            _extract_page(page, n, rotations.get(n - 1, 0))
            for n, page in enumerate(pdf.pages, start=1)
        ]

    assert [p.text for p in mit] == [p.text for p in ohne]
    assert all(p.text.strip() for p in mit), "Das Pruefdokument hat gar keinen Text"
    assert [
        [(w.text, w.rect.as_dict()) for w in p.words] for p in mit
    ] == [[(w.text, w.rect.as_dict()) for w in p.words] for p in ohne]


def test_das_ergebnis_ist_mit_und_ohne_haken_gleich():
    """Geschwindigkeit darf nie gegen Richtigkeit gehen."""
    import io

    from app.pdf.extract import _extract_page, _normalize_rotation

    def von_hand(pfad: Path):
        upright, rotations = _normalize_rotation(pfad.read_bytes())
        with pdfplumber.open(io.BytesIO(upright)) as pdf:
            return [
                _extract_page(page, n, rotations.get(n - 1, 0))
                for n, page in enumerate(pdf.pages, start=1)
            ]

    for name in ("cropbox.pdf", "folgefrage.pdf", "rotated_180.pdf", "multipage.pdf"):
        mit = extract_pages(FIXTURES / name)
        ohne = von_hand(FIXTURES / name)
        assert [(p.number, p.text) for p in mit] == [(p.number, p.text) for p in ohne], name
        assert [
            [(w.text, w.start, w.end, w.rect.as_dict()) for w in p.words] for p in mit
        ] == [
            [(w.text, w.start, w.end, w.rect.as_dict()) for w in p.words] for p in ohne
        ], name


# --- 3. Raeumt er auf? ---------------------------------------------------


def test_nach_der_extraktion_ist_der_haken_wieder_der_echte():
    klasse = _haken_klasse()
    vorher = getattr(klasse, GRAFIK_HAKEN[1])
    extract_pages(FIXTURES / "multipage.pdf")
    assert getattr(klasse, GRAFIK_HAKEN[1]) is vorher


def test_auch_ein_fehlschlag_raeumt_auf():
    klasse = _haken_klasse()
    vorher = getattr(klasse, GRAFIK_HAKEN[1])
    with pytest.raises(PdfExtractionError):
        extract_pages(b"keine PDF-Datei")
    assert getattr(klasse, GRAFIK_HAKEN[1]) is vorher


def test_ueberlappende_laeufe_stellen_das_echte_original_wieder_her():
    """Der Fall, an dem eine naive Zaehlung scheitert.

    Sichert jeder Lauf sein eigenes "Original", erwischt der zweite die
    bereits gepatchte Fassung -- und stellt sie beim Aufraeumen dauerhaft
    wieder her. Der Haken bliebe dann fuer immer stehen.
    """
    klasse = _haken_klasse()
    echtes = getattr(klasse, GRAFIK_HAKEN[1])

    with _ohne_grafikobjekte():
        innen = getattr(klasse, GRAFIK_HAKEN[1])
        assert innen is not echtes, "Der Haken hat nicht gegriffen"
        with _ohne_grafikobjekte():
            assert getattr(klasse, GRAFIK_HAKEN[1]) is innen
        assert getattr(klasse, GRAFIK_HAKEN[1]) is innen, (
            "Der innere Lauf hat zu frueh aufgeraeumt"
        )

    assert getattr(klasse, GRAFIK_HAKEN[1]) is echtes


def test_zwei_threads_hinterlassen_den_haken_unversehrt():
    klasse = _haken_klasse()
    echtes = getattr(klasse, GRAFIK_HAKEN[1])
    fehler: list[str] = []
    start = threading.Barrier(2)

    def arbeit():
        try:
            start.wait(timeout=5)
            for _ in range(20):
                extract_pages(FIXTURES / "multipage.pdf")
        except Exception as exc:  # pragma: no cover - nur bei echtem Fehler
            fehler.append(str(exc))

    t = [threading.Thread(target=arbeit) for _ in range(2)]
    for x in t:
        x.start()
    for x in t:
        x.join(timeout=60)

    assert fehler == []
    assert getattr(klasse, GRAFIK_HAKEN[1]) is echtes
    assert extract_modul._grafik_tiefe == 0


# --- Wenn es den Haken nicht mehr gibt ----------------------------------


# So sieht der Ausfall wirklich aus: pdfplumber benennt die Klasse um und
# arbeitet damit weiter -- nur *unser* Nachschlagen geht ins Leere. Die Klasse
# aus dem Modul zu loeschen taugt dafuer nicht: pdfplumber benutzt sie selbst
# und kann danach gar nichts mehr extrahieren. Und die Methode einzeln
# wegzunehmen wirkt nicht, weil sie von `PDFLayoutAnalyzer` geerbt wird.
HAKEN_INS_LEERE = ("HeisstSeitVersionXAnders", "paint_path")


def test_ohne_haken_laeuft_es_weiter_und_sagt_es(monkeypatch, caplog):
    """Ein entfallener Haken darf das Einlesen nicht verhindern."""
    monkeypatch.setattr(extract_modul, "GRAFIK_HAKEN", HAKEN_INS_LEERE)

    with caplog.at_level("WARNING"):
        with _ohne_grafikobjekte() as gegriffen:
            assert gegriffen is False

    assert any(HAKEN_INS_LEERE[0] in (e.msg % e.args) for e in caplog.records), (
        "Der Wegfall muss im Log stehen, sonst merkt es niemand"
    )


def test_ohne_haken_wird_trotzdem_richtig_extrahiert(monkeypatch, mit_grafik):
    """Richtigkeit haengt nicht an der Optimierung -- nur die Dauer."""
    erwartet = extract_pages(mit_grafik)
    monkeypatch.setattr(extract_modul, "GRAFIK_HAKEN", HAKEN_INS_LEERE)
    bekommen = extract_pages(mit_grafik)

    assert [p.text for p in erwartet] == [p.text for p in bekommen]
    assert [
        [(w.text, w.rect.as_dict()) for w in p.words] for p in erwartet
    ] == [[(w.text, w.rect.as_dict()) for w in p.words] for p in bekommen]


def test_ohne_haken_werden_die_objekte_wieder_gebaut(monkeypatch, mit_grafik):
    """Beweist, dass der vorige Test wirklich ohne Haken gelaufen ist."""
    aufrufe = _mit_zaehler(monkeypatch)
    monkeypatch.setattr(extract_modul, "GRAFIK_HAKEN", HAKEN_INS_LEERE)
    extract_pages(mit_grafik)
    assert len(aufrufe) >= 100
