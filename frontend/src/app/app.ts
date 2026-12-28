import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';

import { Auth } from './core/auth';
import { HinweiseLeiste } from './core/hinweise-leiste';

/** Rahmen der Anwendung: Kopfzeile und Platz fuer die jeweilige Seite. */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, HinweiseLeiste],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './app.css',
  template: `
    <header class="kopf">
      <a routerLink="/" class="marke">Notizbücher</a>
      @if (auth.angemeldet()) {
        <div class="konto">
          <span class="email">{{ auth.email() }}</span>
          <button type="button" data-testid="abmelden" (click)="abmelden()">Abmelden</button>
        </div>
      }
    </header>
    <main>
      <router-outlet />
    </main>
    <app-hinweise />
  `,
})
export class App {
  protected readonly auth = inject(Auth);
  private readonly router = inject(Router);

  protected async abmelden(): Promise<void> {
    await this.auth.abmelden();
    await this.router.navigate(['/anmelden']);
  }
}
