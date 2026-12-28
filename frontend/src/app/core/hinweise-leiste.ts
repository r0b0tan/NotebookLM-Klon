import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { Hinweise } from './hinweise';

/**
 * Zeigt die Hinweisstreifen unten mittig, der neueste zuunterst.
 *
 * `role="alert"` je Streifen, damit eine Sprachausgabe ihn vorliest, sobald
 * er erscheint. Der Rahmen selbst ist `aria-live="polite"` und leer, solange
 * nichts ansteht.
 *
 * Das Einschweben ist eine reine Verzierung und wird bei
 * `prefers-reduced-motion` weggelassen -- siehe hinweise-leiste.css.
 */
@Component({
  selector: 'app-hinweise',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './hinweise-leiste.css',
  template: `
    @if (hinweise.anzahl() > 0) {
      <div class="leiste" data-testid="hinweise">
        @for (h of hinweise.alle(); track h.id) {
          <div class="streifen" role="alert" [attr.data-testid]="'hinweis-' + h.id">
            <span class="text">{{ h.text }}</span>
            <button
              type="button"
              class="zu"
              [attr.aria-label]="'Hinweis schließen: ' + h.text"
              [attr.data-testid]="'hinweis-schliessen-' + h.id"
              (click)="hinweise.schliessen(h.id)"
            >
              ×
            </button>
          </div>
        }
      </div>
    }
  `,
})
export class HinweiseLeiste {
  protected readonly hinweise = inject(Hinweise);
}
