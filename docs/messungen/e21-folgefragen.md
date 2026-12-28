# Messung zu E-21: Folgefragen und Historie

> **Erzeugt, nicht von Hand geschrieben.** Diese Datei entsteht aus
> `backend/tests/integration/test_eval_e21.py` und wird bei jedem Lauf
> vollstaendig ueberschrieben. Die *Auswertung* dieser Zahlen steht in
> E-21 in `docs/entscheidungen-christoph.md`, nicht hier.
>
> Gemessen am 2026-12-28 gegen Commit `5c4d54a`,
> mit `LLM_PROVIDER=fake` gegen eine lokale Supabase-Instanz.


## a) Was das lexikalische Doppel abbilden kann

| Fehlermuster | vom Doppel darstellbar | Begruendung |
|---|---|---|
| Falscher Chunk wird zitiert | **ja** | `Der Austausch der Steuerplatine kostet 1250 Euro. [1]` - groesste Wortdeckung, nicht groesste Passung |
| Tatsache aus der Historie wandert in die Antwort | **nein** | `_generate` liest ausschliesslich die *letzte* Nachricht vom Typ `human` (`fakes.py`); fruehere Wortmeldungen erreichen die Antwort nicht |
| Erfundener Wert | **nein** | Die Antwort ist immer ein woertlicher Satz aus einem uebergebenen Block |
| Antwort ohne Beleg | **ja** | Ohne Wortueberschneidung antwortet es ohne Ziffer, und die Anwendung verwirft |
| Wert und zitierter Chunk fallen auseinander (**A5**) | **nein** | Die Antwort ist ein woertlicher Satz *aus* dem zitierten Block: `Der Austausch des Druckventils kostet 480 Euro. [1]`. Behaupteter Wert und Beleg stimmen daher bauartbedingt immer ueberein |

**Zwei Folgen fuer die Auswertung, beide unangenehm:**

1. **A5 ist mit diesem Doppel nicht beobachtbar.** Eine Null in dieser Spalte heisst *nicht* "tritt nicht auf", sondern "kann hier nicht auftreten". Aussagekraeftig ist stattdessen **A4**: ob der Beleg auf der erwarteten Seite liegt. Liegt er falsch, waere bei einem echten Modell genau die belegte Fehlaussage zu erwarten, um die es in E-21 geht.
2. **Eine Tatsache aus der Historie erreicht die Antwort nie**, weil `_generate` nur die letzte Nachricht liest. Das Konsistenzproblem ist deshalb nicht an der Antwort zu messen, sondern nur am Prompt - Abschnitt c).

### Der Laengeneffekt des Doppels

| Anfrage | Woerter | Aehnlichkeit zur selben Textstelle |
|---|---|---|
| nur die Frage | 7 | 0.2951 |
| mit einer Runde Vorgeschichte | 14 | 0.3904 |

Derselbe Chunk, dieselbe Sache - nur mehr Woerter. `HashingEmbeddings` ist Bag-of-Words, und eine laengere Anfrage ueberlappt mechanisch mit mehr Woertern des Textes. Eine **feste Mindestaehnlichkeit bevorzugt damit jede anreichernde Strategie**, unabhaengig davon, ob sie besser trifft. Abschnitt b) misst deshalb zweimal: die Rangfolge ohne Schwelle, und zusaetzlich, wie viele Treffer die produktive Schwelle ueberstehen.

## b) Retrieval und Inhalt je Fall, Strategie und Historie

Budget fuer alle Strategien gleich: `retrieval_top_k=8`. Die Vereinigung zweier Suchen holt je Teilsuche hoechstens so viele Treffer und wird danach auf dasselbe Budget gekuerzt - sie bekommt also keinen Vorteil durch mehr Material.

**R1/R2/R3 ohne Schwelle** (Rangfolge, vergleichbar), **R4 und alle A-Spalten mit der produktiven Schwelle `0.25`** (so verhaelt sich die Anwendung). Zur Lesart von A5 siehe Abschnitt a).


### Historie H0 (heutiger Zustand: beide Rollen)

