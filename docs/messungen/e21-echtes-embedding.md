# E-21 mit dem echten Embedding-Modell

**Erzeugt** von `backend/tests/integration/test_eval_e21_echt.py` am 2026-12-28 11:42 UTC. Wird bei jedem Lauf ueberschrieben.

Modell: `text-embedding-3-small`, 1536 Dimensionen. Geantwortet hat weiterhin das lexikalische Doppel -- gemessen ist das Retrieval, nicht die Antwort.

Chunks im Index: 16, alle mit Kennung `openai:text-embedding-3-small:1536`.

Kontrollfrage (eindeutig, Bauteil nur auf einer Seite): Rang 1 ist Seite 3, Aehnlichkeit 0.6156.


## R2: erwartete Seite auf Rang 1

Zwoelf Faelle je Feld. Links das echte Modell, in Klammern das lexikalische Doppel -- **gelesen** aus `e21-folgefragen.md`, nicht festgeschrieben. Dessen Zahlen schwanken zwischen Laeufen um bis zu einen Fall je Zelle, weil bei Bag-of-Words viele Chunks exakt gleich aehnlich sind und `match_chunks` ohne zweites Ordnungskriterium sortiert (F-32). Die Klammerwerte sind deshalb eine Groessenordnung, kein Messwert.

| Historie | S0 | S1 | S2a | S2b | S3 |
|---|---|---|---|---|---|
| H0 | 7 *(8)* | 7 *(7)* | 9 *(8)* | 11 *(8)* | 7 *(10)* |
| H1 | 7 *(8)* | 10 *(9)* | 11 *(10)* | 11 *(9)* | 7 *(10)* |

### Mit der produktiven Schwelle `0.25`

| Historie | S0 | S1 | S2a | S2b | S3 |
|---|---|---|---|---|---|
| H0 | 7 (leer: 0) | 7 (leer: 0) | 9 (leer: 0) | 11 (leer: 0) | 7 (leer: 0) |
| H1 | 7 (leer: 0) | 10 (leer: 0) | 11 (leer: 0) | 11 (leer: 0) | 7 (leer: 0) |

### Je Fall, Historie H0, ohne Schwelle

| Fall | Klasse | S0 | S1 | S2a | S2b | S3 |
|---|---|---|---|---|---|---|
| F01 | explizite Folgefrage | ja | ja | ja | ja | ja |
| F02 | implizite Folgefrage | – | ja | ja | ja | – |
| F03 | Pronomen | – | ja | ja | ja | – |
| F04 | mehrdeutiger Rueckbezug | – | ja | ja | ja | – |
| F05 | Rueckbezug ueber mehrere Runden | – | – | – | – | – |
| F06 | vollstaendiger Themenwechsel | ja | – | – | ja | ja |
| F07 | Rueckkehr zu einem frueheren Thema | ja | – | ja | ja | ja |
| F08 | Vergleichsfrage | ja | ja | ja | ja | ja |
| F09 | eigenstaendig trotz Historie | ja | – | ja | ja | ja |
| F10 | Folgefrage nach falsch belegter Antwort | ja | – | – | ja | ja |
| F11 | Bezug nur in der Assistentenantwort | – | ja | ja | ja | – |
| F12 | Nutzer wiederholt eine falsche Angabe | ja | ja | ja | ja | ja |

### Wie weit die Rohsuche ueber der Schwelle liegt

Beste Aehnlichkeit der **blanken** letzten Frage je Fall, ohne Historie und ohne Anreicherung. Die Spalte rechts sagt, ob S3 ausweichen wuerde.

| Fall | beste Aehnlichkeit | ueber `0.25`? | S3 weicht aus? |
|---|---|---|---|
| F01 | 0.7726 | ja | nein |
| F02 | 0.5912 | ja | nein |
| F03 | 0.3407 | ja | nein |
| F04 | 0.4826 | ja | nein |
| F05 | 0.4012 | ja | nein |
| F06 | 0.6156 | ja | nein |
| F07 | 0.7462 | ja | nein |
| F08 | 0.7554 | ja | nein |
| F09 | 0.7846 | ja | nein |
| F10 | 0.5924 | ja | nein |
| F11 | 0.5710 | ja | nein |
| F12 | 0.6730 | ja | nein |

Niedrigster Wert ueber alle zwoelf Faelle: **0.3407**, Schwelle **0.25**. S3 weicht in **0 von 12** Faellen aus.


Bezahlte Einbettungen in diesem Lauf: 49.


**Abweichungen von mindestens zwei Faellen gegenueber dem Doppel:** H0/S2b: echt 11, Doppel 8; H0/S3: echt 7, Doppel 10; H1/S2b: echt 11, Doppel 9; H1/S3: echt 7, Doppel 10

