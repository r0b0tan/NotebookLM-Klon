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
    NOT_A_PDF = "not_a_pdf"
    FILE_TOO_LARGE = "file_too_large"
    EMPTY_FILE = "empty_file"
    TOO_MANY_PAGES = "too_many_pages"
    PDF_UNREADABLE = "pdf_unreadable"
    PDF_ENCRYPTED = "pdf_encrypted"
    NO_EXTRACTABLE_TEXT = "no_extractable_text"
    UPLOAD_FAILED = "upload_failed"


MESSAGES: dict[ErrorCode, str] = {
    ErrorCode.NOT_FOUND: "Nicht gefunden.",
    ErrorCode.NOT_A_PDF: "Nur PDF-Dateien werden unterstützt.",
    ErrorCode.FILE_TOO_LARGE: "Die Datei ist zu groß.",
    ErrorCode.EMPTY_FILE: "Die Datei ist leer.",
    ErrorCode.TOO_MANY_PAGES: "Das Dokument hat zu viele Seiten.",
    ErrorCode.PDF_UNREADABLE: "Die Datei konnte nicht gelesen werden.",
    ErrorCode.PDF_ENCRYPTED: "Das PDF ist passwortgeschützt.",
    ErrorCode.NO_EXTRACTABLE_TEXT: (
        "Das PDF enthält keinen auslesbaren Text. "
        "Gescannte Dokumente werden nicht unterstützt."
    ),
    ErrorCode.UPLOAD_FAILED: "Die Datei konnte nicht gespeichert werden.",
}


def api_error(code: ErrorCode, http_status: int, **extra: object) -> HTTPException:
    detail: dict[str, object] = {"code": str(code), "message": MESSAGES[code]}
    detail.update(extra)
    return HTTPException(status_code=http_status, detail=detail)


def not_found() -> HTTPException:
    """404 auch bei fremden Ressourcen.

    Ein 403 wuerde bestaetigen, dass die Ressource existiert. Wer sie nicht
    sehen darf, soll nicht erfahren, dass es sie gibt.
    """
    return api_error(ErrorCode.NOT_FOUND, status.HTTP_404_NOT_FOUND)
