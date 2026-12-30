"""Textextraktion mit Positionsdaten fuer die Zitat-Navigation.

Liefert pro Seite den Text und dazu jedes Wort mit seinem Zeichen-Offset im
Seitentext und seinem Rechteck. Damit laesst sich zu jedem Zeichenbereich - also
zu jedem Chunk - die zugehoerige Stelle im PDF markieren.

Vier Entwurfsentscheidungen, jede unten am betroffenen Code begruendet und durch
Tests in tests/test_extract.py und tests/test_spalten.py abgesichert:

* Der Seitentext wird *aus* der Wortliste erzeugt  -> _extract_page
* Rotation wird vor der Extraktion neutralisiert   -> _normalize_rotation
* Rechtecke sind normalisiert und CropBox-relativ   -> _extract_page
* Spalten werden nacheinander gelesen               -> app/pdf/spalten.py

Bibliothekswahl und verworfene Alternativen: docs/adr/0001-pdf-bibliothek.md
"""

from __future__ import annotations

import io
import logging
import threading
from collections.abc import Callable, Iterable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pdfplumber
from pypdf import PdfReader, PdfWriter
from pypdf.errors import PdfReadError

from app.pdf.spalten import Wortlage, lesereihenfolge

# Zeilenwechsel ab dieser Abweichung der Oberkante, in Punkt.
LINE_TOLERANCE = 3.0


class PdfExtractionError(Exception):
    """Das Dokument konnte nicht gelesen werden."""


class NoExtractableTextError(PdfExtractionError):
    """Das Dokument enthaelt keinen extrahierbaren Text (vermutlich ein Scan)."""


@dataclass(frozen=True, slots=True)
class Rect:
    """Rechteck, normalisiert auf 0..1 relativ zur CropBox, Ursprung oben links."""

    x: float
    y: float
    w: float
    h: float

    def as_dict(self) -> dict[str, float]:
        return {
            "x": round(self.x, 6),
            "y": round(self.y, 6),
            "w": round(self.w, 6),
            "h": round(self.h, 6),
        }


@dataclass(frozen=True, slots=True)
class Word:
    text: str
    start: int  # Zeichen-Offset im Seitentext, inklusive
    end: int    # Zeichen-Offset im Seitentext, exklusive
    line: int   # fortlaufender Zeilenindex innerhalb der Seite
    rect: Rect


@dataclass(frozen=True, slots=True)
class ExtractedPage:
    number: int  # 1-basiert
    rotation: int
    text: str
    words: tuple[Word, ...]

    def rects_for_span(self, start: int, end: int) -> tuple[Rect, ...]:
        """Rechtecke fuer einen Zeichenbereich, pro Zeile zu einem vereinigt."""
        if end <= start:
            return ()
        return merge_rects_by_line(
            w for w in self.words if w.start < end and w.end > start
        )


def rotate_rect(rect: Rect, rotation: int) -> Rect:
    """Dreht ein normalisiertes Rechteck aus dem ungedrehten in den Anzeigeraum.

    Die Normalisierung macht die Drehung zu reiner Koordinatenvertauschung -
    Seitenmasse spielen keine Rolle mehr.
    """
    r = rotation % 360
    if r == 90:
        return Rect(x=1.0 - (rect.y + rect.h), y=rect.x, w=rect.h, h=rect.w)
    if r == 180:
        return Rect(x=1.0 - (rect.x + rect.w), y=1.0 - (rect.y + rect.h),
                    w=rect.w, h=rect.h)
    if r == 270:
        return Rect(x=rect.y, y=1.0 - (rect.x + rect.w), w=rect.h, h=rect.w)
    return rect


def merge_rects_by_line(words: Iterable[Word]) -> tuple[Rect, ...]:
    """Fasst die Rechtecke je Zeile zu einem Rechteck zusammen.

    Ergebnis sind wenige saubere Zeilenrechtecke statt eines pro Wort.
    """
    by_line: dict[int, list[Rect]] = {}
    for w in words:
        by_line.setdefault(w.line, []).append(w.rect)
    merged: list[Rect] = []
    for line in sorted(by_line):
        rects = by_line[line]
        x0 = min(r.x for r in rects)
        y0 = min(r.y for r in rects)
        x1 = max(r.x + r.w for r in rects)
        y1 = max(r.y + r.h for r in rects)
        merged.append(Rect(x=x0, y=y0, w=x1 - x0, h=y1 - y0))
    return tuple(merged)