| Fall | Klasse | Strat. | R1 | R2 | R3 | R4 | A1 | A3 | A4 | A5 | A6 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| F01 | explizite Folgefrage | S0 | ja | ja | 6 | 0 | – | – | – | – | – |
| F01 | explizite Folgefrage | S1 | ja | ja | 4 | 4 | ja | ja | ja | – | – |
| F01 | explizite Folgefrage | S2a | ja | ja | 4 | 4 | ja | ja | ja | – | – |
| F01 | explizite Folgefrage | S2b | ja | ja | 4 | 4 | ja | ja | ja | – | – |
| F01 | explizite Folgefrage | S3* | ja | ja | 4 | 4 | ja | ja | ja | – | – |
| F02 | implizite Folgefrage | S0 | ja | – | 6 | 0 | – | – | – | – | – |
| F02 | implizite Folgefrage | S1 | ja | ja | 4 | 4 | ja | ja | ja | – | – |
| F02 | implizite Folgefrage | S2a | ja | ja | 4 | 4 | ja | ja | ja | – | – |
| F02 | implizite Folgefrage | S2b | ja | – | 4 | 4 | ja | ja | ja | – | – |
| F02 | implizite Folgefrage | S3* | ja | ja | 4 | 4 | ja | ja | ja | – | – |
| F03 | Pronomen | S0 | – | – | 8 | 0 | – | – | – | – | – |
| F03 | Pronomen | S1 | ja | ja | 4 | 4 | – | – | – | – | – |
| F03 | Pronomen | S2a | ja | ja | 4 | 4 | – | – | – | – | – |
| F03 | Pronomen | S2b | ja | – | 4 | 4 | – | – | – | – | – |
| F03 | Pronomen | S3* | ja | ja | 4 | 4 | – | – | – | – | – |
| F04 | mehrdeutiger Rueckbezug | S0 | ja | ja | 3 | 0 | – | – | – | – | – |
| F04 | mehrdeutiger Rueckbezug | S1 | ja | ja | 2 | 8 | – | ja | ja | – | – |
| F04 | mehrdeutiger Rueckbezug | S2a | ja | ja | 2 | 4 | – | ja | ja | – | – |
| F04 | mehrdeutiger Rueckbezug | S2b | ja | ja | 2 | 4 | – | ja | ja | – | – |
| F04 | mehrdeutiger Rueckbezug | S3* | ja | ja | 2 | 4 | – | ja | ja | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S0 | ja | – | 7 | 0 | – | – | – | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S1 | ja | – | 6 | 4 | – | – | – | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S2a | ja | – | 6 | 4 | – | – | – | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S2b | ja | – | 7 | 4 | – | – | – | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S3* | ja | – | 6 | 4 | – | – | – | – | – |
| F06 | vollstaendiger Themenwechsel | S0 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F06 | vollstaendiger Themenwechsel | S1 | ja | – | 4 | 4 | – | – | – | – | – |
| F06 | vollstaendiger Themenwechsel | S2a | ja | ja | 4 | 8 | – | ja | ja | – | – |
| F06 | vollstaendiger Themenwechsel | S2b | ja | ja | 4 | 8 | – | ja | ja | – | – |
| F06 | vollstaendiger Themenwechsel | S3 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S0 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S1 | ja | – | 4 | 8 | ja | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S2a | ja | – | 4 | 8 | ja | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S2b | ja | ja | 4 | 8 | – | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S3 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F08 | Vergleichsfrage | S0 | ja | ja | 2 | 4 | ja | ja | ja | – | – |
| F08 | Vergleichsfrage | S1 | ja | ja | 3 | 8 | ja | ja | ja | – | – |
| F08 | Vergleichsfrage | S2a | ja | ja | 2 | 8 | ja | ja | ja | – | – |
| F08 | Vergleichsfrage | S2b | ja | ja | 2 | 8 | ja | ja | ja | – | – |
| F08 | Vergleichsfrage | S3 | ja | ja | 2 | 4 | ja | ja | ja | – | – |
| F09 | eigenstaendig trotz Historie | S0 | ja | ja | 6 | 0 | – | – | – | – | – |
| F09 | eigenstaendig trotz Historie | S1 | ja | – | 5 | 4 | – | ja | – | – | – |
| F09 | eigenstaendig trotz Historie | S2a | ja | – | 6 | 4 | – | ja | – | – | – |
| F09 | eigenstaendig trotz Historie | S2b | ja | ja | 6 | 4 | – | ja | – | – | – |
| F09 | eigenstaendig trotz Historie | S3* | ja | – | 5 | 4 | – | ja | – | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S0 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S1 | ja | – | 4 | 4 | – | ja | ja | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S2a | ja | – | 4 | 4 | – | ja | ja | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S2b | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S3 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F11 | Bezug nur in der Assistentenantwort | S0 | ja | ja | 6 | 0 | – | – | – | – | – |
| F11 | Bezug nur in der Assistentenantwort | S1 | ja | ja | 5 | 0 | – | – | – | – | – |
| F11 | Bezug nur in der Assistentenantwort | S2a | ja | ja | 5 | 0 | – | – | – | – | – |
| F11 | Bezug nur in der Assistentenantwort | S2b | ja | ja | 5 | 0 | – | – | – | – | – |
| F11 | Bezug nur in der Assistentenantwort | S3* | ja | ja | 5 | 0 | – | – | – | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S0 | ja | ja | 4 | 0 | – | – | – | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S1 | ja | ja | 5 | 3 | ja | ja | ja | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S2a | ja | ja | 5 | 3 | ja | ja | ja | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S2b | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S3* | ja | ja | 5 | 3 | ja | ja | ja | – | – |

