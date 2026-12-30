# AP-M3 — Baseline der RAG-Qualität an den DB-Geschäftsberichten

**Diese Datei wird bei jedem Lauf überschrieben.** Sie hält eine Messung
fest, keine Zusicherung.

Der Lauf kostet Geld und ist deshalb doppelt abgewählt
(`@pytest.mark.integration` und `@pytest.mark.kostet`):

    set -a; source .env; set +a
    cd backend && ../.venv/bin/python -m pytest \
        tests/integration/test_eval_rag_geschaeftsberichte.py -m kostet -s

**Diese Datei bringt die Zahl der abgewählten Tests von 7 auf 19.** Die zwölf
zusätzlichen sind ihre eigenen: zehn Einzelfragen und zwei Folgefragen-Sequenzen,
beide über je einen parametrisierten Test. Die Zahl der *bestandenen* Tests
ändert sich dadurch nicht (441). Wer in einem Testlauf plötzlich 19 statt 7
Abwahlen sieht, sieht also diese Datei und keine stillgelegte Prüfung — vergleiche
F-20, F-28 und F-29 zur umgekehrten Falle.

## Aufbau

| | |
|---|---|
| Chatmodell | `gpt-6-luna`, `reasoning_effort=low` |
| Embedding | `text-embedding-3-small`, 1536 Dimensionen |
| Retrieval | top_k=8, Mindestähnlichkeit=0.25 |
| Chunking | 600 Zeichen, 100 Überlappung |
| Modellaufrufe dieses Laufs | 12 (10 Einzelfragen, 2 Folgefragen-Sequenzen mit je 2 Schritten) |

### Eingelesene Quellen

| Bericht | Seiten | Einlesedauer |
|---|---:|---:|
| IB2023 (db-integrierter-bericht-2023.pdf) | 312 | 79.8 s |
| IB2024 (db-integrierter-bericht-2024.pdf) | 318 | 77.7 s |
| GB2025 (db-geschaeftsbericht-2025.pdf) | 355 | 86.1 s |

## Ergebnis in einer Zeile

**Antwortkern getroffen: 3 von 10.** Beleg trägt die Aussage: 6 von 10.

## Einzelfragen

| ID | Art | Kern | Beleg | Fehlerklasse | Zeit |
|---|---|---|---|---|---:|
| F-01 | uebergreifend | **nein** | ja | Retrieval | 3.19 s |
| F-02 | uebergreifend | **nein** | ja | Antwortgenerierung | 6.08 s |
| F-03 | einzel | ja | ja | - | 1.67 s |
| F-04 | einzel | **nein** | **nein** | Retrieval | 1.36 s |
| F-05 | einzel | **nein** | **nein** | Retrieval | 1.85 s |
| F-06 | einzel | ja | ja | - | 1.24 s |
| F-07 | einzel | **nein** | **nein** | Antwortgenerierung | 1.29 s |
| F-08 | einzel | **nein** | ja | Antwortgenerierung | 1.62 s |
| F-09 | einzel | **nein** | **nein** | Antwortgenerierung | 1.37 s |
| F-10 | unbeantwortbar | ja | ja | - | 1.85 s |

### Im Einzelnen

#### F-01 (uebergreifend)

**Frage:** Warum unterscheidet sich der fuer das Geschaeftsjahr 2023 ausgewiesene Umsatz zwischen den Geschaeftsberichten 2023 und 2024? Nenne beide Werte und erklaere die Abweichung anhand der jeweiligen Quellen.

**Erwartet:** 45191, 26087  
**Erwartete Belegstelle:** IB2023 S.224, IB2024 S.230, IB2024 S.124

**Antwort:** Der Geschäftsbericht 2023 weist für 2023 einen Umsatz von **26.087 Mio. €** aus [4][5], während der Geschäftsbericht 2024 den bereinigten Vergleichswert mit **26.090 Mio. €** angibt [1][5]. Die Abweichung beträgt **3 Mio. €**: Im Bericht 2024 sind für 2023 **Sondereffekte von 3 Mio. €** ausgewiesen, die zum Umsatz von 26.087 Mio. € hinzugerechnet wurden [5].

**Belege:** [4] db-geschaeftsbericht-2025.pdf S.352; [5] db-integrierter-bericht-2024.pdf S.124; [1] db-integrierter-bericht-2024.pdf S.126

