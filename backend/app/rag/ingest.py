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
from collections.abc import Callable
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

# Je Insert in `chunks`. Die Datenbank bricht eine Anweisung nach acht Sekunden
# ab, und jede Zeile bringt einen Vektor mit 1536 Zahlen mit, rund 35 kB JSON.
# Ein Bericht mit 355 Seiten in einem Insert ist daran gescheitert (F-62).
SPEICHER_PAKET = 100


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
        _set_status(service, source_id, "failed", error_code=str(exc.code),
                    **FORTSCHRITT_LEER)
        raise
    except Exception:
        logger.exception("Einlesen von %s fehlgeschlagen", source_id)
        _set_status(service, source_id, "failed",
                    error_code=str(ErrorCode.INGESTION_FAILED), **FORTSCHRITT_LEER)
        raise IngestionError(ErrorCode.INGESTION_FAILED) from None

    # `page_count` wird hier ein zweites Mal gesetzt, obwohl `_run` es bereits
    # frueh schreibt. Das ist keine Doppelung zum Wegraeumen: Der fruehe Wert
    # kommt von pypdf (Seitenbaum), dieser von pdfplumber (tatsaechlich
    # extrahierte Seiten). Weichen beide ab, gilt der zweite.
    _set_status(service, source_id, "ready", page_count=result.page_count,
                error_code=None, **FORTSCHRITT_LEER)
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

    fortschritt = Fortschritt(service, source_id)

    # Die Seitenzahl steht jetzt fest und wird gleich gesetzt, nicht erst am
    # Ende beim Statuswechsel: Ohne sie gibt es keinen Nenner fuer den Balken.
    _set_status(service, source_id, "processing", page_count=seiten)

    fortschritt.phase("lesen", seiten)
    pages = _extract(data, on_page=fortschritt.melden)

    chunks = chunk_document(
        pages,
        max_chars=settings.chunk_max_chars,
        overlap_chars=settings.chunk_overlap_chars,
    )
    if not chunks:
        raise IngestionError(ErrorCode.NO_EXTRACTABLE_TEXT)

    fortschritt.phase("einbetten", len(chunks))
    vectors = _embed([c.content for c in chunks], settings, on_batch=fortschritt.melden)

    fortschritt.phase("speichern", len(chunks))
    # Zu jedem Vektor gehoert die Angabe, aus welchem Vektorraum er stammt.
    # Sie wird hier einmal bestimmt, damit alle Zeilen eines Laufs dieselbe
    # tragen -- auch wenn jemand waehrenddessen die Konfiguration umstellt.
    kennung = embedding_kennung(settings)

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
    _speichern(service, source_id, rows, on_batch=fortschritt.melden)

    return IngestionResult(
        source_id=source_id, page_count=len(pages), chunk_count=len(chunks)
    )


def _speichern(
    service: Client,
    source_id: str,
    rows: list[dict[str, object]],
    *,
    on_batch: Callable[[int, int], None],
) -> None:
    """Ersetzt die Chunks einer Quelle, in Paketen.

    Waehrend des Speicherns liegt damit ein halbes Dokument in der Datenbank.
    Die Suche findet es nicht: `match_chunks` nimmt nur Quellen, die `ready`
    sind. Das Aufraeumen nach einem Fehler ist deshalb Ordnung und keine
    Schutzmassnahme -- es darf scheitern, und der urspruengliche Fehler geht
    in jedem Fall nach oben.
    """
    # Ein erneuter Lauf darf keine Dubletten hinterlassen. Der Unique-Index auf
    # (source_id, chunk_index) wuerde das abfangen, aber mit einem technischen
    # Fehler statt eines sauberen Ergebnisses.
    _chunks_loeschen(service, source_id)
    try:
        for start in range(0, len(rows), SPEICHER_PAKET):
            service.table("chunks").insert(rows[start : start + SPEICHER_PAKET]).execute()
            on_batch(min(start + SPEICHER_PAKET, len(rows)), len(rows))
    except Exception:
        try:
            _chunks_loeschen(service, source_id)
        except Exception:
            logger.exception("Chunks von %s konnten nicht aufgeraeumt werden", source_id)
        raise


def _chunks_loeschen(service: Client, source_id: str) -> None:
    service.table("chunks").delete().eq("source_id", source_id).execute()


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


