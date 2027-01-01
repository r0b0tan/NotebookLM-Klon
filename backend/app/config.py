"""Konfiguration aus Umgebungsvariablen. Keine Vorgabewerte fuer Geheimnisse."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # ``hide_input_in_errors``: Pydantic druckt sonst die Eingabe mit. Sie ist
    # zwar gekuerzt, das Ende des letzten Werts bleibt aber stehen -- und das
    # kann ein Schluessel sein. Der Startfehler steht im Containerprotokoll.
    model_config = SettingsConfigDict(
        env_file=".env", extra="ignore", hide_input_in_errors=True
    )

    supabase_url: str = Field(alias="SUPABASE_URL")
    supabase_anon_key: str = Field(alias="SUPABASE_ANON_KEY")
    # Nur im Ingestion-Pfad verwendet, nie in einem Handler, der Nutzerdaten
    # liest, und nie im Frontend-Bundle.
    supabase_service_role_key: str = Field(alias="SUPABASE_SERVICE_ROLE_KEY")
    supabase_storage_bucket: str = Field(default="sources", alias="SUPABASE_STORAGE_BUCKET")
    # Nur fuer Projekte mit symmetrischer JWT-Signatur (HS256) noetig.
    supabase_jwt_secret: str | None = Field(default=None, alias="SUPABASE_JWT_SECRET")

    max_upload_bytes: int = Field(default=26_214_400, alias="MAX_UPLOAD_BYTES")
    max_pages_per_pdf: int = Field(default=400, alias="MAX_PAGES_PER_PDF")
    # Die Seitengrenze sagt nichts darueber, wie viel auf einer Seite steht. Drei
    # Geschaeftsberichte mit 312 bis 355 Seiten brauchten hoechstens 3281
    # Textstellen, 211 MB und lokal 46 Sekunden. Der Speicher gilt fuer den
    # Prozess, der das PDF liest, und muss samt Server in `mem_limit` aus
    # compose.yaml passen. Siehe F-63.
    max_chunks_per_pdf: int = Field(default=8000, ge=1, alias="MAX_CHUNKS_PER_PDF")
    pdf_memory_limit_mb: int = Field(default=600, ge=100, alias="PDF_MEMORY_LIMIT_MB")
    pdf_timeout_seconds: int = Field(default=300, ge=1, alias="PDF_TIMEOUT_SECONDS")
    # Obergrenze fuer die Modellkosten je Nutzer. 0 schaltet die Grenze ab -
    # nur fuer Tests gedacht, nicht fuer den Betrieb.
    max_questions_per_day: int = Field(default=50, alias="MAX_QUESTIONS_PER_DAY")
    # Dasselbe fuer Dokumente. Erneutes Verarbeiten zaehlt mit, es bettet
    # dasselbe noch einmal ein. Mit MAX_CHUNKS_PER_PDF kostet ein Dokument
    # hoechstens rund 1,2 Mio. Token beim Einbetten.
    max_uploads_per_day: int = Field(default=50, alias="MAX_UPLOADS_PER_DAY")
    # Nach dieser Zeit gilt eine Quelle, die noch in Arbeit ist, als
    # abgebrochen. Ein Prozessabbruch mitten im Einlesen hinterlaesst sonst
    # eine Quelle, die fuer immer "wird verarbeitet" anzeigt und weder
    # benutzbar noch wiederholbar ist.
    ingestion_timeout_seconds: int = Field(default=600, alias="INGESTION_TIMEOUT_SECONDS")
    # Wie viele Dokumente zugleich eingelesen werden, die uebrigen warten. Eins,
    # weil drei grosse Berichte auf einmal das Token-Kontingent des
    # Einbettungsmodells sprengen: gemessen 1,55 Mio. Token gegen ein Limit von
    # 1,0 Mio. je Minute, zwei von drei Dokumenten verloren (F-51). Mehr lohnt
    # auch sonst kaum, das Lesen ist Rechenarbeit auf einem Kern.
    ingestion_concurrency: int = Field(default=1, ge=1, alias="INGESTION_CONCURRENCY")

    # --- Modelle ----------------------------------------------------------
    # "openai" oder "fake". "fake" schaltet deterministische Doubles ein und
    # erlaubt den vollstaendigen Durchlauf ohne API-Schluessel und ohne Kosten.
    # Ein weiterer Anbieter kommt hier erst dazu, wenn ``app/rag/llm.py`` ihn
    # auch bedient: Als freier Text fuehrte jeder andere Wert still zu OpenAI.
    llm_provider: Literal["openai", "fake"] = Field(default="openai", alias="LLM_PROVIDER")
    openai_api_key: str | None = Field(default=None, alias="OPENAI_API_KEY")
    openai_chat_model: str = Field(default="gpt-6-luna", alias="OPENAI_CHAT_MODEL")
    # Wie viel das Modell vor der Antwort nachdenkt. Nur fuer Reasoning-Modelle;
    # ein Modell ohne Reasoning lehnt den Parameter ab. Deshalb bedeutet der
    # leere Wert "gar nicht senden" - das ist der Rueckweg auf ein Modell wie
    # gpt-4o-mini, ohne den eine Rueckstellung des Modellnamens allein jede
    # Anfrage scheitern liesse.
    #
    # Die zulaessigen Werte stehen hier als Literal und nicht als Pruefung im
    # Aufrufpfad: Ein Tippfehler soll beim Start auffallen und nicht bei der
    # ersten Frage eines Nutzers. Dafuer sorgt ``beim_start`` in ``app/main.py``.
    openai_reasoning_effort: Literal["", "none", "low", "medium", "high", "xhigh", "max"] = Field(
        default="low", alias="OPENAI_REASONING_EFFORT"
    )
    # Obergrenze fuer eine Modellantwort, samt dem, was das Modell davor denkt.
    # Antworten hier brauchen einen Bruchteil davon; sie faengt eine Antwort ab,
    # die nicht aufhoert. Zu knapp gewaehlt scheitern bei hoeherem Denkaufwand
    # richtige Antworten.
    max_answer_tokens: int = Field(default=4000, ge=1, alias="MAX_ANSWER_TOKENS")
    openai_embedding_model: str = Field(
        default="text-embedding-3-small", alias="OPENAI_EMBEDDING_MODEL"
    )
    # Muss zur Spaltendefinition vector(1536) passen. Weicht beides
    # voneinander ab, lehnt die Datenbank den Insert ab - laut und sofort,
    # nicht still mit falschen Treffern.
    embedding_dimensions: int = Field(default=1536, alias="EMBEDDING_DIMENSIONS")

    # --- Zerlegung und Suche ----------------------------------------------
    # 600 statt der zunaechst gewaehlten 1200 Zeichen. Gemessen: In einem
    # 1200-Zeichen-Chunk geht eine einzelne Tatsachenangabe zwischen
    # Fuelltext unter - der Chunk mit der Antwort landete nur auf Rang 3 der
    # Suche. Bei 600 Zeichen steht er auf Rang 1, und die Markierung im PDF
    # deckt 18 statt 39 Prozent der Seite ab. Siehe E-19.
    chunk_max_chars: int = Field(default=600, alias="CHUNK_MAX_CHARS")
    chunk_overlap_chars: int = Field(default=100, alias="CHUNK_OVERLAP_CHARS")
    retrieval_top_k: int = Field(default=12, alias="RETRIEVAL_TOP_K")
    # Unterhalb dieser Aehnlichkeit wird gar kein Modell aufgerufen: keine
    # Antwort ohne Grundlage, und keine Kosten fuer eine Frage, zu der nichts
    # im Dokument steht.
    retrieval_min_similarity: float = Field(
        default=0.25, alias="RETRIEVAL_MIN_SIMILARITY"
    )
    # Wie viele vorangegangene Wortmeldungen in den Prompt wandern.
    history_turns: int = Field(default=6, alias="HISTORY_TURNS")

    signed_url_ttl_seconds: int = Field(default=300, alias="SIGNED_URL_TTL_SECONDS")

    @field_validator("llm_provider", mode="before")
    @classmethod
    def _schreibweise_vereinheitlichen(cls, wert: object) -> object:
        return wert.strip().lower() if isinstance(wert, str) else wert

    @property
    def use_fake_models(self) -> bool:
        return self.llm_provider == "fake"

    @property
    def jwks_url(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"

    @property
    def issuer(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
