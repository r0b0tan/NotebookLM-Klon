"""Aehnlichkeitssuche ueber die Chunks eines Notebooks.

Die Suche laeuft ueber die Datenbankfunktion ``match_chunks`` und **mit dem
Nutzer-Client**. Damit entscheidet Row Level Security, welche Chunks sichtbar
sind - nicht der uebergebene Parameter. Waere hier der Service-Client im
Einsatz, waere ``p_notebook_id`` die einzige Zugriffspruefung, und ein
vertippter oder manipulierter Wert holte fremde Textstellen in die Antwort.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from supabase import Client

from app.config import Settings
from app.rag.llm import embedding_kennung

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class RetrievedChunk:
    """Ein Suchtreffer samt allem, was Antwort und Sprung ins PDF brauchen."""

    id: str
    source_id: str
    filename: str
    page_number: int
    chunk_index: int
    content: str
    char_start: int
    char_end: int
    # Normalisierte Rechtecke, direkt wie im Viewer verwendet.
    rects: tuple[dict[str, float], ...]
    similarity: float


def search_chunks(
    *,
    client: Client,
    settings: Settings,
    notebook_id: str,
    query_embedding: list[float],
    top_k: int | None = None,
    min_similarity: float | None = None,
) -> tuple[RetrievedChunk, ...]:
    result = client.rpc(
        "match_chunks",
        {
            "p_notebook_id": notebook_id,
            "p_query_embedding": query_embedding,
            # Begrenzt die Suche auf Chunks aus demselben Vektorraum. Die
            # Datenbankfunktion verlangt den Wert ohne Default -- vergessen
            # kann man ihn also nicht.
            "p_embedding_model": embedding_kennung(settings),
            "p_match_count": top_k if top_k is not None else settings.retrieval_top_k,
            "p_min_similarity": (
                min_similarity
                if min_similarity is not None
                else settings.retrieval_min_similarity
            ),
        },
    ).execute()

    return tuple(_to_chunk(row) for row in (result.data or []))


def _to_chunk(row: dict[str, Any]) -> RetrievedChunk:
    rects = row.get("rects") or []
    return RetrievedChunk(
        id=str(row["id"]),
        source_id=str(row["source_id"]),
        filename=str(row["filename"]),
        page_number=int(row["page_number"]),
        chunk_index=int(row["chunk_index"]),
        content=str(row["content"]),
        char_start=int(row["char_start"]),
        char_end=int(row["char_end"]),
        rects=tuple(
            {
                "x": float(r["x"]),
                "y": float(r["y"]),
                "w": float(r["w"]),
                "h": float(r["h"]),
            }
            for r in rects
        ),
        similarity=float(row["similarity"]),
    )
