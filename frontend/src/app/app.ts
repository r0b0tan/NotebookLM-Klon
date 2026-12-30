import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { Api } from './core/api';
import { Auth } from './core/auth';
import { Banner } from './core/banner';
import { ToastRegion } from './core/toasts';
import { Krume } from './core/krume';
import { Sitzungsende } from './core/sitzungsende';
import { Topbar } from './core/topbar';
import { Verbindung } from './core/verbindung';

/**
 * Rahmen der Anwendung: Kopfleiste und Platz fuer die jeweilige Seite.
 *
 * Die Seiten bringen ihren eigenen Wurzelknoten mit (`<main class="page">`,
 * `<main class="workspace">`, `<main class="auth">`), genau wie in den
 * Referenzdateien. Deshalb steht hier kein `<main>` mehr: Es gaebe sonst zwei
 * ineinander, und das aeussere traege eine Breite und ein Scrollverhalten,
 * die die Referenz nicht kennt.
 *
 * Die Kopfleiste erscheint nur im angemeldeten Zustand -- `anmelden.html` hat
 * keine. Sie ist zugleich der Grund, warum die Anwendung nicht mehr selbst
 * eine feste Hoehe setzt: `.topbar` ist `position: sticky`, und das verlangt,
 * dass die Seite selbst scrollt. Die Notizbuch-Ansicht bindet ihre Hoehe
 * stattdessen an `calc(100dvh - var(--header-h))`, also genau so, wie es die
 * Referenz tut.
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Topbar, ToastRegion, Banner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './app.css',
  template: `
    @if (auth.angemeldet()) {
      <app-topbar [krume]="krume.titel()" />
    }

    <!--
      Seitenbanner direkt unter der Kopfleiste, ueber die volle Breite, und es
      bleibt stehen, bis das Problem behoben ist. Hier und nicht in der Seite:
      Eine unterbrochene Verbindung betrifft jede Seite gleichermassen, und
      beim Wechsel der Seite darf die Meldung nicht verschwinden.

      Mit Knopf, wie in der Referenz: Von selbst fragt die Anwendung nicht nach
      (E-35), also braucht es einen Weg, es selbst zu tun. Nur angemeldet --
      ohne Sitzung scheitert der Aufruf schon vor dem Netz.
    -->
    @if (verbindung.meldung(); as m) {
      <app-banner
        art="error"
        [seite]="true"
        [titel]="m.titel"
        [text]="m.text"
        pruefname="verbindungsbanner"
      >
        @if (auth.angemeldet()) {
          <button
            class="btn btn--sm"
            type="button"
            data-testid="verbindung-erneut"
            [disabled]="versucht()"
            (click)="erneutVersuchen()"
          >
            Erneut versuchen
          </button>
        }
      </app-banner>
    }

    <router-outlet />
    <app-toasts />
  `,
})
export class App {
  protected readonly auth = inject(Auth);
  protected readonly krume = inject(Krume);
  protected readonly verbindung = inject(Verbindung);
  private readonly api = inject(Api);

  /** Laeuft gerade ein Versuch? */
  protected readonly versucht = signal(false);

  /** Ein gewoehnlicher Aufruf, kein eigener Pruefendpunkt.
   *
   * Ob er durchkommt, liest `Verbindung` selbst ab und raeumt das Banner weg.
   * Das Ergebnis interessiert hier nicht: Scheitert er, steht das Banner noch
   * da, und mehr waere nicht zu sagen.
   */
  protected async erneutVersuchen(): Promise<void> {
    if (this.versucht()) {
      return;
    }
    this.versucht.set(true);
    try {
      await this.api.notebooks();
    } catch {
      // Siehe oben.
    } finally {
      this.versucht.set(false);
    }
  }

  /**
   * Nur angefordert, damit es den Dienst gibt.
   *
   * `Sitzungsende` hat keine Oberflaeche -- es hoert zu und fuehrt zur
   * Anmeldung, wenn die Sitzung von aussen endet. Ohne diese Zeile wuerde es
   * nie erzeugt, denn niemand sonst fragt danach. Der Rahmen ist der richtige
   * Ort: Er steht auf jeder Seite.
   */
  protected readonly sitzungsende = inject(Sitzungsende);
}
