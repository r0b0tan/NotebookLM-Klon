import { ChangeDetectionStrategy, Component, Injectable, inject, signal } from '@angular/core';

import { Fenster } from './fenster';
import { Toastabstand } from './toastabstand';

/** Die vier Arten aus Abschnitt 7 der Referenz. `neutral` traegt keinen Modifier. */
export type Toastart = 'erfolg' | 'warnung' | 'fehler' | 'neutral';

/**
 * Wie lange ein Toast steht, je Art -- in Millisekunden, `null` heisst: gar
 * nicht von selbst.
 *
 * Die Zahlen stehen so in der Referenz. Dass ein Fehler keinen Timer hat, ist
 * kein Sonderfall, sondern der Punkt: Was von selbst passiert ist und noch
 * eine Entscheidung braucht, darf nicht verschwinden, waehrend jemand
 * woanders hinsieht.
 */
export const TOAST_DAUER: Readonly<Record<Toastart, number | null>> = {
  erfolg: 4000,
  neutral: 4000,
  warnung: 6000,
  fehler: null,
};

/** Hoechstens so viele liegen gleichzeitig uebereinander. */
export const TOAST_MAX = 3;

/**
 * Und so viele auf schmalen Geraeten.
 *
 * Nicht aus Platzgruenden allein: Drei Toasts ueber einem Telefonbildschirm
 * verdecken die Unterhaltung, um die es geht. Die Referenz nennt zwei.
 */
export const TOAST_MAX_SCHMAL = 2;

/** Ein Knopf im Toast. Hoechstens einer, so die Referenz. */
export interface Toastaktion {
  readonly text: string;
  readonly tun: () => void;
}

export interface Toast {
  readonly id: number;
  readonly art: Toastart;
  readonly titel: string;
  /** Zweite Zeile. Nur, wenn sie etwas hinzufuegt. */
  readonly text: string | null;
  readonly aktion: Toastaktion | null;
  /**
   * Woher er kam. Meldet dieselbe Herkunft erneut, wird der vorhandene Toast
   * ersetzt statt ein zweiter aufgetuermt -- sonst fuellt eine Abfrageschleife
   * die Obergrenze mit derselben Meldung.
   */
  readonly herkunft: string | null;
  /**
   * Laeuft gerade die Ausblendbewegung?
   *
   * Darstellungszustand im Dienst, und das ist Absicht: Das Entfernen
   * geschieht in zwei Schritten -- erst `.is-leaving`, dann nach dem
   * `animationend` raus aus dem DOM. Ohne diese Markierung muesste die
   * Komponente eine zweite Liste fuehren und beide in Deckung halten.
   */
  readonly verlaesst: boolean;
}

export interface Toastwunsch {
  readonly art?: Toastart;
  readonly text?: string | null;
  readonly aktion?: Toastaktion | null;
  readonly herkunft?: string | null;
}

/**
 * Kurze Rueckmeldungen, die unten einschweben.
 *
 * **Nachricht, nicht Zustand.** Ein Toast sagt, dass etwas passiert ist. Was
 * danach immer noch gilt -- eine Quelle fehlt in den Antworten, es gibt keine
 * Verbindung --, gehoert als Banner oder Quellenstatus dorthin, wo es gilt.
 * Die Referenz sagt es in einem Satz: „Dauerhafte Probleme gehoeren als
 * Banner bzw. Quellenstatus in die Karte; der Toast meldet nur, dass es
 * passiert ist."
 *
 * Dieser Dienst hat `Hinweise` abgeloest. Dessen Begruendung gilt weiter und
 * steckt jetzt in `TOAST_DAUER`: Ein Fehler bleibt stehen, eine Bestaetigung
 * darf gehen. Die Obergrenze und das Zusammenfassen nach Herkunft kommen
 * ebenfalls von dort.
 *
 * **Der Timer laeuft im CSS, nicht hier.** Die Restzeit-Leiste ist eine
 * Animation ueber `--toast-duration`; ihr `animationend` schliesst den Toast.
 * Dadurch pausiert das Ablaufen bei Hover und Fokus von selbst, ohne dass
 * jemand eine Uhr anhalten muesste. Der Preis: Ohne geladenes CSS bleiben
 * Toasts stehen. Das ist in Kauf genommen -- ohne CSS ist die Oberflaeche
 * ohnehin unbenutzbar.
 */
@Injectable({ providedIn: 'root' })
export class Toasts {
  private readonly fenster = inject(Fenster);
  private readonly offen = signal<readonly Toast[]>([]);
  private naechsteId = 1;

  /** Die Obergrenze haengt an der Fensterbreite, nicht an einer Konstante. */
  private grenze(): number {
    return this.fenster.schmal() ? TOAST_MAX_SCHMAL : TOAST_MAX;
  }

  /** Aeltester zuerst, neuester zuletzt -- so steht der neueste unten. */
  readonly alle = this.offen.asReadonly();

