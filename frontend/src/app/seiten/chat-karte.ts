import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';

import type { ApiCitation, Source } from '../core/api-model';
import { Fenster } from '../core/fenster';
import { Leer } from '../core/leer';
import { quellenfarbe } from '../core/quellenfarbe';
import { UNTERKANTE_RANG, Unterkante } from '../core/toastabstand';
import type { Wortmeldung } from './wortmeldung';

/** Was der Nutzer angeklickt hat: der Beleg und die Wortmeldung, in der er stand. */
export interface Belegwahl {
  readonly beleg: ApiCitation;
  readonly wortmeldungId: string;
}

interface Hinweis {
  readonly text: string;
  readonly warnung: boolean;
  readonly pruefname: string;
}

/** Die Chatkarte: Verlauf, Statuszeile, Hinweis und Eingabe.
 *
 * Die Karte haelt keinen fachlichen Zustand. Was sie zeigt, kommt von aussen;
 * was der Nutzer tut, meldet sie nach aussen. Einzige Ausnahme ist der Text im
 * Eingabefeld -- der gehoert niemandem sonst und waere als Eingabe von oben nur
 * eine Leitung ohne Zweck.
 *
 * **Warum die Quellenfarbe hier gerechnet und nicht gespeichert wird:** Chip,
 * Fussnote und spaeter die Markierung im Dokument muessen dieselbe Farbe
 * tragen. Zwei gespeicherte Werte koennen auseinanderlaufen, eine Funktion
 * ueber derselben Eingabe nicht.
 */
@Component({
  selector: 'app-chat-karte',
  imports: [Leer, NgTemplateOutlet, Unterkante],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-karte.html',
  styleUrl: './chat-karte.css',
})
export class ChatKarte {
  protected readonly UNTERKANTE_RANG = UNTERKANTE_RANG;

  readonly verlauf = input.required<readonly Wortmeldung[]>();
  readonly quellen = input.required<readonly Source[]>();
  readonly fragt = input(false);
  readonly aktiverBeleg = input<string | null>(null);
  readonly eingeklappt = input(false);
  readonly vollbild = input(false);
  /** Der Streifen am oberen Rand der Karte.
   *
   * Nur dort. Der Balken neben einer Antwort (`.msg-ai__bar`) bleibt
   * einfarbig, so wie die Referenz ihn zeigt: Ihre Regel lautet zwar
   * `var(--spectrum, var(--src-1))`, aber `--spectrum` ist dort an keiner
   * Stelle gesetzt, also greift immer der Ersatzwert. Nachgemessen im
   * Abgleich -- mit gesetztem Wert stand dort ein Verlauf, in der Referenz
   * eine Farbe.
   */
  readonly spektrum = input.required<string>();

  readonly belegGewaehlt = output<Belegwahl>();
  readonly gefragt = output<string>();
  readonly einklappen = output<void>();
  readonly vollbildUmschalten = output<void>();

  /** Der Text im Eingabefeld - zweiwegig.
   *
   * Er gehoert der Karte, aber nicht allein: Scheitert das Fragen, setzt die
   * Seite ihn zurueck ins Feld. Eine Frage, die der Nutzer getippt hat, geht
   * nicht verloren, weil der Server gerade nicht mochte.
   */
  readonly frage = model('');

  private readonly verlaufsbereich = viewChild<ElementRef<HTMLElement>>('verlaufsbereich');
  private readonly eingabe = viewChild<ElementRef<HTMLInputElement>>('eingabe');
  private readonly fenster = inject(Fenster);
  private readonly injector = inject(Injector);

  /** Lief beim letzten Hinsehen eine Antwort? */
  private liefEben = false;

  constructor() {
    // Ist die Antwort da (oder gescheitert), geht der Cursor zurueck ins Feld.
    // Erst nach dem Zeichnen: Vorher ist das Feld noch gesperrt, und ein
    // gesperrtes Feld nimmt keinen Fokus an.
    effect(() => {
      const laeuft = this.fragt();
      if (this.liefEben && !laeuft) {
        afterNextRender(() => this.fokusZurueckgeben(), { injector: this.injector });
      }
      this.liefEben = laeuft;
    });

    // Neue Wortmeldungen ans untere Ende scrollen. Ohne das steht nach einer
    // langen Antwort der Anfang des Verlaufs im Bild und die Antwort darunter
    // ausserhalb - in einem Bereich mit eigener Hoehe faellt das sofort auf.
    effect(() => {
      this.verlauf();
      this.fragt();
      const bereich = this.verlaufsbereich()?.nativeElement;
      if (bereich) {
        queueMicrotask(() => bereich.scrollTo({ top: bereich.scrollHeight }));
      }
    });
  }

