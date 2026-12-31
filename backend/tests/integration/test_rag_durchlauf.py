"""Der vollstaendige Durchlauf an einer frisch hochgeladenen Quelle.

Upload -> Textextraktion -> Chunking -> Embeddings -> Frage -> Antwort mit
Zitat -> Positionsdaten fuer den Sprung ins PDF.

Die Kette wird bewusst nicht in Einzelteilen geprueft, sondern am Stueck. Jedes
Glied fuer sich war schon gruen, als im Browser kein einziges Pixel gezeichnet
wurde (F-03). Entscheidend ist, was am Ende herauskommt.

Der haerteste Test hier ist
``test_beleg_zeigt_auf_die_tatsaechliche_textstelle``: Er nimmt die Rechtecke
aus der API-Antwort und vergleicht sie mit den Rechtecken, die eine frische
Extraktion derselben PDF-Datei fuer genau diesen Satz liefert. Geht unterwegs
ein Offset verloren, faellt das hier auf - und nur hier.

Die Modelle sind deterministische Doubles (``LLM_PROVIDER=fake``). Kein Test
ruft eine kostenpflichtige API auf.
"""

from __future__ import annotations

import pytest
from langchain_core.language_models.fake_chat_models import FakeListChatModel

from app.api import chat as chat_modul
from app.errors import MESSAGES, ErrorCode
from app.pdf.extract import extract_pages
from tests.fixtures.make_fixtures import RAG_FACT, RAG_FACT_PAGE, RAG_QUESTION
from tests.integration.conftest import auth

pytestmark = pytest.mark.integration

FIXTURES = __import__("pathlib").Path(__file__).parents[1] / "fixtures"


def _umschlossen(innen: dict, aussen: dict, toleranz: float = 1e-6) -> bool:
    return (
        aussen["x"] - toleranz <= innen["x"]
        and innen["x"] + innen["w"] <= aussen["x"] + aussen["w"] + toleranz
        and aussen["y"] - toleranz <= innen["y"]
        and innen["y"] + innen["h"] <= aussen["y"] + aussen["h"] + toleranz
    )


# --- Einlesen --------------------------------------------------------------


def test_neue_quelle_wird_eingelesen(api, alice, alice_rag_source):
    """Nach dem Upload ist die Quelle durchsuchbar, ohne Zutun des Nutzers."""
    response = api.get(f"/api/sources/{alice_rag_source['id']}", headers=auth(alice))
    assert response.status_code == 200, response.text

    quelle = response.json()
    assert quelle["status"] == "ready", (
        f"Status {quelle['status']}, Fehlercode {quelle.get('error_code')}"
    )
    assert quelle["error_code"] is None
    assert quelle["page_count"] == 3


def test_chunks_tragen_quelle_seite_und_markierung(
    service, alice_notebook, alice_rag_source
):
    """Die drei Angaben, ohne die der Sprung ins PDF nicht funktioniert."""
    rows = (
        service.table("chunks")
        .select("source_id, notebook_id, page_number, chunk_index, content, "
                "char_start, char_end, rects, embedding")
        .eq("source_id", alice_rag_source["id"])
        .order("chunk_index")
        .execute()
        .data
    )
    assert rows, "keine Chunks angelegt"

    for row in rows:
        assert row["source_id"] == alice_rag_source["id"]
        assert row["notebook_id"] == alice_notebook
        assert 1 <= row["page_number"] <= 3
        assert row["rects"], f"Chunk {row['chunk_index']} ohne Rechtecke"
        assert row["embedding"] is not None

    assert [r["chunk_index"] for r in rows] == list(range(len(rows)))
    assert {r["page_number"] for r in rows} == {1, 2, 3}


