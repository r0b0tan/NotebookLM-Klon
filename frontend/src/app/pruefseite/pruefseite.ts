import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';

import type { Citation } from '../pdf/citation';
import { PdfViewer } from '../pdf/pdf-viewer';

/** Fundstelle der Pruefseite: wie im Produktivmodell, plus ein Anzeigename. */
interface SpikeCitation extends Citation {
  readonly label: string;
}

interface SpikeDocument {
  readonly id: string;
  readonly label: string;
  readonly file: string;
  readonly pageCount: number;
  readonly rotation: number;
  readonly citations: readonly SpikeCitation[];
}

const ZOOM_LEVELS = [1, 1.75] as const;

/** Pruefseite fuer die Zitat-Navigation.
 *
 * Nicht Teil der Anwendung, sondern die manuelle Gegenprobe zu den
 * Backend-Tests: ob die Markierung im Browser tatsaechlich an der richtigen
 * Stelle sitzt, laesst sich nur hier sehen.
 *
 * Erreichbar unter /pruefseite. Die Daten erzeugen:
 *   ./.venv/bin/python backend/scripts/export_spike_data.py
 *   ./.venv/bin/python backend/scripts/export_pipeline_citation.py
 */
@Component({
  selector: 'app-pruefseite',
  imports: [PdfViewer],
  templateUrl: './pruefseite.html',
  styleUrl: './pruefseite.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Pruefseite {
  protected readonly zoomLevels = ZOOM_LEVELS;
  protected readonly documents = signal<readonly SpikeDocument[]>([]);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly citationId = signal<string | null>(null);
  protected readonly zoom = signal<number>(ZOOM_LEVELS[0]);
  protected readonly loadError = signal<string | null>(null);
  /** Seite und Seitenzahl kommen seit Paket 2 vom Betrachter nach aussen. */
  protected readonly seite = signal(1);
  protected readonly seitenzahl = signal(0);

  protected readonly selected = computed(
    () => this.documents().find((doc) => doc.id === this.selectedId()) ?? null,
  );

  protected readonly citation = computed(
    () => this.selected()?.citations.find((c) => c.id === this.citationId()) ?? null,
  );

  protected readonly source = computed(() => {
    const doc = this.selected();
    return doc ? `spike/${doc.file}` : null;
  });

  constructor() {
    void this.load();
  }

  protected selectDocument(id: string): void {
    this.selectedId.set(id);
    this.citationId.set(null);
  }

  protected selectCitation(id: string): void {
    this.citationId.set(id);
  }

  protected setZoom(level: number): void {
    this.zoom.set(level);
  }

  private async load(): Promise<void> {
    try {
      // Cache-Buster: waehrend der Entwicklung aendern sich die Pruefdaten
      // haeufig, und eine zwischengespeicherte Antwort fuehrt zu Messungen an
      // Daten, die so gar nicht mehr auf der Platte stehen.
      const response = await fetch(`spike/spike-data.json?v=${Date.now()}`);
      if (!response.ok) {
        throw new Error(String(response.status));
      }
      const data = (await response.json()) as { documents: SpikeDocument[] };
      this.documents.set(data.documents);
      this.selectedId.set(data.documents[0]?.id ?? null);
    } catch {
      this.loadError.set(
        'Spike-Daten nicht gefunden. Erzeugen mit: ./.venv/bin/python backend/scripts/export_spike_data.py',
      );
    }
  }

  protected blaettern(schritt: number): void {
    const ziel = this.seite() + schritt;
    if (ziel >= 1 && ziel <= this.seitenzahl()) {
      this.seite.set(ziel);
    }
  }
}
