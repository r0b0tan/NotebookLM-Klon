"""Notebook-CRUD.

Alle Zugriffe laufen ueber einen Supabase-Client mit dem Nutzer-Token. Die
Zugehoerigkeit wird damit von Row Level Security in der Datenbank geprueft -
die API verlaesst sich nicht allein auf ihre eigene Logik. Einzige Ausnahme ist
das Entfernen der PDFs beim Loeschen, siehe ``delete_notebook``.
"""

from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field

from app.auth import CurrentUser, CurrentUserDep
from app.config import Settings, get_settings
from app.db import service_client, user_client
from app.errors import ErrorCode, api_error, not_found

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/notebooks", tags=["notebooks"])

SettingsDep = Annotated[Settings, Depends(get_settings)]

FIELDS = "id, title, created_at, updated_at"

#: So viele Quellen je Notizbuch kommen in die Vorschau der Liste.
#:
#: Fuenf, weil die Uebersichtskarte genau so viele unterscheidbare
#: Quellenfarben kennt (``--src-1`` bis ``--src-5``). Mehr zu laden hiesse,
#: bei einem Notizbuch mit zweihundert PDFs zweihundert Dateinamen zu
#: uebertragen, von denen die Karte zwei anzeigt.
SOURCE_PREVIEW_LIMIT = 5

#: Felder der Liste -- mit eingebetteten Angaben, die die Uebersicht braucht.
#:
#: Alles in **einer** Anfrage. Die naheliegende Alternative waere, je
#: Notizbuch die Quellen nachzuladen; bei zwanzig Notizbuechern waeren das
#: einundzwanzig Abfragen fuer eine Liste. PostgREST kann eingebettete
#: Ressourcen je Elternzeile sortieren und begrenzen, deshalb geht es ohne.
#:
#: ``source_count`` zaehlt **alle** Quellen und bleibt von der Grenze auf
#: ``source_preview`` unberuehrt -- nachgemessen, nicht angenommen: Ein
#: Notizbuch mit vier Nachrichten meldete ``count: 4`` neben einer auf zwei
#: begrenzten Vorschau.
LIST_FIELDS = (
    "id, title, created_at, updated_at,"
    " source_count:sources(count),"
    " source_preview:sources(filename, status),"
    " last_question:messages(created_at)"
)


#: Dieselbe Obergrenze wie die Pruefung in der Tabelle
#: (``check (length(btrim(title)) between 1 and 200)``). Beide Zahlen
#: auseinanderlaufen zu lassen hiesse, dass die Datenbank etwas ablehnt, das
#: die API durchgewunken hat -- und der Nutzer bekaeme dafuer einen 500.
MAX_TITLE_CHARS = 200


#: So viele Dateien je Abruf listet ``_dateien_entfernen``. Hundert ist auch die
#: Vorgabe des Storage.
DATEIEN_JE_ABRUF = 100


class NotebookIn(BaseModel):
    # Laenge und Leerraum prueft der Handler, nicht Pydantic: Pydantic
    # antwortet mit seinem eigenen Fehlerformat, die Oberflaeche erwartet aber
    # ueberall dieselbe Form mit Code und Meldung. Ebenso in `chat.Question`.
    title: str = Field(min_length=1)


def _gepruefter_titel(roh: str) -> str:
    """Trimmt zuerst, prueft danach -- in dieser Reihenfolge.

    Die Tabelle prueft ``length(btrim(title))``. Wer hier nur die Rohlaenge
    prueft, laesst einen Titel aus lauter Leerzeichen durch: Er ist eine
    gueltige Zeichenkette mit Laenge fuenf und nach dem Trimmen leer. Die
    Datenbank lehnt ihn dann mit ``23514`` ab, die Ausnahme ist unbehandelt,
    und der Nutzer liest "Unerwarteter Fehler" statt "Bitte einen Titel
    eingeben". Gemessen am 2026-12-29, siehe F-38.
    """
    titel = roh.strip()
    if not titel:
        raise api_error(ErrorCode.TITLE_EMPTY, status.HTTP_422_UNPROCESSABLE_ENTITY)
    if len(titel) > MAX_TITLE_CHARS:
        raise api_error(
            ErrorCode.TITLE_TOO_LONG,
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            limit=MAX_TITLE_CHARS,
        )
    return titel


class NotebookOut(BaseModel):
    id: str
    title: str
    created_at: str
    updated_at: str


class SourcePreview(BaseModel):
    """Eine Quelle, soweit die Uebersicht sie braucht.

    Der Status steht dabei, weil die Karte eine Quellenfarbe erst vergibt,
    wenn die Quelle bereit ist -- eine PDF, die noch eingelesen wird, hat in
    der Liste einen grauen Punkt und traegt nichts zum Spektrum-Streifen bei.
    """

    filename: str
    status: str


class NotebookListItem(NotebookOut):
    """Ein Notizbuch in der Liste.

    Eigenes Modell statt zusaetzlicher Felder an ``NotebookOut``: Die
    Einzelabfrage ``GET /api/notebooks/{id}`` laedt diese Angaben nicht und
    wuerde sonst ``source_count: 0`` melden -- eine Zahl, die nicht stimmt,
    ist schlechter als eine, die es nicht gibt.
    """

    source_count: int
    source_preview: list[SourcePreview]
    #: Wann zuletzt **gefragt** wurde, nicht wann zuletzt geantwortet wurde.
    #: Deshalb nur Nachrichten mit ``role = user``. ``None``, solange niemand
    #: gefragt hat.
    last_question_at: str | None