def test_gespeicherter_inhalt_passt_noch_zu_den_offsets(service, alice_rag_source):
    """Gegenprobe gegen die Datei selbst, nach dem Weg durch die Datenbank.

    Der Inhalt eines Chunks muss weiterhin exakt dem Ausschnitt entsprechen, auf
    den seine Offsets zeigen. Sonst markiert der Viewer eine andere Stelle als
    die, die das Modell gelesen hat.
    """
    seiten = {p.number: p for p in extract_pages(FIXTURES / "rag.pdf")}
    rows = (
        service.table("chunks")
        .select("page_number, content, char_start, char_end")
        .eq("source_id", alice_rag_source["id"])
        .execute()
        .data
    )
    for row in rows:
        seite = seiten[row["page_number"]]
        assert row["content"] == seite.text[row["char_start"] : row["char_end"]]


# --- Frage und Beleg -------------------------------------------------------


def test_frage_liefert_antwort_mit_beleg(api, alice, alice_notebook, alice_rag_source):
    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    assert response.status_code == 201, response.text

    antwort = response.json()
    assert antwort["code"] is None, f"unerwarteter Code: {antwort['code']}"
    assert antwort["citations"], "Antwort ohne Beleg"
    assert antwort["text"].strip()

    beleg = antwort["citations"][0]
    assert beleg["page_number"] == RAG_FACT_PAGE
    assert beleg["filename"] == "handbuch.pdf"
    assert beleg["source_id"] == alice_rag_source["id"]
    assert beleg["rects"]
    # Die Belegziffer muss auch im Text stehen, sonst ist sie nicht anklickbar.
    assert f"[{beleg['marker']}]" in antwort["text"]


def test_beleg_zeigt_auf_die_tatsaechliche_textstelle(
    api, alice, alice_notebook, alice_rag_source
):
    """Der Kern des Ganzen: Die Markierung sitzt auf dem Satz, der die Frage
    beantwortet - gepruefft gegen eine frische Extraktion derselben Datei."""
    seite = next(
        p for p in extract_pages(FIXTURES / "rag.pdf") if p.number == RAG_FACT_PAGE
    )
    start = seite.text.index(RAG_FACT)
    erwartete_rects = [
        r.as_dict() for r in seite.rects_for_span(start, start + len(RAG_FACT))
    ]
    assert erwartete_rects

    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    beleg = response.json()["citations"][0]

    for erwartet in erwartete_rects:
        assert any(_umschlossen(erwartet, haben) for haben in beleg["rects"]), (
            "Die Zeile des Zielsatzes liegt in keinem Rechteck des Belegs"
        )


def test_belegrechtecke_sind_normalisiert(api, alice, alice_notebook, alice_rag_source):
    """Der Viewer multipliziert nur noch mit der Seitengroesse. Werte ausserhalb
    von 0..1 waeren dort stillschweigend eine Markierung neben der Seite."""
    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    for beleg in response.json()["citations"]:
        for r in beleg["rects"]:
            assert 0.0 <= r["x"] <= 1.0 and 0.0 <= r["y"] <= 1.0
            assert 0.0 < r["w"] <= 1.0 and 0.0 < r["h"] <= 1.0
            assert r["x"] + r["w"] <= 1.0001 and r["y"] + r["h"] <= 1.0001


def test_frage_ohne_passende_stelle_wird_nicht_erfunden(
    api, alice, alice_notebook, alice_rag_source
):
    """Keine Antwort ohne Grundlage - und bei fehlendem Treffer gar kein
    Modellaufruf."""
    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": "Welche Fluggesellschaft fliegt montags nach Lissabon?"},
        headers=auth(alice),
    )
    assert response.status_code == 201, response.text

    antwort = response.json()
    assert antwort["citations"] == []
    assert antwort["code"] in {"no_relevant_passage", "no_valid_citation"}
    assert "[" not in antwort["text"]


# --- Verlauf und Persistenz ------------------------------------------------


