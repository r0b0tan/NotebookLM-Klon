import { Injectable, computed, signal } from '@angular/core';

/** Ein Hinweisstreifen. */
export interface Hinweis {
  readonly id: number;
  readonly text: string;
  /** Woher er kam. Macht aus zwei Meldungen zur selben Quelle keine zwei Streifen. */
  readonly quelle: string | null;
}

/** Hoechstens so viele Streifen liegen gleichzeitig uebereinander. */
export const HINWEISE_MAX = 3;

/**
 * Hinweisstreifen, die stehen bleiben, bis jemand sie wegklickt.
 *
 * Bewusst **ohne** Zeitablauf. Ein Fehler, der nach fuenf Sekunden
 * verschwindet, ist fuer jemanden, der gerade woanders hinsieht, nie
 * passiert -- und genau das war der Fall, der hierzu gefuehrt hat: Nach
 * siebzig Sekunden Wartezeit wechselte in der Quellenliste ein Wort von
 * "wird verarbeitet" auf "Zu viele Seiten.", und niemand bemerkte es.
 *
 * Die Obergrenze gibt es, damit der Bildschirm nicht zuwaechst. Der vierte
 * Streifen verdraengt den aeltesten -- nicht den neuesten: Was zuletzt
 * passiert ist, ist das, was jemand gerade zu verstehen versucht.
 */
@Injectable({ providedIn: 'root' })
export class Hinweise {
  private readonly streifen = signal<readonly Hinweis[]>([]);
  private naechsteId = 1;

  /** Aelteste zuerst, neueste zuletzt. */
  readonly alle = computed(() => this.streifen());
  readonly anzahl = computed(() => this.streifen().length);

  /**
   * Zeigt einen Streifen.
   *
   * `quelle` verhindert Dubletten: Meldet dieselbe Quelle erneut, wird der
   * vorhandene Streifen ersetzt statt ein zweiter aufgetuermt. Ohne das
   * reichte eine Abfrageschleife, um die Obergrenze mit derselben Meldung
   * zu fuellen.
   */
  melden(text: string, quelle: string | null = null): number {
    const id = this.naechsteId++;
    const neu: Hinweis = { id, text, quelle };
    const ohneDublette =
      quelle === null ? this.streifen() : this.streifen().filter((h) => h.quelle !== quelle);
    const zusammen = [...ohneDublette, neu];
    this.streifen.set(zusammen.slice(Math.max(0, zusammen.length - HINWEISE_MAX)));
    return id;
  }

  /** Entfernt genau einen Streifen. */
  schliessen(id: number): void {
    this.streifen.set(this.streifen().filter((h) => h.id !== id));
  }

  /** Raeumt alles weg - beim Verlassen einer Seite. */
  leeren(): void {
    this.streifen.set([]);
  }
}
