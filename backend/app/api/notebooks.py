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
from app.errors import not_found

router = APIRouter(prefix="/api/notebooks", tags=["notebooks"])

SettingsDep = Annotated[Settings, Depends(get_settings)]

FIELDS = "id, title, created_at, updated_at"


class NotebookIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)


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
        .insert({"title": payload.title.strip(), "owner_id": user.id})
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
        .update({"title": payload.title.strip()})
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