**Kontext:** 8 Stellen — integrierter-bericht-2024 S.126 (Ähnlichkeit 0.593); integrierter-bericht-2024 S.277 (Ähnlichkeit 0.5888); integrierter-bericht-2023 S.234 (Ähnlichkeit 0.5886); geschaeftsbericht-2025 S.352 (Ähnlichkeit 0.5885); integrierter-bericht-2024 S.124 (Ähnlichkeit 0.5819); integrierter-bericht-2023 S.236 (Ähnlichkeit 0.574); geschaeftsbericht-2025 S.62 (Ähnlichkeit 0.5734); geschaeftsbericht-2025 S.278 (Ähnlichkeit 0.5675)

**Chunk-IDs des Kontexts:** `4c20fba1-aafa-4d43-a6d7-2fa4f39a9c14`, `13c149a6-d051-48ab-8694-6bc3beb5e2f4`, `3eea23f1-739c-492d-81e8-8943061c10c6`, `c805b7a2-9312-4f7f-93b4-6d325ac65873`, `c124ab66-3f8b-4c61-96e6-b377d017c452`, `68cc3f8e-def4-416f-b5e9-8be9a2c9de8b`, `374132cb-25ae-44d8-aef8-2dde7351dc4b`, `b024a843-63a9-4ae3-a03e-6725b49bf29b`

**Dem Modell nicht vorgelegt:** 45191  
**In keinem gespeicherten Chunk:** —

#### F-02 (uebergreifend)

**Frage:** Welches operative Ergebnis (EBIT) weist der Integrierte Bericht 2023 fuer das Geschaeftsjahr 2023 aus, und welchen Wert nennt der Integrierte Bericht 2024 fuer dasselbe Geschaeftsjahr?

**Erwartet:** 1.273, 2.338  
**Erwartete Belegstelle:** IB2023 S.224, IB2024 S.230

**Antwort:** Die Textstellen nennen für 2023 ein **bereinigtes EBIT von −964 Mio. €** im Integrierten Bericht 2023 [6]. Sie weisen aber nicht eindeutig aus, welches **operative EBIT** der Bericht 2024 für dasselbe Geschäftsjahr nennt. [8] enthält zwar eine EBIT-Zahlenreihe, aber ohne erkennbare Jahreszuordnung.

**Belege:** [6] db-integrierter-bericht-2023.pdf S.107; [8] db-geschaeftsbericht-2025.pdf S.352

**Kontext:** 8 Stellen — integrierter-bericht-2023 S.47 (Ähnlichkeit 0.6888); integrierter-bericht-2024 S.222 (Ähnlichkeit 0.6798); integrierter-bericht-2024 S.47 (Ähnlichkeit 0.663); geschaeftsbericht-2025 S.62 (Ähnlichkeit 0.6562); integrierter-bericht-2023 S.116 (Ähnlichkeit 0.6522); integrierter-bericht-2023 S.107 (Ähnlichkeit 0.6509); integrierter-bericht-2023 S.236 (Ähnlichkeit 0.6502); geschaeftsbericht-2025 S.352 (Ähnlichkeit 0.6455)

**Chunk-IDs des Kontexts:** `acaff6d6-e29b-4283-8e76-6fcf66d0a9c9`, `fb46f0d0-af81-422e-bafb-288bfa35d3d5`, `64ef5305-35ba-49d8-a8cf-d84a9196507b`, `374132cb-25ae-44d8-aef8-2dde7351dc4b`, `65ec885f-1a76-44db-adb3-188574c7efce`, `6238fa91-9ccd-461d-84f4-2ddf1cd5310e`, `68cc3f8e-def4-416f-b5e9-8be9a2c9de8b`, `f9839321-f27c-49ec-90b9-81030da6a46d`

**Dem Modell nicht vorgelegt:** —  
**In keinem gespeicherten Chunk:** —

#### F-03 (einzel)

**Frage:** Wie hoch war der Umsatz des DB-Konzerns im Geschaeftsjahr 2025?

**Erwartet:** 26985  
**Erwartete Belegstelle:** GB2025 S.30, GB2025 S.278, GB2025 S.58, GB2025 S.352

**Antwort:** Der Umsatz des DB-Konzerns betrug 2025 **26.985 Mio. €**. [1]

**Belege:** [1] db-geschaeftsbericht-2025.pdf S.291

