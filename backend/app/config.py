"""Konfiguration aus Umgebungsvariablen. Keine Vorgabewerte fuer Geheimnisse."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    supabase_url: str = Field(alias="SUPABASE_URL")
    supabase_anon_key: str = Field(alias="SUPABASE_ANON_KEY")
    # Nur im Ingestion-Pfad verwendet, nie in einem Handler, der Nutzerdaten
    # liest, und nie im Frontend-Bundle.
    supabase_service_role_key: str = Field(alias="SUPABASE_SERVICE_ROLE_KEY")
    supabase_storage_bucket: str = Field(default="sources", alias="SUPABASE_STORAGE_BUCKET")
    # Nur fuer Projekte mit symmetrischer JWT-Signatur (HS256) noetig.
    supabase_jwt_secret: str | None = Field(default=None, alias="SUPABASE_JWT_SECRET")

    max_upload_bytes: int = Field(default=26_214_400, alias="MAX_UPLOAD_BYTES")
    max_pages_per_pdf: int = Field(default=200, alias="MAX_PAGES_PER_PDF")

    signed_url_ttl_seconds: int = Field(default=300, alias="SIGNED_URL_TTL_SECONDS")

    @property
    def jwks_url(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"

    @property
    def issuer(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
