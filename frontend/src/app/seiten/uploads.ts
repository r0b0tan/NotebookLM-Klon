import { Injectable, inject, signal } from '@angular/core';

import { Api } from '../core/api';
import type { Source } from '../core/api-model';
import { ApiError, istNichtGefunden } from '../core/fehler';
import { UploadAbgebrochen } from '../core/hochladen';

/**
 * Die Warteschlange der laufenden Uploads.
 *
 * Eigener Baustein und nicht in der Seite: Die Seite hat nach Paket 2 wieder
 * eine ueberschaubare Groesse, und eine Warteschlange mit Abbruch, Wiederholung
 * und Vorabpruefung ist ein eigener Gegenstand. Sie wird von der Seite
 * bereitgestellt (`providers`), nicht global - zwei Notizbuecher teilen sich
 * keine Uploads.
 *
 * **Nacheinander, nicht parallel.** Der Endpunkt nimmt eine Datei je Anfrage,
 * und das Backend liest den Koerper vollstaendig in den Speicher, bevor es
 * ihn prueft. Fuenf gleichzeitige 25-MB-Uploads waeren 125 MB im Server, nur
 * weil der Nutzer fuenf Dateien auf einmal gewaehlt hat. Die Referenz zeigt
 * ohnehin immer nur eine Datei im Zustand "Wird hochgeladen".
 */

/** Was mit einer Datei los ist, solange sie der Server noch nicht kennt.
 *
 * `fertig` heisst: gesendet. Was danach kommt, ist Verarbeitung -- und die
 * meldet der Status der Quelle, nicht mehr diese Zeile.
 */
export type Uploadzustand = 'wartet' | 'sendet' | 'fertig' | 'abgelehnt' | 'fehler';

export interface Uploadzeile {
  /** Nur lokal vergeben. Die Datei hat vor dem Upload keine Kennung. */
  readonly id: string;
  readonly name: string;
  readonly groesse: number;
  readonly zustand: Uploadzustand;
  /** Bereits gesendete Bytes. */
  readonly gesendet: number;
  /**
   * Die Kennung der Quelle, sobald der Server sie angelegt hat.
   *
   * Ab diesem Moment ist nicht mehr diese Zeile die Wahrheit, sondern die
   * Quelle selbst: Was danach passiert, ist Verarbeitung, und die meldet der
   * Status der Quelle. Zwei Zustandsmaschinen fuer denselben Vorgang waeren
   * eine zu viel.
   */
  readonly quelleId: string | null;
  /** Grund einer Ablehnung oder eines Fehlschlags, sonst null. */
  readonly meldung: string | null;
  /** Fuer "Erneut versuchen" - null, wenn eine Wiederholung nichts aendert. */
  readonly datei: File | null;
}

/** Was der Browser als PDF durchgehen laesst. */
const PDF_TYP = 'application/pdf';

@Injectable()
export class Uploads {
  private readonly api = inject(Api);

  private readonly _zeilen = signal<readonly Uploadzeile[]>([]);
  readonly zeilen = this._zeilen.asReadonly();

  /** Laeuft gerade ein Upload? Dann wartet die naechste Datei. */
  private sendetGerade = false;

  /** Die Abbruchgriffe der laufenden Sendung, je Zeile. */
  private readonly griffe = new Map<string, () => void>();

  /**
   * Wird gerufen, sobald der Server eine Quelle angelegt hat.
   *
   * Eine schlichte Rueckrufstelle und kein Signal: Die Seite muss die Quelle
   * in ihre Liste aufnehmen *und* ihre Statusabfrage anstossen - also etwas
   * tun, nicht etwas anzeigen. Ein Effekt, der das aus einem Signal ableitet,
   * liefe bei jeder Aenderung erneut und muesste sich merken, was er schon
   * gesehen hat.
   */
  beiNeuerQuelle: ((quelle: Source) => void) | null = null;

  /** Wird gerufen, wenn es das Notizbuch nicht (mehr) gibt. */
  beiFehlendemNotizbuch: ((notebookId: string) => void) | null = null;

  /** Liegt noch etwas an? Danach richtet sich, ob der Dialog zu darf. */
  laeuft(): boolean {
    return this._zeilen().some((z) => z.zustand === 'wartet' || z.zustand === 'sendet');
  }

  /**
   * Nimmt Dateien an und beginnt zu senden.
   *
   * `maxBytes` kommt vom Backend (`/api/config`), nicht aus dem Bundle. Was
   * hier abgelehnt wird, lehnt das Backend auch ab - diese Pruefung erspart
   * nur das Hochladen, sie ersetzt es nicht.
   */
  annehmen(notebookId: string, dateien: readonly File[], maxBytes: number): void {
    const neu = dateien.map((datei) => this.zeileFuer(datei, maxBytes));
    this._zeilen.set([...this._zeilen(), ...neu]);
    void this.weiter(notebookId);
  }

  private zeileFuer(datei: File, maxBytes: number): Uploadzeile {
    const grund = this.ablehnungsgrund(datei, maxBytes);
    return {
      id: `u-${crypto.randomUUID()}`,
      name: datei.name,
      groesse: datei.size,
      zustand: grund ? 'abgelehnt' : 'wartet',
      gesendet: 0,
      quelleId: null,
      meldung: grund,
      // Bei einer Ablehnung keine Datei merken: Ein zweiter Versuch mit
      // derselben Datei endete zwangslaeufig wieder hier.
      datei: grund ? null : datei,
    };
  }

