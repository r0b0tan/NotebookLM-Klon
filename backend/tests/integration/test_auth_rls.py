"""Zugriffstrennung zwischen zwei echten Konten.

Geprueft wird nicht, ob die API das Richtige tut, sondern ob Konto B
ueberhaupt irgendeinen Weg an die Daten von Konto A hat. Deshalb wird jeder
Weg einzeln angefasst:

1. ueber die API
2. direkt ueber die Supabase Data API (PostgREST)
3. direkt ueber den Storage, inklusive des Versuchs, eine Signed URL zu
   erzeugen

Zusaetzlich: Quellenstatus, Chunks und Zitate duerfen **beide** Konten nicht
direkt schreiben, auch nicht in den eigenen Notebooks. Diese Daten entstehen
nur in den Ablaeufen der Anwendung.
"""

from __future__ import annotations

import uuid

import httpx
import jwt
import pytest

from app.db import service_client, user_client
from tests.integration.conftest import auth

pytestmark = pytest.mark.integration


def assert_write_blocked(operation, verify) -> None:
    """Fuehrt einen Schreibversuch aus und prueft, dass nichts passiert ist.

    Wie die Datenbank ablehnt, ist zweitrangig - fehlendes Recht, fehlende
    Policy oder null betroffene Zeilen. Entscheidend ist der Zustand danach.
    """
    try:
        result = operation()
        rows = getattr(result, "data", None)
        assert not rows, f"Schreibzugriff wurde ausgefuehrt: {rows}"
    except Exception:
        pass  # Harte Ablehnung durch die Datenbank - auch in Ordnung.
    verify()


# --- Authentifizierung ----------------------------------------------------


@pytest.mark.parametrize(
    ("headers", "label"),
    [
        ({}, "ohne Token"),
        ({"Authorization": "Bearer "}, "leeres Token"),
        ({"Authorization": "Bearer nicht.ein.jwt"}, "kein JWT"),
    ],
)
def test_ohne_gueltiges_token_kein_zugriff(api, headers, label):
    assert api.get("/api/notebooks", headers=headers).status_code == 401, label


def test_selbst_signiertes_token_wird_abgelehnt(api, alice):
    """Ein Token mit korrekten Angaben, aber falschem Schluessel."""
    forged = jwt.encode(
        {
            "sub": alice.id,
            "aud": "authenticated",
            "role": "authenticated",
            "exp": 9_999_999_999,
        },
        "falsches-geheimnis-das-lang-genug-ist-fuer-hs256",
        algorithm="HS256",
    )
    response = api.get("/api/notebooks", headers={"Authorization": f"Bearer {forged}"})
    assert response.status_code == 401


def test_abgelaufenes_token_wird_abgelehnt(api, settings, alice):
    expired = jwt.encode(
        {"sub": alice.id, "aud": "authenticated", "iss": settings.issuer, "exp": 1},
        settings.supabase_jwt_secret or "x",
        algorithm="HS256",
    )
    response = api.get("/api/notebooks", headers={"Authorization": f"Bearer {expired}"})
    assert response.status_code == 401


def test_fehlermeldung_verraet_nichts(api):
    body = api.get("/api/notebooks").json()
    assert "jwt" not in str(body).lower()
    assert "secret" not in str(body).lower()


# --- A kommt an seine eigenen Daten ---------------------------------------


def test_a_sieht_eigenes_notebook(api, alice, alice_notebook):
    response = api.get(f"/api/notebooks/{alice_notebook}", headers=auth(alice))
    assert response.status_code == 200
    assert response.json()["title"] == "Vertraege 2026"


def test_a_kann_eigenes_pdf_oeffnen(api, alice, alice_source):
    """Der vollstaendige Weg: Signed URL anfordern und Datei wirklich laden."""
    response = api.get(f"/api/sources/{alice_source['id']}/file", headers=auth(alice))
    assert response.status_code == 200

    url = response.json()["url"]
    downloaded = httpx.get(url, follow_redirects=True, timeout=30)
    assert downloaded.status_code == 200
    assert downloaded.content.startswith(b"%PDF-"), "Es kommt kein PDF zurueck"