  zeigen(titel: string, wunsch: Toastwunsch = {}): number {
    const id = this.naechsteId++;
    const herkunft = wunsch.herkunft ?? null;
    const neu: Toast = {
      id,
      art: wunsch.art ?? 'neutral',
      titel,
      text: wunsch.text ?? null,
      aktion: wunsch.aktion ?? null,
      herkunft,
      verlaesst: false,
    };

    const ohneDublette =
      herkunft === null ? this.offen() : this.offen().filter((t) => t.herkunft !== herkunft);
    const zusammen = [...ohneDublette, neu];

    // Ueber der Grenze geht der **aelteste** -- nicht der neueste: Was zuletzt
    // passiert ist, ist das, was jemand gerade zu verstehen versucht.
    // Verdraengte gehen denselben Weg wie weggeklickte, damit sie nicht
    // mitten in der Bewegung verschwinden.
    const lebend = zusammen.filter((t) => !t.verlaesst);
    const zuviel = new Set(
      lebend.slice(0, Math.max(0, lebend.length - this.grenze())).map((t) => t.id),
    );
    this.offen.set(zusammen.map((t) => (zuviel.has(t.id) ? { ...t, verlaesst: true } : t)));
    return id;
  }

  /** Leitet das Ausblenden ein. Weg ist der Toast erst mit `entfernen`. */
  schliessen(id: number): void {
    this.offen.set(this.offen().map((t) => (t.id === id ? { ...t, verlaesst: true } : t)));
  }

  /**
   * Blendet alles aus, was aus dieser Herkunft kam.
   *
   * Fuer den gelungenen zweiten Versuch: Ein Fehler-Toast bleibt stehen, bis
   * jemand ihn wegklickt -- aber nicht, wenn dieselbe Handlung inzwischen
   * geklappt hat. Eine Fehlermeldung ueber etwas, das gerade funktioniert
   * hat, ist schlimmer als gar keine.
   */
  schliessenNach(herkunft: string): void {
    this.offen.set(
      this.offen().map((t) => (t.herkunft === herkunft ? { ...t, verlaesst: true } : t)),
    );
  }

  /** Nimmt den Toast aus dem DOM -- nach dem Ende der Ausblendbewegung. */
  entfernen(id: number): void {
    this.offen.set(this.offen().filter((t) => t.id !== id));
  }

  /** Raeumt alles weg, ohne Bewegung. */
  leeren(): void {
    this.offen.set([]);
  }
}

/**
 * Zeigt die Toasts unten, den neuesten zuunterst.
 *
 * Die Region bleibt dauerhaft im DOM und traegt `aria-live="polite"`. Haenge
 * man sie an ein `@if`, bekaeme eine Vorlesehilfe den ersten Toast nicht mit:
 * Eine Live-Region muss schon da sein, bevor sich ihr Inhalt aendert.
 *
 * Die Rolle sitzt am einzelnen Toast und richtet sich nach der Art --
 * `alert` beim Fehler, sonst `status`. Der Fokus wandert nicht hinein; die
 * Aktion ist per Tabulator erreichbar.
 */
