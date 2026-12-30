# ADR 0001 — pdfplumber statt PyMuPDF fuer die Textextraktion

**Status:** angenommen · **Datum:** 2026-12-22

## Kontext

Die Zitat-Navigation braucht Wortkoordinaten aus dem PDF. Kandidaten waren
PyMuPDF (in der Discovery urspruenglich vorgeschlagen) und pdfplumber.

## Entscheidung

pdfplumber (MIT, auf pdfminer.six, ebenfalls MIT).

## Begruendung

**Lizenz — ausschlaggebend.** PyMuPDF steht unter AGPL-3.0 oder einer
kommerziellen Lizenz. Der AGPL-Paragraph zu Netzwerkdiensten greift genau bei
einer gehosteten Anwendung: die gesamte Anwendung muesste dann unter AGPL
stehen. Das ist eine Bindung, die dieses Projekt nicht braucht. pdfplumber und
pdfminer.six sind MIT-lizenziert und ohne Auflagen verwendbar.

**Funktional ausreichend.** `extract_words()` liefert pro Wort Text und
Bounding Box (`x0`, `top`, `x1`, `bottom`) in Punkt-Koordinaten mit Ursprung
oben links — genau das, was fuer das Offset-zu-Rechteck-Mapping gebraucht wird.

**Bekannte Nachteile, bewusst in Kauf genommen:**

- Langsamer als PyMuPDF. Irrelevant, da die Ingestion ohnehin asynchron
  im Hintergrund laeuft.
- Kein natives Multithreading. Fuer MVP-Dokumentgroessen ohne Belang.

## Gemessene Eigenheiten

Im Spike empirisch festgestellt und durch Tests abgesichert:

1. **Die CropBox wird ignoriert.** `page.bbox` und `page.width/height` beziehen
   sich auf die MediaBox, Wortkoordinaten ebenfalls. PDF-Betrachter rendern aber
   die CropBox. Ohne Korrektur sitzt jedes Highlight auf einem beschnittenen PDF
   versetzt. Die Normalisierung erfolgt deshalb gegen `page.cropbox`.

2. **Bei /Rotate 180 und 270 sind die Zeichen innerhalb der Woerter
   umgekehrt** ("vorkommen." wird zu ".nemmokrov"). Das ist kein Sortierproblem,
   sondern falscher Text — und wuerde den Suchindex eines solchen Dokuments
   lautlos unbrauchbar machen. Gegenmassnahme: Die Rotation wird vor der
   Extraktion mit pypdf auf 0 gesetzt; die Rechtecke werden anschliessend
   explizit in den Anzeigeraum zurueckgedreht (`rotate_rect`).

3. `extract_words(use_text_flow=True)` zerlegt bei gedrehten Seiten die Woerter
   in Einzelzeichen und ist daher unbrauchbar.

4. **`extract_words()` kennt keine Spalten.** Was auf einer Hoehe steht, gilt als
   eine Zeile, auch ueber den Spaltenabstand hinweg. Gegenmassnahme:
   `app/pdf/spalten.py` ordnet die Zeilen, bevor daraus der Seitentext entsteht
   (F-52).

## Konsequenzen

- Jedes PDF durchlaeuft einen pypdf-Round-Trip zur Rotationsneutralisierung.
  Ein Codepfad statt einer Fallunterscheidung — bewusst gewaehlt, weil die
  Alternative zwei zu testende Pfade waeren.
- pypdf wird dadurch zur festen Abhaengigkeit (BSD-3-Clause, unproblematisch).
