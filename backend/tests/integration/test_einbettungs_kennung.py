"""Vektoren verschiedener Modelle duerfen sich nicht begegnen.

`chunks.embedding` war ein nacktes `vector(1536)`. Der Zeile war nicht
anzusehen, welches Modell sie erzeugt hat, und `match_chunks` rechnete
zwischen einem Hash-Vektor und einem OpenAI-Vektor bereitwillig eine
Kosinus-Aehnlichkeit aus. Das Ergebnis sieht aus wie ein Treffer, ist aber
keiner: Der Beleg zeigte dann auf eine Stelle, die mit der Frage nichts zu
tun hat -- und genau das sichert der Zitatvertrag aus ADR 0003 zu.

Der Fehler macht nichts kaputt. Er erzeugt still falsche Belege. Deshalb
pruefen diese Tests beide Richtungen: dass Fremdes nicht gefunden wird **und**
dass Eigenes weiterhin gefunden wird. Nur die erste Haelfte waere auch
erfuellt, wenn die Suche gar nichts mehr faende.
"""

from __future__ import annotations

import uuid

import pytest

from app.rag.llm import embedding_kennung
from tests.fixtures.make_fixtures import RAG_QUESTION
from tests.integration.conftest import auth

pytestmark = pytest.mark.integration

#: Eine Kennung, die es nie gibt - steht fuer "mit einem anderen Modell
#: eingelesen".
FREMD = "fremdes-modell:erfunden:1536"


def _kennungen(service, source_id: str) -> set[str]:
    zeilen = (
        service.table("chunks")
        .select("embedding_model")
        .eq("source_id", source_id)
        .execute()
    )
    return {z["embedding_model"] for z in zeilen.data}


def _kennung_setzen(service, source_id: str, wert: str) -> int:
    """Stellt die gespeicherten Chunks auf eine andere Kennung um.

    Das ist genau der Zustand, den ein Anbieterwechsel hinterlaesst: dieselben
    Vektoren, aber aus einem Vektorraum, den die aktuelle Konfiguration nicht
    mehr erzeugt.

    Die Zeilenzahl wird hier geprueft, nicht beim Aufrufer: Ein Update auf
    null Zeilen ist kein Umstellen, sondern eine Quelle ohne Chunks. Jeder
    folgende Fehlercode waere dann eine Aussage ueber eine leere Datenbank und
    nicht ueber den Vektorraum -- und der Test meldete die falsche Ursache.
    """
    ergebnis = (
        service.table("chunks")
        .update({"embedding_model": wert})
        .eq("source_id", source_id)
        .execute()
    )
    geaendert = len(ergebnis.data)
    assert geaendert > 0, (
        f"Quelle {source_id} hat keine Chunks - es gab nichts umzustellen. "
        "Damit prueft der Test nicht seinen Gegenstand."
    )
    return geaendert


# --- Was beim Einlesen gespeichert wird ------------------------------------


def test_eingelesene_chunks_tragen_die_kennung_des_benutzten_modells(
    service, settings, alice_rag_source
):
    assert _kennungen(service, alice_rag_source["id"]) == {embedding_kennung(settings)}


def test_chunk_ohne_kennung_wird_von_der_datenbank_abgewiesen(
    service, alice_notebook, alice_rag_source
):
    """Die Spalte ist `not null` und hat bewusst keinen Default.

    Ein Default waere bequem und genau die stille Annahme, die hier abgestellt
    wird: Er wuerde einer Zeile ein Etikett geben, das niemand geprueft hat.
    """
    zeile = {
        "source_id": alice_rag_source["id"],
        "notebook_id": alice_notebook,
        "page_number": 1,
        "chunk_index": 9999,
        "content": "Zeile ohne Kennung",
        "char_start": 0,
        "char_end": 18,
        "rects": [],
        "embedding": [0.0] * 1536,
    }
    with pytest.raises(Exception) as fehler:
        service.table("chunks").insert(zeile).execute()
    assert "embedding_model" in str(fehler.value)


# --- Was die Suche findet und was nicht ------------------------------------


def test_suche_findet_chunks_aus_einem_fremden_vektorraum_nicht(
    api, alice, alice_notebook, alice_rag_source, service
):
    geaendert = _kennung_setzen(service, alice_rag_source["id"], FREMD)
    assert geaendert > 0, "Vorbedingung: es muss Chunks zum Umstellen geben"

    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    assert response.status_code == 201, response.text
    assert response.json()["citations"] == []


