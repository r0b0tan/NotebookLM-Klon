"""Zwei Quellen in einem Notizbuch: wer belegt was (AP-01).

**Warum dieser Test existiert.** Der Durchlauf in `test_rag_durchlauf.py`
prueft die Zuordnung eines Belegs mit `beleg["filename"] == "handbuch.pdf"` --
in einem Notizbuch mit genau *einer* Quelle. Diese Zusicherung kann gar nicht
fehlschlagen: Waere der Dateiname fest auf die erste Quelle verdrahtet, bliebe
sie gruen. Das ist dieselbe Familie wie F-38 -- eine Pruefung, die ihren
Gegenstand nicht treffen kann, sichert nichts zu.

Gebraucht wird deshalb der Normalfall einer Recherche: zwei Dokumente, eine
Unterhaltung. Erst dort ist „der Beleg nennt die richtige Datei" eine Aussage.

**Was hier zugesichert wird und was nicht.** Nicht zugesichert wird, *ob* die
Suche zu einer Frage die passenden Stellen findet -- das ist Trefferqualitaet
und wird getrennt untersucht. Zugesichert wird, dass **jeder** Beleg die
Datei, die Seite und die Rechtecke genau der Quelle traegt, zu der sein Chunk
gehoert. Diese Aussage haengt nicht daran, was der Abruf liefert, und bleibt
deshalb auch dann gueltig, wenn an der Suchstrategie etwas geaendert wird.

Die beiden Fixtures teilen sich kein Fachwort: `Kuendigungsfrist` kommt nur in
`handbuch.pdf` vor, `Druckventil` nur in `bauteile.pdf`. Jede Frage ist damit
aus genau einem der beiden Dokumente zu beantworten, und zwar nachpruefbar.
"""

from __future__ import annotations

import pytest

from .conftest import auth

pytestmark = pytest.mark.integration


# Die Zielsaetze stehen in `backend/tests/fixtures/make_fixtures.py`. Hier
# steht bewusst keine Seitenzahl als Konstante: Welche Seite richtig ist,
# entscheidet die Datenbankzeile des Chunks, nicht eine Zahl in diesem Test --
# genau das ist der Pruefgegenstand (F-38).
FRAGE_VERTRAG = "Wie lang ist die Kuendigungsfrist?"
FRAGE_BAUTEIL = "Wie oft muss das Druckventil gewartet werden?"

VERTRAG = "handbuch.pdf"
BAUTEILE = "bauteile.pdf"


def _fragen(api, konto, notizbuch: str, frage: str) -> dict:
    antwort = api.post(
        f"/api/notebooks/{notizbuch}/messages",
        json={"content": frage},
        headers=auth(konto),
    )
    assert antwort.status_code == 201, antwort.text
    return antwort.json()


def _belegzeilen(service, notizbuch: str) -> list[dict]:
    """Die gespeicherten Belege samt `chunk_id`.

    Die API gibt `chunk_id` nicht heraus -- der Beleg traegt seine Fundstelle
    selbst (Migration `citation_snapshot`). Fuer die Gegenprobe gegen die
    Chunk-Zeile wird die Kennung aber gebraucht, deshalb hier der direkte Weg
    in die Tabelle.
    """
    nachrichten = (
        service.table("messages")
        .select("id, role, citations(marker, chunk_id, source_id, filename, page_number, rects)")
        .eq("notebook_id", notizbuch)
        .eq("role", "assistant")
        .order("created_at")
        .execute()
    )
    return [beleg for zeile in (nachrichten.data or []) for beleg in (zeile["citations"] or [])]


