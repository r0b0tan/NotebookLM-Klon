# NotebookLM-Klon

Kleiner NotebookLM-Nachbau: PDFs in Notebooks hochladen, Fragen dazu stellen,
Antworten mit belegbaren Zitaten erhalten und vom Zitat an die Fundstelle im
PDF springen.

> **Stand (2026-12-27):** Die Anwendung ist bedienbar. Anmelden, Notizbuch
> anlegen, PDF hochladen, fragen, aufs Zitat klicken, nachhaken, neu laden --
> der Verlauf ist danach noch da. Dazu Authentifizierung, Row Level Security,
> Fragenkontingent und Fehlerbehandlung. CI prueft Linting, Unit-Tests und
> Build. Das Deployment ist als Image und Compose-Aufbau vorbereitet, aber
> noch nirgends in Betrieb. Offen: der Betrieb selbst und die Umformulierung
> von Folgefragen fuer die Suche (E-21).

## Architektur

Diese Beschreibung ist der **aktuelle Stand**. Die Begruendungen stehen in den
[ADRs](docs/adr/), die Entscheidungen im
[Logbuch](docs/entscheidungen-christoph.md).
[docs/discovery.md](docs/discovery.md) ist die Analyse *vom 22.12.* und wird
bewusst nicht rueckwirkend geaendert -- was sich seither geaendert hat, steht
dort oben als Nachtrag.

Angular im Browser, FastAPI als Backend, Supabase als Plattform (Postgres mit
pgvector, Auth, Storage). Angular nutzt Supabase direkt nur fuer die
Authentifizierung; alle Daten laufen ueber FastAPI. PDF-Verarbeitung liegt im
Backend, weil sie CPU-gebunden ist.

**Der Weg einer Frage:**

1. FastAPI prueft das JWT und, ueber einen Client mit dem **Nutzer**-Token, ob
   das Notizbuch dem Fragenden gehoert. RLS greift damit auch hinter der API.
2. Das Fragenkontingent wird geprueft -- **vor** dem Einbetten, denn auch das
   Embedding ist ein bezahlter Aufruf (E-22).
3. Die Frage wird eingebettet; die Vektorsuche laeuft als
   `security invoker`-Funktion, also wieder unter RLS.
4. Liegt kein Treffer ueber der Mindestaehnlichkeit, wird **kein Modell
   aufgerufen**. Die Anwendung sagt, dass sie nichts gefunden hat.
5. Das Modell bekommt die Textstellen **nur durchnummeriert**: `[1]` bis `[k]`,
   ohne Dateinamen, ohne Seitenzahlen. Belegziffern aus frueheren Durchgaengen
   werden vorher entfernt (E-24).
6. Datei, Seite und Markierung setzt das Backend aus den Datenbankzeilen
   zusammen -- nie das Modell. Eine Ziffer, die es nicht bekommen hat, wird
   verworfen; bleibt kein Beleg uebrig, wird die Modellantwort nicht
   ausgeliefert.
7. Nachricht und Beleg werden ueber den Service-Client gespeichert, weil Nutzer
   diese Tabellen nicht selbst beschreiben duerfen.

**Was der Zitatvertrag zusichert und was nicht:** Jede Markierung zeigt auf eine
Textstelle, die dem Modell bei genau dieser Frage vorlag. Nicht zugesichert ist,
dass diese Stelle die Aussage auch traegt -- dagegen hilft allein, dass der
Beleg anklickbar ist und an die richtige Stelle fuehrt. Siehe
[ADR 0003](docs/adr/0003-rag-pipeline.md).

**Zwei Clients, eine Regel:** Gelesen werden Nutzerdaten immer ueber den
Nutzer-Client. Der Service-Role-Key ist Schreibvorgaengen vorbehalten, die ein
Nutzer nicht selbst ausfuehren darf -- und erst, nachdem die Zugehoerigkeit
feststeht. Welche Aufrufstellen das sind, prueft
`backend/tests/test_service_rolle.py`. Siehe
[ADR 0002](docs/adr/0002-autorisierung-zwei-schichten.md).

