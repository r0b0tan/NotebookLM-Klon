"""Fachliche Fehlercodes.

Nach aussen geht ein stabiler Code und ein verstaendlicher deutscher Satz.
Bibliotheks- und Systemdetails bleiben im Log: eine Fehlermeldung soll dem
Nutzer helfen, nicht einem Angreifer.
"""

from __future__ import annotations

from enum import StrEnum

from fastapi import HTTPException, status


class ErrorCode(StrEnum):
    NOT_FOUND = "not_found"
    TITLE_EMPTY = "title_empty"
    TITLE_TOO_LONG = "title_too_long"
    FILENAME_EMPTY = "filename_empty"
    FILENAME_TOO_LONG = "filename_too_long"
    NOT_A_PDF = "not_a_pdf"
    FILE_TOO_LARGE = "file_too_large"
    EMPTY_FILE = "empty_file"
    TOO_MANY_PAGES = "too_many_pages"
    PDF_UNREADABLE = "pdf_unreadable"
    PDF_ENCRYPTED = "pdf_encrypted"
    PDF_TOO_COMPLEX = "pdf_too_complex"
    NO_EXTRACTABLE_TEXT = "no_extractable_text"
    UPLOAD_FAILED = "upload_failed"
    UPLOAD_LIMIT_REACHED = "upload_limit_reached"
    DELETE_FAILED = "delete_failed"
    NOTEBOOK_DELETE_FAILED = "notebook_delete_failed"
    DUPLICATE_SOURCE = "duplicate_source"
    EMBEDDING_FAILED = "embedding_failed"
    INGESTION_FAILED = "ingestion_failed"
    INGESTION_INTERRUPTED = "ingestion_interrupted"
    EMBEDDINGS_OUTDATED = "embeddings_outdated"
    NOT_RETRYABLE = "not_retryable"
    RETRY_POINTLESS = "retry_pointless"
    # Fragebetrieb
    NO_SOURCES = "no_sources"
    SOURCES_NOT_READY = "sources_not_ready"
    NO_RELEVANT_PASSAGE = "no_relevant_passage"
    STALE_EMBEDDINGS = "stale_embeddings"
    NOT_IN_PASSAGES = "not_in_passages"
    NO_VALID_CITATION = "no_valid_citation"
    QUESTION_EMPTY = "question_empty"
    QUESTION_TOO_LONG = "question_too_long"
    QUESTION_LIMIT_REACHED = "question_limit_reached"
    ANSWER_FAILED = "answer_failed"



#: Fehler, an denen ein zweiter Versuch nichts aendert.
#:
#: Sie beschreiben eine Eigenschaft des Dokuments, nicht eine Stoerung beim
#: Verarbeiten. Ein erneutes Einlesen liefert zwangslaeufig denselben Code --
#: es kostet nur Zeit und Arbeitsspeicher. Alles, was hier *nicht* steht, gilt
#: als voruebergehend und darf wiederholt werden.
DAUERHAFTE_FEHLER: frozenset[ErrorCode] = frozenset(
    {
        ErrorCode.NOT_A_PDF,
        ErrorCode.FILE_TOO_LARGE,
        ErrorCode.EMPTY_FILE,
        ErrorCode.TOO_MANY_PAGES,
        ErrorCode.PDF_UNREADABLE,
        ErrorCode.PDF_ENCRYPTED,
        ErrorCode.PDF_TOO_COMPLEX,
        ErrorCode.NO_EXTRACTABLE_TEXT,
    }
)

