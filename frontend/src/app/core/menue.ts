import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';

/** Luft zwischen Ausloeser und Menue. */
const ABSTAND = 4;
/** So weit bleibt das Menue vom Fensterrand weg. */
const RAND = 8;

/**
 * Das Auslappen-Menue. Markup und Klassen aus `design-reference`.
 *
 * Auslöser und Liste liegen zusammen in einer Komponente, weil nur so eine
 * Stelle weiss, wohin der Fokus nach dem Schliessen gehoert -- die Referenz
 * verlangt das ausdruecklich ("danach zurueck auf den Auslappen-Knopf").
 *
 * Die Eintraege kommen projiziert herein: Das Menue der Notizbuch-Karte und
 * das einer Quelle haben verschiedene Eintraege, aber dasselbe Verhalten.
 *
 * Die Liste liegt als `popover` in der obersten Ebene des Browsers. Beide
 * Behaelter, in denen das Menue steht, `.card` und `.dialog`, schneiden mit
 * `overflow: hidden` ab, was ueber sie hinausragt -- auf einer flachen Karte
 * blieb von zwei Eintraegen ein halber (F-56). `position: fixed` allein haette
 * nicht genuegt: Die Karte bekommt unter dem Mauszeiger ein `transform` und
 * wird damit selbst zum Bezugsrahmen. `manual`, weil Esc und der Klick daneben
 * hier schon geregelt sind.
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
        #liste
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
  private readonly injektor = inject(Injector);
  private readonly liste = viewChild<ElementRef<HTMLElement>>('liste');

  constructor() {
    // In der obersten Ebene rollt die Liste nicht mehr mit ihrem Ausloeser mit.
    // `capture`, weil `scroll` nicht aufsteigt und auch innere Behaelter rollen.
    effect((beimAufraeumen) => {
      if (!this.offen()) {
        return;
      }
      const nachziehen = () => this.ausrichten();
      window.addEventListener('scroll', nachziehen, { capture: true, passive: true });
      window.addEventListener('resize', nachziehen);
      beimAufraeumen(() => {
        window.removeEventListener('scroll', nachziehen, { capture: true });
        window.removeEventListener('resize', nachziehen);
      });
    });
  }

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
      // Erst nach dem Rendern, vorher gibt es die Liste nicht. Ein
      // `queueMicrotask` lief im Browser davor und fand keinen Eintrag: Der
      // Fokus blieb auf dem Ausloeser, und Enter schloss das Menue wieder.
      afterNextRender(() => this.zeigen(), { injector: this.injektor });
    }
  }

  private zeigen(): void {
    const liste = this.liste()?.nativeElement;
    // Die Abfrage gilt jsdom: Es versteckt `[popover]`, kennt `showPopover` aber
    // nicht. Ein Ersatz fuer alte Browser ist sie nicht, dort fehlte das Menue
    // unter der Maus. Chrome kann es seit 114, Safari seit 17, Firefox seit 125.
    if (liste && 'showPopover' in liste) {
      liste.popover = 'manual';
      liste.showPopover();
    }
    this.ausrichten();
    this.eintraege()[0]?.focus({ preventScroll: true });
  }

  /** Rechtsbuendig unter den Ausloeser, oder darueber, wenn unten kein Platz ist. */
  private ausrichten(): void {
    const liste = this.liste()?.nativeElement;
    const anker = this.ausloeserKnopf()?.getBoundingClientRect();
    if (!liste || !anker) {
      return;
    }
    const darunter = anker.bottom + ABSTAND;
    const passt = darunter + liste.offsetHeight <= window.innerHeight - RAND;
    const oben = passt ? darunter : anker.top - ABSTAND - liste.offsetHeight;
    liste.style.top = `${Math.max(RAND, oben)}px`;
    liste.style.left = `${Math.max(RAND, anker.right - liste.offsetWidth)}px`;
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
