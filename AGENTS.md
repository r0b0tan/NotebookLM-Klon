# Arbeitsregeln fuer Coding Agents

Verbindlich fuer jeden Agenten, der in diesem Repository arbeitet.

Der **Arbeitsablauf** sagt, wann welche Regel greift. Die Abschnitte darunter
sagen, was die Regeln inhaltlich fordern. Wie die genannten Pruefungen auf
diesem Rechner aufgerufen werden, steht in [CLAUDE.md](CLAUDE.md) -- bewusst
nur dort, damit es davon nicht zwei auseinanderlaufende Fassungen gibt.

## Arbeitsablauf

### 1. Vor der Implementierung

- Git-Status und Branch pruefen -- hier, und laut Schritt 5 erneut vor jedem
  Commit auf einen Branch, der schon gepusht ist.
- **Ein Arbeitspaket beginnt auf einem sauberen Arbeitsbaum.** Ist er es
  nicht, wird angehalten und gefragt. Nicht committete Aenderungen werden
  nicht angefasst, nicht zurueckgesetzt, nicht gestasht -- auch nicht "nur
  kurz". `git switch -c` nimmt sie mit; danach ist der Branch nicht mehr das
  Arbeitspaket, sondern das Arbeitspaket plus fremde Arbeit, und dem Diff ist
  hinterher nicht mehr anzusehen, welcher Teil wozu gehoert.
- **Eigener Branch je Arbeitspaket**, sinnvoll benannt: `fix/...`,
  `feature/...`, `docs/...`. Der Hauptzweig dieses Repositories heisst
  `master`; auf ihm wird nicht entwickelt.
- Relevanten Code und die bestehende Architektur lesen, nicht erraten.
  Einstiegspunkte stehen in [CLAUDE.md](CLAUDE.md).
- **Akzeptanzkriterien, Nicht-Ziele und moegliche Seiteneffekte** benennen.
  Nicht-Ziele sind kein Beiwerk: Sie sind die Grenze, an der sich der Diff
  hinterher messen laesst.
- **Bestehende Tests als Baseline ausfuehren** -- und die Zahl der
  *ausgefuehrten* Tests nennen, nicht "gruen". Ein uebersprungener Test ist
  kein bestandener Test; pytest quittiert beides mit Exit-Code 0. Siehe F-20
  in `docs/fundstuecke.md`.
- Loesungsweg und Begruendung kurz darlegen -- auch die verworfenen
  Alternativen, wenn die Wahl nicht offensichtlich ist.
- **Freigabe abwarten.**

### 2. Waehrend der Implementierung

- Beim vereinbarten Scope bleiben. Keine opportunistischen Refactorings,
  keine ungefragten Architekturaenderungen, keine zusaetzlichen Features
  (siehe *Umfang und Vorgehen*).
- **Vorher abstimmen:** neue Abhaengigkeiten, Datenbankmigrationen,
  Aenderungen an Authentifizierung, Autorisierung oder RLS, Aenderungen an
  Pre-Commit-Hooks oder CI.
- **Bei Bugfixes zuerst der fehlschlagende Regressionstest**, dann der Fix.
  Der Test muss aus dem *richtigen Grund* rot sein -- die Fehlermeldung wird
  gezeigt, nicht behauptet. Anschliessend derselbe Test, unveraendert, gruen.
  Aendert sich die Testdatei dazwischen, gilt der Nachweis nicht mehr und
  wird wiederholt.
- **Bestehende Tests werden nicht aufgeweicht, uebersprungen oder geloescht**,
  damit hinterher wieder alles gruen ist. Wer eine Zusicherung fuer falsch
  haelt, sagt das und begruendet es, statt sie zu entfernen.
- Keine produktiven Zugangsdaten, Secrets oder produktiven Daten (siehe
  *Sicherheit*).
- **Stellt sich die urspruengliche Annahme als falsch heraus, wird angehalten
  und erklaert** -- nicht so lange umgebaut, bis es irgendwie passt.

### 3. Nach der Implementierung: der eigene Diff im Review

Der eigene Diff wird gelesen wie fremder Code, aus der Sicht dessen, der ihn
in einem halben Jahr warten muss. Geprueft wird auf:

