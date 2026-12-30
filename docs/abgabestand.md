# Abgabestand

Stand **2026-12-29**, erhoben am selben Tag gegen den tatsaechlichen Zustand von
Repository, Datenbank und CI — nicht aus aelteren Notizen uebernommen. Wo eine
Zahl steht, steht daneben, womit sie sich nachsehen laesst.

Geplante Abgabe: **2026-12-30**.

---

## 1. Uebergabestand

### Integrationsstand

| | Stand |
|---|---|
| `master` | `0d6fb13` — PR #26 (E-34, Chatmodell `gpt-6-luna`) am 2026-12-29 gemergt |
| Offener Pull Request | **#27** — Messungen AP-M3 bis AP-M5, **nur Dokumentation** |
| Nicht integriert | Branch `test/mehrere-quellen` (`3e9c953`), auf `origin`, ohne PR |
| Arbeitsbaum | sauber |

PR #27 enthaelt fuenf Commits und **keine Aenderung an der Anwendung** — der
Diff gegen `master` besteht aus 2246 Einfuegungen und keiner Loeschung, davon
alles in `docs/`, `CLAUDE.md` und einer durch `integration` **und** `kostet`
abgewaehlten Messmechanik.

```bash
git diff --stat origin/master..origin/docs/messungen-ap-m3-ap-m5
```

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
* **Die Antwortqualitaet auf schweren Tabellenfragen ist maessig.** Die Baseline
  zu AP-M3 traf bei zehn absichtlich schweren Fragen an drei Geschaeftsberichten
  den Antwortkern in 3 von 10 Faellen. Ursachen sind untersucht und
  dokumentiert; eine Behebung ist **nicht** erfolgt.

### Testlauf, zuletzt gemessen

| Lauf | Ergebnis |
|---|---|
| `backend`, lokal | **441 bestanden, 19 abgewaehlt** |
| `frontend`, lokal (`ng test`) | **103 bestanden** |
| `ruff check backend .github/scripts` | sauber |

Die 19 Abwahlen sind 7 bestehende plus die 12 Faelle der neuen Messmechanik.
**Eine steigende Zahl von Abwahlen ist hier kein Alarmzeichen** — die
umgekehrte Falle steht in F-20, F-28 und F-29.

---

## 2. Offene Abgabepunkte

Geordnet nach den neun Anforderungen des Arbeitgebers
([discovery.md, Abschnitt 1](discovery.md)) und danach, was wirklich zaehlt.

### 2.1 Abgabekritisch

| # | Punkt | Stand |
|---|---|---|
| **A-1** | **Oeffentliches Deployment mit Testzugang** | Image, Compose-Aufbau und nginx-Server-Block sind fertig und lokal gegen einen echten nginx geprueft. **Auf keinem Server gelaufen.** Es fehlen: Supabase-Produktivinstanz, Hostname, Zertifikat, die beiden Pruefkonten. ACME und certbot sind ungetestet. |
| **A-2** | **Manuelle Abnahme der Kernworkflows** | Der QA-Katalog hat **60 Faelle**, davon **30 ohne automatische Entsprechung**. Keiner ist abgehakt. Das ist der einzige Punkt, der den *Eindruck* der Anwendung prueft. |

Beides ist ausdruecklich gefordert und nicht ersetzbar: Ein Testzugang ist Teil
der Aufgabenstellung, und die automatischen Tests pruefen Einzelteile, nicht die
Benutzbarkeit.

**A-1 ist der groessere Brocken.** Er haengt nicht am Code, sondern an Betrieb:
Server, DNS, Zertifikat, eine zweite Supabase-Instanz und ein Fragenkontingent,
das einen offen erreichbaren Endpunkt mit eigenem API-Schluessel bezahlbar haelt.

### 2.2 Vertretbare bekannte Einschraenkungen

Dokumentiert, eingegrenzt, mit Begruendung liegen gelassen:

