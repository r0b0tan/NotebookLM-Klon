/** Rechteck einer Fundstelle, normalisiert auf 0..1 relativ zur CropBox.
 *
 * Ursprung oben links, Rotation bereits eingerechnet. Das Frontend
 * multipliziert nur noch mit der gerenderten Seitengroesse - es gibt hier
 * bewusst keine Umrechnung von PDF-Koordinatensystemen.
 */
export interface CitationRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Eine Fundstelle, wie sie aus der Datenbank kommt.
 *
 * Seite und Rechtecke stammen immer aus der Datenbank, nie aus der Ausgabe des
 * Sprachmodells. Das Modell kann nur auf eine Chunk-ID verweisen.
 */
export interface Citation {
  readonly id: string;
  readonly page: number;
  readonly quote: string;
  readonly rects: readonly CitationRect[];
}
