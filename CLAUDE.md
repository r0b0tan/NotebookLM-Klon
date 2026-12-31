# Claude-spezifische Hinweise

Die verbindlichen Arbeitsregeln stehen in [AGENTS.md](AGENTS.md). Hier nur, was
dort nicht hingehoert.

## Umgebung

- Python-Umgebung: `.venv/` im Projektwurzelverzeichnis.
  Tests: `cd backend && ../.venv/bin/python -m pytest`
- PDF-Fixtures sind generiert, nicht eingecheckt. Sie entstehen automatisch beim
  ersten Testlauf (`backend/tests/conftest.py`) oder per
  `./.venv/bin/python backend/tests/fixtures/make_fixtures.py`.
- Die Daten der Pruefseite liegen unter `frontend/public/spike/` und sind
  ebenfalls generiert: `./.venv/bin/python backend/scripts/export_spike_data.py`.
  Vor `npx playwright test` ausfuehren, sonst findet die Pruefseite nichts.
- Frontend-Unit-Tests: `cd frontend && npx ng test`. Brauchen weder Browser
  noch Supabase noch eine `.env`. **Ein Lauf, in dem alles uebersprungen wird,
  meldet Exit-Code 0** -- dieselbe Falle wie bei pytest, siehe F-28. Die CI
  prueft deshalb zusaetzlich den JUnit-Bericht.
- **`"isolate": true` im Test-Target von `angular.json` bleibt stehen.**
  `@angular/build:unit-test` stellt die Option von Haus aus auf `false`; dann
  teilen sich alle Testdateien eines Arbeiters eine Modulregistrierung, und
  ein `vi.mock` wirkt nur, wenn seine Datei zufaellig zuerst laed. Gemessen:
  etwa jeder dritte Lauf acht rote Faelle in `auth.spec.ts`, ohne jede
  Codeaenderung. Die Isolierung kostet rund 2,5 Sekunden. Siehe F-48.
- **Die Endung entscheidet, welcher Laeufer eine Datei nimmt.** `.spec.ts`
  gehoert Playwright, `.test.ts` dem Unit-Lauf -- festgelegt durch `testMatch`
  in `playwright.config.ts` und `include` im Test-Target von `angular.json`.
  Deshalb laeuft `frontend/e2e/modellanbieter.test.ts` unter `ng test` mit,
  obwohl es ausserhalb von `src/` liegt: `include` zeigt mit
  `../e2e/**/*.test.ts` aus dem Quellverzeichnis heraus. Geht diese Zeile
  verloren, verschwinden die 13 Faelle der Anbietersperre lautlos und der Lauf
  bleibt gruen -- gemessen: 41 statt 54 Tests, Exit-Code 0. Die CI sieht
  deshalb ausdruecklich nach, ob die Datei im Bericht steht.
- Browser-Tests laufen auch in der CI (Job `browser`): Dort entsteht eine
  eigene Supabase-Instanz, die `.env` wird aus `supabase status` geschrieben
  und die Pruefkonten-Passwoerter erzeugt der Lauf selbst -- es braucht kein
  Secret. Lokal gilt weiter das Folgende.
- Browser-Tests: `cd frontend && npx playwright test`. Davor **beide**
  Exportskripte laufen lassen, sonst fehlt der Pruefseite das Durchlauf-
  Dokument: `export_spike_data.py`, dann `export_pipeline_citation.py`.
- Die Browser-Tests brauchen in der `.env`: `PRUEFKONTEN_ZIEL` (woertlich
  gleich `SUPABASE_URL`), `PRUEFER1_PASSWORT`, `PRUEFER2_PASSWORT`. Ohne das
  bricht `globalSetup` ab -- absichtlich, siehe F-13.
- **Der erste Browserlauf nach einer Codeaenderung ist unzuverlaessig.**
  `ng serve` baut dann noch, und Tests laufen gegen ein altes Bundle. Vor einer
  Aussage ueber gruen oder rot: einmal wegwerfen oder ein paar Sekunden warten.
