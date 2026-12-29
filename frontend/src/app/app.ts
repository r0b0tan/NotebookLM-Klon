import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { Auth } from './core/auth';
import { HinweiseLeiste } from './core/hinweise-leiste';
import { ToastRegion } from './core/toasts';
import { Topbar } from './core/topbar';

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
  imports: [RouterOutlet, Topbar, HinweiseLeiste, ToastRegion],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './app.css',
  template: `
    @if (auth.angemeldet()) {
      <app-topbar />
    }
    <router-outlet />
    <app-hinweise />
    <app-toasts />
  `,
})
export class App {
  protected readonly auth = inject(Auth);
}
