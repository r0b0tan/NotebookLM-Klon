import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Die drei Ebenen aus der Referenz.
 *
 * `seite` ist keine eigene Art, sondern eine Lage: dasselbe Banner, nur unter
 * der Kopfleiste und ueber die volle Breite. Deshalb eine eigene Eingabe und
 * keine vierte Art.
 */
export type Bannerart = 'error' | 'warning' | 'info';

/** Banner fuer Fehler, Warnungen und Hinweise.
 *
 * Drei Ebenen, wie die Referenz sie beschreibt: Seitenbanner unter der
 * Kopfleiste fuer Probleme, die alles betreffen; Banner in der Karte fuer ein
 * Problem im Bereich; und die gescheiterte Antwort, die an Ort und Stelle in
 * der Unterhaltung steht -- Letztere ist kein Banner, sondern eine
 * Wortmeldung, und steht deshalb nicht hier.
 *
 * **Warum die Rolle von der Art abhaengt:** Ein Fehler ist `alert` und
 * unterbricht die Vorlesehilfe, eine Warnung ist `status` und wartet, bis der
 * Nutzer ohnehin zuhoert. Beides aus der Referenz uebernommen. Ein `alert` fuer
 * jede Warnung waere laut und am Ende wirkungslos.
 */
@Component({
  selector: 'app-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './banner.css',
  template: `
    <div
      class="banner"
      [class.banner--error]="art() === 'error'"
      [class.banner--warning]="art() === 'warning'"
      [class.banner--info]="art() === 'info'"
      [class.banner--page]="seite()"
      [class.banner--schmal]="schmal()"
      [attr.role]="art() === 'error' ? 'alert' : 'status'"
      [attr.data-testid]="pruefname()"
    >
      @if (art() === 'warning') {
        <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M8 2 1.5 13.5h13L8 2Z" />
          <path d="M8 6.5v3M8 11.5v.5" />
        </svg>
      } @else {
        <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="8" cy="8" r="6.5" />
          <path d="M8 4.5v4M8 11v.5" />
        </svg>
      }

      <div class="banner__text">
        <strong>{{ titel() }}</strong>
        @if (text()) {
          {{ text() }}
        }
      </div>

      <div class="banner__actions"><ng-content /></div>
    </div>
  `,
})
export class Banner {
  /** Fette erste Zeile. */
  readonly titel = input.required<string>();
  /** Zweite Zeile; leer laesst sie weg. */
  readonly text = input('');
  readonly art = input<Bannerart>('error');
  /** Unter der Kopfleiste statt in einer Karte. */
  readonly seite = input(false);
  /**
   * Nur so breit wie der Inhalt, statt ueber die ganze Spalte.
   *
   * Abweichung von der Referenz, von Christoph so entschieden: Ein Banner
   * ueber die volle Breite sieht bei kurzem Text nach mehr Schaden aus, als
   * entstanden ist. Nicht mit `seite` zusammen -- das Seitenbanner lebt
   * gerade von seiner vollen Breite.
   */
  readonly schmal = input(false);
  readonly pruefname = input<string | null>(null);

  /** Nur belegt, wenn der Aufrufer ein Schliessen anbietet. */
  readonly schliessen = output<void>();
}
