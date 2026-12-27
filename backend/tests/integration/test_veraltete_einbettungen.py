"""Eine fertige Quelle, die die Suche nicht mehr erreicht, muss wiederholbar sein.

Seit F-23 filtert `match_chunks` Chunks aus einem fremden Vektorraum heraus.
Richtig so -- nur sah die betroffene Quelle danach weiter `ready` aus, trug
nichts mehr zur Antwort bei, und `reingest` lehnte sie mit 409 ab, weil der
Endpunkt nur `failed` annimmt. Der Nutzer las "bereit", bekam keine Treffer
und hatte keine Handhabe.

Geprueft wird deshalb der ganze Weg aus der Sackgasse heraus: erkennen,
freigeben, erneut verarbeiten, wieder antworten. Und die Gegenrichtung -- eine
gesunde Quelle darf dabei nicht mit freigegeben werden.
"""

from __future__ import annotations

import pytest

from app.rag.llm import embedding_kennung
from tests.fixtures.make_fixtures import RAG_QUESTION
from tests.integration.conftest import auth

pytestmark = pytest.mark.integration

FREMD = "fremdes-modell:erfunden:1536"


def _kennung_setzen(service, source_id: str, wert: str) -> int:
    ergebnis = (
        service.table("chunks")
        .update({"embedding_model": wert})
        .eq("source_id", source_id)
        .execute()
    )
    assert ergebnis.data, "Vorbedingung: die Quelle muss Chunks haben"
    return len(ergebnis.data)


def _quellen(api, account, notebook_id) -> list[dict]:
    antwort = api.get(f"/api/notebooks/{notebook_id}/sources", headers=auth(account))
    assert antwort.status_code == 200, antwort.text
    return antwort.json()


def _warten_bis_fertig(api, account, source_id: str, versuche: int = 60) -> dict:
    import time

    for _ in range(versuche):
        antwort = api.get(f"/api/sources/{source_id}", headers=auth(account))
        assert antwort.status_code == 200, antwort.text
        quelle = antwort.json()
        if quelle["status"] not in ("pending", "processing"):
            return quelle
        time.sleep(0.5)
    raise AssertionError(f"Quelle {source_id} wurde nicht fertig")


# --- Erkennen und freigeben ------------------------------------------------


def test_fertige_quelle_mit_fremder_kennung_wird_freigegeben(
    api, alice, alice_notebook, alice_rag_source, service
):
    assert alice_rag_source["status"] in ("pending", "processing", "ready")
    _kennung_setzen(service, alice_rag_source["id"], FREMD)

    quelle = _quellen(api, alice, alice_notebook)[0]
    assert quelle["status"] == "failed"
    assert quelle["error_code"] == "embeddings_outdated"


def test_gesunde_quelle_bleibt_bereit(
    api, alice, alice_notebook, alice_rag_source, service, settings
):
    """Abgrenzung nach oben.

    Ohne diesen Test waere der Test darueber auch dann gruen, wenn jede Quelle
    freigegeben wird -- die Zusicherung waere wertlos und die Anwendung
    unbenutzbar.
    """
    # Vorbedingung ausdruecklich: Die Quelle bleibt bereit, weil ihre Kennung
    # passt, nicht weil die Pruefung nichts tut.
    zeilen = (
        service.table("chunks")
        .select("embedding_model")
        .eq("source_id", alice_rag_source["id"])
        .execute()
    )
    assert {z["embedding_model"] for z in zeilen.data} == {embedding_kennung(settings)}

    quelle = _quellen(api, alice, alice_notebook)[0]
    assert quelle["status"] == "ready"
    assert quelle["error_code"] is None