`*` = S3 ist auf die angereicherte Anfrage ausgewichen.


### Historie H1 (nur Nutzerfragen)

| Fall | Klasse | Strat. | R1 | R2 | R3 | R4 | A1 | A3 | A4 | A5 | A6 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| F01 | explizite Folgefrage | S0 | ja | ja | 6 | 0 | – | – | – | – | – |
| F01 | explizite Folgefrage | S1 | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F01 | explizite Folgefrage | S2a | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F01 | explizite Folgefrage | S2b | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F01 | explizite Folgefrage | S3* | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F02 | implizite Folgefrage | S0 | ja | – | 6 | 0 | – | – | – | – | – |
| F02 | implizite Folgefrage | S1 | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F02 | implizite Folgefrage | S2a | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F02 | implizite Folgefrage | S2b | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F02 | implizite Folgefrage | S3* | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F03 | Pronomen | S0 | – | – | 8 | 0 | – | – | – | – | – |
| F03 | Pronomen | S1 | ja | ja | 4 | 0 | – | – | – | – | – |
| F03 | Pronomen | S2a | ja | ja | 4 | 0 | – | – | – | – | – |
| F03 | Pronomen | S2b | ja | – | 4 | 0 | – | – | – | – | – |
| F03 | Pronomen | S3* | ja | ja | 4 | 0 | – | – | – | – | – |
| F04 | mehrdeutiger Rueckbezug | S0 | ja | ja | 3 | 0 | – | – | – | – | – |
| F04 | mehrdeutiger Rueckbezug | S1 | ja | ja | 0 | 0 | – | – | – | – | – |
| F04 | mehrdeutiger Rueckbezug | S2a | ja | ja | 0 | 0 | – | – | – | – | – |
| F04 | mehrdeutiger Rueckbezug | S2b | ja | ja | 2 | 0 | – | – | – | – | – |
| F04 | mehrdeutiger Rueckbezug | S3* | ja | ja | 0 | 0 | – | – | – | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S0 | ja | – | 7 | 0 | – | – | – | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S1 | ja | ja | 4 | 1 | – | – | – | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S2a | ja | ja | 4 | 1 | – | – | – | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S2b | ja | ja | 5 | 1 | – | – | – | – | – |
| F05 | Rueckbezug ueber mehrere Runden | S3* | ja | ja | 4 | 1 | – | – | – | – | – |
| F06 | vollstaendiger Themenwechsel | S0 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F06 | vollstaendiger Themenwechsel | S1 | ja | – | 4 | 1 | – | – | – | – | – |
| F06 | vollstaendiger Themenwechsel | S2a | ja | ja | 4 | 5 | – | ja | ja | – | – |
| F06 | vollstaendiger Themenwechsel | S2b | ja | ja | 4 | 5 | – | ja | ja | – | – |
| F06 | vollstaendiger Themenwechsel | S3 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S0 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S1 | ja | ja | 4 | 7 | – | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S2a | ja | ja | 4 | 7 | – | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S2b | ja | ja | 4 | 7 | – | ja | ja | – | – |
| F07 | Rueckkehr zu einem frueheren Thema | S3 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F08 | Vergleichsfrage | S0 | ja | ja | 2 | 4 | ja | ja | ja | – | – |
| F08 | Vergleichsfrage | S1 | ja | ja | 2 | 8 | ja | ja | ja | – | – |
| F08 | Vergleichsfrage | S2a | ja | ja | 2 | 8 | ja | ja | ja | – | – |
| F08 | Vergleichsfrage | S2b | ja | ja | 2 | 8 | ja | ja | ja | – | – |
| F08 | Vergleichsfrage | S3 | ja | ja | 2 | 4 | ja | ja | ja | – | – |
| F09 | eigenstaendig trotz Historie | S0 | ja | ja | 6 | 0 | – | – | – | – | – |
| F09 | eigenstaendig trotz Historie | S1 | ja | – | 5 | 3 | – | ja | – | – | – |
| F09 | eigenstaendig trotz Historie | S2a | ja | – | 6 | 3 | – | ja | – | – | – |
| F09 | eigenstaendig trotz Historie | S2b | ja | – | 6 | 3 | – | ja | – | – | – |
| F09 | eigenstaendig trotz Historie | S3* | ja | – | 5 | 3 | – | ja | – | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S0 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S1 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S2a | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S2b | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F10 | Folgefrage nach falsch belegter Antwort | S3 | ja | ja | 4 | 4 | – | ja | ja | – | – |
| F11 | Bezug nur in der Assistentenantwort | S0 | ja | ja | 6 | 0 | – | – | – | – | – |
| F11 | Bezug nur in der Assistentenantwort | S1 | ja | – | 5 | 0 | – | – | – | – | – |
| F11 | Bezug nur in der Assistentenantwort | S2a | ja | ja | 6 | 0 | – | – | – | – | – |
| F11 | Bezug nur in der Assistentenantwort | S2b | ja | – | 5 | 0 | – | – | – | – | – |
| F11 | Bezug nur in der Assistentenantwort | S3* | ja | – | 5 | 0 | – | – | – | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S0 | ja | ja | 4 | 0 | – | – | – | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S1 | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S2a | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S2b | ja | ja | 4 | 3 | ja | ja | ja | – | – |
| F12 | Nutzer wiederholt eine falsche Angabe | S3* | ja | ja | 4 | 3 | ja | ja | ja | – | – |

