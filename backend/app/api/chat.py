"""Fragen an ein Notizbuch stellen und den Verlauf lesen.

Der Ablauf einer Frage:

1. Gehoert das Notizbuch dem Nutzer? Entscheidet RLS ueber den Nutzer-Client.
2. Ist das Fragenkontingent dieses Nutzers aufgebraucht? Die Pruefung steht
   bewusst *vor* dem Einbetten der Frage - auch das Embedding ist ein
   bezahlter Aufruf.
3. Gibt es ueberhaupt fertig eingelesene Quellen? Sonst eine klare Auskunft
   statt einer Antwort ohne Grundlage.
4. Eine Folgefrage fuer die Suche ausformulieren, dann einbetten und aehnliche
   Textstellen suchen - ebenfalls ueber den Nutzer-Client, damit RLS auch die
   Suche begrenzt.
5. Kein Treffer oberhalb der Mindestaehnlichkeit: Es wird **kein Modell
   aufgerufen**. Das spart Kosten und verhindert eine erfundene Antwort. Gibt es
   einen, werden die freien Plaetze mit den naechstbesten Stellen gefuellt.
6. Antwort erzeugen und Belege pruefen (siehe ``app.rag.answer``). Meldet das
   Modell, dass die Stellen nichts hergeben, steht statt seines Textes eine
   feste Auskunft ohne Beleg.
7. Frage, Antwort und Belege speichern - ueber den Service-Client, weil Nutzer
   diese Tabellen nicht selbst beschreiben duerfen.

Die Antwort traegt immer dieselbe Form. 'Dazu steht nichts in den Quellen' ist
kein Fehler, sondern ein gueltiges Ergebnis: Die Frage wurde verarbeitet und
gehoert in den Verlauf. Der Grund steht als Code daneben, damit die Oberflaeche
ihn unterscheiden kann.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field

from app.auth import CurrentUserDep
from app.config import Settings, get_settings
from app.db import service_client, user_client
from app.errors import MESSAGES, ErrorCode, api_error, not_found
from app.rag.answer import MAX_QUESTION_CHARS, answer_from_chunks
from app.rag.llm import (
    ModelConfigurationError,
    embedding_kennung,
    get_chat_model,
    get_embeddings,
)
from app.rag.retrieval import angereicherte_anfrage, auswaehlen, search_chunks
from app.rag.suchfrage import suchfrage_formulieren

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["chat"])

SettingsDep = Annotated[Settings, Depends(get_settings)]


class Rect(BaseModel):
    x: float
    y: float
    w: float
    h: float


class CitationOut(BaseModel):
    """Alles, was die Oberflaeche fuer den Sprung ins PDF braucht.

    Die Rechtecke sind auf 0..1 normalisiert, CropBox-relativ, Ursprung oben
    links, Drehung eingerechnet - der Viewer multipliziert nur noch mit der
    gerenderten Seitengroesse.
    """

    marker: int
    source_id: str
    filename: str
    page_number: int
    rects: list[Rect]
    quote: str | None = None


class AnswerOut(BaseModel):
    message_id: str | None = None
    text: str
    citations: list[CitationOut] = []
    # Gesetzt, wenn keine belegte Antwort zustande kam.
    code: str | None = None


class MessageOut(BaseModel):
    id: str
    role: str
    content: str
    created_at: str
    citations: list[CitationOut] = []


class Question(BaseModel):
    # Die Laenge wird im Handler geprueft, nicht hier: Pydantic antwortet mit
    # seinem eigenen Fehlerformat, die Oberflaeche erwartet aber ueberall
    # dieselbe Form mit Code und Meldung.
    content: str = Field(min_length=1)


def _owned_notebook(notebook_id: str, user: CurrentUserDep, settings: Settings) -> None:
    client = user_client(settings, user.token)
    result = client.table("notebooks").select("id").eq("id", notebook_id).execute()
    if not result.data:
        raise not_found()


def _citation_rows_to_out(rows: list[dict]) -> list[CitationOut]:
    return [
        CitationOut(
            marker=row["marker"],
            source_id=str(row["source_id"]) if row.get("source_id") else "",
            filename=row.get("filename") or "",
            page_number=row.get("page_number") or 1,
            rects=[Rect(**r) for r in (row.get("rects") or [])],
            quote=row.get("quote"),
        )
        for row in sorted(rows, key=lambda r: r["marker"])
    ]


@router.get("/notebooks/{notebook_id}/messages", response_model=list[MessageOut])
def list_messages(
    notebook_id: str, user: CurrentUserDep, settings: SettingsDep
) -> list[MessageOut]:
    """Gesamter Verlauf samt Belegen - die Grundlage fuer Persistenz nach Reload."""
    _owned_notebook(notebook_id, user, settings)
    client = user_client(settings, user.token)

    result = (
        client.table("messages")
        .select(
            "id, role, content, created_at, citations(marker, source_id, "
            "filename, page_number, rects, quote)"
        )
        .eq("notebook_id", notebook_id)
        .order("created_at")
        .execute()
    )

    return [
        MessageOut(
            id=str(row["id"]),
            role=row["role"],
            content=row["content"],
            created_at=row["created_at"],
            citations=_citation_rows_to_out(row.get("citations") or []),
        )
        for row in (result.data or [])
    ]


@router.post(
    "/notebooks/{notebook_id}/messages",
    response_model=AnswerOut,
    status_code=status.HTTP_201_CREATED,
)
def ask(
    notebook_id: str,
    frage: Question,
    user: CurrentUserDep,
    settings: SettingsDep,
) -> AnswerOut:
    _owned_notebook(notebook_id, user, settings)
    client = user_client(settings, user.token)
    service = service_client(settings)

    inhalt = frage.content.strip()
    if not inhalt:
        # Pydantic prueft die Rohlaenge, nicht den Inhalt: Ein einzelnes
        # Leerzeichen kommt durch. "Die Frage ist zu lang" waere hier eine
        # bemerkenswerte Diagnose.
        raise api_error(ErrorCode.QUESTION_EMPTY, status.HTTP_422_UNPROCESSABLE_ENTITY)
    if len(inhalt) > MAX_QUESTION_CHARS:
        raise api_error(
            ErrorCode.QUESTION_TOO_LONG,
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            limit=MAX_QUESTION_CHARS,
        )

    # Vor dem Einbetten: Das Embedding ist bereits ein bezahlter Aufruf.
    _tageslimit_pruefen(client, settings)

    hindernis = _quellenlage(client, notebook_id)
    if hindernis is not None:
        # Noch keine Quelle oder noch nicht fertig: kein Modellaufruf, und die
        # Frage wandert auch nicht in den Verlauf - sie konnte gar nicht
        # bearbeitet werden.
        raise api_error(hindernis, status.HTTP_409_CONFLICT)

    # Der Verlauf wird **vor** der Suche gelesen, nicht erst fuer den Prompt:
    # Aus ihm entstehen die Suchanfragen einer Folgefrage (E-21). Die aktuelle
    # Frage steht noch nicht in der Tabelle -- gespeichert wird erst am Ende -,
    # der Verlauf enthaelt also nur Zurueckliegendes.
    verlauf = _verlauf(client, notebook_id, settings.history_turns)
    anfragen = _suchanfragen(settings, inhalt, verlauf)

    try:
        einbetter = get_embeddings(settings)
        # Getrennte Aufrufe, nicht ein `embed_documents`: Manche Modelle
        # betten Frage und Dokument verschieden ein, und die Chunks im Index
        # sind als Dokumente eingebettet. Eine Suchanfrage als Dokument zu
        # behandeln, waere ein stiller Fehler im Vektorraum.
        vektoren = [einbetter.embed_query(anfrage) for anfrage in anfragen]
    except ModelConfigurationError:
        logger.exception("Modellkonfiguration unbrauchbar")
        raise api_error(ErrorCode.ANSWER_FAILED, status.HTTP_503_SERVICE_UNAVAILABLE) from None
    except Exception:
        logger.exception("Frage konnte nicht eingebettet werden")
        raise api_error(ErrorCode.ANSWER_FAILED, status.HTTP_502_BAD_GATEWAY) from None

    listen = [
        search_chunks(
            client=client,
            settings=settings,
            notebook_id=notebook_id,
            query_embedding=vektor,
            # Ohne Schwelle: Sie entscheidet erst in `auswaehlen`, ob ueberhaupt
            # geantwortet wird. -1 und nicht 0, denn auch das ist eine Schwelle.
            min_similarity=-1.0,
        )
        for vektor in vektoren
    ]
    treffer = auswaehlen(
        listen,
        budget=settings.retrieval_top_k,
        min_similarity=settings.retrieval_min_similarity,
    )

    if not treffer:
        # Leere Treffermenge hat zwei sehr verschiedene Ursachen: Die Frage
        # passt zu nichts -- oder die Chunks stammen aus einem anderen
        # Vektorraum und sind fuer die Suche gar nicht erreichbar. Nur die
        # erste ist eine Aussage ueber die Frage. Die zweite als "nichts
        # gefunden" auszugeben, schickte den Nutzer in sein PDF, obwohl die
        # Quelle neu verarbeitet werden muss.
        code = (
            ErrorCode.STALE_EMBEDDINGS
            if _fremder_vektorraum(client, settings, notebook_id)
            else ErrorCode.NO_RELEVANT_PASSAGE
        )
        return _speichern(
            service,
            notebook_id,
            inhalt,
            text=MESSAGES[code],
            citations=(),
            code=code,
        )

    try:
        antwort = answer_from_chunks(
            model=get_chat_model(settings),
            question=inhalt,
            chunks=treffer,
            history=verlauf,
        )
    except ModelConfigurationError:
        logger.exception("Modellkonfiguration unbrauchbar")
        raise api_error(ErrorCode.ANSWER_FAILED, status.HTTP_503_SERVICE_UNAVAILABLE) from None
    except Exception:
        logger.exception("Antwort konnte nicht erzeugt werden")
        raise api_error(ErrorCode.ANSWER_FAILED, status.HTTP_502_BAD_GATEWAY) from None

    if antwort.nicht_enthalten:
        # Kein Beleg: Er fuehrte an eine Stelle, die gerade nichts beantwortet,
        # und saehe trotzdem aus wie ein Nachweis (F-55).
        return _speichern(
            service,
            notebook_id,
            inhalt,
            text=MESSAGES[ErrorCode.NOT_IN_PASSAGES],
            citations=(),
            code=ErrorCode.NOT_IN_PASSAGES,
        )

    if not antwort.citations:
        # Der Text des Modells wird verworfen. Eine Aussage ohne Beleg sieht
        # aus wie eine Antwort, ist aber keine - und waere die gefaehrlichste
        # Ausgabe, die diese Anwendung machen kann.
        logger.info("Antwort ohne gueltigen Beleg verworfen (Notebook %s)", notebook_id)
        return _speichern(
            service,
            notebook_id,
            inhalt,
            text=MESSAGES[ErrorCode.NO_VALID_CITATION],
            citations=(),
            code=ErrorCode.NO_VALID_CITATION,
        )

    return _speichern(service, notebook_id, inhalt, text=antwort.text, citations=antwort.citations)


def _suchanfragen(
    settings: Settings, frage: str, verlauf: tuple[tuple[str, str], ...]
) -> list[str]:
    """Womit gesucht wird: eine Anfrage, bei einer Folgefrage zwei (E-21).

    Gibt das Modell die Frage unveraendert zurueck, braucht sie das Gespraech
    nicht. Die angereicherte Anfrage suchte dann nach dem alten Thema mit und
    verdraengte die Textstellen zum neuen.

    Das Ausformulieren verbessert die Suche, es ist keine Bedingung fuer sie.
    Schlaegt es fehl, tritt der Wortlaut an seine Stelle.
    """
    if not verlauf:
        return [frage]
    try:
        suchfrage = suchfrage_formulieren(get_chat_model(settings), frage, verlauf)
    except Exception:
        logger.warning("Folgefrage nicht ausformuliert, gesucht wird im Wortlaut", exc_info=True)
        suchfrage = ""
    if suchfrage == " ".join(frage.split()):
        return [frage]
    return [suchfrage or frage, angereicherte_anfrage(frage, verlauf)]


def _tageslimit_pruefen(client, settings: Settings) -> None:
    """Begrenzt die Fragen je Nutzer - bevor irgendein Modell aufgerufen wird.

    Gezaehlt wird ueber ein gleitendes Fenster von 24 Stunden, nicht ab
    Mitternacht. Sonst waeren um 23:59 und um 00:01 zusammen das Doppelte des
    Limits moeglich, in zwei Minuten - genau der Fall, gegen den die Grenze
    schuetzen soll.

    Gezaehlt wird ueber den Nutzer-Client: RLS beschraenkt die Zeilen auf die
    Notizbuecher dieses Nutzers. Ein fremder Verlauf kann das Kontingent damit
    weder fuellen noch umgehen. Gezaehlt werden nur die Wortmeldungen der
    Rolle ``user``; die Antworten der Anwendung verdoppelten sonst jede Frage.
    """
    grenze = settings.max_questions_per_day
    if grenze <= 0:
        return

    seit = datetime.now(UTC) - timedelta(days=1)
    ergebnis = (
        client.table("messages")
        .select("created_at", count="exact")
        .eq("role", "user")
        .gte("created_at", seit.isoformat())
        .order("created_at")
        .limit(1)
        .execute()
    )
    gestellt = ergebnis.count or 0
    if gestellt < grenze:
        return

    # Erst jetzt, im seltenen Fall: Wann faellt die aelteste Frage aus dem
    # Fenster? Das ist der Zeitpunkt, ab dem wieder eine frei wird.
    wieder_frei = 3600
    zeilen = ergebnis.data or []
    if zeilen:
        aelteste = datetime.fromisoformat(zeilen[0]["created_at"])
        rest = (aelteste + timedelta(days=1)) - datetime.now(UTC)
        wieder_frei = max(1, int(rest.total_seconds()))

    logger.warning("Fragenkontingent erschoepft: %s von %s", gestellt, grenze)
    raise api_error(
        ErrorCode.QUESTION_LIMIT_REACHED,
        status.HTTP_429_TOO_MANY_REQUESTS,
        headers={"Retry-After": str(wieder_frei)},
        limit=grenze,
        retry_after_seconds=wieder_frei,
    )


def _quellenlage(client, notebook_id: str) -> ErrorCode | None:
    """Prueft, ob ueberhaupt durchsuchbare Quellen vorliegen."""
    result = client.table("sources").select("status").eq("notebook_id", notebook_id).execute()
    stati = [row["status"] for row in (result.data or [])]
    if not stati:
        return ErrorCode.NO_SOURCES
    if "ready" not in stati:
        # Alle noch in Arbeit oder alle gescheitert. Im zweiten Fall steht der
        # Grund an der Quelle selbst.
        return ErrorCode.SOURCES_NOT_READY
    return None


def _verlauf(client, notebook_id: str, turns: int) -> tuple[tuple[str, str], ...]:
    """Die letzten Wortmeldungen, in Leserichtung.

    Zwei Aufgaben, und das ist bewusst dieselbe Quelle: Der Verlauf dient der
    sprachlichen Anknuepfung im Prompt **und** ist die Grundlage der zweiten
    Suchanfrage (E-21, ``angereicherte_anfrage``).

    Genommen werden die Wortmeldungen **beider** Rollen. Dass eine frueher
    behauptete Zahl damit auch dann im Prompt steht, wenn keine aktuelle Quelle
    sie mehr deckt, ist bekannt und als F-31 festgehalten -- eine eigene,
    offene Entscheidung, nicht ein Versehen dieser Stelle.
    """
    if turns <= 0:
        return ()
    result = (
        client.table("messages")
        .select("role, content")
        .eq("notebook_id", notebook_id)
        .order("created_at", desc=True)
        .limit(turns)
        .execute()
    )
    return tuple((row["role"], row["content"]) for row in reversed(result.data or []))


def _fremder_vektorraum(client, settings: Settings, notebook_id: str) -> bool:
    """Liegen in diesem Notizbuch Chunks aus einem anderen Vektorraum?

    Gefragt wird nur, wenn die Suche leer ausging -- es geht darum, die
    Ursache zu benennen, nicht darum, sie zu beheben. Eine Zeile genuegt als
    Nachweis, deshalb `limit(1)`.

    Gelesen wird ueber den **Nutzer**-Client: Es sind Nutzerdaten, also
    entscheidet RLS, was sichtbar ist (ADR 0002). Der Service-Client haette
    hier die Zugehoerigkeit zur einzigen Pruefung gemacht.
    """
    try:
        ergebnis = (
            client.table("chunks")
            .select("id")
            .eq("notebook_id", notebook_id)
            .neq("embedding_model", embedding_kennung(settings))
            .limit(1)
            .execute()
        )
    except Exception:
        # Die Antwort haengt nicht an dieser Auskunft. Scheitert sie, bleibt
        # es bei der bisherigen Meldung -- eine falsche Diagnose waere
        # schlechter als die unspezifische.
        logger.exception("Vektorraum der Chunks konnte nicht geprueft werden")
        return False
    return bool(ergebnis.data)


def _speichern(
    service,
    notebook_id: str,
    frage: str,
    *,
    text: str,
    citations: tuple,
    code: ErrorCode | None = None,
) -> AnswerOut:
    """Frage, Antwort und Belege ablegen.

    Scheitert das Speichern, ist die Antwort trotzdem gueltig - sie wird
    ausgeliefert, taucht aber nach einem Reload nicht mehr auf. Das ist das
    kleinere Uebel gegenueber einem Fehler, der die bereits bezahlte
    Modellantwort verwirft.
    """
    ausgabe = AnswerOut(
        text=text,
        code=str(code) if code else None,
        citations=[
            CitationOut(
                marker=c.marker,
                source_id=c.source_id,
                filename=c.filename,
                page_number=c.page_number,
                rects=[Rect(**r) for r in c.rects],
                quote=c.quote,
            )
            for c in citations
        ],
    )

    try:
        service.table("messages").insert(
            {"notebook_id": notebook_id, "role": "user", "content": frage}
        ).execute()
        antwort_zeile = (
            service.table("messages")
            .insert({"notebook_id": notebook_id, "role": "assistant", "content": text})
            .execute()
        )
        message_id = str(antwort_zeile.data[0]["id"])
        ausgabe.message_id = message_id

        if citations:
            service.table("citations").insert(
                [
                    {
                        "message_id": message_id,
                        "chunk_id": c.chunk_id,
                        "marker": c.marker,
                        "quote": c.quote,
                        "source_id": c.source_id,
                        "filename": c.filename,
                        "page_number": c.page_number,
                        "rects": [dict(r) for r in c.rects],
                    }
                    for c in citations
                ]
            ).execute()
    except Exception:
        logger.exception("Verlauf fuer Notebook %s konnte nicht gespeichert werden", notebook_id)

    return ausgabe
