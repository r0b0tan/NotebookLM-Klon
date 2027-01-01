# Abgabestand

Stand **2027-01-01**, nach dem Merge von #67. Repository und CI sind am selben Tag
nachgesehen, QA-Katalog und Bundle am 2026-12-31, nichts ist aus aelteren Notizen
uebernommen. Aeltere Messungen tragen ihr Datum. Wo eine Zahl steht, steht daneben,
womit sie sich nachsehen laesst.

---

## 1. Uebergabestand

### Integrationsstand

| | Stand |
|---|---|
| `master` | `860f36b` — PR #67 am 2027-01-01 gemergt, nur Dokumentation |
| In Betrieb | seit dem 2027-01-01 mit #64 und #65, an der ausgelieferten Oberflaeche nachgesehen |
| Offene Pull Requests | keiner mit Code |
| Nicht integriert | nichts an der Anwendung. Neben `master` liegen auf `origin` noch Branches bereits gemergter PRs |

```bash
git log --oneline -3 origin/master
gh pr list --state open
git ls-remote --heads origin
```

Seit dem Stand vom 2026-12-29 dazugekommen:

* **#27** — die Messungen AP-M3 bis AP-M5, nur Dokumentation und Messmechanik.
* **#28** — die neue Oberflaeche nach den Design-Referenzen (E-35, E-36), dazu
  Umbenennen, Herunterladen und Entfernen einer Quelle und die Tests aus AP-01.
* **#29** — mehrere grosse PDFs zugleich gehen nicht mehr verloren (F-51, E-37).
* **#31 bis #33, #35, #43** — Bedienung: Uebersicht bleibt bis zum letzten Dokument
  stehen (E-38), falsche Einstellungen verhindern den Start, klarere Meldungen,
  Werkzeugleiste am PDF (E-39), Seitenzahl zum Eintippen.
* **#36, #39** — zweispaltige Seiten werden Spalte fuer Spalte gelesen, Tabellen dabei
  nicht mehr zerrissen (F-52).
* **#41, #44** — das Modell kennt Dateiname und Seite (E-40) und darf rechnen. Steht
  die Antwort nicht in den Textstellen, haengt daran kein Beleg mehr (F-53, F-55, E-41).
* **#42** — ein geloeschtes Notizbuch nimmt keine Uploads mehr an (F-54).
* **#46** — ein Integrationstest haelt fest, dass eine Behauptung ohne gueltigen Beleg
  den Nutzer nicht erreicht.
* **#48 bis #50, #54, #55** — Bedienung: Menues und Dialoge liegen richtig (F-56,
  F-57), Antworten sind formatiert (F-58), ein totes Backend und Fehlermeldungen
  werden verstaendlich gezeigt (F-59, F-60).
* **#51** — Folgefragen werden fuer die Suche ausformuliert (E-21).
* **#56 bis #59** — fuer den Betrieb: Skript fuer die Konten, einstellbarer Port,
  Rechte des Service-Clients (F-61), Registrierung auch in der Konfiguration aus.
* **#60** — grosse Berichte lassen sich auch in Produktion speichern, und die Suche
  findet nur fertig eingelesene Quellen (F-62).
* **#62** — Grenzen aus dem Security-Audit: Speicher und Zeit beim Lesen eines PDFs,
  Fragen und Uploads je Tag, Laenge einer Antwort (F-63, F-64).
* **#64** — Dialoge bleiben im Fenster, „Quellen verwalten“ fuellt am Telefon den
  Bildschirm (F-65).
* **#65, #68** — am Telefon passt sich das PDF ein, laesst sich mit den Fingern zoomen
  und in der Blase blaettern. Die Werkzeugleiste entfaellt dort (E-39).
* **#66** — das Modell bekommt zwoelf statt acht Textstellen (E-42).
* **#30, #34, #37, #38, #40, #45, #47, #52, #53, #61, #63, #67** — nur Dokumentation, Messungen,
  Entwicklungsskripte und die Pruefung der nginx-Vorlage in der CI.

### Was die Anwendung kann, mit echtem Modell geprueft

