"""Liest ein PDF in einem eigenen Prozess, mit Speicher- und Zeitgrenze.

Ein PDF von wenigen Kilobyte kann ausgepackt Hunderttausende Zeichen enthalten,
und fuer jedes legt pdfminer ein Objekt an. Gemessen: 5,7 KiB auf einer Seite
brauchten 961 MB. Seitengrenze und Dateigroesse sehen davon nichts, und Python
kann einen laufenden Thread weder begrenzen noch abbrechen. Einen Prozess schon.
Stirbt er, scheitert ein Dokument und nicht der Server (F-63).

Der Prozess bekommt die Schluessel der Anwendung nicht in seine Umgebung, und
zurueck kommen JSON und kein Pickle: Er verarbeitet fremde Dateien.

Zerlegt wird ebenfalls dort. Der Server sieht damit nie die Wortlisten eines
Dokuments, sondern hoechstens ``max_chunks`` fertige Textstellen.
"""

from __future__ import annotations

import json
import os
import re
import signal
import subprocess
import sys
import threading
from collections.abc import Callable
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from app.pdf.chunking import Chunk, chunk_document
from app.pdf.extract import (
    NoExtractableTextError,
    PdfExtractionError,
    Rect,
    extract_pages,
    seitenzahl,
)

#: Das Verzeichnis, in dem das Paket ``app`` liegt. Ausdruecklich gesetzt, damit
#: der Prozess denselben Code laedt wie der Server und nicht den einer zweiten
#: Installation.
WURZEL = Path(__file__).resolve().parents[2]

#: Laengste Zeile, die der Server vom Leser annimmt. Ein Bericht mit 355 Seiten
#: kommt auf rund 4 MB.
MAX_ANTWORT = 32 * 1024 * 1024

#: Kommt dem Leser erst zugute, wenn er gescheitert ist. Ist sein Speicher voll,
#: reicht es sonst nicht einmal mehr, das zu melden.
MELDERESERVE = 32 * 1024 * 1024

#: So endet ein Prozess, der am Dokument gescheitert ist, ohne es noch melden zu
#: koennen. SIGKILL fehlt mit Absicht: Das kommt von aussen, etwa wenn dem
#: Rechner der Speicher ausgeht, und dann hilft ein zweiter Versuch.
AM_DOKUMENT_GESTORBEN = {-signal.SIGSEGV, -signal.SIGABRT, -signal.SIGXCPU}