class TestJedeFrageBelegtIhrEigenesDokument:
    """A1 und A2 -- und zwar in beide Richtungen.

    Eine Richtung allein wuerde eine feste Verdrahtung nicht aufdecken: Nennt
    die Anwendung immer die erste Quelle, besteht sie A1 und faellt erst bei
    A2 durch. Umgekehrt genauso.
    """

    def test_a1_frage_zum_vertrag_belegt_nur_den_vertrag(
        self, api, alice, alice_notebook, alice_rag_source, alice_bauteile_source
    ):
        antwort = _fragen(api, alice, alice_notebook, FRAGE_VERTRAG)

        assert antwort["citations"], (
            "Keine Belege zur Frage nach der Kuendigungsfrist. Der Satz steht "
            "genau einmal in handbuch.pdf -- ohne Beleg ist nicht die "
            "Zuordnung das Problem, sondern der Abruf."
        )
        # Nach unten: wenigstens ein Beleg auf das richtige Dokument.
        assert any(b["filename"] == VERTRAG for b in antwort["citations"])
        # Nach oben: und keiner auf das andere.
        fremde = [b["filename"] for b in antwort["citations"] if b["filename"] != VERTRAG]
        assert not fremde, f"Belege auf das falsche Dokument: {fremde}"

    def test_a2_frage_zum_bauteil_belegt_nur_die_bauteile(
        self, api, alice, alice_notebook, alice_rag_source, alice_bauteile_source
    ):
        antwort = _fragen(api, alice, alice_notebook, FRAGE_BAUTEIL)

        assert antwort["citations"], (
            "Keine Belege zur Frage nach dem Druckventil. Das Wort kommt nur "
            "in bauteile.pdf vor."
        )
        assert any(b["filename"] == BAUTEILE for b in antwort["citations"])
        fremde = [b["filename"] for b in antwort["citations"] if b["filename"] != BAUTEILE]
        assert not fremde, f"Belege auf das falsche Dokument: {fremde}"


class TestBelegStimmtMitSeinerChunkZeile:
    """A3 -- die Zusicherung, die von der Trefferqualitaet unabhaengig ist.

    Gleich welche Stellen der Abruf liefert: Jeder Beleg muss die Angaben
    **seines** Chunks tragen. Faellt diese Pruefung, zeigt eine Markierung auf
    eine andere Stelle als die, auf die sie sich beruft -- der eine Fehler,
    den der Zitatvertrag strukturell ausschliessen soll.
    """

    @pytest.mark.parametrize("frage", [FRAGE_VERTRAG, FRAGE_BAUTEIL])
    def test_a3_datei_seite_und_rechtecke_stammen_aus_der_zeile_des_chunks(
        self, api, alice, alice_notebook, alice_rag_source, alice_bauteile_source, service, frage
    ):
        _fragen(api, alice, alice_notebook, frage)

        belege = _belegzeilen(service, alice_notebook)
        assert belege, "Ohne Beleg prueft dieser Test nichts."

        for beleg in belege:
            chunk = (
                service.table("chunks")
                .select("source_id, page_number, rects")
                .eq("id", beleg["chunk_id"])
                .single()
                .execute()
                .data
            )
            quelle = (
                service.table("sources")
                .select("filename")
                .eq("id", chunk["source_id"])
                .single()
                .execute()
                .data
            )

            assert beleg["source_id"] == chunk["source_id"], (
                f"Beleg [{beleg['marker']}] nennt Quelle {beleg['source_id']}, "
                f"sein Chunk gehoert aber zu {chunk['source_id']}."
            )
            assert beleg["filename"] == quelle["filename"], (
                f"Beleg [{beleg['marker']}] nennt die Datei {beleg['filename']}, "
                f"der Chunk stammt aus {quelle['filename']}."
            )
            assert beleg["page_number"] == chunk["page_number"], (
                f"Beleg [{beleg['marker']}] zeigt auf Seite {beleg['page_number']}, "
                f"sein Chunk steht auf Seite {chunk['page_number']}."
            )
            assert beleg["rects"] == chunk["rects"], (
                f"Die Markierung des Belegs [{beleg['marker']}] weicht von den "
                "Rechtecken seines Chunks ab."
            )


