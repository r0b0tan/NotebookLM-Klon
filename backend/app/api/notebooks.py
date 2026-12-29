"""Notebook-CRUD.

Alle Zugriffe laufen ueber einen Supabase-Client mit dem Nutzer-Token. Die
Zugehoerigkeit wird damit von Row Level Security in der Datenbank geprueft -
die API verlaesst sich nicht allein auf ihre eigene Logik.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field

from app.auth import CurrentUserDep
from app.config import Settings, get_settings
from app.db import user_client
from app.errors import ErrorCode, api_error, not_found

router = APIRouter(prefix="/api/notebooks", tags=["notebooks"])

SettingsDep = Annotated[Settings, Depends(get_settings)]

FIELDS = "id, title, created_at, updated_at"


#: Dieselbe Obergrenze wie die Pruefung in der Tabelle
#: (``check (length(btrim(title)) between 1 and 200)``). Beide Zahlen
#: auseinanderlaufen zu lassen hiesse, dass die Datenbank etwas ablehnt, das
#: die API durchgewunken hat -- und der Nutzer bekaeme dafuer einen 500.
MAX_TITLE_CHARS = 200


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


@router.get("", response_model=list[NotebookOut])
def list_notebooks(user: CurrentUserDep, settings: SettingsDep) -> list[dict]:
    client = user_client(settings, user.token)
    result = (
        client.table("notebooks")
        .select(FIELDS)
        .order("updated_at", desc=True)
        .execute()
    )
    return result.data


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


@router.delete("/{notebook_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_notebook(
    notebook_id: str, user: CurrentUserDep, settings: SettingsDep
) -> None:
    client = user_client(settings, user.token)
    result = client.table("notebooks").delete().eq("id", notebook_id).execute()
    if not result.data:
        raise not_found()