- Integrationstests brauchen eine laufende lokale Supabase-Instanz und die
  Werte aus `supabase status -o json` in der `.env`:
  `set -a; source .env; set +a; cd backend && ../.venv/bin/python -m pytest`
- **Die Evaluation zu E-21 ist abgewaehlt und laeuft nur auf Zuruf:**
  `pytest -m eval -s` (braucht Supabase und die `.env`). Sie misst, sie sichert
  nichts zu -- ein gruener Lauf beweist nichts ueber die Anwendung. Ihr
  Ergebnis steht eingecheckt in `docs/messungen/e21-folgefragen.md` und wird bei
  jedem Lauf **ueberschrieben**; die Auswertung dazu steht in E-21. Was an ihr
  zugesichert ist, liegt in `backend/tests/test_e21_mechanik.py` und laeuft
  immer mit.
- **Die Nachmessung mit dem echten Embedding kostet Geld und laeuft nur mit
  `pytest -m kostet -s`** (braucht Supabase, `.env` und `OPENAI_API_KEY`).
  Rund 50 Einbettungen je Lauf, also Bruchteile eines Cents. Der Marker ist
  **getrennt** von `eval` abgewaehlt, damit auch `-m eval` nichts bezahlt.
  Ergebnis: `docs/messungen/e21-echtes-embedding.md`, ebenfalls ueberschreibend.
- **Die RAG-Baseline zu AP-M3 kostet ebenfalls Geld und laeuft nur mit
  `pytest tests/integration/test_eval_rag_geschaeftsberichte.py -m kostet -s`.**
  Sie liest drei DB-Geschaeftsberichte mit zusammen 985 Seiten ein (rund 8920
  Chunks, etwa vier Minuten) und stellt zwoelf Fragen an `gpt-6-luna`. Die PDFs
  liegen **ausserhalb** des Repositorys; wo, sagt
  `GESCHAEFTSBERICHTE_VERZEICHNIS`, sonst wird `~/db-geschaeftsberichte`
  erwartet. Ergebnis: `docs/messungen/ap-m3-rag-baseline.md`, ueberschreibend.
  Die Ursachenanalyse dazu steht in `docs/messungen/ap-m3-ursachenanalyse.md`
  und ist **nicht** wiederholend erzeugt -- sie haelt eine einmalige
  Untersuchung fest. Die Baseline stammt von vor der Spaltentrennung; die Zahlen
  danach stehen in `docs/messungen/ap-m3-nach-spaltentrennung.md` und
  `docs/messungen/ap-m3-nach-tabellenkorrektur.md`. Ein neuer
  Lauf ueberschreibt die Baseline: Ergebnis umbenennen, die alte Datei mit
  `git restore` zurueckholen.
- **Diese Datei bringt die Zahl der abgewaehlten Tests von 7 auf 19.** Zwoelf
  Faelle aus zwei parametrisierten Tests. Die Zahl der bestandenen Tests bleibt
  bei 441. Wer ploetzlich 19 statt 7 Abwahlen sieht, sieht diese Datei und keine
  stillgelegte Pruefung -- die umgekehrte Falle steht in F-20, F-28 und F-29.
- **Eine Messung mit einem Durchgang je Frage kann einen Fall in beide
  Richtungen ausweisen.** In AP-M3 antwortete dieselbe Frage bei identischem
  Kontext fuenfmal von dreizehn richtig und achtmal falsch. Die Baseline sah
  einen Fehlschlag, der erste Variantenlauf einen Treffer. Wer eine Aussage
  ueber Antwortqualitaet trifft, braucht Wiederholungen -- sonst misst er den
  Zufall. Siehe die Gegenproben in `ap-m3-ursachenanalyse.md`.
- **Das Doppel hat in E-21 nicht ungenau gemessen, sondern verkehrt herum** --
  acht von zehn Feldern wichen vom echten Modell ab, und die empfohlene
  Strategie war mit echten Vektoren wirkungslos. Wer eine Strategie bewertet,
  die an einem Messwert verzweigt, muss zaehlen, **wie oft jeder Zweig genommen
  wurde**. Siehe F-32.
