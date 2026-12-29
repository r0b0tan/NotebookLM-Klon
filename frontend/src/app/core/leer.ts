import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Eine leere Flaeche, die sagt, was hierher gehoert. Klassen aus
 * `design-reference`, Abschnitt 5.
 *
 * Die Balken sind bunt, wenn Quellen da sind oder gleich kommen, und grau
 * bei "nichts gefunden" und "noch nichts moeglich" -- so steht es in der
 * Referenz. `grau` ist deshalb ein eigener Eingang und nicht aus der Zahl
 * der Balken abgeleitet: Beides haengt nicht zusammen.
 */
@Component({
  selector: 'app-leer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './leer.css',
  template: `
    <div class="empty" [class.empty--page]="seite()" [attr.data-testid]="pruefname()">
      <div class="empty__art" [class.empty__art--mono]="grau()" aria-hidden="true">
        @for (i of balkenliste(); track i) {
          <i></i>
        }
      </div>
      <h4 class="empty__title">{{ titel() }}</h4>
      <p class="empty__text">{{ text() }}</p>
      <div class="empty__actions"><ng-content /></div>
    </div>
  `,
})
export class Leer {
  readonly titel = input.required<string>();
  readonly text = input.required<string>();
  /** Wie viele Balken. Die Referenz zeigt fuenf, drei und zwei. */
  readonly balken = input(5);
  readonly grau = input(false);
  /** `empty--page` der Referenz: die grosse Fassung mit Mindesthoehe. */
  readonly seite = input(false);
  readonly pruefname = input<string | null>(null);

  protected readonly balkenliste = computed(() =>
    Array.from({ length: this.balken() }, (_, i) => i),
  );
}
