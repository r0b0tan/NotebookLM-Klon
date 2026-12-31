"""Der Versuch zu E-21: Was passiert mit einer Folgefrage ohne eigenes Subjekt?

Aufbau: Ein Handbuch mit drei Bauteilen. Jedes hat ein Wartungsintervall und
einen Preis, und die Preissaetze sind bis auf den Bauteilnamen gleich
formuliert. Gefragt wird erst nach einem bestimmten Bauteil, dann nur noch
"Und was kostet der Austausch?".

Was dabei herauskam (gemessen am 2026-12-23, mit dem lexikalischen Double):

* Die **erste** Frage trifft das richtige Bauteil. Der Test dazu laeuft gruen
  und zeigt, dass Fixture und Kette in Ordnung sind.
* Die **Folgefrage** findet mit der eingestellten Mindestaehnlichkeit gar
  nichts: Die Anwendung sagt "keine passende Stelle". Aergerlich, aber ehrlich.
* Senkt man die Schwelle, wird es schlimmer statt besser. Der beste Treffer
  ist dann die **Steuerplatine** - das falsche Bauteil. Die Anwendung
  antwortet dann "Der Austausch der Steuerplatine kostet 1250 Euro", mit einem
  echten Beleg auf eine echte Stelle.

Der letzte Punkt ist der eigentliche Grund fuer E-21. Der Zitatvertrag schuetzt
davor, dass sich das Modell eine Quelle ausdenkt. Er schuetzt nicht davor, dass
die Suche die **falsche** Stelle liefert - dann ist die Antwort falsch und
trotzdem lueckenlos belegt. Das ist die unangenehmste Sorte Fehler, die dieses
System machen kann.

**Seit der Umsetzung von E-21 (S2b) gilt das nicht mehr fuer die Anwendung,
aber weiter fuer die Rohsuche.** Eine Frage mit Vorgeschichte loest jetzt zwei
Suchen aus - blosser Wortlaut und um den Verlauf angereicherte Anfrage -, und
beide Trefferlisten werden ueber ihre Raenge zusammengefuehrt. Die Folgefrage
landet damit beim richtigen Bauteil.

Die Schwaeche der Rohsuche ist davon **unberuehrt**: Mit dem blossen Wortlaut
der Folgefrage und ohne Mindestaehnlichkeit liegt weiterhin das falsche Bauteil
vorn. S2b behebt das nicht, es stellt eine zweite Suche daneben. Beides steht
unten nebeneinander, damit aus "die Anwendung antwortet richtig" nicht
"die Suche trifft richtig" gelesen wird.

Die frueheren ``xfail(strict=True)``-Markierungen sind damit erledigt. Sie
haben getan, wofuer sie da waren: Als die Umsetzung griff, schlugen sie ins
Gegenteil um und haben sich gemeldet.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.fixtures.make_fixtures import (
    FOLGEFRAGE_ERSTE,
    FOLGEFRAGE_PREIS,
    FOLGEFRAGE_ZWEITE,
)
from tests.integration.conftest import Account, _make_account, auth

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"
DRUCKVENTIL_SEITE = 1


@pytest.fixture(scope="module")
def alice(settings, service) -> Account:
    """Ein eigenes Konto fuer diese Datei.

    Das sitzungsweite Konto teilt sich 50 Fragen am Tag mit allen anderen Tests.
    Mit den Fragen von hier reichte das nicht mehr, und der letzte Test des
    Laufs bekam ein 429.
    """
    return _make_account(settings, service)


@pytest.fixture
def handbuch(api, alice, alice_notebook) -> str:
    """Ein Handbuch mit drei Bauteilen, frisch hochgeladen."""
    with (FIXTURES / "folgefrage.pdf").open("rb") as datei:
        antwort = api.post(
            f"/api/notebooks/{alice_notebook}/sources",
            files={"file": ("wartung.pdf", datei, "application/pdf")},
            headers=auth(alice),
        )
    assert antwort.status_code == 201, antwort.text
    assert antwort.json()["status"] in {"pending", "processing", "ready"}
    return alice_notebook


def _fragen(api, alice, notebook_id: str, frage: str) -> dict:
    antwort = api.post(
        f"/api/notebooks/{notebook_id}/messages",
        json={"content": frage},
        headers=auth(alice),
    )
    assert antwort.status_code == 201, antwort.text
    return antwort.json()


def test_die_erste_frage_trifft_das_richtige_bauteil(api, alice, handbuch):
    """Gegenprobe: Mit dem Bauteilnamen in der Frage funktioniert alles.

    Ohne diesen Test waere nicht zu unterscheiden, ob die Folgefrage scheitert
    oder das Fixture untauglich ist.
    """
    antwort = _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)
    assert antwort["citations"], f"kein Beleg, Code {antwort['code']}"
    assert antwort["citations"][0]["page_number"] == DRUCKVENTIL_SEITE


def test_folgefrage_bleibt_beim_bauteil(api, alice, handbuch):
    """Die Folgefrage nennt den Preis des zuvor besprochenen Bauteils.

    Der Kerntest zu E-21, frueher `xfail`. Gefragt wird nur
    "Und was kostet der Austausch?" - ohne das Bauteil. Die Antwort muss
    trotzdem auf dessen Seite belegt sein.
    """
    _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)
    antwort = _fragen(api, alice, handbuch, FOLGEFRAGE_ZWEITE)

    assert antwort["citations"], f"kein Beleg, Code {antwort['code']}"
    assert antwort["citations"][0]["page_number"] == DRUCKVENTIL_SEITE
    assert FOLGEFRAGE_PREIS in antwort["text"]


def test_die_rohsuche_allein_trifft_weiter_daneben(settings, alice, handbuch, api):
    """Was S2b **nicht** behebt, als Messung festgehalten.

    Eine Ebene unter der Antwort: die Suche selbst, mit dem blossen Wortlaut
    der Folgefrage und ohne Mindestaehnlichkeit. Hier liegt weiterhin das
    falsche Bauteil vorn - daran hat sich nichts geaendert und soll sich auch
    nichts aendern. S2b macht die Rohsuche nicht besser, es stellt eine zweite
    Suche daneben.

    Der Test steht hier, damit aus dem gruenen Test darueber nicht der falsche
    Schluss gezogen wird. Faellt er eines Tages um, weil die Rohsuche von sich
    aus richtig trifft, ist das eine gute Nachricht - und ein Grund, den
    zweiten Suchlauf noch einmal zu begruenden, statt ihn mitzuschleppen.
    """
    from app.db import user_client
    from app.rag.llm import get_embeddings
    from app.rag.retrieval import search_chunks

    _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)

    vektor = get_embeddings(settings).embed_query(FOLGEFRAGE_ZWEITE)
    treffer = search_chunks(
        client=user_client(settings, alice.token),
        settings=settings,
        notebook_id=handbuch,
        query_embedding=vektor,
        top_k=5,
        min_similarity=0.0,
    )
    assert treffer, "die Suche lieferte ueberhaupt nichts"
    assert treffer[0].page_number != DRUCKVENTIL_SEITE, (
        "Die Rohsuche trifft jetzt von sich aus das richtige Bauteil. Dann ist "
        "die Begruendung fuer die zweite Suche zu pruefen - und dieser Test "
        "gehoert umgeschrieben, nicht angepasst."
    )


def test_beide_suchen_zusammen_treffen_das_richtige_bauteil(
    settings, alice, handbuch, api
):
    """Dieselbe Ebene, aber der Weg, den die Anwendung wirklich geht.

    Zusammengesetzt wie in ``chat.ask``: beide Anfragen einbetten, beide Suchen
    laufen lassen, ueber ``fuse_rrf`` zusammenfuehren. Das ist die Gegenprobe
    zum Test darueber - dieselbe Frage, dasselbe Notizbuch, und trotzdem das
    richtige Bauteil auf Rang 1.
    """
    from app.db import user_client
    from app.rag.llm import get_embeddings
    from app.rag.retrieval import angereicherte_anfrage, fuse_rrf, search_chunks

    _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)

    client = user_client(settings, alice.token)
    einbetter = get_embeddings(settings)
    verlauf = (("user", FOLGEFRAGE_ERSTE),)
    anfragen = [
        FOLGEFRAGE_ZWEITE,
        angereicherte_anfrage(FOLGEFRAGE_ZWEITE, verlauf),
    ]
    assert anfragen[0] != anfragen[1], "die Anreicherung hat nichts veraendert"

    listen = [
        search_chunks(
            client=client,
            settings=settings,
            notebook_id=handbuch,
            query_embedding=einbetter.embed_query(anfrage),
            top_k=5,
            min_similarity=0.0,
        )
        for anfrage in anfragen
    ]
    treffer = fuse_rrf(listen, budget=5)

    assert treffer, "die Zusammenfuehrung lieferte nichts"
    assert treffer[0].page_number == DRUCKVENTIL_SEITE, (
        f"bester Treffer liegt auf Seite {treffer[0].page_number}, "
        f"erwartet waere Seite {DRUCKVENTIL_SEITE} (Druckventil)"
    )


@pytest.fixture
def gezaehlte_aufrufe(monkeypatch):
    """Zaehlt Einbettungen und Suchen im Handler, ohne sie zu ersetzen.

    Die echten Funktionen laufen weiter - gezaehlt wird nur. Ein Double waere
    hier falsch: Die Frage ist nicht, *ob* der Handler sucht, sondern wie oft,
    und das laesst sich nur am echten Ablauf ablesen.
    """
    from app.api import chat as chat_modul

    zaehler = {"embeddings": 0, "suchen": 0}

    echte_embeddings = chat_modul.get_embeddings
    echte_suche = chat_modul.search_chunks

    def zaehlender_einbetter(settings):
        modell = echte_embeddings(settings)

        class Mitzaehlend:
            def embed_query(self, text: str):
                zaehler["embeddings"] += 1
                return modell.embed_query(text)

            def embed_documents(self, texte):
                return modell.embed_documents(texte)

        return Mitzaehlend()

    def zaehlende_suche(**kwargs):
        zaehler["suchen"] += 1
        return echte_suche(**kwargs)

    monkeypatch.setattr("app.api.chat.get_embeddings", zaehlender_einbetter)
    monkeypatch.setattr("app.api.chat.search_chunks", zaehlende_suche)
    return zaehler


def test_ohne_verlauf_genau_eine_einbettung_und_eine_suche(
    api, alice, handbuch, gezaehlte_aufrufe
):
    """Die erste Frage eines Notizbuchs kostet nichts zusaetzlich.

    Dafuer kehrt ``_suchanfragen`` ohne Verlauf sofort zurueck. Sonst zahlte jede
    erste Frage ein zweites Embedding fuer eine Anfrage, die mit der ersten Wort
    fuer Wort uebereinstimmt - bei jedem Notizbuch, dauerhaft.
    """
    antwort = _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)
    assert antwort["citations"], f"kein Beleg, Code {antwort['code']}"
    assert gezaehlte_aufrufe == {"embeddings": 1, "suchen": 1}


def test_mit_verlauf_zwei_einbettungen_und_zwei_suchen(
    api, alice, handbuch, gezaehlte_aufrufe
):
    """Und die Folgefrage genau zwei - nicht drei, nicht eine.

    Zusammen mit dem Test darueber grenzt das nach oben *und* unten ab: Eine
    Zusicherung, die nur sagt "mindestens eine Suche", waere auch von einer
    Endlosschleife erfuellt.
    """
    _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)
    nach_der_ersten = dict(gezaehlte_aufrufe)
    assert nach_der_ersten == {"embeddings": 1, "suchen": 1}

    # Der Zaehler summiert ueber beide Fragen - gemessen wird deshalb die
    # Differenz. Gegen die Summe zu pruefen hiesse, die erste Frage ein zweites
    # Mal zu bewerten.
    _fragen(api, alice, handbuch, FOLGEFRAGE_ZWEITE)
    zuwachs = {
        schluessel: gezaehlte_aufrufe[schluessel] - nach_der_ersten[schluessel]
        for schluessel in gezaehlte_aufrufe
    }
    assert zuwachs == {"embeddings": 2, "suchen": 2}


def test_die_ausformulierte_frage_geht_in_die_suche_aber_nicht_in_die_antwort(
    api, alice, handbuch, monkeypatch
):
    """Gesucht wird mit der ausformulierten Frage und der angereicherten Anfrage.

    Beantwortet und gespeichert wird die Frage, wie sie gestellt wurde: Der
    Nutzer soll im Verlauf nichts lesen, was er nicht geschrieben hat.
    """
    from langchain_core.messages import AIMessage

    from app.api import chat as chat_modul

    _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)

    ausformuliert = "Was kostet der Austausch des Druckventils?"
    gesucht: list[str] = []
    beantwortet: list[str] = []
    einbetter_bauen = chat_modul.get_embeddings

    class Modell:
        def invoke(self, nachrichten):
            auftrag = str(nachrichten[-1].content)
            if "</gespraech>" in auftrag:
                return AIMessage(content=ausformuliert)
            beantwortet.append(auftrag)
            return AIMessage(content=f"Der Austausch kostet {FOLGEFRAGE_PREIS} Euro. [1]")

    class Einbetter:
        def __init__(self, settings) -> None:
            self.modell = einbetter_bauen(settings)

        def embed_query(self, text: str):
            gesucht.append(text)
            return self.modell.embed_query(text)

    monkeypatch.setattr(chat_modul, "get_chat_model", lambda _settings: Modell())
    monkeypatch.setattr(chat_modul, "get_embeddings", Einbetter)

    antwort = _fragen(api, alice, handbuch, FOLGEFRAGE_ZWEITE)

    assert antwort["citations"][0]["page_number"] == DRUCKVENTIL_SEITE
    assert len(gesucht) == 2
    assert gesucht[0] == ausformuliert
    assert FOLGEFRAGE_ERSTE in gesucht[1] and gesucht[1].endswith(FOLGEFRAGE_ZWEITE)
    assert len(beantwortet) == 1
    assert f"Frage: {FOLGEFRAGE_ZWEITE}" in beantwortet[0]
    assert ausformuliert not in beantwortet[0]

    verlauf = api.get(f"/api/notebooks/{handbuch}/messages", headers=auth(alice)).json()
    assert ausformuliert not in str(verlauf)


def test_ein_themenwechsel_sucht_nicht_nach_dem_alten_thema(
    api, alice, handbuch, gezaehlte_aufrufe, monkeypatch
):
    """Haelt das Modell die Frage fuer eigenstaendig, bleibt es bei einer Suche."""
    from langchain_core.messages import AIMessage

    from app.api import chat as chat_modul

    _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)
    vorher = dict(gezaehlte_aufrufe)
    double = chat_modul.get_chat_model
    neues_thema = "Was kostet der Austausch der Steuerplatine?"

    class Modell:
        def __init__(self, settings) -> None:
            self.modell = double(settings)

        def invoke(self, nachrichten):
            if "</gespraech>" in str(nachrichten[-1].content):
                return AIMessage(content=neues_thema)
            return self.modell.invoke(nachrichten)

    monkeypatch.setattr(chat_modul, "get_chat_model", Modell)

    antwort = _fragen(api, alice, handbuch, neues_thema)

    assert antwort["citations"][0]["page_number"] != DRUCKVENTIL_SEITE
    assert {k: gezaehlte_aufrufe[k] - vorher[k] for k in vorher} == {"embeddings": 1, "suchen": 1}