def clip_to_page(rect: Rect) -> Rect | None:
    """Beschneidet ein normalisiertes Rechteck auf den sichtbaren Bereich.

    Liegt es vollstaendig ausserhalb, kommt ``None`` zurueck.

    WARUM DAS NOETIG IST
    --------------------
    Eine CropBox blendet Inhalt aus, sie loescht ihn nicht. Druckmarken,
    Schnittzugaben oder ein abgeschnittener Fussbereich stehen weiterhin im
    PDF - der Betrachter zeigt sie nur nicht. pdfplumber liefert fuer solche
    Woerter Koordinaten ausserhalb der CropBox, und die Normalisierung macht
    daraus Werte ausserhalb von 0..1.

    Zwei Folgen, beide still:

    * Der Viewer zeichnet eine Markierung neben die Seite. Niemand sieht einen
      Fehler - man sieht einfach nichts.
    * Unsichtbarer Text wird zitierfaehig. Die Anwendung antwortet dann mit
      einem Beleg, den der Nutzer im PDF nicht finden kann, weil er dort nicht
      angezeigt wird. Das ist der schlimmere Fall: eine Antwort, die sich nicht
      nachpruefen laesst.

    Wer diese Pruefung entfernt, bekommt beides zurueck.

    Belegt durch: test_text_ausserhalb_der_cropbox_wird_nicht_indexiert
    """
    x0 = max(rect.x, 0.0)
    y0 = max(rect.y, 0.0)
    x1 = min(rect.x + rect.w, 1.0)
    y1 = min(rect.y + rect.h, 1.0)
    if x1 <= x0 or y1 <= y0:
        return None
    return Rect(x=x0, y=y0, w=x1 - x0, h=y1 - y0)


def _normalize_rotation(data: bytes) -> tuple[bytes, dict[int, int]]:
    """Setzt /Rotate aller Seiten auf 0 und meldet die urspruenglichen Winkel.

    WARUM DIESER SCHRITT NICHT ENTFERNT WERDEN DARF
    ------------------------------------------------
    pdfplumber liefert bei /Rotate 180 und 270 die Zeichen *innerhalb* der
    Woerter in umgekehrter Reihenfolge: aus "vorkommen." wird ".nemmokrov".
    Das ist kein Sortierproblem, sondern falscher Text. Ohne diesen Schritt
    landet bei jedem gedrehten Dokument Buchstabensalat im Suchindex - lautlos,
    weil nichts fehlschlaegt und die Seitenzahlen weiterhin stimmen.

    `extract_words(use_text_flow=True)` ist keine Alternative: es zerlegt bei
    gedrehten Seiten die Woerter in Einzelzeichen.

    Deshalb wird hier jede Seite auf /Rotate 0 gebracht. pdfplumber arbeitet
    dann immer auf einer ungedrehten Seite, wo es korrekt extrahiert. Die
    urspruenglichen Winkel werden zurueckgegeben, damit `rotate_rect` die
    Rechtecke anschliessend in den Anzeigeraum dreht - denn der Betrachter
    rendert die Seite gedreht.

    Der Preis ist ein pypdf-Round-Trip fuer jedes PDF, auch fuer ungedrehte.
    Das ist bewusst so: eine Fallunterscheidung waere ein zweiter Codepfad,
    und der haeufigere Pfad wuerde den selteneren decken.

    Belegt durch: test_rotation_aendert_den_text_nicht (alle vier Winkel
    muessen byte-identischen Text liefern).
    """
    try:
        reader = PdfReader(io.BytesIO(data))
        writer = PdfWriter()
        rotations: dict[int, int] = {}
        for index, page in enumerate(reader.pages):
            angle = int(page.rotation or 0) % 360
            rotations[index] = angle
            if angle:
                page.rotate(-angle)
            writer.add_page(page)
        buffer = io.BytesIO()
        writer.write(buffer)
        return buffer.getvalue(), rotations
    except (PdfReadError, ValueError, KeyError, AttributeError) as exc:
        raise PdfExtractionError("Das PDF konnte nicht gelesen werden") from exc


