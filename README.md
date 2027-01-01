# NotebookLM-Klon

Kleiner NotebookLM-Nachbau: PDFs in Notebooks hochladen, Fragen dazu stellen,
Antworten mit belegbaren Zitaten erhalten und vom Zitat an die Fundstelle im
PDF springen.

**Demo:** <https://notebook.christophbauer.dev> -- nur mit Konto, siehe
[Zugang zur Demo](#zugang-zur-demo).

## Auf einen Blick

Stand 2026-12-31. Dieser Abschnitt gibt Orientierung, die Einzelheiten stehen
jeweils hinter den Links.

### Was die Anwendung kann

- Notizbuecher anlegen, umbenennen und loeschen, PDFs darin hochladen und
  verwalten.
- Fragen an die PDFs eines Notizbuchs stellen. Ein Klick auf einen Beleg oeffnet
  die PDF-Seite mit der markierten Textstelle.
- Im selben Verlauf nachfragen; er ist nach dem Neuladen noch da.
- Anmelden und nur die eigenen Notizbuecher sehen.
- Auf schmalen Geraeten bedienbar.

Der Umfang folgt den neun Anforderungen der Aufgabe
([Discovery, Abschnitt 1](docs/discovery.md#1-verständnis-der-aufgabe)). Bewusst
nicht enthalten sind unter anderem Registrierung, Passwort-Reset,
Antwort-Streaming und Texterkennung fuer gescannte PDFs.

### Zugang zur Demo

Selbst registrieren kann man sich nicht. Fuer die Pruefung sind zwei Konten
angelegt, damit sich auch die Trennung der Nutzer nachvollziehen laesst
([E-17](docs/entscheidungen-christoph.md#e-17--registrierung-geschlossen-zwei-vorbereitete-accounts)).
Die Zugangsdaten stehen nicht im Repository. Ohne sie laesst sich die Anwendung
[lokal starten](#anwendung-lokal-starten), auch ohne OpenAI-Schluessel.

### Architektur in Kuerze

Angular im Browser, FastAPI als Backend, Supabase fuer Postgres mit pgvector,
Anmeldung und Dateiablage. Es antwortet `gpt-6-luna`, eingebettet wird mit
`text-embedding-3-small`. LangChain dient nur als Schnittstelle zu den Modellen;
Zerlegung, Suche und Zitatpruefung sind eigener Code.

```text
Einlesen:  PDF -> Woerter mit Koordinaten -> Textstellen (rund 600 Zeichen,
           nie ueber eine Seitengrenze) -> Einbettung -> pgvector

Frage:     Folgefrage ausformulieren -> Vektorsuche -> bis zu 12 Textstellen
           -> Modell -> Belege pruefen -> Antwort
```

Liegt keine Textstelle ueber der Mindestaehnlichkeit, wird das Modell nicht nach
einer Antwort gefragt. Den ganzen Weg einer Frage beschreibt
[Architektur](#architektur).

### Drei zentrale Entscheidungen

**1. Zitatvertrag: Das Modell nennt nur Ziffern, die Fundstelle kommt aus der
Datenbank.** Die Textstellen gehen nummeriert ins Modell. Datei, Seite und
Markierung setzt das Backend ein, unbekannte Ziffern entfernt es, und eine
Antwort ganz ohne gueltigen Beleg wird nicht ausgeliefert. Damit zeigt jeder
Beleg auf eine Textstelle, die dem Modell bei dieser Frage vorlag. **Ob sie die
Aussage inhaltlich traegt, ist damit nicht garantiert.** Falsche Zahlen mit
formal gueltigem Beleg kamen in den Messungen vor. Verlangt wird ausserdem ein
Beleg je Antwort, nicht je Satz, und bei einer Rechnung sind nur die
Ausgangswerte belegt. Pruefen kann das der Leser, indem er den Beleg anklickt.
Siehe [ADR 0003](docs/adr/0003-rag-pipeline.md).

**2. Zugriffstrennung: Row Level Security gilt auch hinter der API.** Nutzerdaten
liest das Backend mit dem Token des Nutzers, auch in der Vektorsuche. Beim Lesen
gibt eine vergessene Pruefung in der API deshalb keine fremden Daten frei. Der
Service-Role-Key umgeht diese Regeln und ist Schreibvorgaengen vorbehalten, die
ein Nutzer nicht selbst ausfuehren darf. Dort muss die API die Zugehoerigkeit
vorher selbst pruefen. Welche Funktionen den Schluessel verwenden duerfen, haelt
ein Test fest. Siehe
[ADR 0002](docs/adr/0002-autorisierung-zwei-schichten.md).

**3. Folgefragen: ausformuliert wird nur fuer die Suche.** „Und was kostet der
Austausch?" nennt den Gegenstand nicht, nach dem gesucht werden muss. Das Modell
ergaenzt ihn aus dem Verlauf. Eine zweite Suche nimmt die letzte Runde im
Wortlaut dazu, und Reciprocal Rank Fusion fuehrt beide Trefferlisten zusammen.
Gibt das Modell die Frage unveraendert zurueck, gilt sie als eigenstaendig, und
es bleibt bei einer Suche. Beantwortet wird immer die Frage, wie sie gestellt
wurde. Der Preis ist ein Modellaufruf und rund eine Sekunde je Folgefrage. Siehe
[E-21](docs/entscheidungen-christoph.md#e-21--folgefragen-zwei-suchen-zusammengefuehrt-ueber-rrf).

### Zusammenarbeit mit dem Coding Agent

Code, Tests und der groesste Teil der Dokumentation sind mit Claude Code
entstanden. Anforderungen, Entscheidungen und Abnahme lagen bei mir:

- **Erst planen, dann bauen.** Am Anfang standen Analyse und Architekturvergleich,
  Code war in diesem Schritt ausdruecklich verboten.
- **Kleine Arbeitspakete.** Committet und gemergt wurde nur nach meiner Freigabe,
  die Regeln dafuer stehen in [AGENTS.md](AGENTS.md).
- **Von Hand geprueft.** Alle 62 Faelle des [QA-Katalogs](docs/qa-katalog.md) habe
  ich selbst durchgesehen.

Was dabei schiefging, auch beim Agenten, steht in den
[Fundstuecken](docs/fundstuecke.md), zum Beispiel F-32: Die Ersatzmodelle der Tests
empfahlen eine Suchstrategie, die mit dem echten Modell wirkungslos war.

### Tests und Evaluation

| Pruefung | Modell | Was sie zeigt |
|---|---|---|
| Unit-, Integrations- und Browsertests in der CI, bei jedem Pull Request und auf `master` | **Ersatzmodelle** (`LLM_PROVIDER=fake`). Integrations- und Browsertests laufen gegen eine echte Supabase-Instanz | Ablaeufe, Zugriffstrennung, Zitatmechanik, Lage der Markierung im PDF. Ueber die Antwortqualitaet sagen sie nichts |
| Messungen an drei Geschaeftsberichten mit 985 Seiten, von Hand gestartet | **echt**: `gpt-6-luna`, `text-embedding-3-small` | Suche und Antwortqualitaet bei schweren Fragen |
| Messung an einem erfundenen Bericht mit 15 Seiten Fliesstext, von Hand gestartet | **echt** | Antwortqualitaet bei gewoehnlichen Fragen |
| Stichproben in der Demo mit sechs kleinen PDFs und einem Bericht mit 355 Seiten | **echt** | Der Weg vom Hochladen bis zur markierten Stelle laeuft im Betrieb |

Dazu prueft die CI Linting, Build und das Image samt Rauchtest. Der
[QA-Katalog](docs/qa-katalog.md) ist am 2026-12-31 von Hand durchgesehen und
abgenommen, lokal und auf einem Telefon. Die Zahlen des letzten Testlaufs stehen
im [Abgabestand](docs/abgabestand.md#testlauf-zuletzt-gemessen), die Befehle
unter [Tests ausfuehren](#tests-ausfuehren).

**Was die Messungen mit dem echten Modell ergaben:**

- **Gewoehnlicher Fliesstext:** 18 von 20 Fragen in jedem Durchgang richtig, keine
  Antwort mit einer falschen Zahl. Mit acht statt zwoelf Textstellen waren es 15,
  deshalb bekommt das Modell jetzt zwoelf
  ([Messung](docs/messungen/fliesstext-acht-gegen-zwoelf.md)).
- **Zehn absichtlich schwere Einzelfragen:** sechs richtig, gezaehlt nach der
  Mehrzahl von je zehn Antworten. Eine davon ist in den Berichten nicht
  beantwortbar, richtig ist dort, nichts zu erfinden. In der Baseline mit einem
  Durchgang je Frage waren es drei. Den Unterschied brachte, zweispaltige Seiten
  Spalte fuer Spalte zu lesen
  ([Messung](docs/messungen/ap-m3-nach-spaltentrennung.md)).
- **Die uebrigen vier:** Bei dreien meldet die Anwendung, die Angabe fehle,
  obwohl sie im Dokument steht. Bei der vierten nennt sie in einem Teil der
  Antworten eine falsche Zahl
  ([Messung](docs/messungen/f55-suche-rechnen-verweigern.md)).
- **Fragen nach einem Themenwechsel:** 42 von 50 Antworten richtig, vorher 22.
  Den Unterschied machte, die zweite Suche bei eigenstaendigen Fragen wegzulassen
  ([Messung](docs/messungen/e21-ausformulieren.md)).

Die drei Ergebnisse an den Geschaeftsberichten gelten fuer acht Textstellen. Mit
zwoelf waren acht der zehn schweren Fragen richtig, dafuer bekam eine andere eine
falsche Zahl mit Beleg
([Messung](docs/messungen/qa-23-nach-spaltentrennung.md),
[E-42](docs/entscheidungen-christoph.md#e-42--zwoelf-statt-acht-textstellen)).

Alles sind einmalige Messungen an einem erfundenen Bericht und an drei Berichten
desselben Konzerns, mit selbst geschriebenen Fragen. Auf andere Dokumente lassen
sie sich nicht uebertragen. Eingecheckt ist das Skript der Baseline, die Skripte
der verlinkten Messungen sind es nicht. Eine automatische Qualitaetsschwelle in
der CI gibt es nicht.

### Grenzen und offene Punkte

- **Tabellenwerte und Fragen nach mehreren Dingen zugleich** sind die Schwaeche
  der Suche: Die noetige Textstelle liegt oft nicht unter den zwoelf, die
  das Modell bekommt.
- **Zusammenfassungen** laengerer Dokumente lassen Wichtiges aus. Im gemessenen
  Bericht fehlten jedes Mal Gesamtkosten und Eroeffnungsdatum.
- **In der Demo noch nicht geprueft** ist ein Upload nahe 25 MB. Siehe
  [Stand des Betriebs](#stand-des-betriebs).
- **Dokumente werden nacheinander eingelesen**, ueber alle Nutzer hinweg. Ein
  kleines PDF wartet, bis ein grosses davor fertig ist.
- **Beim Loeschen eines Notizbuchs bleiben die PDF-Dateien im Speicher liegen.**
  Zugaenglich sind sie weiterhin nur dem Eigentuemer.
- **Aus dem eigenen Security-Audit sind Befunde offen.** Fremde Daten sind
  darueber nach dem Ergebnis des Audits nicht erreichbar.

Die vollstaendige Liste mit Begruendungen steht im
[Abgabestand](docs/abgabestand.md#22-vertretbare-bekannte-einschraenkungen).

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

**Die Modelle:** Geantwortet wird mit **`gpt-6-luna`** bei einem Denkaufwand von
`low`, eingebettet mit `text-embedding-3-small` (1536 Dimensionen). Beides steckt
an genau einer Stelle, `backend/app/rag/llm.py`, und ist ueber die `.env`
austauschbar. Weil `gpt-6-luna` ein Reasoning-Modell ist, wird `temperature`
**nicht** gesetzt -- die Deployment-Checkliste von OpenAI verlangt, diesen
Parameter samt `top_p`, `top_logprobs` und `logprobs` zu entfernen, sobald
`reasoning_effort` etwas anderes als `none` ist. Die Belegtreue haengt nicht
daran, sondern am Zitatvertrag weiter unten. Siehe E-34.

**Zum Rueckweg:** Ein Modell ohne Reasoning lehnt `reasoning_effort` ab. Wer auf
eines zurueckstellt, muss deshalb `OPENAI_REASONING_EFFORT=` leer lassen; der
Modellname allein genuegt nicht.

**Der Weg einer Frage:**

1. FastAPI prueft das JWT und, ueber einen Client mit dem **Nutzer**-Token, ob
   das Notizbuch dem Fragenden gehoert. RLS greift damit auch hinter der API.
2. Das Fragenkontingent wird gebucht -- **vor** dem Einbetten, denn auch das
   Embedding ist ein bezahlter Aufruf (E-22).
3. Die Frage wird eingebettet; die Vektorsuche laeuft als
   `security invoker`-Funktion, also wieder unter RLS. Gibt es schon einen
   Gespraechsverlauf, formuliert das Modell die Frage vorher so aus, dass sie fuer
   sich verstaendlich ist. War sie es schon, bleibt es bei einer Suche. Sonst wird
   zusaetzlich die letzte Runde samt Frage eingebettet und ein zweites Mal
   gesucht; die beiden Trefferlisten fuehrt Reciprocal Rank Fusion zusammen
   (E-21). Ohne Verlauf bleibt es bei einer Einbettung und einer Suche.
4. Liegt kein Treffer ueber der Mindestaehnlichkeit, wird **kein Modell
   aufgerufen**. Die Anwendung sagt, dass sie nichts gefunden hat. Gibt es einen,
   werden die freien Plaetze mit den naechstbesten Stellen gefuellt (E-41).
5. Das Modell bekommt die Textstellen durchnummeriert, `[1]` bis `[k]`, jede mit
   Dateiname und Seite, damit es Angaben aus verschiedenen Dokumenten nicht
   vermischt (E-40). Nennen soll es beides nicht. Belegziffern aus frueheren
   Durchgaengen werden vorher entfernt (E-24).
6. Datei, Seite und Markierung setzt das Backend aus den Datenbankzeilen
   zusammen -- nie das Modell. Eine Ziffer, die es nicht bekommen hat, wird
   verworfen; bleibt kein Beleg uebrig, wird die Modellantwort nicht
   ausgeliefert. Meldet das Modell, dass die Stellen die Frage nicht beantworten,
   erscheint eine feste Auskunft ohne Beleg.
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

**Dieselbe Datei kommt nicht zweimal ins selbe Notizbuch.** Erkannt wird
Byte-Gleichheit (SHA-256), nicht der Dateiname; durchgesetzt wird die Sperre
von einem Unique-Index, nicht von einer Pruefung im Handler -- der Hauptfall
ist der Doppelklick, und der laeuft durch jede Vorabpruefung hindurch (E-32).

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
npx supabase db reset          # Ausgangszustand; start migriert schon selbst
npx supabase status -o json    # Werte fuer die .env ablesen
```

## Tests ausfuehren

```bash
# Backend: Unit-Tests, ohne Abhaengigkeiten
cd backend && ../.venv/bin/python -m pytest tests/test_extract.py

# Backend: alles, inklusive Integrationstests gegen lokales Supabase
set -a; source .env; set +a
cd backend && ../.venv/bin/python -m pytest

# Frontend: Unit-Tests (Vitest, kein Browser noetig)
# Laeuft ueber src/**/*.spec.ts *und* e2e/**/*.test.ts -- die Anbietersperre der
# Browsertests ist eine gewoehnliche Funktion und wird hier mitgeprueft.
cd frontend && npx ng test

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
Supabase-Konfiguration gesetzt ist -- **lokal**. In der CI laufen sie im
Job `browser`, der ohnehin eine Wegwerfinstanz hochzieht, und dort ist ein
vollstaendig uebersprungener Lauf ein Fehlschlag: Derselbe Waechter wie in den
drei anderen Jobs prueft den eigenen JUnit-Bericht des Schrittes. Siehe E-33;
bis zum 2026-12-29 liefen sie in der CI ueberhaupt nicht.

**Kein Test ruft ein kostenpflichtiges Modell auf:** Die Integrationstests erzwingen `LLM_PROVIDER=fake` und damit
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

Ein Container auf eigener Infrastruktur, nginx davor auf dem Host. Der Kern von
E-09 ist geblieben -- ein Artefakt, eine URL, keine CORS-Konfiguration, weil
FastAPI das Angular-Bundle selbst ausliefert; nur der Webserver ist nicht mehr
Caddy im Compose-Aufbau, sondern der nginx, der auf der Maschine ohnehin
laeuft. Siehe E-09 (revidiert) und E-28.

Supabase bleibt die gehostete Instanz. **Zum Plan siehe E-12:** Free-Projekte
werden laut Supabase „after 1 week of inactivity" pausiert, und ein paar
Datenbankanfragen am Tag gelten als Aktivitaet. Eine Demo, die niemand
besucht, ist nach einer Woche tot; wiederherstellen laesst sie sich bis zu
einem Jahr lang.

### Supabase-Projekt vorbereiten

Einmalig, vom Entwicklungsrechner aus. Voraussetzung ist ein leeres Projekt auf
<https://supabase.com>; die Projekt-Ref steht in seiner Adresse im Dashboard.

```bash
npx -y supabase@3.8.0 login
npx -y supabase@3.8.0 link --project-ref <projekt-ref>
npx -y supabase@3.8.0 db push --remote --dry-run   # erwartet: alle Dateien aus supabase/migrations/
npx -y supabase@3.8.0 db push --remote
```

**`--remote` gehoert dazu.** Ohne die Angabe geht `db push` in dieser Version auf
die lokale Datenbank, und das Projekt bleibt leer.

Danach im Dashboard unter *Authentication -> Sign In / Providers* den Schalter
*Allow new users to sign up* **ausschalten**. Dass die Oberflaeche keine
Registrierung anbietet (E-17), genuegt nicht: URL und Anon-Key liefert
`/api/config` ohne Anmeldung aus, und damit laesst sich der Signup-Endpunkt
direkt ansprechen. Das Fragenkontingent gilt je Nutzer, jedes weitere Konto
kostet also eigenes Geld.

### Schritte auf dem Host

Jeder Schritt mit dem Befehl, der ihn belegt -- abhaken, nicht raten.

```bash
# 1. Quelltext und Konfiguration
git clone <repo> && cd NotebookLM-Klon
cp .env.example .env
chmod 600 .env                  # enthaelt den Secret Key, auf der Maschine laeuft noch anderes
stat -c '%a' .env                           # erwartet: 600
# jetzt die Werte der Produktivinstanz in die .env eintragen
grep -c '^SUPABASE_URL=https' .env          # erwartet: 1, also keine lokale URL

# 2. Anwendung starten
ss -ltn | grep ':8000 '                     # erwartet: nichts, sonst HOST_PORT in der .env setzen
docker compose up -d --build
docker compose ps                           # erwartet: Status "healthy"
curl -s http://127.0.0.1:8000/api/health    # erwartet: {"status":"ok"}

# 3. Gegenprobe, dass NUR der Proxy herankommt
curl -s --max-time 3 http://<oeffentliche-ip>:8000/api/health || echo "nicht erreichbar - richtig so"

# 4. nginx -- setzt ein Zertifikat voraus, siehe unten
sed -e 's/BEISPIEL.TLD/<dein-hostname>/g' \
    -e 's|# ssl_certificate .*|ssl_certificate <pfad-zum-zertifikat>;|' \
    -e 's|# ssl_certificate_key .*|ssl_certificate_key <pfad-zum-schluessel>;|' \
    deploy/nginx/notebooklm.conf | sudo tee /etc/nginx/sites-available/notebooklm > /dev/null
# nur mit HOST_PORT in der .env:
sudo sed -i 's/127.0.0.1:8000/127.0.0.1:<host-port>/' /etc/nginx/sites-available/notebooklm
# nur bei nginx aelter als 1.25.1 (nginx -v), das `http2 on;` nicht kennt:
sudo sed -i '/http2 on;/d' /etc/nginx/sites-available/notebooklm
sudo ln -sf /etc/nginx/sites-available/notebooklm /etc/nginx/sites-enabled/notebooklm
sudo nginx -t                               # erwartet: "test is successful"
sudo systemctl reload nginx

# 5. Gegenprobe von aussen
curl -s https://<dein-hostname>/api/health  # erwartet: {"status":"ok"}
```

Ist `HOST_PORT` gesetzt, gilt dieser Port auch in den Pruefbefehlen aus Schritt
2 und 3.

**Das Zertifikat muss vor Schritt 4 da sein.** Ohne die beiden
`ssl_certificate`-Zeilen besteht der Server-Block `nginx -t` nicht, und dann
laeuft auch `certbot --nginx` nicht an. Zwei Wege:

- **Es gibt schon eines, das den Hostnamen abdeckt**, etwa ein
  Origin-Zertifikat von Cloudflare fuer `*.<domain>`: dessen Pfade in Schritt 4
  eintragen. So laeuft die Produktion. Browser vertrauen einem
  Origin-Zertifikat nicht, der DNS-Eintrag muss bei Cloudflare deshalb auf
  „Proxied" stehen.
- **Es gibt noch keines:** zuerst nur den Port-80-Block einspielen, darueber das
  Zertifikat holen, danach Schritt 4 mit
  `/etc/letsencrypt/live/<dein-hostname>/fullchain.pem` und `privkey.pem`.
  Der Port-80-Block ist mit `nginx -t` geprueft, der certbot-Lauf selbst nicht.

```bash
sed 's/BEISPIEL.TLD/<dein-hostname>/g' deploy/nginx/notebooklm.conf \
    | awk '/^server \{/{n++} n<2' | sudo tee /etc/nginx/sites-available/notebooklm > /dev/null
sudo ln -sf /etc/nginx/sites-available/notebooklm /etc/nginx/sites-enabled/notebooklm
sudo mkdir -p /var/www/html
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/html -d <dein-hostname> --dry-run   # erst die Probe
sudo certbot certonly --webroot -w /var/www/html -d <dein-hostname> \
    --deploy-hook "systemctl reload nginx"
```

### Konten anlegen

Einmalig, vom Entwicklungsrechner aus:

```bash
./.venv/bin/python backend/scripts/konten_produktiv.py
```

Das Skript fragt Projekt-URL, Secret Key und die eigene E-Mail-Adresse ab und
legt die beiden Pruefkonten und das eigene an. Die Passwoerter erzeugt es selbst
und zeigt sie **nur dieses eine Mal**. Vorhandene Konten laesst es unberuehrt,
und solange die Registrierung offen ist, bricht es ab.

**Nicht `pruefkonten.py` dafuer nehmen, und `PRUEFKONTEN_ZIEL` bleibt auf der
lokalen Instanz.** Jenes Skript laeuft vor jedem Browsertest und setzt
Passwoerter zurueck -- es sperrte die Pruefer aus, womoeglich waehrend jemand
hineinschaut. Siehe F-13.

### Eine neue Fassung einspielen

Bringt sie Migrationen mit, kommen die zuerst, vom Entwicklungsrechner aus:

```bash
npx -y supabase@3.8.0 db push --remote --dry-run   # zeigt, was noch fehlt
npx -y supabase@3.8.0 db push --remote
```

Dann auf dem Host, im Projektverzeichnis:

```bash
git pull --ff-only                          # die .env bleibt dabei unberuehrt
docker compose up -d --build
docker compose ps                           # erwartet: Status "healthy"
curl -s https://<dein-hostname>/api/health  # erwartet: {"status":"ok"}
```

Der Container startet dabei neu, die Seite ist kurz nicht erreichbar. Ein PDF,
das gerade eingelesen wird, bricht ab und laesst sich in der Oberflaeche erneut
anstossen.

### Was an der Konfiguration nicht beliebig ist

- **`client_max_body_size 32m` im Server-Block.** Ohne diese Zeile laesst nginx
  nur 1 MB durch und beantwortet alles darueber selbst mit 413 -- die Anfrage
  erreicht die Anwendung nie, deren eigene Pruefung auf `MAX_UPLOAD_BYTES`
  (25 MiB) kaeme nicht zum Zuge, und der Nutzer saehe eine nginx-Fehlerseite
  statt der fachlichen Meldung. Gemessen, siehe F-27.
- **`127.0.0.1` unter `ports` in `compose.yaml`.** Mit `0.0.0.0` traegt
  Docker den Port selbst in die Firewall ein -- vor den Regeln von ufw. Die
  Anwendung waere dann unverschluesselt und am Proxy vorbei erreichbar.
- **`LLM_PROVIDER: openai` in `compose.yaml`**, damit kein `fake` aus einer
  kopierten Entwicklungs-`.env` in die Produktion wandert. Deshalb darf ein
  Browserlauf nicht gegen den Compose-Aufbau laufen; `global-setup.ts` bricht
  sonst ab und sagt warum (F-24).
- **`FRONTEND_DIST` ist festgenagelt**, weil ein leerer Wert aus der `.env` die
  `ENV` des Images sticht und die Oberflaeche abschaltet, ohne dass der
  Healthcheck es merkt (F-25).

### Was im Image steckt und was nicht

Node und `node_modules` bleiben in der Build-Stufe zurueck, das Laufzeitimage
enthaelt nur Python, das installierte Backend und das fertige Bundle. Kein
Testcode, keine `.env`, kein Schluessel: Die Geheimnisse kommen zur Laufzeit
aus der `.env` des Hosts. Die Pruefseite und ihre Spike-PDFs sind im
Produktionsbuild nicht enthalten.

**Ein Worker, mit Absicht.** Das Einlesen einer Quelle laeuft als
Background-Task im selben Prozess, hoechstens `INGESTION_CONCURRENCY` Dokumente
zugleich. Beides gilt je Prozess: Mit mehreren Workern vervielfachte sich die
Grenze, und ein Worker hielte Quellen, die bei einem anderen warten, nach
`INGESTION_TIMEOUT_SECONDS` fuer abgebrochen (F-51). Nur das PDF selbst liest ein
eigener Prozess, begrenzt in Speicher und Zeit (F-63).

### Die Anwendungstests gegen das Image fahren

Gegen das Bundle aus dem Container statt gegen `ng serve`:

```bash
docker build -t notebooklm-klon:pruef .
docker run -d --name nlm-pruef --network host --env-file .env \
    -e LLM_PROVIDER=fake -e FRONTEND_DIST=/opt/oberflaeche notebooklm-klon:pruef
cd frontend && PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 \
    npx playwright test notizbuch.spec.ts
```

Playwright startet dann keinen eigenen Server. Drei Dinge daran sind nicht
beliebig:

- **`-e LLM_PROVIDER=fake`.** Vergisst man es, bricht `global-setup.ts` ab,
  bevor ein Test startet -- es fragt die Instanz ueber `/api/config` nach ihrem
  Anbieter, statt der eigenen Umgebung zu glauben. Siehe F-24.
- **`-e FRONTEND_DIST=/opt/oberflaeche`**, falls in der `.env` ein leerer Wert
  steht. Siehe F-25.
- **`--network host`.** Mit eigenem Netz zeigt `SUPABASE_URL=127.0.0.1` im
  Container auf den Container; ueber `host.docker.internal` wiederum stimmte
  der Aussteller der Token nicht mehr.
- **Nur `notizbuch.spec.ts`.** `zitat-navigation.spec.ts` haengt an der
  Pruefseite, und die ist im Produktionsbuild nicht enthalten.

### Stand des Betriebs

In Betrieb seit dem 2026-12-31 unter <https://notebook.christophbauer.dev>:
nginx auf dem Host, Cloudflare davor, ein gehostetes Supabase-Projekt mit allen
zwoelf Migrationen und drei Konten.

**Dort geprueft**, bis auf den letzten Punkt am 2026-12-31 und damit vor der
Umstellung auf zwoelf Textstellen:

- Anmelden, sechs kleine Test-PDFs hochladen, fragen, vom Beleg zur markierten
  Stelle springen -- mit echtem Modell.
- Ein Bericht mit 355 Seiten wird fertig verarbeitet, und der Beleg fuehrt zur
  Stelle. Beim ersten Versuch war genau dieser Bericht gescheitert (F-62).
- Ein zweites Konto sieht die Notizbuecher des ersten nicht.
- Drei grosse PDFs zugleich kommen an, der Container bleibt dabei unter seiner
  Speichergrenze von 1500 MB.
- Ohne Anmeldung antwortet die API mit 401, die Registrierung ist aus.
- Der Port des Containers ist von aussen nicht erreichbar.
- nginx laesst einen Upload von 2 MB bis zur Anwendung durch.
- Am 2027-01-01 auf einem Telefon: Das PDF laesst sich mit zwei Fingern zoomen,
  in der Blase am Beleg und in der Ansicht „Quellen“, und die Seitenzahl laesst
  sich eingeben.

**Dort noch nicht geprueft:**

- Ein Upload nahe 25 MB.
- Wie hoch die Speicherspitze bei drei grossen PDFs liegt und wie lange sie
  brauchen: Beobachtet ist es, Zahlen sind nicht festgehalten.
- Der Weg ueber certbot: Die Produktion nutzt ein Origin-Zertifikat.

**Cloudflare ueberschreibt den HSTS-Header.** Der Server-Block setzt ihn bewusst
ohne `preload`; nach aussen gilt die Einstellung der Cloudflare-Zone, und die
lautet `includeSubDomains; preload`.

## Dokumentation

| Datei | Inhalt |
|---|---|
| [docs/adr/](docs/adr/) | **Hier anfangen.** Warum die Architektur so ist, wie sie ist |
| [docs/discovery.md](docs/discovery.md) | Analyse vom 22.12.: Anforderungen, Architekturvarianten, Risiken, Teststrategie. Historischer Stand, mit Nachtraegen oben |
| [docs/entscheidungen-christoph.md](docs/entscheidungen-christoph.md) | Entscheidungs-Logbuch mit Begruendungen |
| [docs/fundstuecke.md](docs/fundstuecke.md) | Protokoll der interessanten Fehler, mit Ursache und Lehre |
| [docs/abgabestand.md](docs/abgabestand.md) | Stand der Abgabe: was integriert ist, was offen ist, und wie kritisch |
| [docs/offene-arbeitspakete.md](docs/offene-arbeitspakete.md) | Was bekannt, aber nicht erledigt ist — mit dem Grund dafuer |
| [design-reference/](design-reference/) | Die fertigen HTML/CSS-Vorlagen, nach denen die Oberflaeche gebaut ist. Referenz, kein Produktcode -- die `.ref__`-Klassen gehoeren nur zur Vorlagenseite |
| [AGENTS.md](AGENTS.md) | Arbeitsregeln fuer Coding Agents |

Wer wenig Zeit hat: der Abschnitt „Auf einen Blick" oben, dann
[ADR 0002](docs/adr/0002-autorisierung-zwei-schichten.md) (Autorisierung) und
[ADR 0003](docs/adr/0003-rag-pipeline.md) (Zitatvertrag). Das sind die beiden
Entscheidungen, an denen diese Anwendung haengt.