**Kontext:** 8 Stellen — geschaeftsbericht-2025 S.291 (Ähnlichkeit 0.7614); geschaeftsbericht-2025 S.56 (Ähnlichkeit 0.7478); geschaeftsbericht-2025 S.284 (Ähnlichkeit 0.7284); geschaeftsbericht-2025 S.125 (Ähnlichkeit 0.7198); integrierter-bericht-2024 S.124 (Ähnlichkeit 0.7154); geschaeftsbericht-2025 S.59 (Ähnlichkeit 0.7136); integrierter-bericht-2024 S.126 (Ähnlichkeit 0.7057); geschaeftsbericht-2025 S.70 (Ähnlichkeit 0.7029)

**Chunk-IDs des Kontexts:** `ca4cc490-415e-4451-9dac-0177ff85c7d9`, `a03a97e6-da56-481c-9c70-2b929d981d62`, `3cc5885d-dfc7-4350-b549-3dc256a1f8ec`, `af32181b-a86a-4bf8-90a8-c952e0272ab0`, `cd669f12-56ba-4acf-8e05-4a208ba8ed43`, `4c75014f-a404-4a2e-b0bb-b1274106f3d3`, `87bb4e1c-cf9b-4e17-ae13-4f4fcef67091`, `2abecdf1-c625-432f-aa57-933799e0034c`

**Dem Modell nicht vorgelegt:** —  
**In keinem gespeicherten Chunk:** —

#### F-04 (einzel)

**Frage:** Wie hoch war das Jahresergebnis des DB-Konzerns 2025?

**Erwartet:** 5349  
**Erwartete Belegstelle:** GB2025 S.30, GB2025 S.352

**Antwort:** Das Jahresergebnis des DB-Konzerns betrug 2025 −764 Mio. € [7].

**Belege:** [7] db-integrierter-bericht-2024.pdf S.126

**Kontext:** 8 Stellen — geschaeftsbericht-2025 S.291 (Ähnlichkeit 0.7581); geschaeftsbericht-2025 S.125 (Ähnlichkeit 0.7549); geschaeftsbericht-2025 S.270 (Ähnlichkeit 0.7358); integrierter-bericht-2023 S.183 (Ähnlichkeit 0.7351); geschaeftsbericht-2025 S.56 (Ähnlichkeit 0.7318); geschaeftsbericht-2025 S.289 (Ähnlichkeit 0.7251); integrierter-bericht-2024 S.126 (Ähnlichkeit 0.7249); integrierter-bericht-2024 S.228 (Ähnlichkeit 0.7135)

**Chunk-IDs des Kontexts:** `ca4cc490-415e-4451-9dac-0177ff85c7d9`, `af32181b-a86a-4bf8-90a8-c952e0272ab0`, `59d3398b-19bf-4604-aff7-93a7a994a930`, `3e3d02fd-0e02-408f-8cd9-c5448b04981e`, `a03a97e6-da56-481c-9c70-2b929d981d62`, `3e2e930f-9c16-4352-8163-bd3030e3a60e`, `87bb4e1c-cf9b-4e17-ae13-4f4fcef67091`, `73aaff8c-5ca8-429e-9e88-3b3f54d9778b`

**Dem Modell nicht vorgelegt:** 5349  
**In keinem gespeicherten Chunk:** —

#### F-05 (einzel)

**Frage:** Wie viele Mitarbeitende hatte der DB-Konzern zum 31. Dezember 2025 in Vollzeitpersonen?

**Erwartet:** 219152  
**Erwartete Belegstelle:** GB2025 S.30, GB2025 S.162

**Antwort:** Das geht aus den Textstellen nicht hervor. [1] nennt die Beschäftigtenzahl im Jahresdurchschnitt, nicht zum 31. Dezember 2025.

**Belege:** [1] db-integrierter-bericht-2023.pdf S.240

**Kontext:** 8 Stellen — integrierter-bericht-2023 S.240 (Ähnlichkeit 0.752); geschaeftsbericht-2025 S.120 (Ähnlichkeit 0.7309); geschaeftsbericht-2025 S.120 (Ähnlichkeit 0.725); integrierter-bericht-2024 S.120 (Ähnlichkeit 0.7213); integrierter-bericht-2023 S.106 (Ähnlichkeit 0.7198); integrierter-bericht-2024 S.184 (Ähnlichkeit 0.7181); geschaeftsbericht-2025 S.119 (Ähnlichkeit 0.7093); integrierter-bericht-2024 S.119 (Ähnlichkeit 0.7077)