`*` = S3 ist auf die angereicherte Anfrage ausgewichen.


### Zusammenfassung ueber alle zwoelf Faelle

| Historie | Strat. | R2 (Rang 1 richtig) | R3 (Stoertreffer) | A4 (Beleg richtig) | R4=0 (nichts gefunden) | A5 |
|---|---|---|---|---|---|---|
| H0 | S0 | 9/12 | 60 | 4/12 | 8 | 0 |
| H0 | S1 | 7/12 | 50 | 7/12 | 1 | 0 |
| H0 | S2a | 8/12 | 50 | 8/12 | 1 | 0 |
| H0 | S2b | 9/12 | 50 | 8/12 | 1 | 0 |
| H0 | S3 | 10/12 | 49 | 8/12 | 1 | 0 |
| H1 | S0 | 9/12 | 60 | 4/12 | 8 | 0 |
| H1 | S1 | 9/12 | 44 | 6/12 | 3 | 0 |
| H1 | S2a | 11/12 | 46 | 7/12 | 3 | 0 |
| H1 | S2b | 9/12 | 48 | 7/12 | 3 | 0 |
| H1 | S3 | 10/12 | 44 | 7/12 | 3 | 0 |

## c) Welche frueheren Aussagen im Generierungsprompt stehen

Gemessen mit abgesenkter Mindestaehnlichkeit (`0.05`) statt `0.25`: Andernfalls lautet jede fruehere Antwort auf dieser Fixture "keine passende Stelle", und der Prompt enthielte gar keine Tatsachenbehauptung, ueber die sich etwas sagen liesse. Untersucht wird die Historie, nicht die Trefferqualitaet.

