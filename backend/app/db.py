"""Zugriff auf Supabase.

Zwei Clients mit klar getrennten Aufgaben:

* :func:`user_client` arbeitet mit dem Zugriffstoken des Nutzers. Jede Abfrage
  laeuft damit unter dessen Identitaet, und Row Level Security greift auch
  hinter der API. Das ist der Normalfall.
* :func:`service_client` umgeht RLS vollstaendig. Er ist den Ablaeufen
  vorbehalten, die der Nutzer nicht selbst ausfuehren darf - Upload-Registrierung,
  Statuswechsel, Chunks, Zitate. Wer ihn verwendet, muss die Zugehoerigkeit
  vorher selbst geprueft haben.

Beide werden zwischengespeichert. ``create_client`` baut intern gleich mehrere
Clients auf - PostgREST, Auth, Storage, Realtime, Functions - jeden mit eigenem
Verbindungspool. Ungespeichert entstand dieser Satz bei *jeder* Anfrage neu;
eine einzelne Frage legte drei davon an, und das Statuspolling der Oberflaeche
einen pro Sekunde. Keine Verbindung wurde wiederverwendet.

Warum je Token ein eigener Client und nicht ein gemeinsamer, dessen Kopfzeile
pro Anfrage gesetzt wird: FastAPI fuehrt synchrone Endpunkte in einem
Threadpool aus. Zwei gleichzeitige Anfragen wuerden sich beim Umsetzen der
Kopfzeile ins Gehege kommen - und eine Anfrage liefe dann unter dem Token
einer anderen Person. Ein Client je Token kann das nicht: Sein
``Authorization`` steht beim Bauen fest und wird nie veraendert.
"""

from __future__ import annotations

from functools import lru_cache

from supabase import Client, ClientOptions, create_client

from app.config import Settings

#: Obergrenze der zwischengespeicherten Nutzer-Clients. Jeder Eintrag haelt
#: Verbindungspools offen, deshalb nicht unbegrenzt. Token laufen ohnehin nach
#: etwa einer Stunde ab; aeltere Eintraege fallen davor schon heraus.
MAX_CLIENTS = 32


@lru_cache(maxsize=MAX_CLIENTS)
def _user_client(url: str, anon_key: str, access_token: str) -> Client:
    return create_client(
        url,
        anon_key,
        options=ClientOptions(
            headers={"Authorization": f"Bearer {access_token}"},
            auto_refresh_token=False,
            persist_session=False,
        ),
    )


def user_client(settings: Settings, access_token: str) -> Client:
    """Client im Namen des Nutzers - RLS bleibt aktiv."""
    return _user_client(settings.supabase_url, settings.supabase_anon_key, access_token)


@lru_cache(maxsize=4)
def _service_client(url: str, service_key: str) -> Client:
    return create_client(
        url,
        service_key,
        options=ClientOptions(auto_refresh_token=False, persist_session=False),
    )


def service_client(settings: Settings) -> Client:
    """Client mit Service-Role - umgeht RLS. Nur in Anwendungsablaeufen."""
    return _service_client(settings.supabase_url, settings.supabase_service_role_key)


def clients_leeren() -> None:
    """Verwirft die zwischengespeicherten Clients.

    Fuer Tests, die die Einstellungen wechseln. Im Betrieb nicht noetig.
    """
    _user_client.cache_clear()
    _service_client.cache_clear()