- Verletzungen der vereinbarten Anforderung
- Aenderungen ausserhalb des Scopes, auch versehentliche
- Regressionen und Seiteneffekte
- Sicherheitsprobleme und fehlende Autorisierungspruefungen
- falsche Annahmen
- Race Conditions und Fehlerbehandlung
- unnoetige Komplexitaet und Abstraktionen
- Aussagekraft der Tests
- Konsistenz mit der bestehenden Architektur

**Zur Aussagekraft der Tests.** Ein Test, der bestaetigt, dass die
Implementierung tut, was programmiert wurde, ist wertlos. Bestaetigt werden
muss die *fachliche Anforderung*. Konkret:

- Der Test war mindestens einmal rot, aus dem richtigen Grund.
- Er haengt an beobachtbarem Verhalten, nicht an Interna der Implementierung.
- Er grenzt nach oben **und** nach unten ab. "Der Zielsatz liegt in der
  Markierung" ist auch erfuellt, wenn die ganze Seite markiert ist.
- Er kann nicht leer gruen werden: Faellt der Pruefgegenstand weg -- eine
  umbenannte Sonde, eine leere Auswahl --, schlaegt er fehl, statt nichts zu
  pruefen.
- Testmechanik ist Produktionscode fuer die Aussagekraft der Suite: Doubles,
  Fixtures und Collection-Hooks werden selbst geprueft. Siehe F-09 und F-20.

### 4. Vor dem Commit

Ausgefuehrt, nicht angenommen:

- Formatierung, Linting, Typpruefung.
- Unit- und Integrationstests. Browsertests, wenn das Frontend betroffen ist
  -- ist es das nicht, wird das gesagt, statt einen Lauf zu behaupten.
- `backend/tests/test_testumgebung.py` mit **eigenem** pytest-Aufruf. In
  einem gemeinsamen Lauf kann dieser Waechter selbst uebersprungen werden und
  schweigt dann genau in dem Zustand, den er melden soll (F-20).
- Build.
- Abhaengigkeits-Audit und ein Blick auf versehentlich eingecheckte Secrets.
- **Der vollstaendige Diff einschliesslich neuer Dateien.** `git diff` zeigt
  unversionierte Dateien nicht, `git add -p` erfasst sie nicht:
  `git status --porcelain` wird gegen die Scope-Liste gehalten.
- Kein Debug-Code, keine temporaeren Dateien, keine sensiblen Daten, keine
  unnoetigen Aenderungen.

Der volle Satz laeuft **je Arbeitspaket** vor der Freigabe-Anfrage. Je Commit
laufen die schnellen Pruefungen: Lint, Unit-Tests, Build.

Danach die Zusammenfassung -- kurz und ehrlich:

1. Was wurde geaendert?
2. Warum wurde es so geloest?
3. Welche Dateien wurden angefasst?
4. Welche Akzeptanzkriterien sind **nachweislich** erfuellt, mit Beleg?
5. Welche Pruefungen wurden **tatsaechlich** ausgefuehrt, mit Ergebnis?
6. **Was wurde nicht geprueft?**
7. Welche Risiken und offenen Punkte bestehen noch?

Punkt 6 traegt den groessten Teil des Werts. Was nicht geprueft wurde, wird
benannt -- auch wenn die Zusammenfassung dadurch schwaecher aussieht. Was
nicht funktioniert, wird gesagt, bevor es gefunden wird. Keine geschoenten
Ergebnisse.

### 5. Unabhaengiges Review, Commit, Merge

- Der vollstaendige Diff kann zusaetzlich von einem anderen Modell in frischem
  Kontext geprueft werden. Diesen Lauf startet der Entwickler, nicht der
  Agent.
- **Review-Findings werden auf Berechtigung geprueft, nicht abgearbeitet.**
  Jedes Finding wird begruendet angenommen oder begruendet abgelehnt; die
  Ablehnungen stehen in der Zusammenfassung. Dass eine KI etwas vorgeschlagen
  hat, ist kein Argument.
- **Commit nur nach ausdruecklicher Freigabe**, kleinteilig und logisch
  zusammenhaengend. Kein `git add .`, kein eigenmaechtiger Push, Merge,
  Rebase oder Force-Push. Keine Umgehung von Git-Hooks (`--no-verify`).
