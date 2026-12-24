import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { Auth } from '../core/auth';

/** Anmeldung. Keine Registrierung - die Pruefkonten werden angelegt (E-17). */
@Component({
  selector: 'app-anmeldung',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './anmeldung.css',
  template: `
    <form class="anmeldung" (ngSubmit)="absenden()" data-testid="anmeldeformular">
      <h1>Anmelden</h1>

      <label for="email">E-Mail</label>
      <input
        id="email"
        name="email"
        type="email"
        autocomplete="username"
        required
        data-testid="email"
        [(ngModel)]="email"
      />

      <label for="passwort">Passwort</label>
      <input
        id="passwort"
        name="passwort"
        type="password"
        autocomplete="current-password"
        required
        data-testid="passwort"
        [(ngModel)]="passwort"
      />

      @if (fehler()) {
        <p class="fehler" role="alert" data-testid="anmeldefehler">{{ fehler() }}</p>
      }

      <button type="submit" data-testid="anmelden" [disabled]="laeuft()">
        {{ laeuft() ? 'Einen Moment …' : 'Anmelden' }}
      </button>
    </form>
  `,
})
export class Anmeldung {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected email = '';
  protected passwort = '';
  protected readonly fehler = signal<string | null>(null);
  protected readonly laeuft = signal(false);

  protected async absenden(): Promise<void> {
    this.fehler.set(null);
    this.laeuft.set(true);
    try {
      await this.auth.anmelden(this.email.trim(), this.passwort);
      const weiter = this.route.snapshot.queryParamMap.get('weiter') ?? '/notizbuecher';
      await this.router.navigateByUrl(weiter);
    } catch (fehler) {
      this.fehler.set(fehler instanceof Error ? fehler.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      this.laeuft.set(false);
    }
  }
}
