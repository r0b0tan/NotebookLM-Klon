"""Tests fuer die Modell-Doubles.

Die Doubles sind Teil des ausgelieferten Pakets und tragen die gesamte
Beweislast der Integrationstests. Ein stilles Fehlverhalten hier wuerde dort
gruene Tests erzeugen, die nichts belegen - deshalb werden sie selbst geprueft.

Anlass war ein konkreter Fehler (F-09): Das Chatmodell nahm die *gesamte*
Nachricht als Frage, inklusive aller Textstellen. Dadurch stimmte es mit jedem
Satz des Dokuments ueberein und antwortete mit dem laengsten statt dem
passenden. Die Integrationstests blieben gruen, weil sie nur Seitenzahl und
Rechtecke prueften - und der Chunk zufaellig die ganze Seite umfasste.
"""

from __future__ import annotations

import pytest
from langchain_core.messages import HumanMessage, SystemMessage

from app.rag.answer import build_messages
from app.rag.fakes import HashingEmbeddings, LexicalChatModel, _frage, _kontextbloecke
from app.rag.retrieval import RetrievedChunk
from app.rag.suchfrage import suchfrage_formulieren


def chunk(nr: int, text: str) -> RetrievedChunk:
    return RetrievedChunk(
        id=f"c{nr}", source_id="s", filename="f.pdf", page_number=nr, chunk_index=nr,
        content=text, char_start=0, char_end=len(text), rects=(), similarity=0.5,
    )


LAUFZEIT = (
    "Abschnitt zwei behandelt die Laufzeit.\n"
    "Die Kuendigungsfrist betraegt drei Monate zum Quartalsende.\n"
    "Wird nicht gekuendigt, verlaengert sich die Laufzeit automatisch.\n"
    "Eine Kuendigung bedarf der Schriftform."
)
HAFTUNG = (
    "Abschnitt drei behandelt die Haftung.\n"
    "Die Haftung ist auf den Auftragswert begrenzt.\n"
    "Fuer entgangenen Gewinn wird nicht gehaftet."
)


# --- Das Chatmodell --------------------------------------------------------


def test_frage_wird_von_den_textstellen_getrennt():
    """F-09: Ohne diese Trennung deckt sich die 'Frage' mit dem ganzen Dokument."""
    nachricht = str(build_messages("Wie lang ist die Kuendigungsfrist?",
                                   (chunk(2, LAUFZEIT),))[-1].content)
    assert _frage(nachricht) == "Wie lang ist die Kuendigungsfrist?"
    assert "Abschnitt zwei" not in _frage(nachricht)


def test_das_double_formuliert_keine_folgefrage_aus():
    """Leer heisst: nicht gelungen. Dann sucht die Anwendung mit Wortlaut und Verlauf."""
    verlauf = (("user", "Wie lang ist die Frist?"), ("assistant", "Drei Monate. [1]"))
    assert suchfrage_formulieren(LexicalChatModel(), "Und danach?", verlauf) == ""


def test_antwort_nennt_den_satz_der_die_frage_beantwortet():
    modell = LexicalChatModel()
    antwort = modell.invoke(
        build_messages("Wie lang ist die Kuendigungsfrist?", (chunk(2, LAUFZEIT),))
    )
    assert "Kuendigungsfrist betraegt drei Monate" in antwort.content
    assert "[1]" in antwort.content


def test_antwort_waehlt_den_passenden_block_von_mehreren():
    modell = LexicalChatModel()
    antwort = modell.invoke(
        build_messages(
            "Wie ist die Haftung begrenzt?",
            (chunk(2, LAUFZEIT), chunk(3, HAFTUNG)),
        )
    )
    assert "[2]" in antwort.content
    assert "[1]" not in antwort.content
    assert "Haftung" in antwort.content


def test_ohne_wortdeckung_kommt_kein_beleg():
    """Damit auch der Weg 'kein gueltiger Beleg' im Test befahren wird."""
    modell = LexicalChatModel()
    antwort = modell.invoke(
        build_messages("Welche Fluggesellschaft fliegt nach Lissabon?",
                       (chunk(2, LAUFZEIT),))
    )
    assert "[" not in antwort.content