- Enthaelt eine Datei fremde, nicht committete Aenderungen, wird sie nicht in
  Hunks zerlegt, um den eigenen Anteil herauszuschneiden. Dann wird gefragt.
- **Vor jedem Commit auf einen bereits gepushten Branch: nachsehen, ob es
  diesen Branch ueberhaupt noch gibt** --
  `git ls-remote --heads origin refs/heads/<branch>`, oder `git fetch --prune`.
  **Der vollstaendige Refname gehoert ins Muster.** Ein blosses `<branch>`
  trifft von hinten auf Pfadabschnitten und meldet darum auch
  `refs/heads/anders/<branch>` -- der geloeschte Branch saehe vorhanden aus.
  Ein schlichtes `git fetch` genuegt dafuer **nicht**: Es entfernt die
  Tracking-Referenz eines geloeschten Branches nicht, `git branch -r` zeigt ihn
  danach weiter, und der naechste Push legt ihn wieder an. Der Remote-Zustand ist
  kein Startwert -- er veraltet in dem Moment, in dem jemand anders handelt, und
  bei einer langen Sitzung handelt jemand anders. Wurde der Pull Request
  zwischenzeitlich gesquasht gemerged und der Branch geloescht, legt der
  naechste Push ihn wieder an, mit einer Historie, die im Hauptzweig laengst als
  ein Commit liegt. Kaputt geht dabei nichts; es ist nur hinterher niemandem
  mehr anzusehen, welche Fassung gilt.
- **Und ebenso: ob der zugehoerige Pull Request noch offen ist.** Ein Branch
  kann einen Merge ueberleben; `ls-remote` meldet ihn dann vorhanden, und der
  Push geht auf einen Zweig, an dem kein Pull Request mehr haengt -- die Arbeit
  landet nirgends, und die Push-Ausgabe sieht dabei genau richtig aus.
  `gh pr list --head <branch> --state all --json number,state`, und dann `state`
  lesen. **Nicht** `--state open` mit einer Pruefung auf leere Ausgabe: Leer
  heisst dort auch „Branchname falsch geschrieben" (F-29). `--force-with-lease`
  faengt den Fall nicht -- ein Squash-Merge schreibt nach `master` und laesst
  den Quellbranch unangetastet, die Lease haelt also. Siehe F-30.
- **Die Ausgabe von `git push` wird gelesen.** `* [new branch]`, wo ein Update
  wie `abc1234..def5678` stehen muesste, ist kein Beiwerk, sondern der Hinweis.
  Siehe F-26.
- **Vor dem Merge** wird der gesamte Branch gegen den Ausgangsbranch geprueft,
  einschliesslich aller zwischenzeitlichen Commits -- nicht nur der letzte
  Diff.

## Umfang und Vorgehen

- **Keine Implementierung ohne geklaerte Anforderung.** Vor dem Code stehen
  Akzeptanzkriterien. Ist die Anforderung unklar, wird nachgefragt, nicht geraten.
- **Kleine Arbeitspakete.** Ein Arbeitspaket endet in lauffaehigem Zustand mit
  gruenen Tests und **commit-reif**; committet wird erst nach Freigabe
  (Arbeitsablauf 5). Keine Feature-Bloecke am Stueck.
- **Keine zusaetzlichen Features.** Der Funktionsumfang steht in
  `docs/discovery.md`, Abschnitt 9. Was dort nicht steht, wird nicht gebaut --
  auch nicht "weil es sich anbietet".
- **Keine eigenmaechtigen Architekturaenderungen.** Abweichungen von
  `docs/discovery.md` werden vorgeschlagen und begruendet, nicht einfach umgesetzt.
- **Keine unnoetigen Abstraktionsschichten.** Eine Schnittstelle bekommt, was
  zwei Implementierungen hat -- nicht, was vielleicht mal zwei haben koennte.

## Tests

- **Features:** Tests und Implementierung entstehen gemeinsam, nicht
  nacheinander. **Bugfixes:** zuerst der fehlschlagende Regressionstest, dann
  der Fix (Arbeitsablauf 2).
- **Keine erfundenen Testergebnisse.** Wenn Tests nicht gelaufen sind, wird das
  gesagt. Wenn sie rot sind, wird die Ausgabe gezeigt.