def test_nur_die_betroffene_quelle_wird_freigegeben(
    api, alice, alice_notebook, alice_source, alice_rag_source, service
):
    """Zwei Quellen im selben Notizbuch, eine davon veraltet.

    Die Freigabe darf nicht auf das ganze Notizbuch durchschlagen.
    """
    _kennung_setzen(service, alice_rag_source["id"], FREMD)

    nach_id = {q["id"]: q for q in _quellen(api, alice, alice_notebook)}
    assert nach_id[alice_rag_source["id"]]["status"] == "failed"
    assert nach_id[alice_rag_source["id"]]["error_code"] == "embeddings_outdated"
    assert nach_id[alice_source["id"]]["status"] == "ready"


# --- Der Weg hinaus --------------------------------------------------------


def test_freigegebene_quelle_laesst_sich_erneut_verarbeiten(
    api, alice, alice_notebook, alice_rag_source, service, settings
):
    """Der Kern des Pakets: aus der Sackgasse heraus, ohne neuen Upload."""
    _kennung_setzen(service, alice_rag_source["id"], FREMD)
    _quellen(api, alice, alice_notebook)  # loest die Freigabe aus

    antwort = api.post(
        f"/api/sources/{alice_rag_source['id']}/reingest", headers=auth(alice)
    )
    assert antwort.status_code == 200, antwort.text

    quelle = _warten_bis_fertig(api, alice, alice_rag_source["id"])
    assert quelle["status"] == "ready", quelle

    zeilen = (
        service.table("chunks")
        .select("embedding_model")
        .eq("source_id", alice_rag_source["id"])
        .execute()
    )
    assert {z["embedding_model"] for z in zeilen.data} == {embedding_kennung(settings)}


def test_nach_dem_erneuten_verarbeiten_wird_wieder_geantwortet(
    api, alice, alice_notebook, alice_rag_source, service
):
    """Abgrenzung nach unten: Die Quelle soll nicht nur `ready` heissen,
    sondern wieder Belege liefern."""
    _kennung_setzen(service, alice_rag_source["id"], FREMD)
    _quellen(api, alice, alice_notebook)
    api.post(f"/api/sources/{alice_rag_source['id']}/reingest", headers=auth(alice))
    _warten_bis_fertig(api, alice, alice_rag_source["id"])

    antwort = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    assert antwort.status_code == 201, antwort.text
    assert antwort.json()["citations"] != []


# --- Die Datenbankfunktion -------------------------------------------------


def test_funktion_liefert_je_quelle_eine_zeile_nicht_je_chunk(
    settings, alice, alice_notebook, alice_rag_source, service
):
    """Die Liste wird waehrend des Einlesens im Sekundentakt abgerufen.

    Liefert die Funktion eine Zeile je Chunk, waechst die Antwort mit der
    Seitenzahl des Dokuments -- bei 200 Seiten sind das Tausende Zeilen je
    Abruf.
    """
    from app.db import user_client

    anzahl_chunks = _kennung_setzen(service, alice_rag_source["id"], FREMD)
    assert anzahl_chunks > 1, "Vorbedingung: die Quelle braucht mehrere Chunks"

    client = user_client(settings, alice.token)
    ergebnis = client.rpc(
        "sources_mit_fremder_kennung",
        {
            "p_notebook_id": alice_notebook,
            "p_embedding_model": embedding_kennung(settings),
        },
    ).execute()
    assert len(ergebnis.data) == 1
    assert str(ergebnis.data[0]["source_id"]) == alice_rag_source["id"]


def test_funktion_zeigt_fremde_notizbuecher_nicht(
    settings, mallory, alice_notebook, alice_rag_source, service
):
    """`security invoker` wie bei `match_chunks`: Es entscheidet RLS, nicht
    der uebergebene Parameter."""
    from app.db import user_client

    _kennung_setzen(service, alice_rag_source["id"], FREMD)

    client = user_client(settings, mallory.token)
    ergebnis = client.rpc(
        "sources_mit_fremder_kennung",
        {
            "p_notebook_id": alice_notebook,
            "p_embedding_model": embedding_kennung(settings),
        },
    ).execute()
    assert ergebnis.data == []
