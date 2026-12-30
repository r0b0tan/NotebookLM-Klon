import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Auth } from './auth';

/**
 * Die Kopfleiste. Markup und Klassen aus `design-reference`.
 *
 * Die Anmeldeseite hat keine -- deshalb entscheidet der Rahmen (`App`), ob
 * sie ueberhaupt gerendert wird, nicht diese Komponente.
 */
@Component({
  selector: 'app-topbar',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './topbar.css',
  template: `
    <header class="topbar">
      <div class="topbar__left">
        <a class="brand" routerLink="/notizbuecher">
          <span class="brand__mark" aria-hidden="true"></span>Notizbücher
        </a>
        @if (krume()) {
          <span class="crumb"
            >/ <strong data-testid="krume">{{ krume() }}</strong></span
          >
        }
      </div>
      <div class="topbar__right">
        <div class="account">
          <div class="avatar" aria-hidden="true">{{ initial() }}</div>
          <span [attr.title]="auth.email()">{{ anzeigename() }}</span>
        </div>
        <button class="logout" type="button" data-testid="abmelden" (click)="abmelden()">
          Abmelden
        </button>
      </div>
    </header>
  `,
})
export class Topbar {
  /** Der Pfadrest hinter der Marke, etwa der Titel des Notizbuchs. */
  readonly krume = input<string | null>(null);

  protected readonly auth = inject(Auth);
  private readonly router = inject(Router);

  /**
   * Der Teil der E-Mail vor dem At-Zeichen.
   *
   * Die Referenz zeigt an dieser Stelle einen Kontonamen ("Pruefkonto"). Den
   * gibt es nicht -- Supabase Auth kennt hier nur die E-Mail. Die ganze
   * Adresse stuende quer durch die Kopfleiste und hat an dieser Stelle keinen
   * Zusatznutzen; vollstaendig steht sie im `title` und damit auch fuer eine
   * Vorlesehilfe bereit.
   */
  protected readonly anzeigename = computed(() => (this.auth.email() ?? '').split('@')[0]);

  protected readonly initial = computed(() => (this.anzeigename()[0] ?? '?').toUpperCase());

  protected async abmelden(): Promise<void> {
    await this.auth.abmelden();
    await this.router.navigate(['/anmelden']);
  }
}
