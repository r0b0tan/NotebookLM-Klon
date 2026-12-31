import { Injectable, computed, signal } from '@angular/core';

/** Woran die Verbindung gerade scheitert - oder `null`, wenn sie steht. */
export type Verbindungslage = 'offline' | 'server';

/** Die Texte der Referenz, woertlich.
 *
 * Zwei Lagen, zwei Saetze. Das ist keine Feinheit: „Keine Internetverbindung"
 * schickt den Nutzer zu seinem WLAN, „Verbindung zum Server nicht moeglich"
 * sagt ihm, dass es nicht an ihm liegt. Ein gemeinsamer Text fuer beides
 * waere in einem der beiden Faelle eine Falschaussage.
 */
const TEXTE: Record<Verbindungslage, { titel: string; text: string }> = {
  offline: {
    titel: 'Keine Internetverbindung.',
    text: 'Fragen und Uploads sind gerade nicht möglich.',
  },
  server: {
    titel: 'Verbindung zum Server nicht möglich.',
    text: 'Fragen und Uploads sind gerade nicht möglich.',
  },
};

/** Haelt fest, ob die Anwendung den Server erreicht.
 *
 * **Kein Health-Endpunkt, kein Polling.** Die Lage wird nicht erfragt, sondern
 * an den Aufrufen abgelesen, die ohnehin stattfinden: Kommt eine Antwort an --
 * auch eine mit 404 oder 500 --, dann steht die Verbindung, denn der Server hat
 * geantwortet. Scheitert `fetch` dagegen, bevor es eine Antwort gibt, ist die
 * Strecke unterbrochen.
 *
 * Diese Unterscheidung ist der ganze Punkt: Ein HTTP-Fehler ist eine Aussage
 * des Servers und gehoert dorthin, wo sie entsteht. Wer ihn hier als Ausfall
 * meldet, verdeckt die eigentliche Ursache mit einem Banner, das zum Warten
 * auffordert, obwohl Warten nicht hilft.
 *
 * Eine Antwort zaehlt aber nur, wenn sie vom Backend kommt. Ist es weg,
 * antwortet der Proxy davor; `istBackendWeg` in `fehler.ts` haelt beides
 * auseinander.
 */
@Injectable({ providedIn: 'root' })
export class Verbindung {
  private readonly lage = signal<Verbindungslage | null>(null);

  /** `null`, solange die Verbindung steht. */
  readonly zustand = computed(() => this.lage());
  readonly meldung = computed(() => {
    const lage = this.lage();
    return lage === null ? null : TEXTE[lage];
  });

  private readonly _rueckkehr = signal(0);

  /** Zaehlt, wie oft die Verbindung nach einem Ausfall zurueckgekommen ist.
   *
   * Fuer Seiten, die waehrend des Ausfalls etwas aufgegeben haben. Ein Zaehler
   * und nicht `zustand`: Eine Seite, die erst danach entsteht, soll nichts
   * nachholen, und ein kurzer Ausfall zwischen zwei Zeichenschritten darf
   * nicht unbemerkt bleiben.
   */
  readonly rueckkehr = this._rueckkehr.asReadonly();

  constructor() {
    // Das Betriebssystem weiss frueher als jeder Aufruf, dass das Geraet
    // offline ist. `offline` meldet sofort; `online` raeumt das Banner aber
    // *nicht* weg -- dass eine Netzwerkkarte wieder da ist, heisst noch nicht,
    // dass der Server antwortet. Weggeraeumt wird erst nach einem geglueckten
    // Aufruf, siehe `erfolg`.
    if (typeof window !== 'undefined') {
      window.addEventListener('offline', () => this.lage.set('offline'));
    }
  }

  /** Eine Antwort ist angekommen - gleich welchen Status sie traegt. */
  erfolg(): void {
    if (this.lage() !== null) {
      this.lage.set(null);
      this._rueckkehr.update((n) => n + 1);
    }
  }

  /** Vom Backend kam keine Antwort: `fetch` ist gescheitert oder nur der Proxy
   * hat sich gemeldet.
   *
   * `navigator.onLine` entscheidet, welcher der beiden Saetze stimmt. Der Wert
   * ist nur in einer Richtung verlaesslich: `false` heisst sicher offline,
   * `true` heisst lediglich „eine Schnittstelle ist oben". Genau so wird er
   * hier benutzt -- als Beleg fuer offline, nicht als Beleg fuer online.
   */
  netzwerkfehler(): void {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    this.lage.set(offline ? 'offline' : 'server');
  }
}