- **Der lexikalische Doppel taugt nicht fuer Aussagen ueber absolute
  Aehnlichkeit.** `HashingEmbeddings` ist Bag-of-Words: Dieselbe Textstelle
  kommt bei einer laengeren Anfrage auf einen hoeheren Wert (gemessen: 0,2951
  gegen 0,3904 fuer dieselbe Stelle). Wer zwei Suchstrategien ueber eine feste
  Mindestaehnlichkeit vergleicht, misst damit die Laenge der Anfrage. Rangfolgen
  innerhalb *einer* Anfrage sind dagegen brauchbar. Siehe E-21.
- **Nicht zweimal `-q` an pytest geben.** `pyproject.toml` setzt es bereits;
  ein zweites macht daraus `-qq` und unterdrueckt die Zusammenfassung -- dann
  sieht ein Skript nicht mehr, ob Tests fehlgeschlagen sind.

## Einstiegspunkte zum Lesen

| Frage | Datei |
|---|---|
| Warum ist die Architektur so? | `docs/discovery.md` |
| Welche Entscheidung wurde wann und warum getroffen? | `docs/entscheidungen-christoph.md` |
| Warum diese Bibliothek? | `docs/adr/` |
| Welcher Fehler ist hier schon passiert? | `docs/fundstuecke.md` |

## Fallstricke, die schon einmal Zeit gekostet haben

- **pdfplumber ignoriert die CropBox.** Koordinaten immer gegen `page.cropbox`
  normalisieren, nie gegen `page.width`/`page.height`. Siehe ADR 0001.
- **pdfplumber dreht bei /Rotate 180 und 270 die Zeichen innerhalb der Woerter
  um.** Deshalb wird die Rotation vor der Extraktion neutralisiert. Wer diesen
  Schritt entfernt, bekommt lautlos falschen Text in den Index.
- **`use_text_flow=True` ist bei gedrehten Seiten unbrauchbar** -- es zerlegt
  Woerter in Einzelzeichen.
- **pdfplumber liest zweispaltige Seiten quer.** `app/pdf/spalten.py` ordnet sie
  und teilt im Zweifel nicht: Eine Tabelle hat zwischen Beschriftung und Zahlen
  dieselbe Luecke wie Text zwischen zwei Spalten. Wer dort eine Regel aendert,
  braucht neben `test_spalten.py` echte Dokumente. Siehe F-52.
- **pdfplumber gibt den Seiten-Cache nie von selbst frei.** Ohne `page.close()`
  nach jeder Seite liegt am Ende das ganze Dokument im Speicher: gemessen
  3883 statt 183 MB bei 318 Seiten mit Grafik, 498 statt 59 MB bei 200 Seiten
  reinem Text. Die Zeile steht in `extract_pages`; wer sie entfernt, bekommt
  einen Serverprozess mit mehreren Gigabyte, die auch im Leerlauf nicht
  zurueckkommen. Zugesichert ist nicht die Speicherspitze, sondern dass sich
  Lesen und Freigeben **abwechseln** -- siehe F-35 und
  `backend/tests/test_seitencache.py`.
- **Ein ungezeichnetes Canvas misst als tiefschwarz.** Transparente Pixel sind
  `(0, 0, 0, 0)`; wer nur die Luminanz prueft, haelt ein leeres Canvas fuer
  vollflaechige Tinte. Immer zuerst den Alphakanal pruefen. Siehe F-03 in
  `docs/fundstuecke.md`.
- **Zeichnen nie an `querySelector` direkt nach einer Signaländerung haengen.**
  Das Template ist dann noch nicht gerendert. `viewChildren`-Query verwenden.
- **Einen Renderzustand in einem Zug erheben, nie in zwei Schritten.** Erst
  `await expect(viewer).toHaveAttribute('data-painted', 'true')` und danach
  `data-rendered-page` lesen prueft nicht, dass beides zusammen gilt: Zwischen
  den Aufrufen liegt eine Protokollrunde, und die Pruefseite waehlt beim Laden
  von sich aus das erste Dokument vor -- `data-painted` steht nach dem Klick
  also noch vom vorigen Dokument auf `true`, waehrend `load()` die Seite schon
  genullt hat. Der Test meldet dann einen Zustand, den es nie gleichzeitig gab.
  Alle Angaben gehoeren in **ein** `page.waitForFunction`, das bei
  Unstimmigkeit `null` liefert. Siehe F-39.