* **Die Kette laeuft durch.** AP-M1 hat Upload → Extraktion → Chunking →
  Einbettung → Suche → Antwort mit Beleg ueber die API gefahren, mit
  `gpt-6-luna` und `text-embedding-3-small`. Die Antwort war sachlich richtig,
  der Beleg zeigte auf die richtige Seite, und eine Folgefrage ohne eigenes
  Subjekt loeste ihren Gegenstand ueber E-21 korrekt auf. Siehe
  `docs/messungen/ap-m1-gpt-6-luna.md`.
* **Der Zitatvertrag haelt.** In 400 gemessenen Durchgaengen (AP-M5) wurde keine
  Fremdziffer durchgelassen; bei jeder korrekt beantworteten Frage trug der
  Beleg den genannten Wert.
* **Schwere Tabellenfragen gelingen zum Teil.** Von zehn absichtlich schweren
  Fragen an drei Geschaeftsberichte beantwortet die Anwendung seit der
  Spaltentrennung (F-52) sechs richtig, in der Baseline zu AP-M3 waren es drei.
  Bei drei Fragen sagt sie, die Angabe fehle, obwohl sie im Dokument steht. Eine
  beantwortet sie meist falsch und mit Beleg. Die Tabellenkorrektur vom 2026-12-31
  aendert daran nichts. Siehe `docs/messungen/ap-m3-nach-spaltentrennung.md` und
  `docs/messungen/ap-m3-nach-tabellenkorrektur.md`. Das gilt fuer acht Textstellen. Mit
  zwoelf, wie seit E-42 eingestellt, waren es acht von zehn, und eine andere Frage
  bekommt eine falsche Zahl mit Beleg. Gemessen vor der Tabellenkorrektur.
* **Gewoehnlicher Fliesstext gelingt.** An einem Bericht von 15 Seiten waren mit zwoelf
  Textstellen 18 von 20 Fragen in jedem Durchgang richtig, keine Antwort nannte eine
  falsche Zahl. Zusammenfassungen lassen Wichtiges aus. Siehe
  `docs/messungen/fliesstext-acht-gegen-zwoelf.md`.
* **Mehrere grosse PDFs zugleich kommen an.** Drei Geschaeftsberichte mit
  zusammen 985 Seiten, gleichzeitig hochgeladen: alle drei bereit nach
  236 Sekunden, lokal gemessen. Vor #29 gingen zwei von dreien verloren (F-51). Im
  Betrieb kommen drei grosse PDFs zugleich ebenfalls an.