def _extract(data: bytes, *, on_page: Callable[[int, int], None] | None = None):
    """Uebersetzt Bibliotheksfehler in fachliche Codes.

    pdfminer wirft sehr unterschiedliche Typen; nach aussen darf davon nichts
    sichtbar werden - weder als Klassenname noch als Dateipfad.
    """
    try:
        return extract_pages(data, on_page=on_page)
    except NoExtractableTextError:
        raise IngestionError(ErrorCode.NO_EXTRACTABLE_TEXT) from None
    except PdfExtractionError as exc:
        raise IngestionError(_code_fuer(exc)) from None


def _embed(
    texts: list[str],
    settings: Settings,
    *,
    on_batch: Callable[[int, int], None] | None = None,
) -> list[list[float]]:
    """``on_batch`` wird nach jedem Stapel mit (fertig, insgesamt) gerufen.

    Nach dem Stapel, nicht nach jedem Text: Der Anbieter bettet 64 Stueck in
    einem Aufruf ein, feiner laesst sich der Fortschritt gar nicht beobachten.
    """
    model = get_embeddings(settings)
    vectors: list[list[float]] = []
    try:
        for start in range(0, len(texts), EMBED_BATCH):
            vectors.extend(model.embed_documents(texts[start : start + EMBED_BATCH]))
            if on_batch is not None:
                on_batch(min(start + EMBED_BATCH, len(texts)), len(texts))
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


class Fortschritt:
    """Schreibt den Fortschritt einer Phase - gedrosselt und monoton.

    Gedrosselt, weil ein Schreibvorgang je Seite bei 318 Seiten 318 Fahrten
    zur Datenbank waeren; das kostet mehr Zeit, als der Balken an Geduld
    einbringt. Geschrieben wird rund zwanzigmal je Phase, also alle 5 Prozent,
    und in jedem Fall der letzte Stand. Die Oberflaeche fragt ohnehin nur
    sekuendlich nach.

    Monoton, weil ein Balken, der zurueckspringt, schlimmer ist als keiner.

    Ein fehlgeschlagener Schreibvorgang darf das Einlesen nicht abbrechen: Ein
    Dokument wegen einer misslungenen Fortschrittsmeldung zu verlieren, waere
    grotesk. Deshalb faengt diese Klasse ihre Fehler selbst - und nur deshalb
    darf `extract_pages` Fehler aus dem Rueckruf nach oben durchlassen.
    """

    #: Rund alle 5 Prozent, aber nie oefter als jede Einheit.
    SCHRITTE = 20

    def __init__(self, service: Client, source_id: str) -> None:
        self._service = service
        self._source_id = source_id
        self._zuletzt = 0

    def phase(self, name: str, gesamt: int | None = None) -> None:
        """Beginnt eine Phase. Setzt Name und Zaehler in *einem* Schreibvorgang.

        Getrennte Schreibvorgaenge wuerden der Oberflaeche fuer einen Moment
        den neuen Namen mit dem alten Zaehlerstand zeigen - also einen Balken,
        der zur falschen Phase gehoert.
        """
        self._zuletzt = 0
        self._schreiben({"phase": name, "phase_fertig": 0, "phase_gesamt": gesamt})

    def melden(self, fertig: int, gesamt: int) -> None:
        schwelle = max(1, gesamt // self.SCHRITTE)
        if fertig < gesamt and fertig - self._zuletzt < schwelle:
            return
        if fertig <= self._zuletzt:
            return
        self._zuletzt = fertig
        self._schreiben({"phase_fertig": fertig, "phase_gesamt": gesamt})

    def _schreiben(self, payload: dict[str, object]) -> None:
        try:
            self._service.table("sources").update(payload).eq(
                "id", self._source_id
            ).execute()
        except Exception:
            logger.warning(
                "Fortschritt von %s konnte nicht geschrieben werden",
                self._source_id,
                exc_info=True,
            )


#: Zuruecksetzen der Fortschrittsanzeige. Gehoert in jeden Endstatus, sonst
#: zeigt die Oberflaeche den Balken einer laengst beendeten Phase weiter.
FORTSCHRITT_LEER: dict[str, object] = {
    "phase": None,
    "phase_fertig": None,
    "phase_gesamt": None,
}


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