def test_dieselbe_frage_wird_bei_passender_kennung_beantwortet(
    api, alice, alice_notebook, alice_rag_source
):
    """Abgrenzung nach oben zum Test darueber.

    Ohne diesen Test waere der Nichttreffer oben auch dann gruen, wenn die
    Suche grundsaetzlich nichts mehr liefert - die Zusicherung waere leer.
    """
    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    assert response.status_code == 201, response.text
    assert response.json()["citations"] != []


def test_bestandszeilen_ohne_bekannte_herkunft_werden_nie_gefunden(
    api, alice, alice_notebook, alice_rag_source, service
):
    """`'unbekannt'` ist der Wert, den die Migration Altbestand gibt.

    Er darf kein Platzhalter sein, der zufaellig doch matcht.
    """
    _kennung_setzen(service, alice_rag_source["id"], "unbekannt")

    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    assert response.status_code == 201, response.text
    assert response.json()["citations"] == []


def test_match_chunks_verlangt_die_kennung(settings, alice, alice_notebook):
    """Der Parameter hat keinen Default.

    Mit Default waere der Filter eine Hoeflichkeit, an der jeder Aufrufer
    vorbeikommt, der ihn nicht kennt -- auch die alte Signatur, falls sie je
    wieder entsteht.
    """
    from app.db import user_client

    client = user_client(settings, alice.token)
    with pytest.raises(Exception) as fehler:
        client.rpc(
            "match_chunks",
            {
                "p_notebook_id": alice_notebook,
                "p_query_embedding": [0.0] * 1536,
                "p_match_count": 5,
                "p_min_similarity": 0.0,
            },
        ).execute()
    assert "match_chunks" in str(fehler.value)


# --- Was der Nutzer davon zu sehen bekommt ---------------------------------


def test_fremder_vektorraum_wird_benannt_statt_als_fehltreffer_ausgegeben(
    api, alice, alice_notebook, alice_rag_source, service
):
    """Der eigentliche Zweck des Arbeitspakets.

    Stillschweigend nichts zu finden waere zwar nicht mehr falsch, aber
    irrefuehrend: Der Nutzer suchte den Fehler in seinem PDF, waehrend die
    Quelle nur neu verarbeitet werden muss.
    """
    _kennung_setzen(service, alice_rag_source["id"], FREMD)

    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    assert response.status_code == 201, response.text
    antwort = response.json()
    assert antwort["code"] == "stale_embeddings"
    # Die Meldung muss einen Weg nennen, den es auch gibt. "Erneut
    # verarbeiten" war einmal eine Sackgasse -- `reingest` nahm nur Quellen im
    # Status `failed` an. Seit betroffene Quellen beim Lesen der Liste
    # freigegeben werden, steht der Knopf dort wirklich, und der Weg ist der
    # bessere: Die Datei bleibt im Storage.
    assert "erneut verarbeiten" in antwort["text"].lower()


def test_ohne_fremde_chunks_bleibt_es_bei_der_bisherigen_meldung(
    api, alice, alice_notebook, alice_rag_source
):
    """Abgrenzung nach unten: Die neue Meldung darf nicht jeden Fehltreffer
    einkassieren. Passt die Frage schlicht zu nichts, ist das keine Aussage
    ueber das Modell."""
    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": "Welche Fluggesellschaft fliegt montags nach Lissabon?"},
        headers=auth(alice),
    )
    assert response.status_code == 201, response.text
    assert response.json()["code"] != "stale_embeddings"


def test_meldung_kommt_nur_wenn_wirklich_fremde_chunks_im_notizbuch_liegen(
    api, alice, alice_notebook, alice_rag_source, service
):
    """Die Pruefung darf nicht auf das ganze Notizbuch verallgemeinern, nur
    weil irgendwo in der Datenbank fremde Chunks liegen."""
    fremdes_notizbuch = api.post(
        "/api/notebooks",
        json={"title": f"Fremd {uuid.uuid4().hex[:8]}"},
        headers=auth(alice),
    )
    assert fremdes_notizbuch.status_code == 201, fremdes_notizbuch.text

    # Fremde Kennung liegt im *anderen* Notizbuch.
    _kennung_setzen(service, alice_rag_source["id"], FREMD)

    response = api.post(
        f"/api/notebooks/{fremdes_notizbuch.json()['id']}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    # Ohne eigene Quelle wird die Frage abgewiesen - aber nicht mit der
    # Modellmeldung, die zu einem fremden Notizbuch gehoert.
    assert response.json().get("code") != "stale_embeddings"
