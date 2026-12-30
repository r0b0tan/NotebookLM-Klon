import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import { Banner } from '../core/banner';
import type { Source } from '../core/api-model';
import { Leer } from '../core/leer';
import { quellenfarbe } from '../core/quellenfarbe';
import type { Citation } from '../pdf/citation';
import { PdfViewer } from '../pdf/pdf-viewer';
import {
  ausweg,
  fortschritt,
  phaseText,
  statusText,
  wiederholbar,
  zeilenangabe,
} from './quellenstatus';

/** Die Quellenkarte: Reiter, Seitenwechsler und Betrachter.
 *
 * Der Seitenwechsler steht hier und nicht mehr im Betrachter. So will es die
 * Referenz -- eine eigene Leiste zwischen Kartenkopf und Dokument -- und so
 * ergibt es auch Sinn: Die Leiste gehoert zur Karte, nicht zum Dokument. Der
 * Betrachter meldet seine Seitenzahl nach aussen und nimmt die gewuenschte
 * Seite entgegen.
 */
@Component({
  selector: 'app-quellen-karte',
  imports: [Banner, Leer, PdfViewer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quellen-karte.html',
  styleUrl: './quellen-karte.css',
})
export class QuellenKarte {
  readonly quellen = input.required<readonly Source[]>();
  readonly aktiveQuelle = input<string | null>(null);
  readonly pdfUrl = input<string | null>(null);
  readonly citation = input<Citation | null>(null);
  readonly spektrum = input.required<string>();
  readonly eingeklappt = input(false);
  readonly vollbild = input(false);

  readonly quelleGewaehlt = output<string>();
  /** Dateien, die auf die Karte gezogen wurden. */
  readonly dateien = output<File[]>();
  /** „+ PDF“ und „PDFs auswählen“: beide öffnen den Upload-Dialog. */
  readonly hinzufuegen = output<void>();
  readonly verwalten = output<void>();
  readonly erneut = output<string>();
  readonly einklappen = output<void>();
  readonly vollbildUmschalten = output<void>();

  /** Hängt gerade eine Datei über der Karte? */
  protected readonly ueber = signal(false);

  /** Die angezeigte Seite. Der Betrachter schreibt hier ebenfalls hinein. */
  protected readonly seite = signal(1);
  protected readonly seitenzahl = signal(0);

  protected readonly statusText = statusText;
  protected readonly wiederholbar = wiederholbar;
  protected readonly ausweg = ausweg;
  protected readonly angabe = zeilenangabe;
  protected readonly phaseText = phaseText;
  protected readonly fortschritt = fortschritt;

  protected readonly bereite = computed(
    () => this.quellen().filter((q) => q.status === 'ready').length,
  );

  protected readonly gescheitert = computed(() =>
    this.quellen().filter((q) => q.status === 'failed'),
  );

  protected farbe(index: number, quelle: Source): string {
    return quelle.status === 'ready' ? quellenfarbe(index) : 'var(--border)';
  }

  /** Die Farbe der Quelle, die gerade im Betrachter steht.
   *
   * Sie faerbt die Markierung. Steht keine Quelle fest, bleibt es bei der
   * ersten Farbe -- dann gibt es auch keine Markierung zu faerben.
   */
  protected readonly aktiveFarbe = computed(() => {
    const index = this.quellen().findIndex((q) => q.id === this.aktiveQuelle());
    return quellenfarbe(index < 0 ? 0 : index);
  });

  protected readonly warnungTitel = computed(() => {
    const anzahl = this.gescheitert().length;
    return anzahl === 1
      ? '1 Quelle konnte nicht verarbeitet werden.'
      : `${anzahl} Quellen konnten nicht verarbeitet werden.`;
  });

  protected readonly warnungText = computed(() => {
    const namen = this.gescheitert().map((q) => q.filename);
    return namen.length === 1
      ? `Antworten berücksichtigen ${namen[0]} nicht.`
      : `Antworten berücksichtigen diese Dateien nicht: ${namen.join(', ')}.`;
  });

  protected readonly leerTitel = computed(() =>
    this.bereite() > 0 ? 'Quelle auswählen' : 'Noch nichts zu lesen',
  );

  protected readonly leerText = computed(() =>
    this.bereite() > 0
      ? 'Wähle oben eine Quelle aus oder klicke in einer Antwort auf eine Belegziffer.'
      : 'Sobald ein PDF eingelesen ist, steht es hier zum Lesen bereit.',
  );

  /**
   * Die Quelle, über die der Betrachter gerade etwas zu sagen hat.
   *
   * Die gewählte, wenn sie noch nicht lesbar ist -- sonst die erste, die noch
   * arbeitet oder gescheitert ist. Ohne diesen Rückfall bliebe die Fläche beim
   * ersten Upload leer: Gewählt ist dann nichts, weil es nichts Bereites zu
   * wählen gibt, und gerade dann will man sehen, dass etwas läuft.
   */
  protected readonly imBlick = computed(() => {
    const gewaehlt = this.quellen().find((q) => q.id === this.aktiveQuelle());
    if (gewaehlt && gewaehlt.status !== 'ready') {
      return gewaehlt;
    }
    return this.quellen().find((q) => q.status !== 'ready') ?? null;
  });

  protected ziehen(ereignis: DragEvent): void {
    // Ohne `preventDefault` öffnet der Browser die Datei im Tab, sobald sie
    // losgelassen wird -- und die Anwendung ist weg.
    ereignis.preventDefault();
    this.ueber.set(true);
  }

  protected fallengelassen(ereignis: DragEvent): void {
    ereignis.preventDefault();
    this.ueber.set(false);
    const dateien = Array.from(ereignis.dataTransfer?.files ?? []);
    if (dateien.length) {
      this.dateien.emit(dateien);
    }
  }

  protected blaettern(schritt: number): void {
    const ziel = this.seite() + schritt;
    if (ziel >= 1 && ziel <= this.seitenzahl()) {
      this.seite.set(ziel);
    }
  }
}
