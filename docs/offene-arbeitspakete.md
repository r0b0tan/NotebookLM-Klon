# Offene Arbeitspakete

Stand **2026-12-30**. Was bekannt, aber nicht erledigt ist — mit dem Grund, aus
dem es liegen bleibt. Erledigte Punkte werden hier gestrichen, nicht
umgeschrieben.

Dies ist eine Liste, die nur Menschen lesen. Sie veraltet deshalb lautlos
(dieselbe Klasse wie F-38). Wo ein Punkt eine Zahl oder einen Commit nennt,
steht daneben der Befehl, mit dem sich der Stand nachsehen lässt.

---

## AP-S1 — Verwaiste Storage-Objekte nach dem Löschen eines Notizbuchs

**Zustand: Defekt bestätigt, nicht behoben, bewusst zurückgestellt.**

`DELETE /api/notebooks/{id}` löscht die Zeile in `notebooks`. Das Schema
kaskadiert auf `sources`, `chunks` und `messages` — die **PDFs im Storage
bleiben liegen**, für immer.

```bash
grep -rn "storage.*remove" backend/app      # erwartet: zwei Fundstellen
grep -rn "@router.delete" backend/app       # erwartet: zwei Endpunkte
```

Beide Zahlen standen hier bis zum 2026-12-30 auf eins — eine Behauptung aus
der Zeit vor Paket 3 von E-35, genau die lautlose Veralterung, vor der diese
Liste oben warnt. Die zwei Fundstellen sind heute: das Aufräumen eines
fehlgeschlagenen Uploads und `DELETE /api/sources/{id}`.

**Die Lösung ist keine Neuerfindung mehr, sondern eine Übertragung.**
`delete_source` löst dasselbe Problem bereits richtig, mitsamt begründeter
Reihenfolge: erst die Datei, dann die Zeile — andersherum wäre die Zeile weg
und die Datei bliebe liegen, und niemand käme mehr an sie heran. Für das
Notizbuch sind es vier Schritte statt der heutigen zwei:

1. Zugehörigkeit über den Nutzer-Client feststellen (RLS), **vor** allem
   anderen.
2. Alle `storage_path` der Quellen einsammeln, solange die Zeilen da sind.
3. Dateien über den Service-Client entfernen; scheitert das, 502
   `DELETE_FAILED` wie beim Quellenlöschen.
4. Erst dann die `notebooks`-Zeile löschen.

Offen ist dabei **eine Entscheidung**: Soll der Aufruf auf das Entfernen
warten (ehrlich, aber bei vielen großen PDFs langsam) oder es als
Hintergrundaufgabe nachziehen (schnell, aber ein Fehlschlag fällt niemandem
auf)? Empfehlung: warten. Der Aufruf ist selten, und ein stiller Fehlschlag
ist genau der Zustand, aus dem dieser Punkt entstanden ist.

**Warum es zurückgestellt ist:** Christoph hat die Reihenfolge am 2026-12-29
bewusst so gesetzt — die Lücke ist bekannt und eingegrenzt, die Antwortqualität
mit einem echten Sprachmodell war dagegen die eigentliche Unbekannte. Erst
messen, dann aufräumen.

**Was zu tun wäre:** Zuerst ein fehlschlagender Regressionstest, der nach dem
Löschen eines Notizbuchs im Storage nachsieht; dann der Fix.

---

## Offen gebliebene Punkte aus abgeschlossenen Paketen

- **Weiche Trennzeichen zerreißen Wörter** (aufgefallen bei E-42). Chrome druckt
  sie als unsichtbare Leerzeichen; im Index und im Zitat steht dann „ent schied“
  statt „entschied“, und die Suche findet deutlich weniger. Betroffen sind
  Webseiten mit solchen Zeichen, als PDF gedruckt. Das Leerzeichen beginnt an
  derselben Stelle wie der folgende Buchstabe, daran ließe es sich erkennen.
  Siehe `docs/messungen/fliesstext-acht-gegen-zwoelf.md`.
- **Die Modellantwort als Blockliste** (aus AP-M1). `answer.py` fällt bei einem
  Nicht-String auf `str(...)` zurück; käme der Inhalt je als Liste von
  Content-Blöcken, stünde deren `repr` im Antworttext, ohne dass ein Test
  anschlägt. Mit `gpt-6-luna` und `langchain-openai` 1.8.11 **gemessen: kommt
  als `str`** — widerlegt ist der Fall damit nicht, nur heute nicht eingetreten.
  Siehe `docs/messungen/ap-m1-gpt-6-luna.md`.
- **Ein laufender Upload hält die API an** (aufgefallen bei F-51).
  `upload_source` ist `async def`, ruft aber den synchronen Supabase-Client
  direkt auf. Solange eine Datei in den Storage geschrieben wird, antwortet bei
  einem Worker auch sonst nichts. Aus dem Code gelesen, nicht als Fehler
  beobachtet: Zuerst messen, dann beheben.
- **Mehrere große PDFs zugleich auf dem Zielserver** (aus E-37). Nachgewiesen
  ist der Fix lokal, mit einer Speicherspitze von 771 MB. Im Container mit
  1500 MB und auf zwei vCPU ist er nicht gemessen.
- **Ein PDF, an dem das Lesen endlos hängt,** hielte alle folgenden bis zum
  Neustart auf (aus E-37). Netzaufrufe haben ein Zeitlimit, die Extraktion hat
  keins. Bisher nicht beobachtet.