- **Der Service-Role-Key gehoert nur in Schreibvorgaenge, die der Nutzer nicht
  selbst ausfuehren darf** -- und erst, nachdem die Zugehoerigkeit ueber den
  Nutzer-Client feststeht. Gelesen werden Nutzerdaten immer ueber den
  Nutzer-Client, sonst ist RLS abgeschaltet. Dass ein *Handler* ihn anfasst,
  ist dabei kein Kriterium: `GET /api/sources/{id}` liest ueber den
  Nutzer-Client und schreibt danach ueber den Service-Client den Status einer
  abgebrochenen Verarbeitung. Massgeblich ist ADR 0002, geprueft wird es in
  `backend/tests/test_service_rolle.py`.
- **Eine CropBox blendet Inhalt aus, sie entfernt ihn nicht.** Woerter dahinter
  liefern Koordinaten ausserhalb von 0..1 und waeren unsichtbarer, aber
  zitierfaehiger Text. `clip_to_page` sortiert sie aus -- und zwar *bevor* der
  Seitentext gebaut wird, sonst verschieben sich alle folgenden Offsets.
  Siehe F-10.
- **Ein Testdouble ist Produktionscode fuer die Aussagekraft der Tests.**
  Das Chatmodell-Double hatte einen Fehler, der 17 Integrationstests gruen und
  wertlos machte. Doubles gehoeren selbst getestet. Siehe F-09.
- **Pruefungen, die nur nach unten abgrenzen, sind halb so viel wert.**
  „Der Zielsatz liegt in der Markierung" ist auch erfuellt, wenn die ganze
  Seite markiert ist. Immer auch nach oben abgrenzen.
- **Ein Constraint im Schema ist erst dann ein Schutz, wenn feststeht, worauf
  er liegt.** `sources.storage_path` war `not null unique` -- auf einem Wert,
  der eine frische UUID enthaelt und deshalb nie kollidieren kann. Das las sich
  wie eine Dublettensperre und war keine. Siehe F-38 und E-32.
- **Wo die API eine andere Groesse prueft als die Datenbank, ist der
  Unterschied immer ein 500.** Pydantic prueft die Rohlaenge, die Tabelle
  `length(btrim(...))`: Ein Titel aus Leerzeichen bestand die eine Pruefung und
  fiel durch die andere -- die Ausnahme kommt dann von unten, wo sie niemand
  erwartet. Erst trimmen, dann pruefen. Siehe F-38.
- **Ein Dokument, das kein Programm liest, veraltet lautlos.** Als die
  Seitengrenze auf 400 stieg, zogen vier von fuenf Orten mit; liegen blieb der
  QA-Katalog, also genau der, den nur ein Mensch liest. Entweder keine Zahlen
  nennen, die anderswo stehen, oder ein Test haelt sie fest. Siehe F-38.
- **Ein nicht erreichbarer Schluesselendpunkt ist kein 401.** Das Token ist in
  Ordnung, nur ungeprueft. 401 wuerde den Nutzer abmelden; richtig ist 503.
  Siehe F-11.
- **Dutzende Fixture-Fehler auf einmal haben zwei verschiedene Ursachen, und
  die naheliegende war die falsche.** Erst im Log nachsehen, nicht raten:
  - `Token abgelehnt: The token is not yet valid (iat)` — die Uhren von
    GoTrue und des Python-Prozesses stehen auseinander. Das ist abgestellt
    (`verify_iat` aus, siehe F-11); taucht es wieder auf, ist die Option weg.
  - Die Anmeldung selbst scheitert (`sign_in_with_password`) — *dann* kann es
    die Ratenbegrenzung von GoTrue sein (150 Aufrufe je fuenf Minuten) und
    kurz warten hilft. Die Fixture sagt das in ihrer Abbruchmeldung.