  /** Gibt dem Fragefeld den Fokus zurueck, den ihm die Sperre genommen hat.
   *
   * Nicht, wenn der Nutzer inzwischen woanders ist, etwa auf einer
   * Belegziffer. Und nicht auf schmalen Geraeten: Dort oeffnet ein Fokus die
   * Bildschirmtastatur, und die verdeckt die Antwort.
   */
  private fokusZurueckgeben(): void {
    const aktiv = document.activeElement;
    if (this.fenster.schmal() || (aktiv && aktiv !== document.body)) {
      return;
    }
    this.eingabe()?.nativeElement.focus({ preventScroll: true });
  }

  protected readonly bereite = computed(
    () => this.quellen().filter((q) => q.status === 'ready').length,
  );
  protected readonly kannFragen = computed(
    () => this.bereite() > 0 && !this.fragt() && this.frage().trim().length > 0,
  );

  /** Die Reihenfolge der Quellen vergibt die Farbe - einmal, fuer alles. */
  private readonly farbeJeQuelle = computed(
    () => new Map(this.quellen().map((q, i) => [q.id, quellenfarbe(i)])),
  );

  /** Grau, wenn es die Quelle nicht mehr gibt. */
  protected farbe(sourceId: string): string {
    return this.farbeJeQuelle().get(sourceId) ?? 'var(--muted)';
  }

  /** Ein Beleg überlebt seine Quelle, führt danach aber nirgends mehr hin. */
  protected entfernt(beleg: ApiCitation): boolean {
    return !this.farbeJeQuelle().has(beleg.source_id);
  }

  /** Grau, solange eine Quelle nicht bereit ist - so steht es in der Referenz. */
  protected punktfarbe(index: number, quelle: Source): string {
    return quelle.status === 'ready' ? quellenfarbe(index) : 'var(--border)';
  }

  protected istAktiv(wortmeldungId: string, marker: number): boolean {
    return this.aktiverBeleg() === `${wortmeldungId}-${marker}`;
  }

  protected readonly statusText = computed(() => {
    const gesamt = this.quellen().length;
    const bereit = this.bereite();
    if (gesamt === 0) {
      return 'Keine Quellen';
    }
    if (bereit === 0) {
      return 'Keine Quelle bereit';
    }
    if (bereit < gesamt) {
      return `${bereit} von ${gesamt} Quellen bereit`;
    }
    return bereit === 1 ? '1 Quelle bereit' : `${bereit} Quellen bereit`;
  });

  /**
   * Die Zeile ueber dem Eingabefeld - oder nichts.
   *
   * Sie sagt, womit die naechste Antwort rechnet. Laeuft noch etwas, nennt sie
   * die Datei und den Stand; ist gar nichts bereit, nennt sie den naechsten
   * Schritt. Ist alles bereit, gibt es nichts zu sagen, und dann steht dort
   * auch nichts -- eine Leiste, die immer da ist, wird nicht mehr gelesen.
   */
  protected readonly hinweis = computed<Hinweis | null>(() => {
    const quellen = this.quellen();
    const laufend = quellen.filter((q) => q.status === 'pending' || q.status === 'processing');
    const bereit = this.bereite();

    if (laufend.length > 0) {
      // Eine Datei wird beim Namen genannt, mehrere werden gezaehlt. Fuenf
      // Dateinamen in einer Zeile liest niemand, und abgeschnitten waere die
      // Zeile eine Andeutung statt einer Auskunft.
      const satz =
        laufend.length === 1
          ? `${laufend[0].filename} wird noch verarbeitet.`
          : `${laufend.length} Dateien werden noch verarbeitet.`;
      return {
        text: `${satz} Antworten nutzen bisher ${bereit} von ${quellen.length} Quellen.`,
        warnung: false,
        pruefname: 'hinweis-verarbeitung',
      };
    }

    if (bereit === 0) {
      return {
        text: 'Füge zuerst ein PDF hinzu, dann kannst du Fragen stellen.',
        warnung: true,
        pruefname: 'keine-bereite-quelle',
      };
    }

    return null;
  });

  protected readonly leerTitel = computed(() =>
    this.bereite() > 0 ? 'Frag deine Quellen' : 'Fragen kommen nach den PDFs',
  );

  protected readonly leerText = computed(() =>
    this.bereite() > 0
      ? 'Zum Beispiel: „Welche Ziele nennt der Bericht für 2025?“ Zu jeder Antwort siehst du die Fundstelle im PDF.'
      : 'Sobald ein PDF bereit ist, kannst du hier fragen. Jede Antwort zeigt, aus welcher Quelle sie stammt.',
  );

  protected absenden(ereignis: Event): void {
    ereignis.preventDefault();
    const text = this.frage().trim();
    if (!this.kannFragen() || !text) {
      return;
    }
    // Das Feld raeumt die Seite, nicht die Karte: Erst wenn die Frage
    // angekommen ist. Scheitert sie, steht der Text wieder da.
    this.gefragt.emit(text);
  }
}