**Der PDF-Betrachter rendert genau eine Seite** -- die gebrauchte. Ein Klick auf
ein Zitat auf Seite 180 eines 200-seitigen Dokuments zeichnet Seite 180 und
sonst keine (E-18).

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
./.venv/bin/python backend/scripts/export_spike_data.py       # Pruefdaten
./.venv/bin/python backend/scripts/export_pipeline_citation.py # Durchlauf-Beleg
cd frontend && npx playwright test
```

**Die Browsertests legen Pruefkonten an und setzen deren Passwoerter zurueck.**
Das geschieht mit dem Service-Role-Key, unbeaufsichtigt, vor jedem Lauf.
Deshalb laufen sie nur gegen eine Instanz, die in `PRUEFKONTEN_ZIEL`
**woertlich benannt** ist, und sie fassen nur Konten an, die die Markierung
`pruefkonto` tragen. Passt die Freigabe nicht zur `SUPABASE_URL`, bricht der
Lauf ab, bevor ein Prozess startet. Siehe F-13 in
[docs/fundstuecke.md](docs/fundstuecke.md).

Noetig in der `.env`:

```bash
PRUEFKONTEN_ZIEL=http://127.0.0.1:54321   # muss SUPABASE_URL wiederholen
PRUEFER1_PASSWORT=...                     # mindestens 12 Zeichen
PRUEFER2_PASSWORT=...
```

Stammen die Konten noch aus einer Zeit vor dieser Pruefung, tragen sie die
Markierung nicht und das Skript weigert sich -- zu Recht. Dann einmal von Hand
`user_metadata.pruefkonto = true` setzen oder die beiden Konten loeschen und
neu anlegen lassen.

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

## Anwendung lokal starten

```bash
# Terminal 1 -- Backend
set -a; source .env; set +a
cd backend && ../.venv/bin/python -m uvicorn app.main:app --port 8000

# Terminal 2 -- Oberflaeche (leitet /api an das Backend weiter)
cd frontend && npm start

# Einmalig: Pruefkonten anlegen
set -a; source .env; set +a
./.venv/bin/python backend/scripts/pruefkonten.py
```

Dann <http://localhost:4200> aufrufen und mit `pruefer1@example.test` anmelden.
Eine Registrierung gibt es bewusst nicht (E-17).

Ohne OpenAI-Schluessel laeuft alles mit deterministischen Ersatzmodellen:
`LLM_PROVIDER=fake` in der `.env`. Die Antworten sind dann schlicht, aber die
Kette ist vollstaendig -- inklusive Beleg und Sprung ins PDF.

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

## Deployment

Ein Container fuer Oberflaeche und API, Caddy davor fuer TLS -- siehe
[E-09](docs/entscheidungen-christoph.md). FastAPI liefert das gebaute
Angular-Bundle selbst aus; damit gibt es eine URL, ein Artefakt und keine
CORS-Konfiguration.

```bash
cp .env.example .env     # Werte der Zielinstanz eintragen, dazu DOMAIN und ACME_EMAIL
docker compose up -d --build
```

Caddy holt das Zertifikat selbst, sobald `DOMAIN` auf den Host zeigt. Nur Caddy
veroeffentlicht Ports; die Anwendung ist ausschliesslich ueber das interne
Compose-Netz erreichbar -- sonst lieferte sie nebenher unter
`http://<host>:8000` unverschluesselt aus.

**Was im Image steckt und was nicht.** Node und `node_modules` bleiben in der
Build-Stufe zurueck, das Laufzeitimage enthaelt nur Python, das installierte
Backend und das fertige Bundle. Kein Testcode, keine `.env`, kein Schluessel:
Die Geheimnisse kommen zur Laufzeit aus der `.env` des Hosts. Die Pruefseite
und ihre Spike-PDFs sind im Produktionsbuild nicht enthalten.

**Ein Worker, mit Absicht.** Das Einlesen einer Quelle laeuft als
Background-Task im selben Prozess. Mehrere Worker brechen daran nichts -- der
Zustand liegt in der Datenbank, und eine abgebrochene Verarbeitung wird nach
`INGESTION_TIMEOUT_SECONDS` wieder freigegeben --, aber der Container saehe
dann nach einer Skalierung aus, die er nicht hat. Wer mehr Durchsatz braucht,
skaliert den Container.

**Die Browsertests fassen Konten an -- auch auf der Produktivinstanz.**
`e2e/global-setup.ts` legt die Pruefkonten an und setzt ihre Passwoerter
zurueck, mit dem Service-Role-Key und unbeaufsichtigt. Solange es nur eine
lokale Instanz gab, war `PRUEFKONTEN_ZIEL` Vorsorge. Mit einer oeffentlichen
Demo ist es die einzige Sperre dagegen, dass ein Testlauf die Zugaenge der
Pruefer zuruecksetzt -- womoeglich, waehrend jemand hineinschaut.
**`PRUEFKONTEN_ZIEL` zeigt auf die lokale Instanz und bleibt dort.** Siehe F-13
in [docs/fundstuecke.md](docs/fundstuecke.md).

