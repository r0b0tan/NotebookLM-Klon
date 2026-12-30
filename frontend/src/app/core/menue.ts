import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';

/**
 * Das Auslappen-Menue. Markup und Klassen aus `design-reference`.
 *
 * Auslöser und Liste liegen zusammen in einer Komponente, weil nur so eine
 * Stelle weiss, wohin der Fokus nach dem Schliessen gehoert -- die Referenz
 * verlangt das ausdruecklich ("danach zurueck auf den Auslappen-Knopf").
 *
 * Die Eintraege kommen projiziert herein: Das Menue der Notizbuch-Karte und
 * das einer Quelle haben verschiedene Eintraege, aber dasselbe Verhalten.
 */
@Component({
  selector: 'app-menue',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './menue.css',
  host: {
    '(document:click)': 'ausserhalb($event)',
    '(document:keydown.escape)': 'schliessenUndZurueck()',
  },
  template: `
    <button
      #ausloeser
      class="icon-btn"
      type="button"
      [attr.aria-label]="beschriftung()"
      aria-haspopup="menu"
      [attr.aria-expanded]="offen()"
      [attr.data-testid]="pruefname()"
      (click)="umschalten($event)"
    >
      <svg viewBox="0 0 16 16" fill="currentColor">
        <circle cx="3" cy="8" r="1.5" />
        <circle cx="8" cy="8" r="1.5" />
        <circle cx="13" cy="8" r="1.5" />
      </svg>
    </button>
    @if (offen()) {
      <div
        class="menu"
        role="menu"
        (click)="nachKlickSchliessen($event)"
        (keydown)="tasten($event)"
      >
        <ng-content />
      </div>
    }
  `,
})
export class Menue {
  readonly beschriftung = input.required<string>();
  readonly pruefname = input<string | null>(null);

  protected readonly offen = signal(false);
  private readonly wirt = inject<ElementRef<HTMLElement>>(ElementRef);

  /**
   * Oeffnet oder schliesst.
   *
   * `preventDefault`, weil der Knopf in der Uebersicht in einem `<a>` liegt:
   * Ohne das wuerde der Klick auf das Menue zugleich das Notizbuch oeffnen.
   * `stopPropagation`, damit der Klick nicht sofort vom Horcher fuer
   * "ausserhalb geklickt" wieder zugemacht wird.
   */
  protected umschalten(ereignis: MouseEvent): void {
    ereignis.preventDefault();
    ereignis.stopPropagation();
    this.offen.set(!this.offen());
    if (this.offen()) {
      queueMicrotask(() => this.eintraege()[0]?.focus());
    }
  }

  protected ausserhalb(ereignis: MouseEvent): void {
    if (this.offen() && !this.wirt.nativeElement.contains(ereignis.target as Node)) {
      this.offen.set(false);
    }
  }

  protected schliessenUndZurueck(): void {
    if (!this.offen()) {
      return;
    }
    this.offen.set(false);
    this.ausloeserKnopf()?.focus();
  }

  /**
   * Ein gewaehlter Eintrag schliesst das Menue -- und gibt den Fokus zurueck.
   *
   * `stopPropagation` ist hier nicht Beiwerk, sondern notwendig: In der
   * Uebersicht liegt das Menue in einem `<a routerLink>`. Ein Klick auf
   * "Umbenennen" blubbert bis dorthin, und `RouterLink` sieht sich
   * `defaultPrevented` nicht an -- die Anwendung oeffnete dann den Dialog und
   * navigierte zugleich ins Notizbuch. Im Test zeigte sich das als
   * unbehandelte Ablehnung "NG04002: Cannot match any routes".
   */
  protected nachKlickSchliessen(ereignis: MouseEvent): void {
    ereignis.preventDefault();
    ereignis.stopPropagation();
    if ((ereignis.target as HTMLElement).closest('[role="menuitem"]')) {
      this.schliessenUndZurueck();
    }
  }

  /** Pfeiltasten wandern durch die Eintraege, wie es `role="menu"` verspricht. */
  protected tasten(ereignis: KeyboardEvent): void {
    const schritt = ereignis.key === 'ArrowDown' ? 1 : ereignis.key === 'ArrowUp' ? -1 : 0;
    if (schritt === 0) {
      return;
    }
    ereignis.preventDefault();
    const alle = this.eintraege();
    if (alle.length === 0) {
      return;
    }
    const jetzt = alle.indexOf(document.activeElement as HTMLElement);
    const ziel = (jetzt + schritt + alle.length) % alle.length;
    alle[ziel].focus();
  }

  private eintraege(): HTMLElement[] {
    return Array.from(this.wirt.nativeElement.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  }

  private ausloeserKnopf(): HTMLElement | null {
    return this.wirt.nativeElement.querySelector('button.icon-btn');
  }
}
