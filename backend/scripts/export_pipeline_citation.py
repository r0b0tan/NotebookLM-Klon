"""Faehrt die gesamte Kette und exportiert das *echte* Zitat fuer den Browser.

Unterschied zu ``export_spike_data.py``: Dort werden die Rechtecke direkt aus
der Extraktion berechnet - das prueft den Viewer, aber nicht die Kette davor.
Hier laeuft der vollstaendige Weg:

    Upload -> Extraktion -> Chunking -> Embeddings -> Frage -> Antwort mit Zitat

und was anschliessend im Browser markiert wird, ist genau das, was die API
geantwortet hat. Geht unterwegs ein Offset verloren oder wird ein Rechteck
falsch normalisiert, sieht man es an der Markierung.

Das Skript startet keinen Server: Die API laeuft im Testclient. Es braucht aber
eine laufende lokale Supabase-Instanz und die Werte aus `supabase status` in der
.env, weil Storage, Datenbank und Anmeldung echt sind.

Aufruf (nach export_spike_data.py):
    set -a; source .env; set +a
    ./.venv/bin/python backend/scripts/export_pipeline_citation.py

Danach: cd frontend && npx playwright test
"""

from __future__ import annotations

import json
import shutil
import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "backend" / "tests" / "fixtures"
TARGET_DIR = ROOT / "frontend" / "public" / "spike"
SPIKE_JSON = TARGET_DIR / "spike-data.json"

DOKUMENT_ID = "pipeline"
DATEINAME = "pipeline.pdf"


def main() -> int:
    sys.path.insert(0, str(ROOT / "backend"))

    from fastapi.testclient import TestClient
    from supabase import ClientOptions, create_client

    from app.config import Settings, get_settings
    from app.db import service_client
    from tests.fixtures.make_fixtures import RAG_QUESTION
    from tests.fixtures.make_fixtures import main as make_fixtures

    if not (FIXTURES / "rag.pdf").exists():
        make_fixtures()

    # Ohne Doubles wuerde dieses Skript Geld kosten. Es soll ein Beleg sein,
    # kein Kostenposten - und es muss jederzeit wiederholbar sein.
    import os

    os.environ["LLM_PROVIDER"] = "fake"
    get_settings.cache_clear()
    settings = Settings()  # type: ignore[call-arg]

    from app.main import app

    service = service_client(settings)
    email = f"spike-{uuid.uuid4().hex[:10]}@example.test"
    password = f"Pw-{uuid.uuid4().hex}"
    angelegt = service.auth.admin.create_user(
        {"email": email, "password": password, "email_confirm": True}
    )
    anon = create_client(
        settings.supabase_url,
        settings.supabase_anon_key,
        options=ClientOptions(auto_refresh_token=False, persist_session=False),
    )
    sitzung = anon.auth.sign_in_with_password({"email": email, "password": password})
    assert sitzung.session is not None
    kopf = {"Authorization": f"Bearer {sitzung.session.access_token}"}

    try:
        with TestClient(app) as api:
            notebook = api.post(
                "/api/notebooks", json={"title": "Durchlauf"}, headers=kopf
            ).json()["id"]

            with (FIXTURES / "rag.pdf").open("rb") as fh:
                quelle = api.post(
                    f"/api/notebooks/{notebook}/sources",
                    files={"file": (DATEINAME, fh, "application/pdf")},
                    headers=kopf,
                )
            quelle.raise_for_status()
            quelle_id = quelle.json()["id"]

            zustand = api.get(f"/api/sources/{quelle_id}", headers=kopf).json()
            if zustand["status"] != "ready":
                print(
                    f"FEHLER: Quelle endete mit Status {zustand['status']} "
                    f"(Code {zustand.get('error_code')})",
                    file=sys.stderr,
                )
                return 1

            antwort = api.post(
                f"/api/notebooks/{notebook}/messages",
                json={"content": RAG_QUESTION},
                headers=kopf,
            ).json()
    finally:
        service.auth.admin.delete_user(angelegt.user.id)

    belege = antwort.get("citations") or []
    if not belege:
        print(
            "FEHLER: Die Kette lieferte kein Zitat "
            f"(Code {antwort.get('code')}). Nichts zu exportieren.",
            file=sys.stderr,
        )
        return 1

    TARGET_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copy2(FIXTURES / "rag.pdf", TARGET_DIR / DATEINAME)

    dokument = {
        "id": DOKUMENT_ID,
        "label": "Aus der Kette: Frage, Antwort, Beleg",
        "file": DATEINAME,
        "pageCount": zustand["page_count"],
        "rotation": 0,
        "question": RAG_QUESTION,
        "answer": antwort["text"],
        "citations": [
            {
                "id": f"{DOKUMENT_ID}-beleg-{beleg['marker']}",
                "label": f"Beleg [{beleg['marker']}]",
                "page": beleg["page_number"],
                "quote": beleg.get("quote"),
                # Unveraendert aus der API-Antwort. Hier wird nichts
                # nachgerechnet - sonst prueft der Browser-Test wieder nur
                # sich selbst.
                "rects": beleg["rects"],
            }
            for beleg in belege
        ],
    }

    daten = json.loads(SPIKE_JSON.read_text()) if SPIKE_JSON.exists() else {"documents": []}
    daten["documents"] = [
        d for d in daten["documents"] if d["id"] != DOKUMENT_ID
    ] + [dokument]
    SPIKE_JSON.write_text(json.dumps(daten, indent=2, ensure_ascii=False))

    print(f"Frage:   {RAG_QUESTION}")
    print(f"Antwort: {antwort['text']}")
    for beleg in belege:
        print(
            f"Beleg [{beleg['marker']}]: Seite {beleg['page_number']}, "
            f"{len(beleg['rects'])} Rechtecke, Datei {beleg['filename']}"
        )
    print(f"\nExportiert nach {SPIKE_JSON}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