**Die Anwendungstests gegen das Image fahren**, also gegen das Bundle aus dem
Container statt gegen `ng serve`:

```bash
docker build -t notebooklm-klon:pruef .
docker run -d --name nlm-pruef --network host --env-file .env \
    -e LLM_PROVIDER=fake -e FRONTEND_DIST=/opt/oberflaeche notebooklm-klon:pruef
cd frontend && PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 \
    npx playwright test notizbuch.spec.ts
```

Playwright startet dann keinen eigenen Server. Beides zugleich waere falsch:
Die Ports kollidierten, und welches Bundle der Browser saehe, haengt davon ab,
wer zuerst da war.

Drei Dinge daran sind nicht beliebig:

- **`-e LLM_PROVIDER=fake`.** `compose.yaml` setzt ausdruecklich `openai`,
  damit kein `fake` aus einer kopierten Entwicklungs-`.env` unbemerkt in die
  Produktion wandert. Genau deshalb darf ein Browserlauf *nicht* gegen Compose
  laufen: Er riefe das kostenpflichtige Modell (AGENTS.md). Vergisst man es,
  bricht `global-setup.ts` ab, bevor ein Test startet -- es fragt die Instanz
  ueber `/api/config` nach ihrem Anbieter, statt der eigenen Umgebung zu
  glauben. Siehe F-24.
- **`-e FRONTEND_DIST=/opt/oberflaeche`.** Steht in der `.env` des Hosts ein
  leeres `FRONTEND_DIST`, reicht `--env-file` es durch und ueberschreibt damit
  den Wert des Images -- der Container antwortete dann auf `/api/health` mit
  200 und lieferte trotzdem keine Oberflaeche aus. In der Vorlage ist die
  Zeile deshalb auskommentiert; hier steht sie zusaetzlich, damit der Befehl
  auch gegen eine aeltere `.env` stimmt. `compose.yaml` nagelt den Wert aus
  demselben Grund fest.
- **`--network host`.** Mit eigenem Netz zeigt `SUPABASE_URL=127.0.0.1` im
  Container auf den Container. Ueber `host.docker.internal` wiederum stimmte
  der Aussteller der Token nicht mehr mit dem ueberein, den das Backend
  erwartet, und jede Anmeldung schluege fehl.
- **Nur `notizbuch.spec.ts`.** `zitat-navigation.spec.ts` haengt an der
  Pruefseite, und die ist im Produktionsbuild nicht enthalten -- gegen das
  Image kann sie nicht laufen. Dass sie es nicht kann, ist der Beleg dafuer,
  dass die Pruefseite wirklich draussen ist.

**Noch nicht erledigt.** Die Supabase-Produktivinstanz, der Hostname und die
beiden Pruefkonten auf dieser Instanz. Zum Supabase-Plan siehe E-12: Free-Tier-
Projekte werden nach laengerer Inaktivitaet pausiert, und eine tote Demo-URL
ist bei einer Bewerbung der teuerste Fehler.

## Dokumentation

| Datei | Inhalt |
|---|---|
| [docs/adr/](docs/adr/) | **Hier anfangen.** Warum die Architektur so ist, wie sie ist |
| [docs/discovery.md](docs/discovery.md) | Analyse vom 22.12.: Anforderungen, Architekturvarianten, Risiken, Teststrategie. Historischer Stand, mit Nachtraegen oben |
| [docs/entscheidungen-christoph.md](docs/entscheidungen-christoph.md) | Entscheidungs-Logbuch mit Begruendungen |
| [docs/fundstuecke.md](docs/fundstuecke.md) | Protokoll der interessanten Fehler, mit Ursache und Lehre |
| [AGENTS.md](AGENTS.md) | Arbeitsregeln fuer Coding Agents |

Wer wenig Zeit hat: der Abschnitt „Architektur" oben, dann
[ADR 0002](docs/adr/0002-autorisierung-zwei-schichten.md) (Autorisierung) und
[ADR 0003](docs/adr/0003-rag-pipeline.md) (Zitatvertrag). Das sind die beiden
Entscheidungen, an denen diese Anwendung haengt.