class TestZuordnungUeberlebtDenNeuenAbruf:
    """A4 -- der Verlauf wird nach einem Neuladen frisch aus der Datenbank
    geholt. Die Zuordnung darf dabei nicht verrutschen."""

    def test_a4_nach_dem_neuladen_nennt_jeder_beleg_dieselbe_datei(
        self, api, alice, alice_notebook, alice_rag_source, alice_bauteile_source
    ):
        sofort = _fragen(api, alice, alice_notebook, FRAGE_BAUTEIL)
        assert sofort["citations"], "Ohne Beleg prueft dieser Test nichts."

        erneut = api.get(f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice))
        assert erneut.status_code == 200, erneut.text
        antworten = [n for n in erneut.json() if n["role"] == "assistant"]
        assert len(antworten) == 1

        def kern(belege):
            return sorted(
                (b["filename"], b["page_number"], b["source_id"]) for b in belege
            )

        assert kern(antworten[0]["citations"]) == kern(sofort["citations"])

        # Und zwar richtig, nicht nur gleich: Ein durchgehend falscher Beleg
        # waere vorher wie nachher derselbe und kaeme durch einen reinen
        # Vergleich hindurch.
        assert {b["filename"] for b in antworten[0]["citations"]} == {BAUTEILE}


class TestEineAntwortBelegtZweiQuellen:
    """A5 -- mehrere Belege aus verschiedenen Quellen in **einer** Antwort.

    Dieser Fall laesst sich nicht ueber eine echte Frage herbeifuehren: Das
    lexikalische Double nennt genau eine Ziffer, und welche Stellen der Abruf
    liefert, entscheidet die Trefferqualitaet. Beides wird hier deshalb durch
    kontrollierte Doubles ausgeklammert -- die Stellen kommen als *echte*
    Datenbankzeilen aus beiden Quellen, und das Modelldouble belegt beide.

    Geprueft wird damit genau die Zuordnung: Zwei Belege in einer Antwort,
    jeder mit den Angaben seiner eigenen Quelle. Verwechselte die Anwendung
    die Reihenfolge oder setzte sie fuer beide dieselbe Quelle ein, faellt
    dieser Test -- und nur dieser, denn die Faelle A1 bis A4 kommen mit einer
    Quelle je Antwort aus.
    """

    @staticmethod
    def _chunk(service, source_id: str, filename: str):
        from app.rag.retrieval import RetrievedChunk

        zeile = (
            service.table("chunks")
            .select("id, source_id, page_number, chunk_index, content, char_start, char_end, rects")
            .eq("source_id", source_id)
            .order("chunk_index")
            .limit(1)
            .execute()
            .data[0]
        )
        return RetrievedChunk(
            id=zeile["id"],
            source_id=zeile["source_id"],
            filename=filename,
            page_number=zeile["page_number"],
            chunk_index=zeile["chunk_index"],
            content=zeile["content"],
            char_start=zeile["char_start"],
            char_end=zeile["char_end"],
            rects=tuple(zeile["rects"]),
            similarity=0.9,
        )

    @pytest.fixture
    def zwei_belegte_stellen(
        self, monkeypatch, service, alice_rag_source, alice_bauteile_source
    ):
        """Setzt je eine echte Stelle aus beiden Quellen in den Abruf -- und
        ein Modell, das beide belegt."""
        from app.api import chat

        stellen = (
            self._chunk(service, alice_rag_source["id"], VERTRAG),
            self._chunk(service, alice_bauteile_source["id"], BAUTEILE),
        )

        def suche(**_kwargs):
            return stellen

        class Doppelbeleg:
            def invoke(self, _messages):
                class Antwort:
                    content = "Dazu steht beides in den Quellen. [1] [2]"

                return Antwort()

        monkeypatch.setattr(chat, "search_chunks", suche)
        monkeypatch.setattr(chat, "get_chat_model", lambda _settings: Doppelbeleg())
        return stellen

    def test_a5_beide_belege_tragen_die_daten_ihrer_eigenen_quelle(
        self, api, alice, alice_notebook, zwei_belegte_stellen
    ):
        antwort = _fragen(api, alice, alice_notebook, "Was steht in beiden Dokumenten?")

        belege = {b["marker"]: b for b in antwort["citations"]}
        assert sorted(belege) == [1, 2], f"Erwartet wurden zwei Belege, bekommen: {belege}"

        for marker, stelle in zip((1, 2), zwei_belegte_stellen, strict=True):
            beleg = belege[marker]
            assert beleg["source_id"] == stelle.source_id
            assert beleg["filename"] == stelle.filename
            assert beleg["page_number"] == stelle.page_number
            assert tuple(beleg["rects"]) == stelle.rects

        # Und die beiden zeigen wirklich auf verschiedene Dokumente - sonst
        # waere die Pruefung oben auch bei zweimal derselben Quelle erfuellt.
        assert {b["filename"] for b in belege.values()} == {VERTRAG, BAUTEILE}

    def test_a5_persistenz_der_erneute_abruf_liefert_dieselbe_zuordnung(
        self, api, alice, alice_notebook, zwei_belegte_stellen
    ):
        sofort = _fragen(api, alice, alice_notebook, "Was steht in beiden Dokumenten?")

        erneut = api.get(f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice))
        assert erneut.status_code == 200, erneut.text
        antworten = [n for n in erneut.json() if n["role"] == "assistant"]
        assert len(antworten) == 1

        def kern(belege):
            return sorted(
                (b["marker"], b["filename"], b["page_number"], b["source_id"]) for b in belege
            )

        assert kern(antworten[0]["citations"]) == kern(sofort["citations"])
        assert len(antworten[0]["citations"]) == 2

        # Auch hier die Abgrenzung nach oben: Zwei Belege, die nach dem
        # Neuladen beide auf dasselbe Dokument zeigen, waeren mit sich selbst
        # stimmig und trotzdem falsch.
        assert {b["filename"] for b in antworten[0]["citations"]} == {VERTRAG, BAUTEILE}