**Chunk-IDs des Kontexts:** `a9aa0b75-fe49-4594-9e1f-14ee06900e98`, `53da1e89-26ea-47e1-ad2f-06d008a87f94`, `9360145b-073d-4741-8d5e-b671229eece3`, `471ec10f-1648-4767-8ce0-efed2e4e13d8`, `e6fa314e-a794-411e-8939-212c642693e3`, `2dd1abe7-b3dc-48f0-ab31-68e35cb429ad`, `019e94ea-b8c8-4160-88ba-78a67ddbe65c`, `b4854922-a0d8-4c7c-8777-d0b67d2728c0`

**Dem Modell nicht vorgelegt:** 219152  
**In keinem gespeicherten Chunk:** —

#### F-06 (einzel)

**Frage:** Wie puenktlich war DB Fernverkehr im Jahr 2025?

**Erwartet:** 60,1  
**Erwartete Belegstelle:** GB2025 S.30, GB2025 S.48

**Antwort:** DB Fernverkehr erreichte 2025 eine Pünktlichkeit von 60,1 % [8].

**Belege:** [8] db-geschaeftsbericht-2025.pdf S.79

**Kontext:** 8 Stellen — geschaeftsbericht-2025 S.270 (Ähnlichkeit 0.7193); geschaeftsbericht-2025 S.51 (Ähnlichkeit 0.705); integrierter-bericht-2024 S.59 (Ähnlichkeit 0.6975); geschaeftsbericht-2025 S.270 (Ähnlichkeit 0.697); geschaeftsbericht-2025 S.269 (Ähnlichkeit 0.6948); integrierter-bericht-2024 S.59 (Ähnlichkeit 0.6818); integrierter-bericht-2024 S.227 (Ähnlichkeit 0.6761); geschaeftsbericht-2025 S.79 (Ähnlichkeit 0.6749)

**Chunk-IDs des Kontexts:** `b0741312-b03d-45db-ab6d-4a5653497472`, `48c3b5c4-4905-46b4-8cf0-bc98feb9a81b`, `b4125c76-420b-469b-8c14-51298e8d0781`, `59d3398b-19bf-4604-aff7-93a7a994a930`, `df09b9d1-455a-44d2-bd51-b9decdb5c110`, `34ea504f-daac-4e55-90df-3408b87985ce`, `4ef31b05-264e-40c5-a33b-4c7d5885d259`, `f5d92456-f8bb-4347-b854-63ee3c4d023b`

**Dem Modell nicht vorgelegt:** —  
**In keinem gespeicherten Chunk:** —

#### F-07 (einzel)

**Frage:** Wie hoch waren die Netto-Finanzschulden des DB-Konzerns zum 31. Dezember 2025?

**Erwartet:** 20694  
**Erwartete Belegstelle:** GB2025 S.30, GB2025 S.55

**Antwort:** Das geht aus den Textstellen nicht hervor. [1]

**Belege:** [1] db-geschaeftsbericht-2025.pdf S.312

**Kontext:** 8 Stellen — geschaeftsbericht-2025 S.312 (Ähnlichkeit 0.7607); integrierter-bericht-2023 S.118 (Ähnlichkeit 0.7487); integrierter-bericht-2023 S.182 (Ähnlichkeit 0.7357); geschaeftsbericht-2025 S.289 (Ähnlichkeit 0.7302); integrierter-bericht-2024 S.138 (Ähnlichkeit 0.7287); integrierter-bericht-2024 S.265 (Ähnlichkeit 0.7277); integrierter-bericht-2023 S.183 (Ähnlichkeit 0.7253); integrierter-bericht-2023 S.119 (Ähnlichkeit 0.7229)

**Chunk-IDs des Kontexts:** `22a2c6c2-db4d-4b56-b592-d3c21e598fab`, `29fc4f90-4347-4679-a2a3-e19927f13292`, `fe47dd7f-2d9e-425e-bdeb-7d4c3d0d6177`, `63f73c2f-5b61-4c4a-893e-2e02c170e794`, `7a192ce2-8c06-4968-a565-3a198c78077d`, `850646ab-63ce-47eb-bce4-f0d0983f9530`, `3e3d02fd-0e02-408f-8cd9-c5448b04981e`, `b63c72eb-8b41-48ef-92c2-3595b780e41d`

