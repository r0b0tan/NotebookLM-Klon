# Offene Arbeitspakete

Stand **2027-01-01**. Was bekannt, aber nicht erledigt ist — mit dem Grund, aus
dem es liegen bleibt. Erledigte Punkte werden hier gestrichen, nicht
umgeschrieben.

Dies ist eine Liste, die nur Menschen lesen. Sie veraltet deshalb lautlos
(dieselbe Klasse wie F-38). Wo ein Punkt eine Zahl oder einen Commit nennt,
steht daneben der Befehl, mit dem sich der Stand nachsehen lässt.

---

## Offen gebliebene Punkte aus abgeschlossenen Paketen

- **PDFs aus früher gelöschten Notizbüchern** (aus AP-S1). Seit dem 2027-01-01
  nimmt das Löschen die Dateien mit, die älteren liegen noch im Speicher. Zu
  erkennen sind sie daran, dass es zu ihrem Ordner kein Notizbuch mehr gibt.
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
- **Speicherspitze und Dauer bei mehreren großen PDFs auf dem Zielserver** (aus
  E-37). Dass drei zugleich dort ankommen, ist am 2026-12-31 geprüft. Zahlen
  sind nicht festgehalten; lokal waren es 771 MB, gemessen vor F-63.
