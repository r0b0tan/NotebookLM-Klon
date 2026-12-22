# NotebookLM-Klon

Kleiner NotebookLM-Nachbau: PDFs in Notebooks hochladen, Fragen dazu stellen,
Antworten mit belegbaren Zitaten erhalten und vom Zitat an die Fundstelle im
PDF springen.

> **Stand:** in Arbeit. Aktuell fertig: Textextraktion mit Positionsdaten
> (Arbeitspaket 0a/0b, Backend-Anteil). Die Anwendung selbst laeuft noch nicht.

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
cp .env.example .env        # Werte eintragen
python3 -m venv .venv
./.venv/bin/pip install -e "backend[dev]"
```

## Tests ausfuehren

```bash
cd backend && ../.venv/bin/python -m pytest
```

Die PDF-Fixtures werden beim ersten Lauf automatisch erzeugt. Kein Test ruft
eine kostenpflichtige API auf.

## Dokumentation

| Datei | Inhalt |
|---|---|
| [docs/discovery.md](docs/discovery.md) | Anforderungsanalyse, Architekturvarianten, Risiken, Teststrategie, Implementierungsplan |
| [docs/entscheidungen-christoph.md](docs/entscheidungen-christoph.md) | Entscheidungs-Logbuch mit Begruendungen |
| [docs/adr/](docs/adr/) | Architecture Decision Records |
| [AGENTS.md](AGENTS.md) | Arbeitsregeln fuer Coding Agents |