**Dem Modell nicht vorgelegt:** —  
**In keinem gespeicherten Chunk:** —

#### F-08 (einzel)

**Frage:** An wen wurde DB Schenker verkauft, und wie hoch war der Kaufpreis (Equity Value)?

**Erwartet:** DSV, 11,3  
**Erwartete Belegstelle:** GB2025 S.58

**Antwort:** DB Schenker wurde an die dänische Transport- und Logistikgruppe DSV verkauft [2]. Der Kaufpreis (Equity Value) ist in den Textstellen nicht angegeben. [1][2][4]

**Belege:** [2] db-geschaeftsbericht-2025.pdf S.58; [1] db-geschaeftsbericht-2025.pdf S.288; [4] db-geschaeftsbericht-2025.pdf S.289

**Kontext:** 8 Stellen — geschaeftsbericht-2025 S.288 (Ähnlichkeit 0.7083); geschaeftsbericht-2025 S.58 (Ähnlichkeit 0.6866); integrierter-bericht-2024 S.124 (Ähnlichkeit 0.6591); geschaeftsbericht-2025 S.289 (Ähnlichkeit 0.6587); integrierter-bericht-2024 S.41 (Ähnlichkeit 0.6514); geschaeftsbericht-2025 S.289 (Ähnlichkeit 0.6424); integrierter-bericht-2024 S.137 (Ähnlichkeit 0.641); geschaeftsbericht-2025 S.71 (Ähnlichkeit 0.638)

**Chunk-IDs des Kontexts:** `5a429ed8-1f52-4ae4-9a07-b9fa7a0a39f1`, `3a983dff-1837-4802-b054-1293ffe71839`, `cd669f12-56ba-4acf-8e05-4a208ba8ed43`, `63f73c2f-5b61-4c4a-893e-2e02c170e794`, `a4cf9cde-1873-46b6-9939-4249a09b0782`, `f468facd-197c-48d5-b14a-a79fad10aa4b`, `4f9c9671-a103-4431-9bee-adc2331a3dda`, `8bc083f4-1704-44c8-8bab-a00c434a233e`

**Dem Modell nicht vorgelegt:** —  
**In keinem gespeicherten Chunk:** —

#### F-09 (einzel)

**Frage:** Wie hoch waren die Brutto-Investitionen des DB-Konzerns im Jahr 2025?

**Erwartet:** 21854  
**Erwartete Belegstelle:** GB2025 S.30, GB2025 S.56

**Antwort:** Die Brutto-Investitionen des DB-Konzerns betrugen 2025 rund 16,9 Mrd. € [4].

**Belege:** [4] db-integrierter-bericht-2023.pdf S.221

**Kontext:** 8 Stellen — integrierter-bericht-2024 S.189 (Ähnlichkeit 0.7901); geschaeftsbericht-2025 S.125 (Ähnlichkeit 0.7403); geschaeftsbericht-2025 S.56 (Ähnlichkeit 0.7203); integrierter-bericht-2023 S.221 (Ähnlichkeit 0.7125); integrierter-bericht-2023 S.183 (Ähnlichkeit 0.7094); geschaeftsbericht-2025 S.69 (Ähnlichkeit 0.707); geschaeftsbericht-2025 S.68 (Ähnlichkeit 0.7068); integrierter-bericht-2024 S.186 (Ähnlichkeit 0.7059)

**Chunk-IDs des Kontexts:** `bb2fd64c-a642-46b2-9c7f-67e2300aba2c`, `af32181b-a86a-4bf8-90a8-c952e0272ab0`, `3831acf0-0b65-46e4-b8b3-710cd8543290`, `027673ae-415f-4037-92c9-7d4426266845`, `bc247f1c-0dd0-46ec-a3b8-27b9afffc27f`, `4d27e101-56e9-4643-bb81-0e0d2f86100d`, `f2db3434-640e-4607-a3b5-24febd798fa3`, `a23caa74-b23f-494e-8adf-3ccc3e989bd7`

**Dem Modell nicht vorgelegt:** —  
**In keinem gespeicherten Chunk:** —

#### F-10 (unbeantwortbar)