def test_a_kann_umbenennen_und_loeschen(api, alice):
    created = api.post(
        "/api/notebooks", json={"title": "Vorher"}, headers=auth(alice)
    ).json()
    renamed = api.patch(
        f"/api/notebooks/{created['id']}", json={"title": "Nachher"}, headers=auth(alice)
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Nachher"

    assert api.delete(f"/api/notebooks/{created['id']}", headers=auth(alice)).status_code == 204
    assert api.get(f"/api/notebooks/{created['id']}", headers=auth(alice)).status_code == 404


# --- Weg 1: B ueber die API -----------------------------------------------


def test_b_sieht_notebook_von_a_nicht_in_der_liste(api, mallory, alice_notebook):
    response = api.get("/api/notebooks", headers=auth(mallory))
    assert response.status_code == 200
    assert alice_notebook not in {item["id"] for item in response.json()}


@pytest.mark.parametrize("method", ["get", "patch", "delete"])
def test_b_kommt_ueber_die_api_nicht_an_das_notebook_von_a(
    api, mallory, alice_notebook, method
):
    kwargs = {"json": {"title": "uebernommen"}} if method == "patch" else {}
    response = getattr(api, method)(
        f"/api/notebooks/{alice_notebook}", headers=auth(mallory), **kwargs
    )
    # 404 statt 403: die Existenz fremder Ressourcen wird nicht bestaetigt.
    assert response.status_code == 404


def test_b_kommt_ueber_die_api_nicht_an_die_quelle_von_a(api, mallory, alice_source):
    assert api.get(f"/api/sources/{alice_source['id']}", headers=auth(mallory)).status_code == 404
    assert (
        api.get(f"/api/sources/{alice_source['id']}/file", headers=auth(mallory)).status_code
        == 404
    )


def test_b_kann_keine_quelle_in_fremdes_notebook_laden(api, mallory, alice_notebook):
    response = api.post(
        f"/api/notebooks/{alice_notebook}/sources",
        files={"file": ("fremd.pdf", b"%PDF-1.7\n", "application/pdf")},
        headers=auth(mallory),
    )
    assert response.status_code == 404


# --- Weg 2: B direkt ueber die Supabase Data API --------------------------


@pytest.mark.parametrize(
    "table", ["notebooks", "sources", "chunks", "messages", "citations"]
)
def test_b_sieht_ueber_die_data_api_keine_fremden_zeilen(
    settings, mallory, alice_source, alice_notebook, service, table
):
    """Direkt an der API vorbei - hier entscheidet allein RLS."""
    # Sicherstellen, dass ueberhaupt Zeilen existieren, die B nicht sehen darf.
    _seed_pipeline_rows(service, alice_notebook, alice_source["id"])

    client = user_client(settings, mallory.token)
    rows = client.table(table).select("*").execute().data
    assert rows == [], f"{table}: B sieht {len(rows)} fremde Zeilen"


def test_a_sieht_ueber_die_data_api_nur_eigene_zeilen(
    settings, alice, alice_notebook, service, alice_source
):
    _seed_pipeline_rows(service, alice_notebook, alice_source["id"])
    client = user_client(settings, alice.token)
    notebooks = client.table("notebooks").select("id").execute().data
    assert alice_notebook in {row["id"] for row in notebooks}
    assert client.table("chunks").select("id").execute().data, "A sieht eigene Chunks nicht"


def test_b_kann_fremdes_notebook_nicht_ueberschreiben(
    settings, mallory, alice_notebook, service
):
    client = user_client(settings, mallory.token)
    assert_write_blocked(
        lambda: client.table("notebooks")
        .update({"title": "uebernommen"})
        .eq("id", alice_notebook)
        .execute(),
        lambda: _assert_title(service, alice_notebook, "Vertraege 2026"),
    )


def test_b_kann_fremdes_notebook_nicht_loeschen(
    settings, mallory, alice_notebook, service
):
    client = user_client(settings, mallory.token)
    assert_write_blocked(
        lambda: client.table("notebooks").delete().eq("id", alice_notebook).execute(),
        lambda: _assert_exists(service, alice_notebook),
    )


# --- Weg 3: B direkt ueber den Storage ------------------------------------


def test_b_kann_fuer_fremde_datei_keine_signed_url_erzeugen(
    settings, mallory, alice_source, service
):
    """Signed URLs setzen eine Leseberechtigung auf das Objekt voraus.

    Ohne diese Pruefung waere die Zugriffstrennung wertlos: wer sich selbst
    eine Signed URL ausstellen kann, braucht die API gar nicht erst.
    """
    path = (
        service.table("sources")
        .select("storage_path")
        .eq("id", alice_source["id"])
        .execute()
        .data[0]["storage_path"]
    )

    client = user_client(settings, mallory.token)
    bucket = client.storage.from_(settings.supabase_storage_bucket)
    try:
        signed = bucket.create_signed_url(path, 300)
    except Exception:
        return  # Harte Ablehnung - genau richtig.

    url = signed.get("signedURL") or signed.get("signedUrl")
    assert not url, "B hat eine Signed URL auf die Datei von A bekommen"


def test_b_kann_fremde_datei_nicht_herunterladen(settings, mallory, alice_source, service):
    path = (
        service.table("sources")
        .select("storage_path")
        .eq("id", alice_source["id"])
        .execute()
        .data[0]["storage_path"]
    )
    client = user_client(settings, mallory.token)
    try:
        content = client.storage.from_(settings.supabase_storage_bucket).download(path)
    except Exception:
        return
    assert not content, "B konnte die Datei von A herunterladen"


def test_b_kann_nicht_in_fremden_ordner_hochladen(settings, mallory, alice):
    client = user_client(settings, mallory.token)
    path = f"{alice.id}/{uuid.uuid4()}/untergeschoben.pdf"
    try:
        client.storage.from_(settings.supabase_storage_bucket).upload(
            path, b"%PDF-1.7\n", {"content-type": "application/pdf"}
        )
    except Exception:
        return
    service = service_client(settings)
    listing = service.storage.from_(settings.supabase_storage_bucket).list(
        path.rsplit("/", 1)[0]
    )
    assert not listing, "B konnte eine Datei in den Ordner von A legen"


# --- Nur die Anwendung schreibt Status, Chunks und Zitate -----------------


def test_a_kann_quellenstatus_nicht_selbst_setzen(
    settings, alice, alice_source, service
):
    """Auch im eigenen Notebook nicht - der Status gehoert der Verarbeitung."""
    client = user_client(settings, alice.token)
    # Geprueft wird page_count und nicht der Status: Den setzt inzwischen die
    # Verarbeitung selbst, der Test wuerde sonst deren Ergebnis messen statt
    # der Wirkung des Schreibversuchs. 999 Seiten hat das Fixture sicher nicht.
    assert_write_blocked(
        lambda: client.table("sources")
        .update({"status": "ready", "page_count": 999})
        .eq("id", alice_source["id"])
        .execute(),
        lambda: _assert_page_count_not(service, alice_source["id"], 999),
    )


def test_a_kann_keine_chunks_schreiben(settings, alice, alice_notebook, alice_source, service):
    client = user_client(settings, alice.token)
    before = _count(service, "chunks")
    assert_write_blocked(
        lambda: client.table("chunks")
        .insert(
            {
                "source_id": alice_source["id"],
                "notebook_id": alice_notebook,
                "page_number": 1,
                "chunk_index": 999,
                "content": "untergeschoben",
                "char_start": 0,
                "char_end": 5,
            }
        )
        .execute(),
        lambda: _assert_count(service, "chunks", before),
    )


def test_a_kann_keine_zitate_schreiben(settings, alice, alice_notebook, service):
    message_id = (
        service.table("messages")
        .insert({"notebook_id": alice_notebook, "role": "assistant", "content": "x"})
        .execute()
        .data[0]["id"]
    )
    client = user_client(settings, alice.token)
    before = _count(service, "citations")
    assert_write_blocked(
        lambda: client.table("citations")
        .insert({"message_id": message_id, "marker": 1, "quote": "erfunden"})
        .execute(),
        lambda: _assert_count(service, "citations", before),
    )


def test_a_kann_keine_nachrichten_schreiben(settings, alice, alice_notebook, service):
    client = user_client(settings, alice.token)
    before = _count(service, "messages")
    assert_write_blocked(
        lambda: client.table("messages")
        .insert({"notebook_id": alice_notebook, "role": "assistant", "content": "gefaelscht"})
        .execute(),
        lambda: _assert_count(service, "messages", before),
    )


# --- Hilfsfunktionen ------------------------------------------------------


def _seed_pipeline_rows(service, notebook_id: str, source_id: str) -> None:
    """Legt Chunk, Nachricht und Zitat an - ueber die Service-Rolle."""
    existing = service.table("chunks").select("id").eq("source_id", source_id).execute()
    if existing.data:
        return
    service.table("chunks").insert(
        {
            "source_id": source_id,
            "notebook_id": notebook_id,
            "page_number": 1,
            "chunk_index": 0,
            "content": "Die Jahresgebuehr betraegt 420 Euro pro Nutzer.",
            "char_start": 0,
            "char_end": 46,
            "rects": [{"x": 0.1, "y": 0.2, "w": 0.5, "h": 0.02}],
        }
    ).execute()
    message_id = (
        service.table("messages")
        .insert({"notebook_id": notebook_id, "role": "assistant", "content": "Antwort"})
        .execute()
        .data[0]["id"]
    )
    chunk_id = (
        service.table("chunks").select("id").eq("source_id", source_id).execute().data[0]["id"]
    )
    service.table("citations").insert(
        {"message_id": message_id, "chunk_id": chunk_id, "marker": 1, "quote": "420 Euro"}
    ).execute()


def _count(service, table: str) -> int:
    return len(service.table(table).select("id").execute().data)


def _assert_count(service, table: str, expected: int) -> None:
    assert _count(service, table) == expected, f"{table}: Zeilenzahl hat sich geaendert"


def _assert_status(service, source_id: str, expected: str) -> None:
    rows = service.table("sources").select("status").eq("id", source_id).execute().data
    assert rows[0]["status"] == expected


def _assert_page_count_not(service, source_id: str, verboten: int) -> None:
    rows = (
        service.table("sources").select("page_count").eq("id", source_id).execute().data
    )
    assert rows[0]["page_count"] != verboten, "Der Schreibversuch ist durchgegangen"


def _assert_title(service, notebook_id: str, expected: str) -> None:
    rows = service.table("notebooks").select("title").eq("id", notebook_id).execute().data
    assert rows and rows[0]["title"] == expected


def _assert_exists(service, notebook_id: str) -> None:
    rows = service.table("notebooks").select("id").eq("id", notebook_id).execute().data
    assert rows, "Notebook wurde geloescht"