def _extract_page(page: Any, number: int, rotation: int) -> ExtractedPage:
    raw: Sequence[dict[str, Any]] = page.extract_words()

    # Normalisierungsbasis ist die CropBox, nicht page.width/page.height.
    #
    # pdfplumber gibt Wortkoordinaten relativ zur MediaBox aus und setzt auch
    # page.bbox auf die MediaBox - die CropBox wird schlicht ignoriert.
    # PDF-Betrachter (auch PDF.js) rendern aber die CropBox. Wer hier mit
    # page.width/page.height normalisiert, bekommt auf jedem beschnittenen PDF
    # ein Highlight, das um den CropBox-Versatz verschoben sitzt.
    #
    # Konvention nachgemessen: page.cropbox ist (x0, top, x1, bottom) mit
    # Ursprung oben links - dieselbe Konvention wie die Wortkoordinaten - und
    # ist bei gedrehten Seiten konsistent mitgedreht.
    #
    # Belegt durch: test_cropbox_versatz_verschiebt_die_rechtecke
    crop_x0, crop_top, crop_x1, crop_bottom = (float(v) for v in page.cropbox)
    crop_w = crop_x1 - crop_x0
    crop_h = crop_bottom - crop_top
    if crop_w <= 0 or crop_h <= 0:  # pragma: no cover - defekte Seitengeometrie
        raise PdfExtractionError(f"Seite {number} hat eine ungueltige Seitengeometrie")

    # Der Seitentext entsteht hier *aus* der Wortliste - es wird nicht
    # zusaetzlich page.extract_text() aufgerufen. Beide Ausgaben behandeln
    # Whitespace unterschiedlich; wer Text und Koordinaten aus zwei getrennten
    # Aufrufen zusammenfuehrt, bekommt Offsets, die meistens passen und
    # gelegentlich um ein paar Zeichen daneben liegen.
    #
    # Belegt durch: test_wort_offsets_zeigen_auf_denselben_text
    # Erst die sichtbaren Woerter bestimmen, dann daraus den Text aufbauen.
    # Die Reihenfolge ist wichtig: Wuerde unsichtbarer Text in den Seitentext
    # einfliessen und erst danach verworfen, waeren alle folgenden Offsets um
    # dessen Laenge verschoben.
    sichtbar: list[tuple[str, Rect]] = []
    zeilen: list[list[Wortlage]] = []
    prev_top: float | None = None
    for w in raw:
        roh = Rect(
            x=(float(w["x0"]) - crop_x0) / crop_w,
            y=(float(w["top"]) - crop_top) / crop_h,
            w=(float(w["x1"]) - float(w["x0"])) / crop_w,
            h=(float(w["bottom"]) - float(w["top"])) / crop_h,
        )
        beschnitten = clip_to_page(roh)
        if beschnitten is None:
            continue

        top = float(w["top"])
        if prev_top is None or abs(top - prev_top) > LINE_TOLERANCE:
            zeilen.append([])
            prev_top = top
        text = str(w["text"])
        # Die Lage im ungedrehten Raum: Bei /Rotate 90 liegen Spalten im
        # Anzeigeraum uebereinander, und niemand faende dort eine Gasse.
        zeilen[-1].append(
            Wortlage(
                text=text,
                x0=beschnitten.x,
                x1=beschnitten.x + beschnitten.w,
                nummer=len(sichtbar),
            )
        )
        sichtbar.append((text, rotate_rect(beschnitten, rotation)))

    words: list[Word] = []
    parts: list[str] = []
    offset = 0
    for line_index, zeile in enumerate(lesereihenfolge(zeilen)):
        for position, lage in enumerate(zeile):
            if parts:
                parts.append(" " if position else "\n")
                offset += 1
            text, rect = sichtbar[lage.nummer]
            words.append(
                Word(text=text, start=offset, end=offset + len(text),
                     line=line_index, rect=rect)
            )
            parts.append(text)
            offset += len(text)

    return ExtractedPage(
        number=number, rotation=rotation, text="".join(parts), words=tuple(words)
    )


