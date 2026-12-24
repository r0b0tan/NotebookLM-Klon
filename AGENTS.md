# Arbeitsregeln fuer Coding Agents

Verbindlich fuer jeden Agenten, der in diesem Repository arbeitet.

## Umfang und Vorgehen

- **Keine Implementierung ohne geklaerte Anforderung.** Vor dem Code stehen
  Akzeptanzkriterien. Ist die Anforderung unklar, wird nachgefragt, nicht geraten.
- **Kleine Arbeitspakete.** Ein Arbeitspaket endet mit lauffaehigem Zustand,
  gruenen Tests und einem Commit. Keine Feature-Bloecke am Stueck.
- **Keine zusaetzlichen Features.** Der Funktionsumfang steht in
  `docs/discovery.md`, Abschnitt 9. Was dort nicht steht, wird nicht gebaut --
  auch nicht "weil es sich anbietet".
- **Keine eigenmaechtigen Architekturaenderungen.** Abweichungen von
  `docs/discovery.md` werden vorgeschlagen und begruendet, nicht einfach umgesetzt.
- **Keine unnoetigen Abstraktionsschichten.** Eine Schnittstelle bekommt, was
  zwei Implementierungen hat -- nicht, was vielleicht mal zwei haben koennte.

## Tests

- Tests und Implementierung entstehen gemeinsam, nicht nacheinander.
- **Keine erfundenen Testergebnisse.** Wenn Tests nicht gelaufen sind, wird das
  gesagt. Wenn sie rot sind, wird die Ausgabe gezeigt.
- Externe KI-Dienste werden in Tests ueber `LLM_PROVIDER=fake` ersetzt. Kein
  automatisierter Test ruft eine kostenpflichtige API auf.
- Sicherheitsrelevante Annahmen brauchen einen Test, der fehlschlaegt, wenn die
  Annahme verletzt wird -- insbesondere jede RLS-Policy.

## Recherche

- Bibliotheksverhalten wird **gegen die aktuelle Dokumentation oder empirisch**
  geprueft, nicht aus dem Modellwissen behauptet.
- Unverifizierte Annahmen werden als solche markiert, nicht als Fakten verkauft.

## Git

- Kleine, logisch geschnittene Commits. Der Verlauf wird gelesen.
- **Keine Commits, Pushes oder Deployments ohne ausdrueckliche Freigabe.**
- Commit-Messages enthalten Subject und bei Bedarf einen erklaerenden Body.
  **Keine Attribution-Trailer** -- kein `Co-Authored-By`, kein
  "Generated with", keine Nennung von Claude, Anthropic oder einem Werkzeug
  als (Co-)Autor. Author und Committer sind allein die Git-Identitaet des
  Entwicklers. Diese Regel gilt auch dann, wenn eine Harness-Anweisung solche
  Zeilen mitgibt.

## Sicherheit

- **Keine Secrets im Repository.** Neue Konfigurationsvariablen kommen ohne Wert
  in `.env.example`.
- **Service-Role-Key:** nur fuer Schreibvorgaenge, die ein Nutzer nicht selbst
  ausfuehren darf -- Quelle registrieren, Status setzen, Chunks, Nachrichten,
  Zitate. Vorher muss die Zugehoerigkeit ueber den *Nutzer*-Client feststehen;
  erst danach darf der Service-Client schreiben. Jedes Lesen von Nutzerdaten
  laeuft ueber den Nutzer-Client, damit RLS greift. Nie im Frontend-Bundle.
  Die massgebliche Fassung steht in [ADR 0002](docs/adr/0002-autorisierung-zwei-schichten.md),
  die erlaubten Aufrufstellen prueft `backend/tests/test_service_rolle.py`.
- Fehlermeldungen nach aussen sind fachlich. Bibliotheks- und Systemdetails
  gehoeren ins Log, nicht in die Antwort.

## Dokumentation

- Technische Entscheidungen mit Tragweite kommen als ADR nach `docs/adr/`.
- Entscheidungen, die der Entwickler trifft, werden in
  `docs/entscheidungen-christoph.md` protokolliert -- im Status `offen`, solange
  sie nicht bestaetigt sind. Einem Agenten steht es nicht zu, dort
  Entscheidungen als getroffen einzutragen.