Die Zerlegung ist seit dem 2026-12-29 unveraendert, **Extraktion, Suche und Prompt
nicht**: Seit F-55 fuellt die Suche freie Plaetze unterhalb der Schwelle auf, und das
Modell darf rechnen (E-41). An den Fragen aus AP-M3 ist das nachgemessen, siehe
`docs/messungen/f55-suche-rechnen-verweigern.md`. Seit F-52 werden Spalten nacheinander gelesen,
seit dem 2026-12-31 stehen Dateiname und Seite vor jeder Textstelle (E-40). AP-M3 und der Vergleich von acht und zwoelf Textstellen aus QA-23 sind
danach am 2026-12-31 wiederholt, AP-M3 noch einmal nach der Tabellenkorrektur
(#39), der Vergleich nicht. AP-M5 ist gar nicht wiederholt und beschreibt fuer die
Geschaeftsberichte den Stand davor. Die Gegenprobe gilt fuer den Stand bis #29:

```bash
git diff --stat 0d6fb13 cea95f1 -- backend/app/rag backend/app/pdf backend/app/api/chat.py
# erwartet: nur einlesegrenze.py und llm.py
```

### Testlauf, zuletzt gemessen

| Lauf | Ergebnis |
|---|---|
| Backend mit Supabase | **658 bestanden, 19 abgewaehlt** (467 Unit, 191 Integration) |
| Frontend (`ng test`) | **441 bestanden** |
| Browser (`npx playwright test`) | **35 bestanden** |
| `ruff`, Build, Image samt Rauchtest | sauber |

Die Zahlen stammen aus Laeufen am 2026-12-31 und 2027-01-01, jeweils auf dem Stand des Pull Requests,
der sie zuletzt geaendert hat. Browser-Tests und Image liefen dabei zuletzt nur in der CI.

Die 19 Abwahlen sind 7 bestehende plus die 12 Faelle der Messmechanik aus AP-M3.
**Eine steigende Zahl von Abwahlen ist hier kein Alarmzeichen** — die
umgekehrte Falle steht in F-20, F-28 und F-29.

---

## 2. Offene Abgabepunkte

Geordnet nach den neun Anforderungen des Arbeitgebers
([discovery.md, Abschnitt 1](discovery.md)) und danach, was wirklich zaehlt.

### 2.1 Abgabekritisch

| # | Punkt | Stand |
|---|---|---|
| **A-1** | **Oeffentliches Deployment mit Testzugang** | **In Betrieb seit dem 2026-12-31** unter <https://notebook.christophbauer.dev>, mit beiden Pruefkonten. Anmelden, Hochladen, Fragen und der Sprung zum Beleg sind dort mit echtem Modell geprueft. **Christoph hat am 2026-12-31 die drei letzten Pruefungen im Betrieb durchgefuehrt, alle bestanden:** der Bericht mit 355 Seiten samt Frage und Beleg, die Gegenprobe mit einem zweiten Konto, drei grosse PDFs zugleich. Nicht geprueft ist ein Upload nahe 25 MB. **Offen:** Vor der Abgabe gehoert Supabase auf den Pro-Plan (E-12), sonst pausiert das Projekt nach einer Woche ohne Aktivitaet. |
| **A-2** | **Manuelle Abnahme der Kernworkflows** | Der QA-Katalog hat **62 Faelle**, davon **29 ohne automatische Entsprechung** und 4 mit teilweiser. **Christoph hat am 2026-12-31 alle durchgesehen und abgenommen**, lokal und auf einem echten Telefon. Was dabei auffiel, ist mit F-56 bis F-60 behoben. |

Beides ist ausdruecklich gefordert und nicht ersetzbar: Ein Testzugang ist Teil
der Aufgabenstellung, und die automatischen Tests pruefen Einzelteile, nicht die
Benutzbarkeit. Die Zahl der Faelle steht im Katalog selbst:

```bash
grep -cE '^\| QA-[0-9]+' docs/qa-katalog.md                  # erwartet: 62
grep -E '^\| QA-[0-9]+' docs/qa-katalog.md | grep -c '| nein |$'   # erwartet: 29
```

**Offen ist damit nur noch der Pro-Plan aus A-1.** Was im Betrieb geprueft ist und was nicht, steht im
[README](../README.md#stand-des-betriebs).

**Drei grosse PDFs zugleich auf dem Zielserver** hat Christoph mit `docker stats`
beobachtet: Alle kommen an, der Container bleibt unter seiner Grenze von 1500 MB. Die
Speicherspitze und die Dauer sind nicht festgehalten. Lokal waren es 771 MB, gemessen vor
F-63. Vor dem Start der Anwendung waren auf dem Server 1,4 GB Arbeitsspeicher frei, also
weniger als diese Grenze.

### 2.2 Vertretbare bekannte Einschraenkungen

Dokumentiert, eingegrenzt, mit Begruendung liegen gelassen. B-2 (AP-01) und B-3
(E-27 bis E-33) sind seit dem 2026-12-30 erledigt, ihre Nummern bleiben frei.

| # | Punkt | Warum vertretbar |
|---|---|---|
| **B-1** | **Verwaiste Storage-Objekte beim Loeschen** (AP-S1). `DELETE /api/notebooks/{id}` loescht die Zeile, das Schema kaskadiert auf `sources`, `chunks`, `messages` — **die PDFs bleiben liegen**. Gemessen am 2026-12-30 auf der lokalen Testinstanz: **1186 verwaiste Objekte, 277 MB** von 16 202 Objekten insgesamt, am Vortag waren es 963. Fuer das Loeschen einer einzelnen Quelle ist es seit #28 geloest. | Kein Datenleck: Die Objekte sind durch RLS und den Pfad weiterhin nur dem Eigentuemer zugaenglich, und die Zeile ist weg. Es ist eine Platzfrage, kein Sicherheitsmangel. Ein Fix ohne vorherigen fehlschlagenden Test waere schlechter als die Luecke. |
| **B-4** | **Sehr lange Fliesstexte sind nicht geprueft.** Die Testfixtures sind einspaltige, mit reportlab erzeugte Dokumente und decken Extraktion, Chunking, Rotation und CropBox ab; AP-M1 hat mit `rag.pdf` die ganze Kette samt echtem Modell gefahren. Seit F-55 kommt ein realer Lebenslauf von zwei Seiten mit sechs Fragen dazu. Seit dem 2026-12-31 auch ein erfundener Bericht von 15 Seiten mit 21 Fragen (`docs/messungen/fliesstext-acht-gegen-zwoelf.md`). **Aber:** Ein realer Fliesstext mit hundert Seiten und mehr ist nicht geprueft. | Die Mechanik ist breit abgesichert, und an 15 Seiten stimmt auch die Antwortqualitaet. |
| **B-5** | **Doppeltippen und die Sperre gegen das Vergroessern der ganzen Anwendung sind auf keinem echten Telefon geprueft** (E-39). Ein Browsertest stellt beides in Chromium nach. Das Zoomen mit zwei Fingern hat Christoph am 2027-01-01 auf einem Telefon ausprobiert, es geht in der Blase und in der Ansicht „Quellen“. QA-50 — PDF und Markierung auf schmalem Geraet — und QA-51 — Bedienung auf einem echten Telefon — sind am Stand davor abgenommen. | Das PDF passt sich am Telefon von selbst ein, und zwei Finger reichen zum Zoomen. |
| **B-6** | **Die Modellantwort als Blockliste.** `answer.py` faellt bei einem Nicht-String auf `str(...)` zurueck. | Mit `gpt-6-luna` und `langchain-openai` 1.8.11 gemessen: kommt als `str`. Nicht widerlegt, nur heute nicht eingetreten. |
| **B-7** | **`MARKER` versteht keine Belegspannen** wie `[1]–[7]`. Solche Antworten werden durch `NO_VALID_CITATION` ersetzt. | Der Zitatvertrag haelt — die Anwendung liefert lieber nichts als einen unbelegten Satz. In den 400 Durchgaengen aus AP-M5 kam es nicht vor, in den beiden Messungen zu B-11 zweimal unter 357 und viermal unter 280, in der letzten Messung zu AP-M3 achtmal unter 120. Jedes Mal lautete die Antwort ohnehin, dass die Angabe fehlt. |
| **B-8** | **Eine Warteschlange fuer alle.** Dokumente werden nacheinander eingelesen (E-37), ueber alle Nutzer hinweg und strikt der Reihe nach. Ein einseitiges PDF wartet, bis die grossen davor fertig sind. Bleibt das Lesen eines PDFs haengen, wird es nach fuenf Minuten abgebrochen (F-63). | Die Oberflaeche zeigt „In Warteschlange“. Parallel gingen Dokumente verloren, und schneller war es kaum: 189 gegen 236 Sekunden. |
| **B-9** | **Ein laufender Upload haelt die API an.** `upload_source` schreibt synchron in den Storage und blockiert dabei die Ereignisschleife, also auch Statusabfragen und Chat anderer. | Aus dem Code gelesen, nicht als Fehler beobachtet. Lokal hoechstens gut eine Sekunde je Datei, gegen ein entferntes Supabase vermutlich mehr. |
| **B-10** | **Das Bundle liegt 33 kB ueber dem Budget** von 500 kB. Der Build warnt. | Die Warnung steht bewusst da, statt die Grenze anzuheben. |
| **B-11** | **Fragen nach mehreren Dingen zugleich werden oft unvollstaendig beantwortet** (QA-23). Das Modell bekommt die zwoelf aehnlichsten Textstellen, bis zum 2026-12-31 waren es acht, und ein Teil der Frage kann die uebrigen verdraengen. Die Anwendung sagt dann, zu diesem Teil stehe nichts in den Quellen, obwohl es dort steht. Zusammenfassungen lassen aus demselben Grund Wichtiges aus. | Einzeln gefragt, kommt die Angabe meist. Zwoelf Textstellen beheben den gemeldeten Fall und die meisten Luecken an gewoehnlichem Fliesstext. An den Geschaeftsberichten loesen sie mehrteilige Fragen nicht, und eine Frage bekommt dort eine falsche Zahl mit Beleg statt „nicht angegeben“. Die Abwaegung steht in E-42. |
| **B-12** | **Offene Befunde des Security-Audits vom 2026-12-31.** Der Server nimmt einen Upload ganz an, bevor er die Anmeldung prueft, also bis zu 32 MB ohne Konto. Auf aelteren lokalen Instanzen hat `authenticated` Schreibrechte auf Quellen, Chunks, Nachrichten und Zitate, und allein RLS weist die Zugriffe ab; eine frische Instanz vergibt sie nicht (ADR 0002). Es gibt keine Content-Security-Policy, `/docs` und `/openapi.json` sind oeffentlich, und ungueltige IDs ergeben 500 statt 404. Fuer Python fehlt ein Lockfile. | Fremde Daten sind darueber nicht erreichbar; das Audit hat die Trennung der Nutzer geprueft und fand keine Luecke. Die beiden schweren Befunde und das fehlende Upload-Limit sind behoben (F-63, F-64). Geloeschte PDFs siehe B-1. |

### 2.3 Optionale Weiterentwicklungen

Untersucht und bewusst **nicht** umgesetzt:

| # | Punkt | Entscheidung |
|---|---|---|
| **C-1** | **Hybrides Retrieval** (AP-M5). Auf Antwortebene 66 gegen 38 korrekte Durchgaenge zugunsten der Fusion. | Vor der Abgabe nicht uebernehmen, am 2026-12-29 entschieden. Der Mechanismus ist nicht verstanden, der Index gehoert nicht in den Arbeitsspeicher, die Gleichstandsregel von `fuse_rrf` ist ungeklaert, und die naheliegende Umsetzung ueber `tsvector` ist algorithmisch **nicht** BM25 und braeuchte eine erneute Evaluation. |
| **C-2** | **Dokumentkennzeichnung im Prompt** (AP-M4). | Am 2026-12-31 in anderer Form eingebaut: Dateiname und Seite statt der haeufigsten Jahreszahl (E-40). Angaben aus zwei Berichten werden nicht mehr vermischt, die Antworten sind aber oft unvollstaendig, und F-01 bleibt in knapp der Haelfte der Antworten falsch. Geprueft nur mit drei Berichten eines Konzerns, siehe `docs/messungen/ap-m4-vergleich.md`. |
| **C-3** | **Strukturerhaltende Extraktion** (Spike). | Zurueckgestellt, nicht begonnen. |
| **C-4** | Passwort-Reset, Antwort-Streaming, Content-Blockliste als Abwehr. | Steht nicht in den neun Anforderungen. |
| **C-5** | **Dateiname und Seitenkopf vor dem Einbetten** (#45). | In dieser Form nicht weiterverfolgen, gemessen am 2026-12-31: Einer von vier offenen Werten wird gefunden, zwei bisher gefundene fallen heraus. Siehe `docs/messungen/kontext-einbettung.md`. |

### 2.4 Nicht begonnen

| # | Punkt | Stand |
|---|---|---|
| **D-1** | **Loom-Video** | Kein Drehbuch, kein Demo-Notizbuch, keine Aufnahme. In `discovery.md` als Schritt 15 vorgesehen. Seit dem 2026-12-31 nicht mehr blockiert: Die Anwendung laeuft oeffentlich (A-1). |

---

## 3. Was zuerst

1. **A-1 abschliessen:** Supabase auf Pro.
2. **D-1 Loom**, danach.

Alles unter 2.3 bleibt liegen. Die Messungen sind das Ergebnis; sie zu einer
Aenderung am Abgabetag zu machen, waere das Gegenteil dessen, was sie nahelegen.