@Component({
  selector: 'app-toasts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './toasts.css',
  template: `
    <div
      class="toast-region"
      aria-live="polite"
      data-testid="toasts"
      [style.--toast-offset.px]="abstand.hoehe()"
    >
      @for (t of toasts.alle(); track t.id) {
        <div
          class="toast"
          [class.toast--success]="t.art === 'erfolg'"
          [class.toast--warning]="t.art === 'warnung'"
          [class.toast--error]="t.art === 'fehler'"
          [class.is-entering]="!t.verlaesst && eingetreten() !== t.id"
          [class.is-leaving]="t.verlaesst"
          [style.--toast-duration.ms]="dauer(t)"
          [attr.role]="t.art === 'fehler' ? 'alert' : 'status'"
          [attr.data-art]="t.art"
          [class.is-dragging]="gezogen() === t.id"
          [class.is-settling]="gefedert() === t.id"
          [style.transform]="gezogen() === t.id || gefedert() === t.id ? versatz() : null"
          [attr.data-testid]="'toast-' + t.id"
          (animationend)="bewegungFertig($event, t)"
          (pointerdown)="zugBeginn($event, t)"
          (pointermove)="zugLaeuft($event, t)"
          (pointerup)="zugEnde($event, t)"
          (pointercancel)="zugEnde($event, t)"
        >
          <span class="toast__icon" aria-hidden="true">
            @switch (t.art) {
              @case ('erfolg') {
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.6"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="m3.5 8.5 3 3 6-6.5" />
                </svg>
              }
              @case ('warnung') {
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.6"
                  stroke-linecap="round"
                >
                  <path d="M8 3.5v5.5M8 12.5v.01" />
                </svg>
              }
              @case ('fehler') {
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.6"
                  stroke-linecap="round"
                >
                  <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />
                </svg>
              }
              @default {
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.6"
                  stroke-linecap="round"
                >
                  <path d="M8 7v5.5M8 3.5v.01" />
                </svg>
              }
            }
          </span>

          <div class="toast__body">
            <p class="toast__title">{{ t.titel }}</p>
            @if (t.text) {
              <p class="toast__text">{{ t.text }}</p>
            }
          </div>

          <div class="toast__actions">
            @if (t.aktion; as a) {
              <button
                class="toast__action"
                type="button"
                [attr.data-testid]="'toast-aktion-' + t.id"
                (click)="aktionNutzen(t)"
              >
                {{ a.text }}
              </button>
            }
            <button
              class="toast__close"
              type="button"
              aria-label="Schließen"
              [attr.data-testid]="'toast-schliessen-' + t.id"
              (click)="toasts.schliessen(t.id)"
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              >
                <path d="m4 4 8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>

          @if (dauer(t) !== null) {
            <div class="toast__timer" aria-hidden="true">
              <i (animationend)="abgelaufen($event, t)"></i>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class ToastRegion {
  protected readonly toasts = inject(Toasts);
  protected readonly abstand = inject(Toastabstand);
  private readonly fenster = inject(Fenster);

  /**
   * Der zuletzt fertig eingeschwebte Toast.
   *
   * `.is-entering` muss nach der Bewegung weg, sonst haelt die Animation mit
   * `both` den Endzustand fest und ein spaeteres Wischen oder Ausblenden
   * kaeme dagegen nicht an. Die Referenz macht es genauso.
   */
  protected readonly eingetreten = signal<number | null>(null);

  protected dauer(t: Toast): number | null {
    return TOAST_DAUER[t.art];
  }

  /** Die Restzeit ist abgelaufen -- der Toast geht. */
  protected abgelaufen(ereignis: Event, t: Toast): void {
    ereignis.stopPropagation();
    this.toasts.schliessen(t.id);
  }

  /**
   * Ende einer Bewegung am Toast selbst.
   *
   * Zwei Faelle, und sie sind auseinanderzuhalten: Das Ende des Einschwebens
   * nimmt nur die Klasse weg, das Ende des Ausblendens raeumt den Toast weg.
   * Ohne die Unterscheidung verschwaende der Toast schon nach dem Auftritt.
   */
  protected bewegungFertig(ereignis: Event, t: Toast): void {
    if (ereignis.target !== ereignis.currentTarget) {
      return;
    }
    if (t.verlaesst) {
      this.toasts.entfernen(t.id);
    } else {
      this.eingetreten.set(t.id);
    }
  }

  protected aktionNutzen(t: Toast): void {
    t.aktion?.tun();
    this.toasts.schliessen(t.id);
  }

  // ---------------------------------------------------------------- Wischen
  //
  // Nur auf schmalen Geraeten, und nur dort wirkt auch das CSS dafuer. Der
  // Schliessen-Knopf bleibt daneben stehen: Eine Geste ist kein Ersatz fuer
  // eine Schaltflaeche -- mit Tastatur oder Vorlesehilfe gibt es sie nicht.

  /** Ab hier nach unten gilt es als Wischen. Zahl aus der Referenz. */
  private static readonly RUNTER = 48;
  /** Ab hier zur Seite. Ebenfalls aus der Referenz. */
  private static readonly SEITE = 80;

  protected readonly gezogen = signal<number | null>(null);
  protected readonly gefedert = signal<number | null>(null);
  protected readonly versatz = signal<string | null>(null);
  private von: { x: number; y: number } | null = null;
  private weg = { x: 0, y: 0 };

  protected zugBeginn(ereignis: PointerEvent, t: Toast): void {
    // Auf einem Knopf faengt kein Zug an, sonst liesse sich weder schliessen
    // noch die Aktion nutzen.
    if (!this.fenster.schmal() || (ereignis.target as Element)?.closest('button')) {
      return;
    }
    this.von = { x: ereignis.clientX, y: ereignis.clientY };
    this.weg = { x: 0, y: 0 };
    this.gefedert.set(null);
    this.gezogen.set(t.id);
  }

  protected zugLaeuft(ereignis: PointerEvent, t: Toast): void {
    if (this.von === null || this.gezogen() !== t.id) {
      return;
    }
    this.weg = {
      x: ereignis.clientX - this.von.x,
      y: Math.max(0, ereignis.clientY - this.von.y),
    };
    const quer = Math.abs(this.weg.x) > this.weg.y;
    this.versatz.set(quer ? `translateX(${this.weg.x}px)` : `translateY(${this.weg.y}px)`);
  }

  protected zugEnde(ereignis: PointerEvent, t: Toast): void {
    if (this.von === null || this.gezogen() !== t.id) {
      return;
    }
    this.von = null;
    this.gezogen.set(null);
    const { x, y } = this.weg;

    if (y > ToastRegion.RUNTER && y >= Math.abs(x)) {
      this.toasts.schliessen(t.id);
      return;
    }
    if (Math.abs(x) > ToastRegion.SEITE) {
      this.toasts.schliessen(t.id);
      return;
    }
    // Zu kurz: Der Toast federt an seinen Platz zurueck und bleibt stehen.
    this.gefedert.set(t.id);
    this.versatz.set(null);
  }
}
