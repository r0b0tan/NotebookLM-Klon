import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { Router } from '@angular/router';

import { Auth } from './auth';

/**
 * Laesst nur angemeldete Nutzer durch.
 *
 * Das ist Bequemlichkeit, keine Sicherheit: Die eigentliche Pruefung macht das
 * Backend bei jeder Anfrage und die Datenbank bei jeder Zeile. Wer diese Wache
 * umgeht, sieht eine leere Seite und bekommt auf jede Anfrage einen 401.
 */
export const angemeldet: CanActivateFn = async (_route, state) => {
  const auth = inject(Auth);
  const router = inject(Router);

  await auth.bereit();
  if (auth.angemeldet()) {
    return true;
  }
  return router.createUrlTree(['/anmelden'], {
    queryParams: { weiter: state.url },
  });
};
