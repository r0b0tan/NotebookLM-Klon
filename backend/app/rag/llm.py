"""Fabrik fuer Embedding- und Chatmodell.

Der Anbieter steckt an genau einer Stelle. Ein Wechsel - etwa von OpenAI auf
ein lokales Modell - beruehrt nur diese Datei; Einlesen, Suche und
Antwortaufbau kennen nur die LangChain-Schnittstellen ``Embeddings`` und
``BaseChatModel``.

Genau dafuer wird LangChain hier verwendet, und nur dafuer: als einheitliche
Schnittstelle zu Modellen. Die Suche laeuft direkt ueber pgvector, nicht ueber
einen LangChain-Retriever - eine Abstraktion ueber eine einzige
Datenbankfunktion waere Ballast ohne Gegenwert (ADR 0003).
"""

from __future__ import annotations

import logging
from functools import lru_cache

from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel

from app.config import Settings

logger = logging.getLogger(__name__)


class ModelConfigurationError(RuntimeError):
    """Die Modellkonfiguration ist unbrauchbar - fruehzeitig und laut melden."""


def embedding_kennung(settings: Settings) -> str:
    """Benennt den Vektorraum, aus dem die Embeddings dieser Konfiguration
    stammen.

    Die Kennung wird zu jedem Chunk gespeichert und beim Suchen verlangt. Ohne
    sie liegen Vektoren verschiedener Modelle im selben Index, und der Abstand
    zwischen ihnen ist eine Zahl, die wie Aehnlichkeit aussieht und keine ist.

    Drei Angaben, weil jede einzelne den Vektorraum wechselt:

    * der Anbieter -- ``fake`` rechnet mit Hashes, nicht mit Gelerntem,
    * das Modell -- ``text-embedding-3-small`` und ``-3-large`` sind nicht
      vergleichbar,
    * die Dimensionszahl -- OpenAI kuerzt auf Wunsch, und ein gekuerzter
      Vektor zeigt in eine andere Richtung als der volle.

    Sie steht bewusst hier und nicht bei der Datenbank: Dieses Modul ist die
    einzige Stelle, die den Anbieter kennt, und soll es bleiben.
    """
    if settings.use_fake_models:
        return f"fake:hashing:{settings.embedding_dimensions}"
    return f"openai:{settings.openai_embedding_model}:{settings.embedding_dimensions}"


@lru_cache(maxsize=4)
def _cached_openai_embeddings(model: str, dimensions: int, api_key: str) -> Embeddings:
    from langchain_openai import OpenAIEmbeddings

    return OpenAIEmbeddings(model=model, dimensions=dimensions, api_key=api_key)


def get_embeddings(settings: Settings) -> Embeddings:
    if settings.use_fake_models:
        from app.rag.fakes import HashingEmbeddings

        logger.warning(
            "LLM_PROVIDER=fake: deterministische Doubles statt echter Modelle. "
            "Im Betrieb darf das nicht gesetzt sein."
        )
        return HashingEmbeddings(dimensions=settings.embedding_dimensions)

    if not settings.openai_api_key:
        raise ModelConfigurationError("OPENAI_API_KEY fehlt")
    return _cached_openai_embeddings(
        settings.openai_embedding_model,
        settings.embedding_dimensions,
        settings.openai_api_key,
    )


def get_chat_model(settings: Settings) -> BaseChatModel:
    if settings.use_fake_models:
        from app.rag.fakes import LexicalChatModel

        return LexicalChatModel()

    if not settings.openai_api_key:
        raise ModelConfigurationError("OPENAI_API_KEY fehlt")
    from langchain_openai import ChatOpenAI

    return ChatOpenAI(
        model=settings.openai_chat_model,
        api_key=settings.openai_api_key,
        # Belege sollen aus dem Kontext kommen, nicht aus Fantasie.
        temperature=0.0,
        timeout=60,
        max_retries=2,
    )
