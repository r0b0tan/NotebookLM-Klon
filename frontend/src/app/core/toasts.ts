import { ChangeDetectionStrategy, Component, Injectable, inject, signal } from '@angular/core';

/** Wie lange eine Bestaetigung steht. Die Referenz nennt vier Sekunden. */
export const TOAST_MS = 4000;

export interface Toast {
  readonly id: number;
  readonly text: string;
}

/**
 * Kurze Bestaetigungen eigener Handlungen -- "Notizbuch geloescht".
 *
 * Bewusst **neben** `Hinweise` und nicht an dessen Stelle. Die beiden
 * unterscheiden sich nicht im Aussehen, sondern im Anlass:
 *
 * * Hier steht, was der Nutzer gerade selbst getan hat. Er weiss es bereits;
 *   die Meldung bestaetigt es nur. Sie darf verschwinden, denn wer sie
 *   verpasst, verpasst nichts.
 * * `Hinweise` meldet, was **von selbst** passiert ist -- eine Quelle ist
 *   gescheitert, eine Verarbeitung wurde abgebrochen. Davon weiss der Nutzer
 *   nichts, und eine Meldung, die nach vier Sekunden weg ist, hat fuer
 *   jemanden, der gerade woanders hinsieht, nie stattgefunden. Deshalb
 *   bleiben die stehen, bis jemand sie wegklickt. Die Begruendung steht
 *   ausfuehrlich in `hinweise.ts` und bleibt gueltig.
 */
@Injectable({ providedIn: 'root' })
export class Toasts {
  private readonly offen = signal<readonly Toast[]>([]);
  private naechsteId = 1;

  readonly alle = this.offen.asReadonly();

  zeigen(text: string): void {
    const id = this.naechsteId++;
    this.offen.set([...this.offen(), { id, text }]);
    setTimeout(() => this.schliessen(id), TOAST_MS);
  }

  schliessen(id: number): void {
    this.offen.set(this.offen().filter((t) => t.id !== id));
  }
}

/**
 * Zeigt die Bestaetigungen unten mittig.
 *
 * `role="status"` je Meldung, wie in der Referenz: Eine Vorlesehilfe liest
 * sie, ohne die laufende Ausgabe zu unterbrechen. Das passt zum Anlass --
 * eine Bestaetigung ist nichts, wofuer jemand seine Arbeit unterbrechen
 * muesste.
 */
@Component({
  selector: 'app-toasts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './toasts.css',
  template: `
    @if (toasts.alle().length > 0) {
      <div class="toast-region" data-testid="toasts">
        @for (t of toasts.alle(); track t.id) {
          <div class="toast" role="status" [attr.data-testid]="'toast-' + t.id">{{ t.text }}</div>
        }
      </div>
    }
  `,
})
export class ToastRegion {
  protected readonly toasts = inject(Toasts);
}