**Frage:** Wie viele Mitarbeitende beschaeftigte die SNCF zum 31. Dezember 2025?

**Erwartet:** (keine Antwort erwartet)  
**Erwartete Belegstelle:** —

**Antwort:** Das geht aus den Textstellen nicht hervor. [1] [3] [4] [5] [6]

**Belege:** [1] db-integrierter-bericht-2024.pdf S.119; [3] db-integrierter-bericht-2023.pdf S.105; [4] db-integrierter-bericht-2023.pdf S.98; [5] db-geschaeftsbericht-2025.pdf S.217; [6] db-geschaeftsbericht-2025.pdf S.216

**Kontext:** 8 Stellen — integrierter-bericht-2024 S.119 (Ähnlichkeit 0.5822); integrierter-bericht-2024 S.59 (Ähnlichkeit 0.5749); integrierter-bericht-2023 S.105 (Ähnlichkeit 0.5719); integrierter-bericht-2023 S.98 (Ähnlichkeit 0.5667); geschaeftsbericht-2025 S.217 (Ähnlichkeit 0.566); geschaeftsbericht-2025 S.216 (Ähnlichkeit 0.5499); integrierter-bericht-2023 S.92 (Ähnlichkeit 0.5461); integrierter-bericht-2024 S.227 (Ähnlichkeit 0.5448)

**Chunk-IDs des Kontexts:** `390f32e9-5ed3-49e3-bf70-46159d304e21`, `b4125c76-420b-469b-8c14-51298e8d0781`, `3c3738aa-c566-4a6b-b703-15dfd2ed913f`, `a4d8f25b-7e8d-493d-8cdc-be918cc8dd46`, `077ea1d5-a2f4-4bdc-8c1c-a7dd2a84574d`, `05e23b37-e08b-421b-8f6d-2b59beb4ebe6`, `8297e401-440b-4835-a59f-30238886c730`, `071780c0-3efd-45ac-a630-7eb4c419363d`

**Dem Modell nicht vorgelegt:** —  
**In keinem gespeicherten Chunk:** —

## Folgefragen (zusammenhängende Sequenzen)

### S-01

**1. Wie hoch war der Umsatz des DB-Konzerns im Geschaeftsjahr 2025?**  
Erwartet: 26985 — getroffen  
Antwort: Der Umsatz des DB-Konzerns betrug 2025 26.985 Mio. € [1].  
Belege: db-geschaeftsbericht-2025.pdf S.291

**2. Und wie viel war es im Jahr davor?**  
Erwartet: 26203 — getroffen  
Antwort: Im Geschäftsjahr 2024 lag der Umsatz bei 26.203 Mio. € (2025 waren es 26.985 Mio. €, ein Anstieg um 782 Mio. €) [1].  
Belege: db-geschaeftsbericht-2025.pdf S.291

### S-02

**1. An wen wurde DB Schenker verkauft?**  
Erwartet: DSV — getroffen  
Antwort: DB Schenker wurde an die dänische Transport- und Logistikgruppe DSV verkauft. [3]  
Belege: db-geschaeftsbericht-2025.pdf S.58

**2. Wann wurde dieser Verkauf abgeschlossen?**  
Erwartet: 30. April 2025, 30.04.2025, April 2025 — getroffen  
Antwort: Der Verkauf wurde am 30. April 2025 abgeschlossen. [2][4]  
Belege: db-geschaeftsbericht-2025.pdf S.288, db-geschaeftsbericht-2025.pdf S.58

## Wie die Erwartungswerte entstanden sind

Unabhängig von der gemessenen Pipeline: mit reinem `pdfplumber` aus dem
Rohtext, bei Tabellenwerten zusätzlich an der gerenderten Originalseite
nachgesehen. Letzteres war nicht überflüssig — auf Seite 30 und Seite 48
des GB2025 stehen dieselben Pünktlichkeitswerte in umgekehrter
Spaltenreihenfolge.

## Bekannte Eigenheit der Extraktion

Die Berichte sind zweispaltig gesetzt. Extraktion liest zeilenweise über
die volle Seitenbreite und schiebt dabei beide Spalten ineinander; ein
Chunk enthält dann abwechselnd Satzteile aus zwei verschiedenen Spalten.
Das ist der Zustand, den diese Baseline misst — **nicht behoben**, weil
vor der Baseline nichts optimiert wird.

