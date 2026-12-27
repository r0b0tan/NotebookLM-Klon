"""Die Kennung des Vektorraums.

Sie ist der einzige Hinweis darauf, aus welchem Modell ein gespeicherter
Vektor stammt. Verwechselt sie zwei Vektorraeume, ist der Schutz wertlos:
`match_chunks` liesse genau die Mischung durch, die sie verhindern soll.

Geprueft wird deshalb nicht, dass die Funktion *eine* Zeichenkette liefert,
sondern dass sie fuer je zwei Konfigurationen, deren Vektoren nicht
vergleichbar sind, auch zwei verschiedene Kennungen liefert.
"""

from __future__ import annotations

import pytest

from app.config import Settings
from app.rag.llm import embedding_kennung


def _settings(**ueberschreibungen) -> Settings:
    werte = {
        "SUPABASE_URL": "http://127.0.0.1:54321",
        "SUPABASE_ANON_KEY": "anon",
        "SUPABASE_SERVICE_ROLE_KEY": "service",
        "SUPABASE_JWT_SECRET": "geheim",
        "LLM_PROVIDER": "openai",
        "OPENAI_EMBEDDING_MODEL": "text-embedding-3-small",
        "EMBEDDING_DIMENSIONS": 1536,
    }
    werte.update(ueberschreibungen)
    return Settings(**werte)  # type: ignore[arg-type]


def test_doubles_und_echtes_modell_teilen_sich_keine_kennung():
    """Der Fall, der die Spalte ueberhaupt noetig gemacht hat.

    Hash-Vektoren und OpenAI-Vektoren lagen zuvor ununterscheidbar im selben
    Index.
    """
    assert embedding_kennung(_settings(LLM_PROVIDER="fake")) != embedding_kennung(
        _settings(LLM_PROVIDER="openai")
    )


def test_verschiedene_modelle_ergeben_verschiedene_kennungen():
    klein = _settings(OPENAI_EMBEDDING_MODEL="text-embedding-3-small")
    gross = _settings(OPENAI_EMBEDDING_MODEL="text-embedding-3-large")
    assert embedding_kennung(klein) != embedding_kennung(gross)


def test_verschiedene_dimensionszahlen_ergeben_verschiedene_kennungen():
    """OpenAI kuerzt Vektoren auf Wunsch. Ein gekuerzter Vektor zeigt in eine
    andere Richtung als der volle - vergleichbar sind sie nicht."""
    voll = _settings(EMBEDDING_DIMENSIONS=1536)
    gekuerzt = _settings(EMBEDDING_DIMENSIONS=512)
    assert embedding_kennung(voll) != embedding_kennung(gekuerzt)


def test_dimensionszahl_unterscheidet_auch_die_doubles():
    """Abgrenzung nach unten: Auch im fake-Zweig darf die Kennung nicht
    konstant sein. Sonst waere die Zusicherung oben nur fuer OpenAI erfuellt."""
    a = _settings(LLM_PROVIDER="fake", EMBEDDING_DIMENSIONS=1536)
    b = _settings(LLM_PROVIDER="fake", EMBEDDING_DIMENSIONS=512)
    assert embedding_kennung(a) != embedding_kennung(b)


def test_gleiche_konfiguration_ergibt_gleiche_kennung():
    """Abgrenzung nach oben: Waere jede Kennung verschieden - etwa mit einem
    Zeitstempel darin -, bestuenden alle Tests oben, und keine Suche faende je
    wieder etwas."""
    assert embedding_kennung(_settings()) == embedding_kennung(_settings())


@pytest.mark.parametrize(
    "bestandteil",
    ["fake", "hashing"],
)
def test_kennung_der_doubles_ist_als_solche_lesbar(bestandteil):
    """Die Kennung steht in der Datenbank und wird von Menschen gelesen, wenn
    jemand fragt, warum eine Quelle nichts findet."""
    assert bestandteil in embedding_kennung(_settings(LLM_PROVIDER="fake"))


def test_kennung_nennt_anbieter_modell_und_dimensionszahl():
    kennung = embedding_kennung(_settings())
    assert kennung == "openai:text-embedding-3-small:1536"
