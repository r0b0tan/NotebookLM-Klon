import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import type { Source } from '../core/api-model';
import { Dialog } from '../core/dialog';
import { Menue } from '../core/menue';
import { quellenfarbe } from '../core/quellenfarbe';
import { wiederholbar, zeilenangabe } from './quellenstatus';
import { Statuszeichen } from './statuszeichen';

/**
 * "Quellen verwalten" - die Liste aller Quellen mit ihren Aktionen.
 *
 * In der Referenz als eigenstaendige Karte gezeichnet, hier in einem Dialog:
 * Sie oeffnet ueber das Auslappen-Symbol im Kopf der Quellen-Karte, und die
 * Referenz sagt zugleich, dass Dialoge mobil zum Bottom-Sheet werden. Die
 * Klassen der Liste selbst sind unveraendert uebernommen.
 *
 * Die Komponente entscheidet nichts und ruft nichts auf: Sie zeigt und meldet.
 * Umbenennen und Entfernen fragen in einem eigenen Dialog nach, und der gehoert
 * nicht hierher - sonst laegen zwei Dialoge ineinander.
 */
@Component({
  selector: 'app-quellen-verwalten',
  imports: [Dialog, Menue, Statuszeichen],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quellen-verwalten.html',
  styleUrl: './quellen-verwalten.css',
})
export class QuellenVerwalten {
  readonly quellen = input.required<readonly Source[]>();

  readonly umbenennen = output<Source>();
  readonly entfernen = output<Source>();
  readonly herunterladen = output<Source>();
  readonly erneut = output<string>();
  readonly hinzufuegen = output<void>();
  readonly schliessen = output<void>();

  protected readonly wiederholbar = wiederholbar;
  protected readonly angabe = zeilenangabe;

  protected readonly anzahl = computed(() => {
    const n = this.quellen().length;
    return n === 1 ? '1 PDF' : `${n} PDFs`;
  });

  /**
   * Die Farbe des Punkts.
   *
   * Erst wenn die Quelle bereit ist - so sagt es die Referenz ausdruecklich.
   * Vorher traegt sie die Randfarbe: Eine Quelle, die noch nicht antwortet,
   * soll in Chat und Liste nicht schon wie eine mitreden, die es tut. Die
   * Position im Spektrum vergibt dabei die Hochladereihenfolge, nicht der
   * Status -- sonst wechselte eine Quelle die Farbe, sobald eine andere fertig
   * wird.
   */
  protected farbe(index: number, quelle: Source): string {
    return quelle.status === 'ready' ? quellenfarbe(index) : 'var(--border)';
  }
}
