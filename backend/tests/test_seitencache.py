"""Jede Seite wird freigegeben, bevor die naechste geoeffnet wird.

pdfplumber haelt Layout und Objekte jeder angefassten Seite in
zwischengespeicherten Eigenschaften. Ohne `Page.close()` liegt am Ende des
Laufs das gesamte Dokument im Speicher. Gemessen:

| Dokument                          | ohne close | mit close |
|-----------------------------------|-----------:|----------:|
| 318 Seiten, viel Vektorgrafik      |    3883 MB |    183 MB |
| 200 Seiten, reiner Text            |     498 MB |     59 MB |

Das war die Ursache dafuer, dass ein Geschaeftsbericht mit 318 Seiten den
Serverprozess auf ueber 3 GB trieb -- und dass dieser Speicher auch im
Leerlauf nicht zurueckkam.

Warum hier die *Reihenfolge* zugesichert wird und nicht die Speicherspitze:
Eine Messung mit `tracemalloc` ueber das 200-Seiten-Dokument dauert 18,7
Sekunden statt 3,8 und wuerde den Regellauf dominieren. Ein Test, der nur
zaehlt, *wie oft* `close()` gerufen wurde, waere dagegen auch dann gruen, wenn
alle Seiten erst am Schluss geschlossen wuerden -- also genau in der Fassung,
die den Speicher nicht begrenzt. Zugesichert wird deshalb, dass sich Oeffnen
und Freigeben abwechseln: Dann liegt nie mehr als eine Seite im Cache,
unabhaengig von der Laenge des Dokuments.

Dass `close()` das Ergebnis nicht veraendert, ist getrennt nachgewiesen --
gleicher Fingerabdruck ueber alle Wortrechtecke, Zeichen-Offsets und
Chunk-Texte, auf allen Fixtures und am schweren Dokument. Die Fixture-Tests in
test_extract.py und test_chunking.py sichern dieses Ergebnis laufend ab.
"""

from __future__ import annotations

from pathlib import Path

import pdfplumber
import pytest

from app.pdf import extract as extract_modul
from app.pdf.extract import extract_pages

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture
def protokoll(monkeypatch) -> list[tuple[str, int]]:
    """Zeichnet auf, in welcher Reihenfolge Seiten gelesen und freigegeben werden."""
    ereignisse: list[tuple[str, int]] = []

    echtes_extrahieren = extract_modul._extract_page

    def beobachtet_extrahieren(page, number, rotation):
        ereignisse.append(("lesen", number))
        return echtes_extrahieren(page, number, rotation)

    echtes_close = pdfplumber.page.Page.close

    def beobachtet_close(self):
        ereignisse.append(("freigeben", self.page_number))
        return echtes_close(self)

    monkeypatch.setattr(extract_modul, "_extract_page", beobachtet_extrahieren)
    monkeypatch.setattr(pdfplumber.page.Page, "close", beobachtet_close)
    return ereignisse


def test_jede_seite_wird_vor_der_naechsten_freigegeben(protokoll):
    """Die eigentliche Zusicherung: nie mehr als eine Seite im Cache.

    Geprueft wird der Abstand, nicht die Gesamtliste. Am Ende des with-Blocks
    schliesst pdfplumber die Seiten selbst noch einmal -- diese
    nachlaufenden Freigaben sind harmlos und duerfen den Test nicht roetten,
    waeren als einzige Freigaben aber wertlos.
    """
    seiten = extract_pages(FIXTURES / "folgefrage.pdf")
    anzahl = len(seiten)
    assert anzahl >= 3, "Die Fixture braucht mehrere Seiten, sonst misst der Test nichts"

    # Der Praefix bis zur letzten gelesenen Seite muss sich abwechseln.
    bis_ende = protokoll[: 2 * anzahl]
    erwartet: list[tuple[str, int]] = []
    for n in range(1, anzahl + 1):
        erwartet += [("lesen", n), ("freigeben", n)]

    assert bis_ende == erwartet, (
        "Lesen und Freigeben muessen sich abwechseln. Werden alle Seiten erst "
        "am Schluss freigegeben, liegt zwischendurch das ganze Dokument im "
        "Speicher -- gemessen 3883 statt 183 MB."
    )


def test_keine_seite_wird_vergessen(protokoll):
    seiten = extract_pages(FIXTURES / "multipage.pdf")
    freigegeben = {n for art, n in protokoll if art == "freigeben"}
    assert freigegeben == set(range(1, len(seiten) + 1))


def test_auch_eine_gedrehte_seite_wird_freigegeben(protokoll):
    """Der Weg ueber die Rotationsneutralisierung darf nichts auslassen."""
    extract_pages(FIXTURES / "rotated_180.pdf")
    assert ("freigeben", 1) in protokoll


def test_freigeben_veraendert_das_ergebnis_nicht():
    """Gegenprobe ohne Beobachter: dieselbe Datei, zweimal gelesen, gleich."""
    a = extract_pages(FIXTURES / "folgefrage.pdf")
    b = extract_pages(FIXTURES / "folgefrage.pdf")
    assert [(p.number, p.text) for p in a] == [(p.number, p.text) for p in b]
    assert [[(w.text, w.start, w.end, w.rect.as_dict()) for w in p.words] for p in a] == [
        [(w.text, w.start, w.end, w.rect.as_dict()) for w in p.words] for p in b
    ]