MESSAGES: dict[ErrorCode, str] = {
    ErrorCode.NOT_FOUND: "Nicht gefunden.",
    ErrorCode.TITLE_EMPTY: "Bitte einen Titel eingeben.",
    ErrorCode.TITLE_TOO_LONG: "Der Titel ist zu lang.",
    ErrorCode.FILENAME_EMPTY: "Bitte einen Namen eingeben.",
    ErrorCode.FILENAME_TOO_LONG: "Der Name ist zu lang.",
    ErrorCode.NOT_A_PDF: "Nur PDF-Dateien werden unterstützt.",
    ErrorCode.FILE_TOO_LARGE: "Die Datei ist zu groß.",
    ErrorCode.EMPTY_FILE: "Die Datei ist leer.",
    ErrorCode.TOO_MANY_PAGES: "Das Dokument hat zu viele Seiten.",
    ErrorCode.PDF_UNREADABLE: "Die Datei konnte nicht gelesen werden.",
    ErrorCode.PDF_ENCRYPTED: "Das PDF ist passwortgeschützt.",
    ErrorCode.PDF_TOO_COMPLEX: "Das Dokument ist zu umfangreich.",
    ErrorCode.NO_EXTRACTABLE_TEXT: (
        "Das PDF enthält keinen auslesbaren Text. "
        "Gescannte Dokumente werden nicht unterstützt."
    ),
    ErrorCode.UPLOAD_FAILED: "Die Datei konnte nicht gespeichert werden.",
    ErrorCode.UPLOAD_LIMIT_REACHED: (
        "Das Upload-Kontingent für heute ist aufgebraucht. Bitte später erneut versuchen."
    ),
    ErrorCode.DELETE_FAILED: "Die Quelle konnte nicht entfernt werden.",
    ErrorCode.NOTEBOOK_DELETE_FAILED: (
        "Das Notizbuch konnte nicht gelöscht werden. Bitte erneut versuchen."
    ),
    # Der vorhandene Dateiname wird zur Laufzeit eingesetzt. Er steht hier
    # nicht als Platzhalter im Text, sondern wird angehaengt: Eine Meldung
    # ohne Namen liesse den Nutzer die zweite Zeile suchen, die es nicht gibt.
    ErrorCode.DUPLICATE_SOURCE: (
        "Dieses Dokument liegt in diesem Notizbuch bereits vor."
    ),
    ErrorCode.EMBEDDING_FAILED: (
        "Das Dokument konnte nicht durchsuchbar gemacht werden. "
        "Bitte später erneut versuchen."
    ),
    ErrorCode.INGESTION_FAILED: "Das Dokument konnte nicht verarbeitet werden.",
    ErrorCode.NO_SOURCES: (
        "Dieses Notizbuch enthält noch keine Quelle. "
        "Bitte zuerst ein PDF hochladen."
    ),
    ErrorCode.SOURCES_NOT_READY: (
        "Die Quellen werden noch verarbeitet. Bitte einen Moment warten."
    ),
    ErrorCode.NO_RELEVANT_PASSAGE: (
        "Zu dieser Frage findet sich keine passende Stelle in den Quellen."
    ),
    # "Erneut verarbeiten" war einmal eine Sackgasse: `reingest` nahm nur
    # Quellen im Status `failed` an. Seit betroffene Quellen beim Lesen der
    # Liste freigegeben werden, steht der Knopf dort tatsaechlich -- und der
    # Weg ist der bessere, weil die Datei im Storage bleibt.
    ErrorCode.STALE_EMBEDDINGS: (
        "Die Quellen dieses Notizbuchs wurden mit einem anderen Modell "
        "eingelesen und sind deshalb nicht durchsuchbar. "
        "Bitte die betroffenen Quellen erneut verarbeiten."
    ),
    # "Gefundene" steht mit Absicht da: Das Modell hat hoechstens
    # `retrieval_top_k` Stellen gelesen, nicht das ganze Dokument.
    ErrorCode.NOT_IN_PASSAGES: (
        "Die gefundenen Textstellen beantworten diese Frage nicht."
    ),
    ErrorCode.NO_VALID_CITATION: (
        "Es ließ sich keine Antwort belegen, die sich auf die Quellen stützt."
    ),
    ErrorCode.INGESTION_INTERRUPTED: (
        "Die Verarbeitung wurde unterbrochen. Bitte erneut verarbeiten."
    ),
    ErrorCode.EMBEDDINGS_OUTDATED: (
        "Diese Quelle wurde mit einem anderen Modell eingelesen und ist "
        "deshalb nicht durchsuchbar. Bitte erneut verarbeiten."
    ),
    ErrorCode.NOT_RETRYABLE: (
        "Diese Quelle wird gerade verarbeitet oder ist bereits fertig."
    ),
    ErrorCode.RETRY_POINTLESS: (
        "An diesem Dokument scheitert die Verarbeitung dauerhaft. "
        "Ein zweiter Versuch ändert daran nichts."
    ),
    ErrorCode.QUESTION_EMPTY: "Bitte eine Frage eingeben.",
    ErrorCode.QUESTION_TOO_LONG: "Die Frage ist zu lang.",
    ErrorCode.QUESTION_LIMIT_REACHED: (
        "Das Fragenkontingent für heute ist aufgebraucht. Bitte später erneut versuchen."
    ),
    ErrorCode.ANSWER_FAILED: (
        "Die Antwort konnte nicht erzeugt werden. Bitte später erneut versuchen."
    ),
}


def api_error(
    code: ErrorCode,
    http_status: int,
    headers: dict[str, str] | None = None,
    **extra: object,
) -> HTTPException:
    detail: dict[str, object] = {"code": str(code), "message": MESSAGES[code]}
    detail.update(extra)
    return HTTPException(status_code=http_status, detail=detail, headers=headers)


def not_found() -> HTTPException:
    """404 auch bei fremden Ressourcen.

    Ein 403 wuerde bestaetigen, dass die Ressource existiert. Wer sie nicht
    sehen darf, soll nicht erfahren, dass es sie gibt.
    """
    return api_error(ErrorCode.NOT_FOUND, status.HTTP_404_NOT_FOUND)
