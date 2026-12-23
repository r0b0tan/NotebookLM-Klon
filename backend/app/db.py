"""Zugriff auf Supabase.

Zwei Clients mit klar getrennten Aufgaben:

* :func:`user_client` arbeitet mit dem Zugriffstoken des Nutzers. Jede Abfrage
  laeuft damit unter dessen Identitaet, und Row Level Security greift auch
  hinter der API. Das ist der Normalfall.
* :func:`service_client` umgeht RLS vollstaendig. Er ist den Ablaeufen
  vorbehalten, die der Nutzer nicht selbst ausfuehren darf - Upload-Registrierung,
  Statuswechsel, Chunks, Zitate. Wer ihn verwendet, muss die Zugehoerigkeit
  vorher selbst geprueft haben.
"""

from __future__ import annotations

from supabase import Client, ClientOptions, create_client

from app.config import Settings


def user_client(settings: Settings, access_token: str) -> Client:
    """Client im Namen des Nutzers - RLS bleibt aktiv."""
    return create_client(
        settings.supabase_url,
        settings.supabase_anon_key,
        options=ClientOptions(
            headers={"Authorization": f"Bearer {access_token}"},
            auto_refresh_token=False,
            persist_session=False,
        ),
    )


def service_client(settings: Settings) -> Client:
    """Client mit Service-Role - umgeht RLS. Nur in Anwendungsablaeufen."""
    return create_client(
        settings.supabase_url,
        settings.supabase_service_role_key,
        options=ClientOptions(auto_refresh_token=False, persist_session=False),
    )