class PdfAbgelehntError(Exception):
    """Es liegt am Dokument. ``code`` ist ein Wert aus ``app.errors.ErrorCode``."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True, slots=True)
class Grenzen:
    max_seiten: int
    max_chunks: int
    chunk_max_chars: int
    chunk_overlap_chars: int
    speicher_mb: int
    sekunden: int


@dataclass(frozen=True, slots=True)
class Gelesen:
    seiten: int
    chunks: tuple[Chunk, ...]


def pdf_lesen(
    data: bytes,
    grenzen: Grenzen,
    *,
    on_start: Callable[[int], None],
    on_page: Callable[[int, int], None],
) -> Gelesen:
    """Startet den Leser und wartet auf ihn.

    ``on_start`` bekommt die Seitenzahl, sobald sie feststeht und bevor die
    erste Seite gelesen wird. ``on_page`` wird nach jeder Seite gerufen. Ein
    Fehler in einem der beiden beendet den Leser und geht nach oben.
    """
    prozess = subprocess.Popen(
        [sys.executable, "-P", "-m", "app.pdf.leser", json.dumps(asdict(grenzen))],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        env={"PYTHONPATH": str(WURZEL)},
    )
    abgelaufen = threading.Event()

    def abbrechen() -> None:
        abgelaufen.set()
        prozess.kill()

    uhr = threading.Timer(grenzen.sekunden, abbrechen)
    uhr.daemon = True
    uhr.start()
    try:
        _hineinreichen(prozess, data)
        while (nachricht := _nachricht(prozess)) is not None:
            if "seite" in nachricht:
                on_page(*nachricht["seite"])
            elif "seiten" in nachricht:
                on_start(nachricht["seiten"])
            elif "abgelehnt" in nachricht:
                raise PdfAbgelehntError(nachricht["abgelehnt"])
            else:
                return _auspacken(nachricht["gelesen"])
        ende = prozess.wait()
        if abgelaufen.is_set() or ende in AM_DOKUMENT_GESTORBEN:
            raise PdfAbgelehntError("pdf_too_complex")
        raise RuntimeError(f"Der PDF-Leser endete ohne Ergebnis, Rueckgabewert {ende}")
    finally:
        uhr.cancel()
        prozess.kill()
        prozess.wait()
        prozess.stdout.close()


def _hineinreichen(prozess: subprocess.Popen[bytes], data: bytes) -> None:
    try:
        with prozess.stdin as hinein:
            hinein.write(data)
    except BrokenPipeError:
        pass  # Der Leser ist schon tot. Warum, sagt gleich sein Rueckgabewert.


def _nachricht(prozess: subprocess.Popen[bytes]) -> dict[str, Any] | None:
    """Die naechste Zeile des Lesers, oder None, wenn keine ganze mehr kommt."""
    zeile = prozess.stdout.readline(MAX_ANTWORT + 1)
    if len(zeile) > MAX_ANTWORT:
        raise PdfAbgelehntError("pdf_too_complex")
    return json.loads(zeile) if zeile.endswith(b"\n") else None


def _einpacken(gelesen: Gelesen) -> dict[str, Any]:
    return {
        "seiten": gelesen.seiten,
        "chunks": [
            [c.page_number, c.chunk_index, c.content, c.char_start, c.char_end,
             [[r.x, r.y, r.w, r.h] for r in c.rects]]
            for c in gelesen.chunks
        ],
    }


def _auspacken(roh: dict[str, Any]) -> Gelesen:
    return Gelesen(
        seiten=roh["seiten"],
        chunks=tuple(
            Chunk(seite, index, text, start, ende, tuple(Rect(*r) for r in rects))
            for seite, index, text, start, ende, rects in roh["chunks"]
        ),
    )


# --- ab hier laeuft alles im eigenen Prozess --------------------------------


def _lesen(
    data: bytes, grenzen: Grenzen, melden: Callable[[dict[str, Any]], None]
) -> Gelesen:
    try:
        # Die Seitengrenze zuerst, vor jeder teuren Arbeit: Die Zahl steht im
        # Seitenbaum. Gemessen an 318 Seiten: 0,27 s gegen rund 70 s.
        anzahl = seitenzahl(data)
        if anzahl > grenzen.max_seiten:
            raise PdfAbgelehntError("too_many_pages")
        melden({"seiten": anzahl})
        seiten = extract_pages(
            data, on_page=lambda fertig, gesamt: melden({"seite": [fertig, gesamt]})
        )
    except NoExtractableTextError:
        raise PdfAbgelehntError("no_extractable_text") from None
    except PdfExtractionError as exc:
        verschluesselt = "encrypt" in str(exc).lower()
        raise PdfAbgelehntError(
            "pdf_encrypted" if verschluesselt else "pdf_unreadable"
        ) from None

    chunks = chunk_document(
        seiten,
        max_chars=grenzen.chunk_max_chars,
        overlap_chars=grenzen.chunk_overlap_chars,
    )
    if not chunks:
        raise PdfAbgelehntError("no_extractable_text")
    if len(chunks) > grenzen.max_chunks:
        raise PdfAbgelehntError("pdf_too_complex")
    return Gelesen(seiten=len(seiten), chunks=chunks)


def _speicher_war_knapp(grenze: int) -> bool:
    """Hat der Prozess mehr als die Haelfte seines Speichers gebraucht?

    Am Fehler selbst ist Speichermangel nicht zu erkennen: Je nach Stelle kommt
    ein ``MemoryError``, ein ``SystemError`` oder eine Ausnahme von pdfplumber,
    die ihn verdeckt. Ohne diese Pruefung hiesse es, die Datei sei beschaedigt.
    """
    status = Path("/proc/self/status").read_text()
    spitze = re.search(r"^VmPeak:\s+(\d+) kB", status, re.MULTILINE)
    return spitze is not None and int(spitze[1]) * 1024 > grenze / 2


def _hauptprogramm() -> None:
    import resource

    grenzen = Grenzen(**json.loads(sys.argv[1]))
    speicher = grenzen.speicher_mb * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (speicher, speicher + MELDERESERVE))
    # Greift nur, wenn der Server selbst weg ist und niemand mehr abbricht.
    resource.setrlimit(resource.RLIMIT_CPU, (grenzen.sekunden, grenzen.sekunden + 5))

    # Auf der Standardausgabe liegt das Protokoll. Was eine Bibliothek dort
    # hinschreibt, landet auf der Fehlerausgabe.
    hinaus = os.fdopen(os.dup(1), "wb")
    os.dup2(2, 1)

    def melden(nachricht: dict[str, Any]) -> None:
        hinaus.write(json.dumps(nachricht).encode() + b"\n")
        hinaus.flush()

    try:
        melden({"gelesen": _einpacken(_lesen(sys.stdin.buffer.read(), grenzen, melden))})
    except Exception as exc:
        resource.setrlimit(resource.RLIMIT_AS, (speicher + MELDERESERVE,) * 2)
        code = exc.code if isinstance(exc, PdfAbgelehntError) else None
        if code in (None, "pdf_unreadable") and _speicher_war_knapp(speicher):
            code = "pdf_too_complex"
        if code is None:
            raise
        melden({"abgelehnt": code})


if __name__ == "__main__":
    _hauptprogramm()
