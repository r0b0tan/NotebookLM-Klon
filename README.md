# NotebookLM-Klon

Kleiner NotebookLM-Nachbau: PDFs in Notebooks hochladen, Fragen dazu stellen,
Antworten mit belegbaren Zitaten erhalten und vom Zitat an die Fundstelle im
PDF springen.

> **Stand:** in Arbeit. Die Kette steht vollstaendig: Upload, Textextraktion
> mit Positionsdaten, Chunking, Embeddings, Suche, Antwort mit geprueftem Zitat
> und Sprung an die markierte Stelle im PDF. Dazu Authentifizierung, Datenmodell
> und Row Level Security. Als Naechstes kommt die Oberflaeche.

## Architektur in einem Absatz

Angular im Browser, FastAPI als Backend, Supabase als Plattform (Postgres mit
pgvector, Auth, Storage). Angular nutzt Supabase direkt nur fuer die
Authentifizierung; alle Daten laufen ueber FastAPI, das pro Request mit dem
Nutzer-JWT arbeitet, sodass Row Level Security auch hinter der API greift.
PDF-Verarbeitung liegt im Backend, weil sie CPU-gebunden ist. Begruendung und
verworfene Alternativen: [docs/discovery.md](docs/discovery.md).

## Einrichtung

```bash
git clone <repo> && cd NotebookLM-Klon
cp .env.example .env                       # Werte eintragen

# Backend
python3 -m venv .venv
./.venv/bin/pip install -e "backend[dev]"

# Frontend
cd frontend && npm install && npx playwright install chromium && cd ..

# Lokale Supabase-Instanz (benoetigt Docker)
npx supabase start
npx supabase db reset          # Migrationen einspielen
npx supabase status -o json    # Werte fuer die .env ablesen
```

## Tests ausfuehren

```bash
# Backend: Unit-Tests, ohne Abhaengigkeiten
cd backend && ../.venv/bin/python -m pytest tests/test_extract.py

# Backend: alles, inklusive Integrationstests gegen lokales Supabase
set -a; source .env; set +a
cd backend && ../.venv/bin/python -m pytest

# Frontend: End-to-End im echten Browser
./.venv/bin/python backend/scripts/export_spike_data.py   # Pruefdaten erzeugen
cd frontend && npx playwright test
```

Die Integrationstests ueberspringen sich selbst, wenn keine lokale
Supabase-Konfiguration gesetzt ist. **Kein Test ruft ein kostenpflichtiges
Modell auf:** Die Integrationstests erzwingen `LLM_PROVIDER=fake` und damit
deterministische Ersatzmodelle (E-20). Die PDF-Fixtures werden beim ersten
Backend-Testlauf automatisch erzeugt. Kein Test ruft eine kostenpflichtige API
auf.

Die Zugriffstrennung wird mit **zwei echten Konten** geprueft: ob Konto B ueber
die API, direkt ueber die Supabase Data API oder direkt ueber den Storage an
die Daten von Konto A kommt -- einschliesslich des Versuchs, sich fuer eine
fremde Datei eine Signed URL auszustellen. Siehe
[ADR 0002](docs/adr/0002-autorisierung-zwei-schichten.md).

## Die Kette am Stueck ausprobieren

Ohne OpenAI-Schluessel, mit deterministischen Ersatzmodellen:

```bash
set -a; source .env; set +a
./.venv/bin/python backend/scripts/export_spike_data.py
./.venv/bin/python backend/scripts/export_pipeline_citation.py
```

Das zweite Skript laedt ein PDF hoch, liest es ein, stellt eine Frage und gibt
Antwort samt Beleg aus. Die Rechtecke des Belegs landen unveraendert in der
Pruefseite -- was dort markiert wird, ist genau das, was die API geantwortet
hat. Beide Skripte vor `npx playwright test` ausfuehren.

## Pruefseite fuer die Zitat-Navigation

```bash
./.venv/bin/python backend/scripts/export_spike_data.py
cd frontend && npm start
```

Unter <http://localhost:4200> laesst sich die Zitat-Navigation manuell
nachvollziehen: Dokument waehlen, Fundstelle anklicken, Zoomstufe wechseln.
Enthalten sind die kniffligen Faelle -- gedrehte Seiten, versetzte CropBox und
derselbe Satz zweimal auf einer Seite.

## Dokumentation

| Datei | Inhalt |
|---|---|
| [docs/discovery.md](docs/discovery.md) | Anforderungsanalyse, Architekturvarianten, Risiken, Teststrategie, Implementierungsplan |
| [docs/entscheidungen-christoph.md](docs/entscheidungen-christoph.md) | Entscheidungs-Logbuch mit Begruendungen |
| [docs/fundstuecke.md](docs/fundstuecke.md) | Protokoll der interessanten Fehler, mit Ursache und Lehre |
| [docs/adr/](docs/adr/) | Architecture Decision Records |
| [AGENTS.md](AGENTS.md) | Arbeitsregeln fuer Coding Agents |
