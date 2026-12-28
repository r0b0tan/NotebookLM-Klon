"""Einlesen einer hochgeladenen Quelle: PDF -> Seiten -> Chunks -> Embeddings.

Der Ablauf laeuft bewusst ueber den Service-Client. Nutzer duerfen `chunks`
und den Status einer Quelle nicht selbst schreiben - sonst koennte jemand
Textstellen in den Index legen, die so nicht im PDF stehen, und sich damit
Belege fuer frei erfundene Antworten bauen. Die Zugehoerigkeit der Quelle ist
zu diesem Zeitpunkt bereits geprueft (Upload-Handler).

Der Status ist die einzige Verbindung zur Oberflaeche: `processing` waehrend
des Laufs, danach `ready` oder `failed` mit fachlichem Fehlercode. Ein Lauf
darf nie ohne gesetzten Endstatus enden - sonst haengt die Anzeige fuer immer
auf 'wird verarbeitet'.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

from supabase import Client

from app.config import Settings
from app.errors import ErrorCode
from app.pdf.chunking import chunk_document
from app.pdf.extract import (
    NoExtractableTextError,
    PdfExtractionError,
    extract_pages,
    seitenzahl,
)
from app.rag.llm import embedding_kennung, get_embeddings

logger = logging.getLogger(__name__)

# Je Aufruf an das Embedding-Modell. Gross genug, um Netzwerk-Overhead zu
# sparen, klein genug, um nicht an Token-Grenzen zu laufen.
EMBED_BATCH = 64


class IngestionError(Exception):
    """Fachlich abgewiesen - mit Code fuer die Oberflaeche."""

    def __init__(self, code: ErrorCode) -> None:
        super().__init__(str(code))
        self.code = code


@dataclass(frozen=True, slots=True)
class IngestionResult:
    source_id: str
    page_count: int
    chunk_count: int


def ingest_source(
    *,
    service: Client,
    settings: Settings,
    source_id: str,
    notebook_id: str,
    storage_path: str,
) -> IngestionResult:
    """Liest eine Quelle ein und setzt ihren Status.

    Wirft :class:`IngestionError` mit fachlichem Code. Der Status in der
    Datenbank ist danach in jedem Fall gesetzt.
    """
    _set_status(service, source_id, "processing")
    try:
        result = _run(
            service=service,
            settings=settings,
            source_id=source_id,
            notebook_id=notebook_id,
            storage_path=storage_path,
        )
    except IngestionError as exc:
        _set_status(service, source_id, "failed", error_code=str(exc.code))
        raise
    except Exception:
        logger.exception("Einlesen von %s fehlgeschlagen", source_id)
        _set_status(service, source_id, "failed", error_code=str(ErrorCode.INGESTION_FAILED))
        raise IngestionError(ErrorCode.INGESTION_FAILED) from None

    _set_status(service, source_id, "ready", page_count=result.page_count, error_code=None)
    return result


def _run(
    *,
    service: Client,
    settings: Settings,
    source_id: str,
    notebook_id: str,
    storage_path: str,
) -> IngestionResult:
    data = _download(service, settings, storage_path)

    # Die Seitengrenze zuerst, und zwar vor jeder teuren Arbeit.
    #
    # Hier stand die Pruefung frueher *nach* `_extract`, mit der Begruendung,
    # die Seitenzahl stehe nicht in den ersten Bytes. Das stimmt, trifft aber
    # nicht zu, was es begruendete: Sie steht im Seitenbaum und ist nach dem
    # Oeffnen da, ohne dass eine Seite gelesen wird. Gemessen an einem
    # Geschaeftsbericht mit 318 Seiten: Zaehlen 0,27 s gegen rund 70 s und
    # 3 GB Arbeitsspeicher fuer den Weg ueber die vollstaendige Extraktion --
    # und am Ende dieselbe Ablehnung.
    seiten = _seitenzahl(data)
    if seiten > settings.max_pages_per_pdf:
        raise IngestionError(ErrorCode.TOO_MANY_PAGES)

    pages = _extract(data)

    chunks = chunk_document(
        pages,
        max_chars=settings.chunk_max_chars,
        overlap_chars=settings.chunk_overlap_chars,
    )
    if not chunks:
        raise IngestionError(ErrorCode.NO_EXTRACTABLE_TEXT)

    vectors = _embed([c.content for c in chunks], settings)
    # Zu jedem Vektor gehoert die Angabe, aus welchem Vektorraum er stammt.
    # Sie wird hier einmal bestimmt, damit alle Zeilen eines Laufs dieselbe
    # tragen -- auch wenn jemand waehrenddessen die Konfiguration umstellt.
    kennung = embedding_kennung(settings)

    # Ein erneuter Lauf darf keine Dubletten hinterlassen. Der Unique-Index auf
    # (source_id, chunk_index) wuerde das abfangen, aber mit einem technischen
    # Fehler statt eines sauberen Ergebnisses.
    service.table("chunks").delete().eq("source_id", source_id).execute()

    rows = [
        {
            "source_id": source_id,
            # Denormalisiert, damit Suche und RLS-Policy ohne Join auskommen.
            "notebook_id": notebook_id,
            "page_number": c.page_number,
            "chunk_index": c.chunk_index,
            "content": c.content,
            "char_start": c.char_start,
            "char_end": c.char_end,
            # Alles, was der Viewer zum Markieren braucht: normalisiert,
            # CropBox-relativ, Drehung bereits eingerechnet.
            "rects": [r.as_dict() for r in c.rects],
            "embedding": vector,
            # Ohne diese Angabe lehnt die Datenbank die Zeile ab: Die Spalte
            # ist `not null` und hat bewusst keinen Default.
            "embedding_model": kennung,
        }
        for c, vector in zip(chunks, vectors, strict=True)
    ]
    service.table("chunks").insert(rows).execute()

    return IngestionResult(
        source_id=source_id, page_count=len(pages), chunk_count=len(chunks)
    )


def _download(service: Client, settings: Settings, storage_path: str) -> bytes:
    try:
        return service.storage.from_(settings.supabase_storage_bucket).download(
            storage_path
        )
    except Exception:
        logger.exception("Datei %s nicht lesbar", storage_path)
        raise IngestionError(ErrorCode.UPLOAD_FAILED) from None


def _seitenzahl(data: bytes) -> int:
    """Wie `_extract`, nur fuer die Seitenzahl: Bibliotheksfehler werden
    in fachliche Codes uebersetzt, damit ein kaputtes oder verschluesseltes
    PDF seinen eigenen Code behaelt."""
    try:
        return seitenzahl(data)
    except PdfExtractionError as exc:
        raise IngestionError(_code_fuer(exc)) from None


def _code_fuer(exc: PdfExtractionError) -> ErrorCode:
    text = str(exc).lower()
    if "password" in text or "encrypt" in text:
        return ErrorCode.PDF_ENCRYPTED
    return ErrorCode.PDF_UNREADABLE


def _extract(data: bytes):
    """Uebersetzt Bibliotheksfehler in fachliche Codes.

    pdfminer wirft sehr unterschiedliche Typen; nach aussen darf davon nichts
    sichtbar werden - weder als Klassenname noch als Dateipfad.
    """
    try:
        return extract_pages(data)
    except NoExtractableTextError:
        raise IngestionError(ErrorCode.NO_EXTRACTABLE_TEXT) from None
    except PdfExtractionError as exc:
        raise IngestionError(_code_fuer(exc)) from None


def _embed(texts: list[str], settings: Settings) -> list[list[float]]:
    model = get_embeddings(settings)
    vectors: list[list[float]] = []
    try:
        for start in range(0, len(texts), EMBED_BATCH):
            vectors.extend(model.embed_documents(texts[start : start + EMBED_BATCH]))
    except Exception:
        logger.exception("Embeddings konnten nicht erzeugt werden")
        raise IngestionError(ErrorCode.EMBEDDING_FAILED) from None

    if len(vectors) != len(texts):
        raise IngestionError(ErrorCode.EMBEDDING_FAILED)
    for vector in vectors:
        if len(vector) != settings.embedding_dimensions:
            # Sonst lehnt die Datenbank den Insert mit einem technischen Fehler
            # ab. Hier ist noch klar, woran es lag: Modell und Spalte passen
            # nicht zusammen.
            logger.error(
                "Embedding hat %d Dimensionen, erwartet sind %d",
                len(vector),
                settings.embedding_dimensions,
            )
            raise IngestionError(ErrorCode.EMBEDDING_FAILED)
    return vectors


def _set_status(
    service: Client,
    source_id: str,
    status: str,
    **extra: object,
) -> None:
    payload: dict[str, object] = {"status": status}
    payload.update(extra)
    try:
        service.table("sources").update(payload).eq("id", source_id).execute()
    except Exception:
        # Darf den Ablauf nicht zusaetzlich sprengen, muss aber sichtbar sein:
        # eine Quelle ohne Endstatus haengt in der Oberflaeche fest.
        logger.exception("Status von %s konnte nicht auf %s gesetzt werden",
                         source_id, status)