- **"Gruen" ohne Zahl ist keine Aussage.** Genannt wird, wie viele Tests
  ausgefuehrt wurden; ein Lauf, der nichts ausfuehrt, meldet ebenfalls
  Exit-Code 0. Das gilt nicht nur fuer pytest (F-20), sondern genauso fuer
  `ng test` (F-28) -- es ist keine Eigenheit eines Werkzeugs, sondern die
  Folge davon, dass "uebersprungen" als "nicht fehlgeschlagen" zaehlt.
- Externe KI-Dienste werden in Tests ueber `LLM_PROVIDER=fake` ersetzt. Kein
  automatisierter Test ruft eine kostenpflichtige API auf.
  - **Eine Messung von Hand ist davon nicht betroffen, und diese Regel ist kein
    Grund, auf sie zu verzichten.** Verboten ist, dass ein Routinelauf bezahlt,
    nicht, dass man eine Frage am echten Modell nachprueft. Dafuer gibt es den
    Marker `kostet`: in `addopts` ausgeschlossen, und zwar **getrennt** von
    `eval`, damit auch `-m eval` nichts kostet. Erreichbar nur mit
    `-m kostet`. Eine Empfehlung, die allein auf den Doubles beruht, ist ein
    Vorschlag fuer eine Messung, keiner fuer eine Umsetzung -- einmal hat
    dieser Schluss eine Empfehlung gekostet, siehe F-32.
- Sicherheitsrelevante Annahmen brauchen einen Test, der fehlschlaegt, wenn die
  Annahme verletzt wird -- insbesondere jede RLS-Policy.

## Recherche

- Bibliotheksverhalten wird **gegen die aktuelle Dokumentation oder empirisch**
  geprueft, nicht aus dem Modellwissen behauptet.
- Unverifizierte Annahmen werden als solche markiert, nicht als Fakten verkauft.
- **Eine Pruefung, die nicht gelaufen ist, ist keine Pruefung -- und sie sieht
  aus wie eine bestandene.** Bevor die Ausgabe eines Befehls als Beleg gilt,
  wird sein Rueckgabewert angesehen. Eine leere Ausgabe ist kein Ergebnis: Sie
  bedeutet "kein Unterschied" und "gar nicht gelaufen" gleichermassen. Deshalb
  kein `[ -z "$(befehl)" ]` als Erfolgskriterium, und `2>/dev/null` nicht ueber
  einem Befehl, dessen Fehlschlag die Aussage traegt. Geprueft wird, ob
  ueberhaupt etwas geprueft wurde, nicht nur, ob etwas schiefging -- die
  Antwort auf die falsche dieser beiden Fragen sieht genauso aus wie die
  erhoffte Antwort auf die richtige. Siehe F-29, und davor schon F-20 und F-28.

## Git

- Kleine, logisch geschnittene Commits. Der Verlauf wird gelesen.
- Eigener Branch je Arbeitspaket, kein Entwickeln auf `master`
  (Arbeitsablauf 1).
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
- **Keine produktiven Zugangsdaten und keine produktiven Daten in Entwicklung
  und Test.** Gearbeitet wird gegen die lokale Instanz. Ein Schritt, der
  unbeaufsichtigt und regelmaessig schreibt, muss seine Zielinstanz benannt
  bekommen -- ein Ja-Flag genuegt nicht, es wandert von einer Shell in die
  naechste. Siehe `PRUEFKONTEN_ZIEL` und F-13.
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
- Fehler, die Zeit gekostet haben, kommen als Fundstueck nach
  `docs/fundstuecke.md` -- mit Symptom, Ursache und Lehre. Ein Fehler, der
  nichts kaputt macht, sondern still falsche Daten erzeugt oder eine Pruefung
  entwertet, gehoert dort zuerst hin.

## Widerspruch

- Ist eine Anweisung fachlich oder technisch falsch, wird **widersprochen** --
  mit Begruendung und vor der Umsetzung. Zustimmung aus Bequemlichkeit ist ein
  Fehler, kein Dienst.
- Widersprechen sich zwei Regeln dieses Dokuments, wird das angesprochen und
  nicht stillschweigend eine der beiden ausgelegt.
- Bleibt der Entwickler nach dem Einwand bei seiner Entscheidung, wird sie
  umgesetzt. Der Einwand bleibt in der Zusammenfassung stehen.
