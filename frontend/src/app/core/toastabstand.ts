import { Directive, ElementRef, Injectable, computed, inject, input, signal } from '@angular/core';
import type { OnDestroy, OnInit } from '@angular/core';

/**
 * Wie hoch das ist, was auf schmalen Geraeten unten liegt.
 *
 * Die Toasts sitzen darueber. Was dort liegt, wechselt: das Eingabefeld des
 * Chats, der Fuss der Fundstellen-Blase, „Zurueck zur Antwort" im Vollbild --
 * oder nichts, wenn die Quellen-Ansicht offen ist. Die Referenz nennt
 * Beispielwerte (65 px, 72 px); gemessen wird trotzdem, weil die Hoehen sich
 * aendern, sobald eine Tastatur aufgeht oder ein Text umbricht.
 *
 * **Warum ein Rang und nicht einfach die groesste Hoehe:** Bei offener Blase
 * sind Eingabefeld *und* Blasenfuss sichtbar. Unten liegt der Fuss, auch wenn
 * er der niedrigere von beiden ist -- er deckt das Eingabefeld ab. Der Rang
 * bildet diese Stapelung ab, eine Hoehe koennte das nicht.
 */
export const UNTERKANTE_RANG = {
  /** Das Eingabefeld des Chats. */
  eingabe: 0,
  /** Der Fuss der Fundstellen-Blase, liegt ueber dem Eingabefeld. */
  blasenfuss: 1,
  /** „Zurueck zur Antwort" im Vollbild, liegt ueber allem. */
  zurueck: 2,
} as const;

interface Stelle {
  readonly id: number;
  readonly rang: number;
  readonly hoehe: number;
}

@Injectable({ providedIn: 'root' })
export class Toastabstand {
  private readonly stellen = signal<readonly Stelle[]>([]);
  private naechsteId = 1;

  /**
   * Die Hoehe der obersten sichtbaren Stelle, sonst 0.
   *
   * Eine Stelle mit Hoehe 0 zaehlt nicht mit. Das erledigt die Quellen-
   * Ansicht von selbst: Dort steht `display: none` am Chat, und ein
   * ausgeblendetes Element misst sich als 0 -- es braucht keine zweite
   * Bedingung, die dasselbe noch einmal entscheidet.
   */
  readonly hoehe = computed(() => {
    const sichtbar = this.stellen().filter((s) => s.hoehe > 0);
    if (sichtbar.length === 0) {
      return 0;
    }
    return sichtbar.reduce((a, b) => (b.rang >= a.rang ? b : a)).hoehe;
  });

  anmelden(rang: number): number {
    const id = this.naechsteId++;
    this.stellen.set([...this.stellen(), { id, rang, hoehe: 0 }]);
    return id;
  }

  messen(id: number, hoehe: number): void {
    this.stellen.set(this.stellen().map((s) => (s.id === id ? { ...s, hoehe } : s)));
  }

  abmelden(id: number): void {
    this.stellen.set(this.stellen().filter((s) => s.id !== id));
  }
}

/**
 * Meldet die Hoehe des Elements, an dem sie steht, an `Toastabstand`.
 *
 * Als Direktive und nicht als Messung in der Seite: Die drei Elemente
 * gehoeren drei verschiedenen Komponenten, und keine von ihnen weiss von den
 * anderen. Die Direktive haengt an dem Element, um das es geht, und meldet
 * sich beim Zerstoeren selbst wieder ab.
 *
 * Ohne `ResizeObserver` -- etwa im Unit-Lauf -- wird einmal beim Aufbau
 * gemessen. Das ist kein Notbehelf fuer die Tests allein: Auch im Browser
 * ist der erste Wert der, der zaehlt, solange sich nichts bewegt.
 */
@Directive({ selector: '[appUnterkante]' })
export class Unterkante implements OnInit, OnDestroy {
  readonly rang = input.required<number>({ alias: 'appUnterkante' });

  private readonly abstand = inject(Toastabstand);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private id: number | null = null;
  private beobachter: ResizeObserver | null = null;

  /** Angemeldet wird in `ngOnInit`, nicht im Konstruktor: Vorher steht der
   *  Rang nicht fest, weil er als Eingabe kommt. */
  ngOnInit(): void {
    this.id = this.abstand.anmelden(this.rang());
    this.melden();

    // Ohne ResizeObserver bleibt es bei der einen Messung von eben. Dieselbe
    // Vorsicht wie bei `matchMedia` in `Fenster` -- im Unit-Lauf gibt es ihn
    // nicht, und ein Zugriff waere ein harter Fehler statt eines fehlenden
    // Feinschliffs.
    if (typeof ResizeObserver !== 'function') {
      return;
    }
    this.beobachter = new ResizeObserver(() => this.melden());
    this.beobachter.observe(this.element.nativeElement);
  }

  ngOnDestroy(): void {
    this.beobachter?.disconnect();
    if (this.id !== null) {
      this.abstand.abmelden(this.id);
    }
  }

  /** `offsetHeight` und nicht die Rechteckhoehe des Beobachters: Ein
   *  ausgeblendetes Element misst sich damit als 0, und genau daran erkennt
   *  der Dienst, dass diese Stelle gerade nicht zaehlt. */
  private melden(): void {
    if (this.id !== null) {
      this.abstand.messen(this.id, this.element.nativeElement.offsetHeight);
    }
  }
}