def seitenzahl(source: Path | bytes) -> int:
    """Zaehlt die Seiten, ohne eine einzige zu extrahieren.

    Dafuer da, dass die Seitengrenze greifen kann, *bevor* die teure Arbeit
    beginnt. Gemessen an einem Geschaeftsbericht mit 318 Seiten und 8 MB:
    Zaehlen 0,27 s, der Rotations-Round-Trip in `_normalize_rotation` allein
    2,3 s, die vollstaendige Extraktion rund 70 s bei 3 GB Arbeitsspeicher.
    Ein Dokument abzulehnen, nachdem man es vollstaendig gelesen hat, ist
    teuer bezahlte Gruendlichkeit -- und auf einer offen erreichbaren Instanz
    eine Einladung.

    pypdf liest den Seitenbaum, nicht die Seiteninhalte; `len(reader.pages)`
    kostet deshalb kaum mehr als das Oeffnen.

    Wirft dieselben Fehler wie `extract_pages`, damit ein kaputtes oder
    verschluesseltes PDF seinen eigenen Code behaelt und nicht als
    "zu viele Seiten" durchgeht.
    """
    data = source if isinstance(source, bytes) else Path(source).read_bytes()
    try:
        reader = PdfReader(io.BytesIO(data), strict=False)
        if reader.is_encrypted:
            raise PdfExtractionError("Das PDF ist passwortgeschuetzt (encrypted)")
        return len(reader.pages)
    except PdfExtractionError:
        raise
    except Exception as exc:  # pypdf wirft sehr unterschiedliche Typen
        raise PdfExtractionError("Das PDF konnte nicht gelesen werden") from exc


logger = logging.getLogger(__name__)

#: Die Stelle, an der pdfminer fuer jeden Zeichenbefehl ein Layout-Objekt baut.
#: Klassenname und Methode stehen hier als Daten, damit der Test sie pruefen
#: kann, ohne das Patchen selbst nachzubauen.
GRAFIK_HAKEN = ("PDFPageAggregatorWithMarkedContent", "paint_path")

_grafik_sperre = threading.Lock()
_grafik_tiefe = 0
#: Die echte Methode, gesichert beim ersten Eintritt. Muss ausserhalb der
#: Funktion liegen: Zwei ueberlappende Laeufe wuerden sonst beide ein
#: "Original" sichern, und der zweite haette die bereits gepatchte Fassung
#: erwischt -- beim Aufraeumen bliebe der Patch dauerhaft stehen.
_grafik_original: Callable[..., Any] | None = None


@contextmanager
def _ohne_grafikobjekte() -> Iterator[bool]:
    """Unterdrueckt den Bau von Grafikobjekten waehrend der Extraktion.

    WARUM
    -----
    pdfminer legt fuer jeden Strich, jedes Rechteck und jede Kurve ein
    Layout-Objekt an, aus dem pdfplumber ein Dictionary mit rund zwanzig
    Schluesseln macht. `extract_words` liest davon **nichts** -- es braucht
    ausschliesslich `page.chars`. Bei einem Dokument mit 400 Seiten und viel
    Vektorgrafik sind das 480 000 Objekte, die gebaut und sofort verworfen
    werden.

    Gemessen an genau diesem Dokument: **69,3 gegen 52,9 Sekunden**, also
    rund ein Viertel der Laufzeit, bei identischem Fingerabdruck ueber alle
    Wortrechtecke, Zeichen-Offsets und Chunk-Texte.

    Das ist der einzige Beschleunigungsweg, der auf der Zielmaschine etwas
    bringt: Sie hat zwei Kerne, Parallelisierung ueber Prozesse scheidet damit
    aus (siehe E-31). Dieser Weg kostet weder einen zweiten Kern noch ein
    Megabyte.

    WAS DARAN HEIKEL IST
    --------------------
    Es greift in ein Interna von pdfplumber. Verschwindet die Klasse oder die
    Methode in einer kuenftigen Version, faellt die Beschleunigung **lautlos**
    weg -- die Ergebnisse bleiben richtig, nur dauert es wieder ein Viertel
    laenger. Genau diese Sorte stiller Verlust hat in diesem Projekt schon
    mehrfach Zeit gekostet (F-20, F-28, F-29). Deshalb zwei Massnahmen:

    * Zur Laufzeit wird **nicht** abgebrochen. Ein Dokument wegen einer
      entfallenen Optimierung nicht einzulesen, waere absurd. Stattdessen eine
      Warnung ins Log, und es laeuft wie zuvor.
    * `test_grafikobjekte.py` besteht darauf, dass der Haken existiert und
      wirkt. Faellt er weg, ist der Test rot -- nicht der Betrieb.

    WARUM SPERRE UND ZAEHLER
    ------------------------
    Das Einlesen laeuft als Hintergrundaufgabe in einem Threadpool; zwei
    Dokumente koennen sich ueberlappen. Ohne Zaehler wuerde der zuerst fertige
    Lauf den Haken entfernen, waehrend der zweite noch extrahiert -- und ohne
    Sperre koennte der zweite Lauf die bereits gepatchte Fassung als
    "Original" sichern und sie beim Aufraeumen dauerhaft stehenlassen.

    Liefert True, wenn der Haken gegriffen hat.
    """
    global _grafik_tiefe, _grafik_original

    klasse = getattr(pdfplumber.page, GRAFIK_HAKEN[0], None)
    if klasse is None or not hasattr(klasse, GRAFIK_HAKEN[1]):
        logger.warning(
            "pdfplumber kennt %s.%s nicht mehr -- die Extraktion baut wieder "
            "Grafikobjekte und dauert etwa ein Viertel laenger. Siehe E-31.",
            *GRAFIK_HAKEN,
        )
        yield False
        return

    with _grafik_sperre:
        if _grafik_tiefe == 0:
            _grafik_original = getattr(klasse, GRAFIK_HAKEN[1])
            setattr(klasse, GRAFIK_HAKEN[1], lambda self, *a, **k: None)
        _grafik_tiefe += 1
    try:
        yield True
    finally:
        with _grafik_sperre:
            _grafik_tiefe -= 1
            if _grafik_tiefe == 0 and _grafik_original is not None:
                setattr(klasse, GRAFIK_HAKEN[1], _grafik_original)
                _grafik_original = None