def test_verlauf_ueberlebt_den_reload(api, alice, alice_notebook, alice_rag_source):
    """Nach einem Reload muss der Sprung weiterhin funktionieren - also muessen
    Seite und Rechtecke am gespeicherten Zitat haengen, nicht nur im
    Antwort-JSON."""
    api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )

    response = api.get(
        f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice)
    )
    assert response.status_code == 200, response.text

    verlauf = response.json()
    assert [m["role"] for m in verlauf] == ["user", "assistant"]
    assert verlauf[0]["content"] == RAG_QUESTION

    belege = verlauf[1]["citations"]
    assert belege, "Zitat im Verlauf verloren"
    assert belege[0]["page_number"] == RAG_FACT_PAGE
    assert belege[0]["rects"]


def test_folgefrage_bleibt_in_derselben_unterhaltung(
    api, alice, alice_notebook, alice_rag_source
):
    for frage in (RAG_QUESTION, "Und wie ist die Haftung geregelt?"):
        response = api.post(
            f"/api/notebooks/{alice_notebook}/messages",
            json={"content": frage},
            headers=auth(alice),
        )
        assert response.status_code == 201, response.text

    verlauf = api.get(
        f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice)
    ).json()
    assert [m["role"] for m in verlauf] == ["user", "assistant", "user", "assistant"]
    assert verlauf[2]["content"] == "Und wie ist die Haftung geregelt?"


# --- Abgrenzung ------------------------------------------------------------


def test_frage_ohne_quellen_wird_klar_abgewiesen(api, alice):
    response = api.post(
        "/api/notebooks", json={"title": "Noch leer"}, headers=auth(alice)
    )
    leeres_notebook = response.json()["id"]

    antwort = api.post(
        f"/api/notebooks/{leeres_notebook}/messages",
        json={"content": "Worum geht es hier?"},
        headers=auth(alice),
    )
    assert antwort.status_code == 409
    assert antwort.json()["detail"]["code"] == "no_sources"


def test_fremdes_notebook_kann_nicht_befragt_werden(
    api, mallory, alice_notebook, alice_rag_source
):
    response = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(mallory),
    )
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "not_found"


def test_fremder_verlauf_ist_nicht_lesbar(
    api, alice, mallory, alice_notebook, alice_rag_source
):
    api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    response = api.get(
        f"/api/notebooks/{alice_notebook}/messages", headers=auth(mallory)
    )
    assert response.status_code == 404