| # | Punkt | Warum vertretbar |
|---|---|---|
| **B-1** | **Verwaiste Storage-Objekte beim Loeschen** (AP-S1). `DELETE /api/notebooks/{id}` loescht die Zeile, das Schema kaskadiert auf `sources`, `chunks`, `messages` — **die PDFs bleiben liegen**. Gemessen am 2026-12-29: **963 verwaiste Objekte, 165 MB** von 13 981 Objekten insgesamt. | Kein Datenleck: Die Objekte sind durch RLS und den Pfad weiterhin nur dem Eigentuemer zugaenglich, und die Zeile ist weg. Es ist eine Platzfrage, kein Sicherheitsmangel. Ein Fix ohne vorherigen fehlschlagenden Test waere schlechter als die Luecke. |
| **B-2** | **AP-01 nicht integriert.** Die dokumentenuebergreifende Belegzuordnung bei zwei Quellen in einem Notizbuch ist nur auf `test/mehrere-quellen` abgesichert, nicht auf `master`. | Der Branch zweigt vor `#24`/`#25` ab; die Integration braucht Rebase und einen eigenen Durchlauf. Der Sachverhalt selbst ist durch AP-M5 nebenbei belegt: ueber 400 Durchgaenge mit drei Quellen in einem Notizbuch nannte jeder Beleg die richtige Datei. |
| **B-3** | **E-27 bis E-33 stehen auf `offen`.** Sieben Entscheidungen sind umgesetzt und gemergt, aber im Logbuch nicht bestaetigt. | Reine Dokumentationshygiene. Wer das Logbuch liest, sieht sieben offene Punkte, deren Code laengst laeuft — unschoen, aber nicht falsch. |
| **B-4** | **Funktionspruefung mit gewoehnlichen einspaltigen PDFs ist duenn.** Die Testfixtures sind einspaltige, mit reportlab erzeugte Dokumente und decken Extraktion, Chunking, Rotation und CropBox ab; AP-M1 hat mit `rag.pdf` die ganze Kette samt echtem Modell gefahren. **Aber:** Antwortqualitaet mit echtem Modell ist an gewoehnlichen Dokumenten nur mit *einer* Frage und einer Folgefrage geprueft, und nie an einem realen, nicht selbst erzeugten einspaltigen PDF. | Die Mechanik ist breit abgesichert; unbekannt ist die Antwortqualitaet, nicht die Funktion. Ein kurzer Durchgang mit einem realen einspaltigen PDF waere trotzdem die billigste verbleibende Absicherung. |
| **B-5** | **Mobile Benutzbarkeit nur teilweise geprueft.** Ein Browsertest faehrt 390 x 844 (`frontend/e2e/notizbuch.spec.ts`); QA-50 — PDF und Markierung auf schmalem Geraet — ist von Hand offen. | Die Erreichbarkeit aller Schritte ist automatisch abgesichert, der Leseeindruck des Viewers nicht. |
| **B-6** | **Die Modellantwort als Blockliste.** `answer.py` faellt bei einem Nicht-String auf `str(...)` zurueck. | Mit `gpt-6-luna` und `langchain-openai` 1.8.11 gemessen: kommt als `str`. Nicht widerlegt, nur heute nicht eingetreten. |
| **B-7** | **`MARKER` versteht keine Belegspannen** wie `[1]–[7]`. Solche Antworten werden durch `NO_VALID_CITATION` ersetzt. | Der Zitatvertrag haelt — die Anwendung liefert lieber nichts als einen unbelegten Satz. Beobachtet wurde es in 400 Durchgaengen nicht. |

### 2.3 Optionale Weiterentwicklungen

Untersucht und bewusst **nicht** umgesetzt:

| # | Punkt | Entscheidung |
|---|---|---|
| **C-1** | **Hybrides Retrieval** (AP-M5). Auf Antwortebene 66 gegen 38 korrekte Durchgaenge zugunsten der Fusion. | Vor der Abgabe nicht uebernehmen, am 2026-12-29 entschieden. Der Mechanismus ist nicht verstanden, der Index gehoert nicht in den Arbeitsspeicher, die Gleichstandsregel von `fuse_rrf` ist ungeklaert, und die naheliegende Umsetzung ueber `tsvector` ist algorithmisch **nicht** BM25 und braeuchte eine erneute Evaluation. |
| **C-2** | **Dokumentkennzeichnung im Prompt** (AP-M4). | Zurueckgestellt: Die haeufigste Jahreszahl eines Dokuments ist als allgemeine Heuristik fuer beliebige PDFs zu unsicher, und drei Berichte eines Konzerns tragen die Produktentscheidung nicht. |
| **C-3** | **Strukturerhaltende Extraktion** (Spike). | Zurueckgestellt, nicht begonnen. |
| **C-4** | Loeschen einer Quelle, Passwort-Reset, Antwort-Streaming, Content-Blockliste als Abwehr, Aufraeumen gemergter Branches auf `origin`. | Steht nicht in den neun Anforderungen beziehungsweise ist kosmetisch. |

### 2.4 Nicht begonnen

| # | Punkt | Stand |
|---|---|---|
| **D-1** | **Loom-Video** | Kein Drehbuch, kein Demo-Notizbuch, keine Aufnahme. In `discovery.md` als Schritt 15 vorgesehen. Haengt an A-1: Ohne laufendes Deployment zeigt das Video eine lokale Instanz. |

---

## 3. Was zuerst

1. **A-1 Deployment** — der einzige Punkt, der Zeit am Stueck braucht und von
   dem D-1 abhaengt.
2. **A-2 manuelle Abnahme**, zuerst die 30 Faelle ohne automatische Entsprechung.
3. **D-1 Loom**, sobald A-1 steht.
4. **B-3** ist in Minuten erledigt und macht das Entscheidungslogbuch stimmig.

Alles unter 2.3 bleibt liegen. Die Messungen sind das Ergebnis; sie zu einer
Aenderung am Abgabetag zu machen, waere das Gegenteil dessen, was sie nahelegen.