class TestQuellenzustaendeBeiMehrerenQuellen:
    """B1 bis B3 -- entschieden am 2026-12-29: Sobald **eine** brauchbare
    Quelle vorliegt, kann gefragt werden."""

    @staticmethod
    def _setzen(service, source_id: str, **felder):
        service.table("sources").update(felder).eq("id", source_id).execute()

    def test_b1_eine_bereite_und_eine_laufende_quelle_wird_beantwortet(
        self, api, alice, alice_notebook, alice_rag_source, alice_bauteile_source, service
    ):
        self._setzen(service, alice_bauteile_source["id"], status="processing", phase="lesen")

        antwort = _fragen(api, alice, alice_notebook, FRAGE_VERTRAG)

        assert antwort["citations"], "Mit einer bereiten Quelle muss geantwortet werden."
        # Belegt werden kann nur, was eingelesen ist.
        assert {b["filename"] for b in antwort["citations"]} == {VERTRAG}

    def test_b2_alle_quellen_gescheitert_wird_abgewiesen(
        self, api, alice, alice_notebook, alice_rag_source, alice_bauteile_source, service
    ):
        for quelle in (alice_rag_source, alice_bauteile_source):
            self._setzen(service, quelle["id"], status="failed", error_code="ingestion_failed")

        antwort = api.post(
            f"/api/notebooks/{alice_notebook}/messages",
            json={"content": FRAGE_VERTRAG},
            headers=auth(alice),
        )

        assert antwort.status_code == 409, antwort.text
        assert antwort.json()["detail"]["code"] == "sources_not_ready"

        # Die Frage wandert nicht in den Verlauf: Sie konnte nicht bearbeitet
        # werden, und eine Frage ohne Antwort im Verlauf sieht aus wie ein
        # verlorener Durchgang.
        verlauf = api.get(f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice))
        assert verlauf.json() == []

    def test_b3_eine_gescheiterte_und_eine_bereite_quelle_wird_beantwortet(
        self, api, alice, alice_notebook, alice_rag_source, alice_bauteile_source, service
    ):
        """Abgrenzung nach oben zu B2: Eine gescheiterte Quelle allein darf
        das Notizbuch nicht sperren."""
        self._setzen(
            service, alice_bauteile_source["id"], status="failed", error_code="ingestion_failed"
        )

        antwort = _fragen(api, alice, alice_notebook, FRAGE_VERTRAG)

        assert antwort["citations"]
        assert {b["filename"] for b in antwort["citations"]} == {VERTRAG}