def test_suche_bleibt_im_eigenen_notebook(api, alice, alice_rag_source):
    """Ein zweites Notebook desselben Nutzers darf die Stellen des ersten nicht
    finden. RLS greift hier nicht - beide gehoeren A. Das muss der
    Notebook-Filter leisten."""
    zweites = api.post(
        "/api/notebooks", json={"title": "Anderes Thema"}, headers=auth(alice)
    ).json()["id"]

    with (FIXTURES / "simple.pdf").open("rb") as handle:
        hochgeladen = api.post(
            f"/api/notebooks/{zweites}/sources",
            files={"file": ("anderes.pdf", handle, "application/pdf")},
            headers=auth(alice),
        )
    assert hochgeladen.status_code == 201, hochgeladen.text

    antwort = api.post(
        f"/api/notebooks/{zweites}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    ).json()

    for beleg in antwort["citations"]:
        assert beleg["source_id"] != alice_rag_source["id"]
        assert beleg["filename"] != "handbuch.pdf"


def test_match_chunks_laesst_sich_nicht_auf_fremde_notebooks_richten(
    settings, mallory, alice_notebook, alice_rag_source
):
    """Die Suchfunktion laeuft als `security invoker`. Ein fremder Aufrufer
    bekommt nichts, auch wenn er die richtige Notebook-ID kennt."""
    from app.db import user_client
    from app.rag.fakes import HashingEmbeddings
    from app.rag.llm import embedding_kennung

    client = user_client(settings, mallory.token)
    vektor = HashingEmbeddings(settings.embedding_dimensions).embed_query(RAG_QUESTION)

    result = client.rpc(
        "match_chunks",
        {
            "p_notebook_id": alice_notebook,
            "p_query_embedding": vektor,
            "p_embedding_model": embedding_kennung(settings),
            "p_match_count": 50,
            "p_min_similarity": 0.0,
        },
    ).execute()
    assert result.data == []


# --- Fehlerbehandlung ------------------------------------------------------


@pytest.mark.parametrize(
    "fixture,erwarteter_code",
    [("broken.pdf", "pdf_unreadable"), ("no_text.pdf", "no_extractable_text")],
)
def test_unbrauchbares_pdf_endet_mit_fachlichem_fehlercode(
    api, alice, alice_notebook, fixture, erwarteter_code
):
    """Die Oberflaeche soll sagen koennen, woran es lag - nicht nur, dass etwas
    schiefging."""
    with (FIXTURES / fixture).open("rb") as handle:
        hochgeladen = api.post(
            f"/api/notebooks/{alice_notebook}/sources",
            files={"file": (fixture, handle, "application/pdf")},
            headers=auth(alice),
        )
    assert hochgeladen.status_code == 201, hochgeladen.text

    quelle = api.get(
        f"/api/sources/{hochgeladen.json()['id']}", headers=auth(alice)
    ).json()
    assert quelle["status"] == "failed"
    assert quelle["error_code"] == erwarteter_code


def test_gescheiterte_quelle_liefert_keine_treffer(
    api, alice, alice_notebook, service
):
    """Eine Quelle, die nicht eingelesen werden konnte, darf keine Chunks
    hinterlassen haben."""
    with (FIXTURES / "no_text.pdf").open("rb") as handle:
        hochgeladen = api.post(
            f"/api/notebooks/{alice_notebook}/sources",
            files={"file": ("leer.pdf", handle, "application/pdf")},
            headers=auth(alice),
        )
    quelle_id = hochgeladen.json()["id"]
    rows = service.table("chunks").select("id").eq("source_id", quelle_id).execute().data
    assert rows == []


# --- Wie genau sitzt die Markierung? --------------------------------------
#
# Die Tests oben pruefen, dass der Zielsatz *innerhalb* der Markierung liegt.
# Das allein ist zu schwach: Es waere auch erfuellt, wenn die Anwendung
# einfach die ganze Seite einfaerbte. Genau dieser Fall lag zwischenzeitlich
# vor und fiel nicht auf (F-09). Die folgenden Tests grenzen nach oben ab.


def _belegen(api, alice, notebook_id, frage=RAG_QUESTION):
    response = api.post(
        f"/api/notebooks/{notebook_id}/messages",
        json={"content": frage},
        headers=auth(alice),
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_markierung_faerbt_nicht_die_ganze_seite_ein(
    api, alice, alice_notebook, alice_rag_source
):
    """Eine Markierung ueber die gesamte Seite waere keine Fundstelle."""
    antwort = _belegen(api, alice, alice_notebook)
    beleg = antwort["citations"][0]

    oben = min(r["y"] for r in beleg["rects"])
    unten = max(r["y"] + r["h"] for r in beleg["rects"])
    anteil = unten - oben

    assert anteil < 0.5, (
        f"Die Markierung deckt {anteil:.0%} der Seitenhoehe ab - das ist keine "
        "Fundstelle mehr, sondern die halbe Seite"
    )


def test_markierung_laesst_den_rest_der_seite_aus(
    api, alice, alice_notebook, alice_rag_source
):
    """Gegenprobe von der anderen Seite: Die erste Zeile der Seite gehoert zu
    einem anderen Chunk und darf nicht mitmarkiert sein."""
    seite = next(
        p for p in extract_pages(FIXTURES / "rag.pdf") if p.number == RAG_FACT_PAGE
    )
    erste_zeile = [w for w in seite.words if w.line == 0]
    assert erste_zeile, "Fixture ohne erste Zeile"
    erstes_wort = erste_zeile[0].rect.as_dict()

    beleg = _belegen(api, alice, alice_notebook)["citations"][0]
    assert not any(_umschlossen(erstes_wort, r) for r in beleg["rects"]), (
        "Die Markierung reicht bis in die erste Zeile der Seite"
    )


def test_markierung_trifft_den_zielsatz_genauer_als_zufall(
    api, alice, alice_notebook, alice_rag_source
):
    """Der Zielsatz muss *innerhalb* der markierten Flaeche liegen und diese
    darf nur ein kleines Vielfaches seiner eigenen Hoehe umfassen."""
    seite = next(
        p for p in extract_pages(FIXTURES / "rag.pdf") if p.number == RAG_FACT_PAGE
    )
    start = seite.text.index(RAG_FACT)
    satz = seite.rects_for_span(start, start + len(RAG_FACT))
    satz_hoehe = max(r.y + r.h for r in satz) - min(r.y for r in satz)

    beleg = _belegen(api, alice, alice_notebook)["citations"][0]
    markiert = max(r["y"] + r["h"] for r in beleg["rects"]) - min(
        r["y"] for r in beleg["rects"]
    )

    assert markiert <= satz_hoehe * 25, (
        f"Markierung {markiert:.3f} gegenueber Zielsatz {satz_hoehe:.3f}"
    )


# --- Behauptung ohne Beleg -------------------------------------------------
#
# `LexicalChatModel` schreibt Saetze aus den Textstellen ab und kann deshalb
# keine unbelegte Behauptung aufstellen. Nur fuer diesen Abschnitt ist die
# Modellantwort vorgegeben; Suche, Zitatpruefung und Speichern bleiben echt.

# Steht so nicht in der Quelle, dort sind es dreiundzwanzig Werktage.
BEHAUPTUNG = "Die Kuendigungsfrist betraegt vierzig Werktage"


def _modell_antwortet(monkeypatch, text: str) -> None:
    monkeypatch.setattr(
        chat_modul, "get_chat_model", lambda _settings: FakeListChatModel(responses=[text])
    )


@pytest.mark.parametrize(
    "modelltext",
    [f"{BEHAUPTUNG}.", f"{BEHAUPTUNG} [99]."],
    ids=["keine_ziffer", "erfundene_ziffer"],
)
def test_behauptung_ohne_gueltigen_beleg_wird_verworfen(
    api, alice, alice_notebook, alice_rag_source, monkeypatch, modelltext
):
    """Der Nutzer bekommt die Behauptung nicht zu sehen, auch nicht spaeter.

    Der Verlauf gehoert dazu: Er erscheint nach einem Reload wieder und geht
    mit der naechsten Frage zurueck in den Prompt.
    """
    _modell_antwortet(monkeypatch, modelltext)
    meldung = MESSAGES[ErrorCode.NO_VALID_CITATION]

    antwort = _belegen(api, alice, alice_notebook)

    # Der Code belegt zugleich, dass die Suche etwas fand und das Modell gefragt
    # wurde. Ohne Treffer hiesse er `no_relevant_passage`.
    assert antwort["code"] == "no_valid_citation"
    assert antwort["text"] == meldung
    assert antwort["citations"] == []

    verlauf = api.get(
        f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice)
    ).json()
    assert [(m["role"], m["content"], m["citations"]) for m in verlauf] == [
        ("user", RAG_QUESTION, []),
        ("assistant", meldung, []),
    ]


def test_dieselbe_behauptung_mit_gueltigem_beleg_kommt_an(
    api, alice, alice_notebook, alice_rag_source, monkeypatch
):
    """Gegenprobe: Verworfen wird wegen des fehlenden Belegs, nicht wegen des
    Inhalts. Ob die Textstelle die Aussage traegt, prueft die Anwendung nicht."""
    _modell_antwortet(monkeypatch, f"{BEHAUPTUNG} [1].")

    antwort = _belegen(api, alice, alice_notebook)

    assert antwort["code"] is None
    assert antwort["text"] == f"{BEHAUPTUNG} [1]."
    assert [b["marker"] for b in antwort["citations"]] == [1]