  /**
   * Warum diese Datei gar nicht erst hochgeladen wird - oder null.
   *
   * Dieselben Woerter wie das Backend sie fuer `not_a_pdf` und
   * `file_too_large` verwendet, damit derselbe Fall nicht zweimal
   * verschieden erklaert wird.
   */
  private ablehnungsgrund(datei: File, maxBytes: number): string | null {
    // Der Typ nach Endung *und* gemeldetem MIME-Typ: Manche Systeme melden
    // gar keinen, dann bleibt nur die Endung. Die Signatur der Bytes prueft
    // ohnehin das Backend - hier geht es nur darum, den offensichtlichen Fall
    // nicht erst durch die Leitung zu schicken.
    const istPdf = datei.type === PDF_TYP || /\.pdf$/i.test(datei.name);
    if (!istPdf) {
      return 'Keine PDF-Datei. Bitte eine PDF-Datei hochladen.';
    }
    if (datei.size === 0) {
      return 'Datei ist leer. Bitte eine Datei mit Inhalt hochladen.';
    }
    if (datei.size > maxBytes) {
      return `Datei zu groß (höchstens ${Math.floor(maxBytes / 1_000_000)} MB). Bitte eine kleinere Datei hochladen.`;
    }
    return null;
  }

  /** Nimmt die naechste wartende Zeile, falls gerade keine laeuft. */
  private async weiter(notebookId: string): Promise<void> {
    if (this.sendetGerade) {
      return;
    }
    const naechste = this._zeilen().find((z) => z.zustand === 'wartet');
    if (!naechste?.datei) {
      return;
    }

    this.sendetGerade = true;
    this.aendern(naechste.id, { zustand: 'sendet', gesendet: 0 });

    const lauf = this.api.quelleHochladen(notebookId, naechste.datei, (stand) =>
      this.aendern(naechste.id, { gesendet: stand.fertig }),
    );
    this.griffe.set(naechste.id, lauf.abbrechen);

    let notizbuchFehlt = false;
    try {
      const quelle = await lauf.ergebnis;
      this.aendern(naechste.id, {
        zustand: 'fertig',
        quelleId: quelle.id,
        gesendet: naechste.groesse,
        meldung: null,
      });
      this.beiNeuerQuelle?.(quelle);
    } catch (fehler) {
      if (fehler instanceof UploadAbgebrochen) {
        // Der Nutzer weiss, dass er abgebrochen hat. Eine rote Zeile waere
        // eine Meldung ueber seine eigene Entscheidung.
        this.entfernen(naechste.id);
      } else {
        const meldung = fehler instanceof ApiError ? fehler.message : 'Upload fehlgeschlagen.';
        this.aendern(naechste.id, { zustand: 'fehler', meldung });
        notizbuchFehlt = istNichtGefunden(fehler);
        if (notizbuchFehlt) {
          this.wartendeAufgeben(meldung);
        }
      }
    } finally {
      this.griffe.delete(naechste.id);
      this.sendetGerade = false;
    }

    if (notizbuchFehlt) {
      this.beiFehlendemNotizbuch?.(notebookId);
      return;
    }

    // Erst jetzt die naechste: Sonst liefen doch zwei gleichzeitig.
    await this.weiter(notebookId);
  }

  /** Bricht eine laufende oder wartende Sendung ab. */
  abbrechen(id: string): void {
    const griff = this.griffe.get(id);
    if (griff) {
      griff();
      return;
    }
    // Noch nicht losgeschickt: Dann gibt es nichts abzubrechen, nur etwas aus
    // der Liste zu nehmen.
    this.entfernen(id);
  }

  /** Versucht eine gescheiterte Sendung noch einmal. */
  erneut(notebookId: string, id: string): void {
    const zeile = this._zeilen().find((z) => z.id === id);
    if (!zeile?.datei) {
      return;
    }
    this.aendern(id, { zustand: 'wartet', gesendet: 0, meldung: null });
    void this.weiter(notebookId);
  }

  /**
   * Raeumt Erledigtes weg; was noch aussteht, bleibt stehen.
   *
   * Auch die **wartenden** Zeilen bleiben: Die Schlange sucht ihre naechste
   * Datei in dieser Liste. Wer sie hier wegnimmt, bricht die uebrigen Uploads
   * stillschweigend ab -- der Nutzer hat fuenf Dateien gewaehlt, der Dialog
   * zugemacht, und zwei sind nie angekommen.
   */
  leeren(): void {
    this._zeilen.set(
      this._zeilen().filter((z) => z.zustand === 'sendet' || z.zustand === 'wartet'),
    );
  }

  /**
   * Gibt alles auf, auch was wartet oder gerade gesendet wird.
   *
   * Fuer das verschwundene Notizbuch: Der Dialog ist dann weg, und niemand
   * koennte die Uploads noch anhalten. Beim blossen Schliessen des Dialogs
   * gilt das Gegenteil, siehe `leeren`.
   */
  verwerfen(): void {
    this._zeilen.set(this._zeilen().filter((z) => z.zustand === 'sendet'));
    this.griffe.forEach((abbrechen) => abbrechen());
  }

  /** Ohne Notizbuch scheiterte jede weitere Datei auch, nur nach vollem Senden. */
  private wartendeAufgeben(meldung: string): void {
    this._zeilen.set(
      this._zeilen().map((z) =>
        z.zustand === 'wartet' ? { ...z, zustand: 'fehler', meldung } : z,
      ),
    );
  }

  private entfernen(id: string): void {
    this._zeilen.set(this._zeilen().filter((z) => z.id !== id));
  }

  private aendern(id: string, felder: Partial<Uploadzeile>): void {
    this._zeilen.set(this._zeilen().map((z) => (z.id === id ? { ...z, ...felder } : z)));
  }
}