def test_nur_textstellen_zaehlen_als_block():
    """Belegziffern aus Systemnachricht oder Verlauf duerfen nicht als
    Textstelle durchgehen - sonst zeigte ein Beleg auf einen Chunk, den es in
    dieser Frage gar nicht gab."""
    nachricht = str(build_messages("Frage?", (chunk(2, LAUFZEIT),))[-1].content)
    bloecke = _kontextbloecke(nachricht)
    assert len(bloecke) == 1
    assert bloecke[0][0] == 1
    assert "</textstellen>" not in bloecke[0][1]
    assert "Frage:" not in bloecke[0][1]


def test_quellenzeile_gehoert_nicht_zum_inhalt():
    """Sonst antwortete das Double auf eine Frage nach dem Dateinamen mit der
    Quellenzeile, und ein Test hielte das fuer einen Satz aus dem Dokument."""
    nachricht = str(
        build_messages("Frage?", (chunk(2, LAUFZEIT), chunk(3, HAFTUNG)))[-1].content
    )
    assert "(Quelle: f.pdf, Seite 2)" in nachricht
    assert [inhalt.strip() for _, inhalt in _kontextbloecke(nachricht)] == [LAUFZEIT, HAFTUNG]


def test_block_ohne_quellenzeile_bleibt_lesbar():
    """``test_eval_e21`` baut seine Prompts von Hand, ohne Quellenzeile."""
    nachricht = "<textstellen>\n[1] Erster Satz.\n\n[2] Zweiter Satz.\n</textstellen>"
    assert [i.strip() for _, i in _kontextbloecke(nachricht)] == ["Erster Satz.", "Zweiter Satz."]


def test_verlauf_verfaelscht_die_blockzaehlung_nicht():
    modell = LexicalChatModel()
    antwort = modell.invoke(
        [
            SystemMessage(content="Belege mit [1]."),
            HumanMessage(content="Fruehere Frage [1]?"),
            *build_messages("Wie ist die Haftung begrenzt?", (chunk(3, HAFTUNG),))[1:],
        ]
    )
    assert "[1]" in antwort.content
    assert "[2]" not in antwort.content


# --- Das Embedding-Double --------------------------------------------------


def test_embedding_ist_deterministisch():
    modell = HashingEmbeddings(64)
    assert modell.embed_query("Kuendigungsfrist") == modell.embed_query("Kuendigungsfrist")


def test_embedding_hat_die_verlangte_dimension():
    for dim in (16, 256, 1536):
        assert len(HashingEmbeddings(dim).embed_query("Text")) == dim


def test_embedding_ist_normiert():
    """Sonst waere der Kosinusabstand von der Textlaenge abhaengig."""
    modell = HashingEmbeddings(128)
    for text in ("kurz", "ein deutlich laengerer Text mit vielen Woertern darin"):
        laenge = sum(v * v for v in modell.embed_query(text)) ** 0.5
        assert laenge == pytest.approx(1.0)


def test_aehnliche_texte_liegen_naeher_beieinander():
    """Der eigentliche Grund fuer dieses Double: Mit Zufallsvektoren waere
    jeder Treffer gleich wahrscheinlich und der Retrieval-Test wertlos."""
    modell = HashingEmbeddings(1536)
    frage = modell.embed_query("Wie lang ist die Kuendigungsfrist?")
    passend = modell.embed_query(LAUFZEIT)
    unpassend = modell.embed_query(HAFTUNG)

    def kosinus(a, b):
        return sum(x * y for x, y in zip(a, b, strict=True))

    assert kosinus(frage, passend) > kosinus(frage, unpassend)


def test_wortloser_text_ergibt_keinen_nullvektor():
    """Ein Nullvektor hat im Kosinusabstand keine definierte Richtung."""
    vektor = HashingEmbeddings(32).embed_query("   ")
    assert sum(v * v for v in vektor) == pytest.approx(1.0)


def test_ungueltige_dimension_wird_abgelehnt():
    with pytest.raises(ValueError):
        HashingEmbeddings(0)