def extract_pages(
    source: Path | bytes,
    *,
    on_page: Callable[[int, int], None] | None = None,
) -> tuple[ExtractedPage, ...]:
    """Liest ein PDF und liefert Seitentext samt Wortpositionen.

    Wirft NoExtractableTextError, wenn keine Seite Text enthaelt - das deckt
    gescannte Dokumente ab, fuer die kein OCR vorgesehen ist.

    Waehrend der Extraktion werden Grafikobjekte nicht gebaut -- sie werden
    nicht gelesen und kosten rund ein Viertel der Laufzeit. Begruendung und
    Messwerte in :func:`_ohne_grafikobjekte`.

    ``on_page`` wird nach jeder Seite mit (fertige Seiten, Seiten insgesamt)
    gerufen. Damit kann der Aufrufer Fortschritt melden, ohne die Schleife
    selbst zu fuehren. Ein Fehler im Rueckruf bricht die Extraktion ab - er
    gehoert dem Aufrufer, und stilles Schlucken wuerde einen stehenden
    Fortschrittsbalken erzeugen, dessen Ursache niemand findet.
    """
    data = source if isinstance(source, bytes) else Path(source).read_bytes()
    upright, rotations = _normalize_rotation(data)

    try:
        with _ohne_grafikobjekte(), pdfplumber.open(io.BytesIO(upright)) as pdf:
            gesamt = len(pdf.pages)
            erledigt: list[ExtractedPage] = []
            for number, page in enumerate(pdf.pages, start=1):
                erledigt.append(
                    _extract_page(page, number, rotations.get(number - 1, 0))
                )
                # pdfplumber haelt Layout und Objekte jeder angefassten Seite
                # in zwischengespeicherten Eigenschaften. Ohne dieses close()
                # liegt am Ende das gesamte Dokument im Speicher.
                #
                # Gemessen an einem Dokument mit 318 Seiten und viel
                # Vektorgrafik: 3883 MB Spitze ohne, 183 MB mit - Faktor 21.
                # An einem reinen Textdokument mit 200 Seiten: 498 gegen
                # 59 MB. Beides war bei gleicher Laufzeit eher schneller, und
                # das Ergebnis ist nachweislich unveraendert: gleicher
                # Fingerabdruck ueber alle Wortrechtecke, Zeichen-Offsets und
                # Chunk-Texte, geprueft auf allen Fixtures und am schweren
                # Dokument.
                #
                # `close()` ist genau `flush_cache()` + `get_textmap`-Leerung.
                # Es ist hier gefahrlos, weil jede Seite danach nie wieder
                # angefasst wird - alles Gebrauchte steht in `erledigt`.
                page.close()
                if on_page is not None:
                    on_page(number, gesamt)
            pages = tuple(erledigt)
    except PdfExtractionError:
        raise
    except Exception as exc:  # pdfminer wirft sehr unterschiedliche Typen
        raise PdfExtractionError("Das PDF konnte nicht gelesen werden") from exc

    if not any(p.text.strip() for p in pages):
        raise NoExtractableTextError("Das PDF enthaelt keinen extrahierbaren Text")
    return pages
