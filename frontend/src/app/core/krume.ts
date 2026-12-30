import { Injectable, signal } from '@angular/core';

/** Der Name der Seite, auf der man gerade steht - fuer die Kopfleiste.
 *
 * Die Kopfleiste steht ueber dem Router-Auslass und gehoert der Anwendung, der
 * Titel aber der Seite: Welches Notizbuch offen ist, weiss nur die
 * Notizbuch-Ansicht, und sie weiss es erst nach dem Laden. Ein Signal
 * dazwischen ist der kuerzeste ehrliche Weg -- die Alternative waere, den Titel
 * ueber den Router zu reichen, wo er nicht herkommt, oder ihn zweimal
 * abzurufen.
 *
 * Wer ihn setzt, raeumt ihn beim Verlassen wieder weg. Sonst stuende in der
 * Uebersicht noch der Name des zuletzt geoeffneten Notizbuchs.
 */
@Injectable({ providedIn: 'root' })
export class Krume {
  readonly titel = signal<string | null>(null);

  setzen(titel: string | null): void {
    this.titel.set(titel);
  }
}
