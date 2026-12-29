# Offene Arbeitspakete

Stand **2026-12-29**. Was bekannt, aber nicht erledigt ist — mit dem Grund, aus
dem es liegen bleibt. Erledigte Punkte werden hier gestrichen, nicht
umgeschrieben.

Dies ist eine Liste, die nur Menschen lesen. Sie veraltet deshalb lautlos
(dieselbe Klasse wie F-38). Wo ein Punkt eine Zahl oder einen Commit nennt,
steht daneben der Befehl, mit dem sich der Stand nachsehen lässt.

---

## AP-01 — Zwei Quellen in einem Notizbuch, und wer welchen Beleg trägt

**Zustand: fertig geschrieben, nicht integriert.**

Der Code liegt auf dem Branch `test/mehrere-quellen`, Commit `3e9c953`.
**Seit dem 2026-12-29 auf `origin`**, samt Tag — aber weiterhin ohne Pull
Request und nicht nach `master` integriert.

```bash
git log --oneline -1 ap-01-mehrere-quellen     # erwartet: 3e9c953
git diff --stat master..test/mehrere-quellen   # Umfang gegen den Hauptzweig
```

Enthalten sind:

| Datei | Zeilen |
|---|---:|
| `backend/tests/integration/test_mehrere_quellen.py` | 358 |
| `frontend/src/app/seiten/notizbuch-quellenwahl.spec.ts` | 175 |
| `backend/tests/integration/conftest.py` (Erweiterung) | 26 |

**Gegen Verlust gesichert:** Der Commit trägt das Tag
`ap-01-mehrere-quellen`, und beides liegt seit dem 2026-12-29 auch auf
`origin` — ein Plattenschaden kostet ihn damit nicht mehr.

```bash
git ls-remote --heads --tags origin | grep mehrere   # erwartet: zwei Zeilen
```

**Warum es liegt:** Der Branch zweigt vor `#24`/`#25` ab; eine Integration
braucht einen Rebase und einen eigenen Durchlauf. Das ist ein Arbeitspaket,
kein Handgriff.

**Warum es wichtig ist:** Es ist der einzige Nachweis für die
dokumentenübergreifende Belegzuordnung — also dafür, dass bei zwei Quellen im
selben Notizbuch jeder Beleg die *richtige* Datei nennt. Dieser Fall ist im
Integrationsstand sonst nirgends abgesichert.

---

## AP-S1 — Verwaiste Storage-Objekte nach dem Löschen eines Notizbuchs

**Zustand: Defekt bestätigt, nicht behoben, bewusst zurückgestellt.**

`DELETE /api/notebooks/{id}` löscht die Zeile in `notebooks`. Das Schema
kaskadiert auf `sources`, `chunks` und `messages` — die **PDFs im Storage
bleiben liegen**, für immer. Es gibt im ganzen Backend genau ein
`storage.remove`, und das räumt nur einen fehlgeschlagenen Upload auf
(`backend/app/api/sources.py`).

```bash
grep -rn "storage.*remove" backend/app      # erwartet: genau eine Fundstelle
grep -rn "@router.delete" backend/app       # erwartet: genau ein Endpunkt
```

**Warum es zurückgestellt ist:** Christoph hat die Reihenfolge am 2026-12-29
bewusst so gesetzt — die Lücke ist bekannt und eingegrenzt, die Antwortqualität
mit einem echten Sprachmodell war dagegen die eigentliche Unbekannte. Erst
messen, dann aufräumen.

**Was zu tun wäre:** Zuerst ein fehlschlagender Regressionstest, der nach dem
Löschen eines Notizbuchs im Storage nachsieht; dann der Fix. Zu klären ist
dabei, ob der Storage-Teil vor oder nach dem Datenbankteil läuft — nach dem
Löschen der Zeile sind die `storage_path`-Werte nicht mehr zu ermitteln.

---

## Offen gebliebene Punkte aus abgeschlossenen Paketen

- **Die Modellantwort als Blockliste** (aus AP-M1). `answer.py` fällt bei einem
  Nicht-String auf `str(...)` zurück; käme der Inhalt je als Liste von
  Content-Blöcken, stünde deren `repr` im Antworttext, ohne dass ein Test
  anschlägt. Mit `gpt-6-luna` und `langchain-openai` 1.8.11 **gemessen: kommt
  als `str`** — widerlegt ist der Fall damit nicht, nur heute nicht eingetreten.
  Siehe `docs/messungen/ap-m1-gpt-6-luna.md`.
- **E-27 bis E-33 stehen auf `offen`.** Sieben Entscheidungen sind umgesetzt und
  gemergt, aber noch nicht bestätigt. Vor der Abgabe sollte das nicht so stehen
  bleiben. (E-34 ist am 2026-12-29 bestätigt worden.)
- **Bereits gemergte Branches liegen noch auf `origin`.** Kosmetisch.
  `git ls-remote --heads origin`.
- **E-34 ist bestätigt und PR #26 ist am 2026-12-29 nach `master` gemergt.**
  Die Messungen zu AP-M3 bis AP-M5 liegen in **PR #27**, der nur Dokumentation
  und eine abgewählte Messmechanik enthält.
