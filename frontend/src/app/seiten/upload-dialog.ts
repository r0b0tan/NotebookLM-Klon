import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';

import type { Source } from '../core/api-model';
import { Dialog } from '../core/dialog';
import { groesse, zeilenangabe } from './quellenstatus';
import { Statuszeichen } from './statuszeichen';
import type { Uploadzeile } from './uploads';

/**
 * "PDFs hinzufügen" - Ablagefläche und Liste der laufenden Uploads.
 *
 * Der Dialog darf geschlossen werden, waehrend noch etwas laeuft: Das
 * Hochladen haengt an der Warteschlange der Seite, nicht an diesem Fenster.
 * Deshalb hat er auch keinen eigenen Zustand ausser dem Ziehen - alles andere
 * kommt herein.
 *
 * Nach dem Upload erzaehlt nicht mehr die Zeile, was los ist, sondern die
 * Quelle: `quelleZu` sucht sie heraus, und von da an entscheidet ihr Status
 * ueber Balken und Text. Sonst gaebe es zwei Zustandsmaschinen fuer denselben
 * Vorgang, und die eine veraltete gegenueber der anderen.
 */
@Component({
  selector: 'app-upload-dialog',
  imports: [Dialog, Statuszeichen],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './upload-dialog.html',
  styleUrl: './upload-dialog.css',
})
export class UploadDialog {
  /** Titel des Notizbuchs, in das hochgeladen wird. */
  readonly notizbuch = input.required<string>();
  readonly zeilen = input.required<readonly Uploadzeile[]>();
  /** Die Quellen des Notizbuchs - fuer den Stand nach dem Upload. */
  readonly quellen = input.required<readonly Source[]>();

  readonly dateien = output<File[]>();
  readonly abbrechen = output<string>();
  readonly erneut = output<string>();
  readonly schliessen = output<void>();

  /** Haengt gerade eine Datei ueber der Ablageflaeche? */
  protected readonly ueber = signal(false);

  protected gewaehlt(ereignis: Event): void {
    const eingabe = ereignis.target as HTMLInputElement;
    const dateien = Array.from(eingabe.files ?? []);
    if (dateien.length) {
      this.dateien.emit(dateien);
    }
    // Zuruecksetzen, sonst loest dieselbe Datei beim zweiten Mal kein
    // `change` aus und der Nutzer haelt den Upload fuer kaputt.
    eingabe.value = '';
  }

  protected fallengelassen(ereignis: DragEvent): void {
    ereignis.preventDefault();
    this.ueber.set(false);
    const dateien = Array.from(ereignis.dataTransfer?.files ?? []);
    if (dateien.length) {
      this.dateien.emit(dateien);
    }
  }

  protected quelleZu(zeile: Uploadzeile): Source | null {
    return zeile.quelleId ? (this.quellen().find((q) => q.id === zeile.quelleId) ?? null) : null;
  }

  /**
   * Was die Zeile gerade zeigt -- ausdrücklich, nicht als Kette von Fällen.
   *
   * Vor dem Upload entscheidet die Zeile, danach die Quelle. Dazwischen liegt
   * ein Moment, in dem die Datei gesendet ist, die Seite die Quelle aber noch
   * nicht in ihrer Liste hat; dann wird verarbeitet, und nichts anderes. Eine
   * Kette mit `@else` am Ende hätte genau diesen Moment als Fehler gezeigt.
   */
  protected zustand(
    zeile: Uploadzeile,
    quelle: Source | null,
  ): 'wartet' | 'sendet' | 'verarbeitet' | 'bereit' | 'fehler' {
    if (zeile.zustand === 'abgelehnt' || zeile.zustand === 'fehler') {
      return 'fehler';
    }
    if (zeile.zustand === 'wartet' || zeile.zustand === 'sendet') {
      return zeile.zustand;
    }
    if (!quelle) {
      return 'verarbeitet';
    }
    if (quelle.status === 'ready') {
      return 'bereit';
    }
    return quelle.status === 'failed' ? 'fehler' : 'verarbeitet';
  }

  protected prozent(zeile: Uploadzeile): number {
    if (!zeile.groesse) {
      return 0;
    }
    // Nach oben auf 99 begrenzt, solange noch etwas fehlt: Dieselbe Regel wie
    // beim Einlesen (`fortschritt`). Ein voller Balken, hinter dem noch Arbeit
    // steckt, laesst den Nutzer vor einem fertigen Balken warten.
    const roh = Math.floor((zeile.gesendet / zeile.groesse) * 100);
    return zeile.gesendet >= zeile.groesse ? 100 : Math.min(99, Math.max(0, roh));
  }

  /**
   * Die Zeile unter dem Balken.
   *
   * Sie sagt bei jedem Zustand etwas anderes, weil bei jedem Zustand etwas
   * anderes interessiert: beim Senden wie viel von wie viel, beim Verarbeiten
   * wie lange es dauern kann, danach das Ergebnis.
   */
  protected meldung(zeile: Uploadzeile, quelle: Source | null): string {
    if (zeile.meldung) {
      return zeile.meldung;
    }
    switch (this.zustand(zeile, quelle)) {
      case 'wartet':
        return 'Wartet, bis die vorige Datei hochgeladen ist.';
      case 'sendet':
        return `Wird hochgeladen · ${groesse(zeile.gesendet)} von ${groesse(zeile.groesse)}`;
      case 'bereit':
        return quelle?.page_count ? `${quelle.page_count} Seiten` : 'Bereit';
      case 'fehler':
        return quelle ? zeilenangabe(quelle) : 'Der Upload ist fehlgeschlagen.';
      default:
        return 'Text wird erkannt. Das kann bei großen PDFs einige Minuten dauern.';
    }
  }
}
