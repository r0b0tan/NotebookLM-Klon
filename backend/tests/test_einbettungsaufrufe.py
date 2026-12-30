"""Was beim Einbetten passiert, wenn der Anbieter bremst (F-51).

Ein 429 von OpenAI ist meist eine Bitte um eine halbe Sekunde Geduld. Mit den
zwei Wiederholungen, die LangChain von Haus aus einstellt, ging daran ein ganzes
Dokument samt minutenlanger Extraktion verloren.

Gesprochen wird hier mit einem echten HTTP-Server auf dieser Maschine, nicht mit
einem ersetzten Client: Ob wiederholt wird, entscheidet das SDK, und genau
dessen Verhalten ist der Gegenstand. Bezahlt wird dabei nichts.
"""

from __future__ import annotations

import json
import threading
import uuid
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from app.config import Settings
from app.errors import ErrorCode
from app.rag import ingest as ingest_modul
from app.rag.llm import get_embeddings

DIMENSIONEN = 3


class Anbieter:
    """Weist die ersten `abweisungen` Anfragen mit 429 ab, danach antwortet er."""

    def __init__(self) -> None:
        self.abweisungen = 0
        self.anfragen = 0
        self.adresse = ""


@pytest.fixture
def anbieter(monkeypatch) -> Iterator[Anbieter]:
    stand = Anbieter()

    class Antwort(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            anfrage = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            stand.anfragen += 1
            if stand.anfragen <= stand.abweisungen:
                self._senden(429, {"error": {"message": "Rate limit", "type": "tokens"}})
                return
            self._senden(
                200,
                {
                    "object": "list",
                    "model": anfrage["model"],
                    "usage": {"prompt_tokens": 1, "total_tokens": 1},
                    "data": [
                        {"object": "embedding", "index": i, "embedding": [0.1] * DIMENSIONEN}
                        for i in range(len(anfrage["input"]))
                    ],
                },
            )

        def _senden(self, status: int, inhalt: dict) -> None:
            koerper = json.dumps(inhalt).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(koerper)))
            # Der Anbieter nennt die Wartezeit selbst, im Ernstfall 493 ms.
            self.send_header("retry-after-ms", "1")
            self.end_headers()
            self.wfile.write(koerper)

        def log_message(self, *_: object) -> None:
            """Kein Zugriffslog in der Testausgabe."""

    server = HTTPServer(("127.0.0.1", 0), Antwort)
    faden = threading.Thread(target=server.serve_forever, daemon=True)
    faden.start()
    stand.adresse = f"http://127.0.0.1:{server.server_port}/v1"

    monkeypatch.delenv("OPENAI_API_BASE", raising=False)
    monkeypatch.setenv("OPENAI_BASE_URL", stand.adresse)

    # tiktoken laedt seine Tabelle beim ersten Gebrauch aus dem Netz. Wie ein
    # Text in Token zerfaellt, ist hier ohne Belang.
    class Zerlegung:
        def encode_ordinary(self, text: str) -> list[int]:
            return [1] * max(1, len(text))

    monkeypatch.setattr("tiktoken.encoding_for_model", lambda _m: Zerlegung())

    yield stand
    server.shutdown()
    server.server_close()


def _settings() -> Settings:
    return Settings(  # type: ignore[call-arg]
        SUPABASE_URL="http://127.0.0.1:54321",
        SUPABASE_ANON_KEY="anon",
        SUPABASE_SERVICE_ROLE_KEY="service",
        LLM_PROVIDER="openai",
        # Je Test ein eigener: Der Client wird je Schluessel zwischengespeichert
        # und behielte sonst die Adresse des vorigen Tests.
        OPENAI_API_KEY=f"sk-test-{uuid.uuid4().hex}",
        EMBEDDING_DIMENSIONS=DIMENSIONEN,
    )


def test_ein_voruebergehendes_ratenlimit_kostet_nicht_das_dokument(anbieter):
    """Fuenf Abweisungen hintereinander, danach geht es weiter."""
    anbieter.abweisungen = 5

    vektoren = ingest_modul._embed(["eins", "zwei"], _settings())

    assert len(vektoren) == 2
    assert anbieter.anfragen == 6


def test_ein_dauerhaftes_ratenlimit_endet_trotzdem(anbieter):
    """Abgrenzung nach oben: Geduld ja, Endlosschleife nein.

    Eingelesen wird nacheinander -- ein Dokument, das ewig wiederholt, hielte
    alle folgenden mit auf.
    """
    anbieter.abweisungen = 10_000

    with pytest.raises(ingest_modul.IngestionError) as gefangen:
        ingest_modul._embed(["eins"], _settings())

    assert gefangen.value.code == ErrorCode.EMBEDDING_FAILED
    assert anbieter.anfragen < 20


def test_ein_einbettungsaufruf_hat_ein_zeitlimit(anbieter):
    """Ohne Angabe reicht LangChain `None` durch, also gar keins.

    Ein Aufruf, der nie zurueckkommt, belegte den einzigen Platz im Einlesen
    fuer immer.
    """
    zeitlimit = get_embeddings(_settings()).client._client.timeout

    assert isinstance(zeitlimit, int | float)
    assert 0 < zeitlimit <= 60
