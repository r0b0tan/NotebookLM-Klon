# AP-M1 — Smoke-Test des Modellwechsels auf gpt-6-luna

**Gemessen am 2026-12-29** gegen die lokale Supabase-Instanz, mit echtem
Chat- und echtem Embedding-Modell. Von Christoph freigegeben, Kosten im
Bereich von Bruchteilen eines Cents.

Diese Datei hält **eine Messung** fest, keine Zusicherung. Was an AP-M1
zugesichert ist, steht in `backend/tests/test_chatmodell_konfiguration.py` und
läuft in jedem Testlauf mit — ohne einen einzigen bezahlten Aufruf.

## Konfiguration

| | |
|---|---|
| `OPENAI_CHAT_MODEL` | `gpt-6-luna` |
| `OPENAI_REASONING_EFFORT` | `low` |
| `OPENAI_EMBEDDING_MODEL` | `text-embedding-3-small` (unverändert) |
| `LLM_PROVIDER` | `openai` |
| Gefahrener Weg | Upload → Extraktion → Chunking → Embedding → Suche → Antwort mit Beleg, über die API im Testclient |

## Die Frage und warum gerade diese

`RAG_QUESTION` aus der Fixture: **„Wie lang ist die Kuendigungsfrist?"**

Die einzige Stelle im Dokument, die sie beantwortet, steht auf Seite 2:
„Die Kuendigungsfrist betraegt dreiundzwanzig Werktage zum Quartalsende."
Darum herum liegt gleichförmiger Fülltext über drei Seiten.

**Dreiundzwanzig Werktage ist keine übliche Frist.** Ein Modell, das aus
Weltwissen antwortet statt aus dem Dokument, schreibt „drei Monate" oder
„vier Wochen". Die Zahl in der Antwort ist deshalb der Beleg dafür, dass die
Antwort aus dem Beleg stammt — und nicht umgekehrt der Beleg aus der Antwort
gesucht wurde.

## Ergebnis

**Antwort des Modells, wörtlich:**

> Die Kündigungsfrist beträgt 23 Werktage zum Quartalsende. [1]

Das Dokument schreibt die Zahl aus, das Modell hat sie zu `23` normalisiert.
Inhaltlich deckungsgleich.

**Beleg:** `[1]` → `rag.pdf`, **Seite 2**, 8 Rechtecke. Das ist die Seite, auf
der die Aussage steht.

**Wer geantwortet hat — aus den Antwort-Metadaten, nicht aus der
Konfiguration:**

| | |
|---|---|
| `model_name` | **`gpt-6-luna`** |
| `finish_reason` | `stop` |
| `system_fingerprint` | `None` (liefert dieses Modell nicht) |

**Aufwand:**

| | Erste Frage | Folgefrage |
|---|---:|---:|
| Antwortzeit des Modellaufrufs | **1,55 s** | 1,85 s |
| Antwortzeit der ganzen Frage | 1,87 s | — |
| Input-Token | 1100 | 1120 |
| Output-Token | 21 | 20 |
| **davon Reasoning-Token** | **0** | **0** |
| Gesamt | 1121 | 1140 |

## Vier Dinge, die diese Messung geklärt hat

**1. `reasoning_effort: low` erzeugt hier null Reasoning-Token.** Das war nicht
vorhersehbar — „low" ist nicht „none". Für diese Aufgabe denkt das Modell also
faktisch nicht vor, und die Kostenschätzung ist damit schlicht Input plus
Output. Die Sorge, Reasoning-Token könnten den niedrigeren Tokenpreis wieder
auffressen, hat sich **für diesen Aufgabentyp** nicht bestätigt. Für andere
Fragen kann das anders ausfallen; gemessen ist eine Frage, nicht eine
Verteilung.

**2. `timeout=60` bleibt richtig.** Gemessen wurden 1,55 s. Die Befürchtung aus
dem Statusbericht, Reasoning könnte das Zeitlimit sprengen, ist bei `low`
gegenstandslos. Bei `medium` oder höher wäre sie erneut zu prüfen.

**3. Die Modellantwort kommt als `str`, nicht als Blockliste.** Das war ein
offener Punkt: [`answer.py`](../../backend/app/rag/answer.py) fällt bei einem
Nicht-String auf `str(...)` zurück, und bei einer Liste von Content-Blöcken
stünde dann deren `repr` im Antworttext. Mit `langchain-openai` 1.8.11 und
diesem Modell tritt der Fall nicht ein. **Abgesichert ist er damit nicht** —
siehe „Was offen bleibt".

**4. Der zweite Suchweg aus E-21 trägt auch mit dem echten Modell.** Die
Folgefrage ohne eigenes Subjekt („Und wann genau beginnt sie?") lief durch die
zweite Einbettung mit Gesprächskontext und die Zusammenführung über RRF. Die
Antwort war:

> Der Beginn der Kündigungsfrist ist in den Textstellen nicht angegeben. [1]

Das ist die **richtige** Antwort: Das Dokument sagt dazu nichts. Das Modell hat
den Gegenstand der Folgefrage aufgelöst — es wusste, dass „sie" die
Kündigungsfrist ist — und trotzdem nichts erfunden. Im selben Aufruf meldete
die API `cache_creation: 1117`, das Prompt-Caching greift also.

## Was offen bleibt

- **Eine Frage ist keine Qualitätsaussage.** Diese Messung zeigt, dass die
  Kette läuft und dass die Antwort bei *einer* eindeutig beantwortbaren Frage
  stimmt. Über die Antwortqualität im Allgemeinen sagt sie nichts. Das ist
  AP-M3 mit 8–12 Fragen.
- **Der Fall „Content-Blockliste" ist ungeprüft**, nicht widerlegt. Er hängt an
  Modell und Bibliotheksversion und könnte mit einem Versionssprung
  wiederkommen; dann stünde ein `repr` im Antworttext, ohne dass ein Test
  anschlägt. Festgehalten als eigener Punkt, nicht in AP-M1 behoben.
- **Nicht gemessen:** Verhalten bei langen Dokumenten, bei mehreren Quellen,
  bei Fragen ohne Treffer über der Mindestähnlichkeit (dort wird gar kein
  Modell gerufen, das ist getestet) und bei gleichzeitigen Nutzern.