def _listeneintrag(zeile: dict) -> dict:
    """Formt eine PostgREST-Zeile in die Antwort der Liste um.

    PostgREST liefert eingebettete Angaben immer als Liste, auch die
    Aggregatfunktion: ``source_count`` kommt als ``[{"count": 3}]`` an, bei
    einem leeren Notizbuch als ``[{"count": 0}]``. ``last_question`` ist
    entweder einelementig oder leer.
    """
    anzahl = zeile.pop("source_count", None) or [{}]
    frage = zeile.pop("last_question", None) or []
    return {
        **zeile,
        "source_count": anzahl[0].get("count", 0),
        "source_preview": zeile.get("source_preview") or [],
        "last_question_at": frage[0]["created_at"] if frage else None,
    }


@router.get("", response_model=list[NotebookListItem])
def list_notebooks(user: CurrentUserDep, settings: SettingsDep) -> list[dict]:
    client = user_client(settings, user.token)
    result = (
        client.table("notebooks")
        .select(LIST_FIELDS)
        .order("updated_at", desc=True)
        # Vorschau in der Reihenfolge, in der die PDFs hinzugefuegt wurden --
        # dieselbe Reihenfolge, in der die Notizbuch-Ansicht ihre Farben
        # vergibt. Liefe sie hier anders herum, truege dieselbe Quelle in der
        # Uebersicht eine andere Farbe als im Notizbuch.
        .order("created_at", desc=False, foreign_table="source_preview")
        .limit(SOURCE_PREVIEW_LIMIT, foreign_table="source_preview")
        # Filter auf einer eingebetteten Ressource sortiert die Elternzeile
        # nicht aus: Ein Notizbuch ohne Fragen steht weiter in der Liste, nur
        # mit leerem ``last_question``.
        .eq("last_question.role", "user")
        .order("created_at", desc=True, foreign_table="last_question")
        .limit(1, foreign_table="last_question")
        .execute()
    )
    return [_listeneintrag(zeile) for zeile in result.data]


@router.post("", response_model=NotebookOut, status_code=status.HTTP_201_CREATED)
def create_notebook(
    payload: NotebookIn, user: CurrentUserDep, settings: SettingsDep
) -> dict:
    client = user_client(settings, user.token)
    result = (
        client.table("notebooks")
        .insert({"title": _gepruefter_titel(payload.title), "owner_id": user.id})
        .execute()
    )
    return result.data[0]


@router.get("/{notebook_id}", response_model=NotebookOut)
def get_notebook(
    notebook_id: str, user: CurrentUserDep, settings: SettingsDep
) -> dict:
    client = user_client(settings, user.token)
    result = client.table("notebooks").select(FIELDS).eq("id", notebook_id).execute()
    if not result.data:
        raise not_found()
    return result.data[0]


@router.patch("/{notebook_id}", response_model=NotebookOut)
def rename_notebook(
    notebook_id: str, payload: NotebookIn, user: CurrentUserDep, settings: SettingsDep
) -> dict:
    client = user_client(settings, user.token)
    result = (
        client.table("notebooks")
        .update({"title": _gepruefter_titel(payload.title)})
        .eq("id", notebook_id)
        .execute()
    )
    # Leeres Ergebnis heisst: existiert nicht oder gehoert jemand anderem.
    # Beides wird nach aussen gleich behandelt.
    if not result.data:
        raise not_found()
    return result.data[0]


def _dateien_entfernen(settings: Settings, user: CurrentUser, notebook_id: str) -> None:
    """Entfernt alle PDFs eines Notizbuchs aus dem Storage.

    Gelistet wird der Ordner aus ``upload_source`` und nicht die Spalte
    ``storage_path``: So geht auch eine Datei mit, deren Zeile schon fehlt.
    Gelistet wird ueber den Nutzer-Client, entfernt ueber den Service-Client, denn
    im Storage haben Nutzer keine Schreib-Policy (ADR 0002).
    """
    bucket = settings.supabase_storage_bucket
    ordner = f"{user.id}/{notebook_id}"
    lesend = user_client(settings, user.token).storage.from_(bucket)
    schreibend = service_client(settings).storage.from_(bucket)

    while eintraege := lesend.list(ordner, {"limit": DATEIEN_JE_ABRUF}):
        # Ohne diese Pruefung liefe die Schleife endlos, wenn der Storage
        # annimmt, aber nichts entfernt.
        if not schreibend.remove([f"{ordner}/{e['name']}" for e in eintraege]):
            raise RuntimeError("Der Storage hat keine Datei entfernt")


@router.delete("/{notebook_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_notebook(
    notebook_id: str, user: CurrentUserDep, settings: SettingsDep
) -> None:
    """Loescht ein Notizbuch samt PDFs.

    Quellen, Textstellen und Nachrichten nimmt das Schema mit
    (``on delete cascade``), die Dateien im Storage nicht. Erst die Dateien, dann
    die Zeile, aus demselben Grund wie bei ``delete_source``: Scheitert der erste
    Schritt, steht das Notizbuch noch da und laesst sich erneut loeschen.

    Nicht abgedeckt ist ein Upload, der genau zwischen den beiden Schritten fertig
    wird. Seine Datei bliebe liegen.
    """
    client = user_client(settings, user.token)
    vorhanden = client.table("notebooks").select("id").eq("id", notebook_id).execute()
    if not vorhanden.data:
        raise not_found()

    try:
        # Die ID aus der Datenbank, nicht die aus der URL: Postgres erkennt eine
        # UUID auch in Grossbuchstaben, der Ordner im Storage heisst nur klein.
        _dateien_entfernen(settings, user, vorhanden.data[0]["id"])
    except Exception:
        logger.exception("PDFs des Notizbuchs %s konnten nicht entfernt werden", notebook_id)
        raise api_error(
            ErrorCode.NOTEBOOK_DELETE_FAILED, status.HTTP_502_BAD_GATEWAY
        ) from None

    client.table("notebooks").delete().eq("id", notebook_id).execute()