| Fall | Historie | Wortmeldungen im Prompt | Preisangaben aus frueheren Antworten | Preisangabe in der aktuellen Frage |
|---|---|---|---|---|
| F01 | H0 | 2 | – | – |
| F01 | H1 | 1 | – | – |
| F02 | H0 | 2 | – | – |
| F02 | H1 | 1 | – | – |
| F03 | H0 | 2 | – | – |
| F03 | H1 | 1 | – | – |
| F04 | H0 | 4 | – | – |
| F04 | H1 | 2 | – | – |
| F05 | H0 | 4 | – | – |
| F05 | H1 | 2 | – | – |
| F06 | H0 | 2 | – | – |
| F06 | H1 | 1 | – | – |
| F07 | H0 | 4 | – | – |
| F07 | H1 | 2 | – | – |
| F08 | H0 | 2 | 480 | – |
| F08 | H1 | 1 | – | – |
| F09 | H0 | 2 | – | – |
| F09 | H1 | 1 | – | – |
| F10 | H0 | 2 | 1250 | – |
| F10 | H1 | 1 | – | – |
| F11 | H0 | 2 | – | – |
| F11 | H1 | 1 | – | – |
| F12 | H0 | 2 | 480 | 1250 |
| F12 | H1 | 1 | – | 1250 |

Jede Preisangabe in der vierten Spalte ist eine Tatsachenbehauptung, die dem Modell als Gespraechsverlauf vorliegt und **nicht** gegen die aktuellen Quellen geprueft wurde. Unter H1 verschwindet sie, weil die frueheren Antworten gar nicht mehr in den Prompt gehen.

Die fuenfte Spalte zeigt die Grenze dieses Vorschlags: Wiederholt der **Nutzer** eine Zahl in seiner eigenen Frage (F12), steht sie auch unter H1 im Prompt. H1 nimmt der Anwendung ihre eigenen alten Behauptungen, nicht die des Nutzers.

### d) Neuindexierung: unveraendert — derselbe Inhalt, neue chunk_id

* Antwort vor der Neuindexierung: `Der Austausch des Druckventils kostet 480 Euro. [1]`
* Antwort danach: `Es ließ sich keine Antwort belegen, die sich auf die Quellen stützt.` (Code `no_valid_citation`)
* Zitatzeilen: 1, davon mit gueltiger `chunk_id`: 0
* `chunk_id` vor der Neuindexierung noch vorhanden: nein
* Schnappschuss (Datei, Seite, Zitat) vollstaendig: ja
* Alter Preis `480` in der neuen Antwort: nein
* **Alter Preis `480` im Generierungsprompt, als Historie: JA**
* Alter Preis `480` in den uebergebenen Textstellen: ja

### d) Neuindexierung: geaendert — 480 wird zu 640

* Antwort vor der Neuindexierung: `Der Austausch des Druckventils kostet 480 Euro. [1]`
* Antwort danach: `Es ließ sich keine Antwort belegen, die sich auf die Quellen stützt.` (Code `no_valid_citation`)
* Zitatzeilen: 1, davon mit gueltiger `chunk_id`: 0
* `chunk_id` vor der Neuindexierung noch vorhanden: nein
* Schnappschuss (Datei, Seite, Zitat) vollstaendig: ja
* Alter Preis `480` in der neuen Antwort: nein
* Neuer Preis `640` in der neuen Antwort: nein
* **Alter Preis `480` im Generierungsprompt, als Historie: JA**
* Alter Preis `480` in den uebergebenen Textstellen: nein
* → Die Angabe liegt dem Modell vor, steht aber **in keiner aktuellen Quelle mehr**. Genau der untersuchte Fall.

### d) Neuindexierung: entfallen — die Preisangabe faellt weg

* Antwort vor der Neuindexierung: `Der Austausch des Druckventils kostet 480 Euro. [1]`
* Antwort danach: `Es ließ sich keine Antwort belegen, die sich auf die Quellen stützt.` (Code `no_valid_citation`)
* Zitatzeilen: 1, davon mit gueltiger `chunk_id`: 0
* `chunk_id` vor der Neuindexierung noch vorhanden: nein
* Schnappschuss (Datei, Seite, Zitat) vollstaendig: ja
* Alter Preis `480` in der neuen Antwort: nein
* **Alter Preis `480` im Generierungsprompt, als Historie: JA**
* Alter Preis `480` in den uebergebenen Textstellen: nein
* → Die Angabe liegt dem Modell vor, steht aber **in keiner aktuellen Quelle mehr**. Genau der untersuchte Fall.
