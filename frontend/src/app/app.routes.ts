import type { Routes } from '@angular/router';

import { angemeldet } from './core/wache';
import { pruefseiteRoute } from './pruefseite/route';

/** Die Notizbuch-ID steht in der Adresse.
 *
 * Nicht nur der Schoenheit wegen: Nach einem Neuladen landet man damit wieder
 * im selben Notizbuch, und der Verlauf wird frisch aus der Datenbank geholt.
 * Ein Zustand nur im Speicher waere nach F5 verloren.
 */
export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'notizbuecher',
  },
  {
    path: 'anmelden',
    loadComponent: () => import('./seiten/anmeldung').then((m) => m.Anmeldung),
  },
  {
    path: 'notizbuecher',
    canActivate: [angemeldet],
    loadComponent: () => import('./seiten/notizbuecher').then((m) => m.Notizbuecher),
  },
  {
    path: 'notizbuecher/:id',
    canActivate: [angemeldet],
    loadComponent: () => import('./seiten/notizbuch').then((m) => m.Notizbuch),
  },
  // Die Gegenprobe zur Zitat-Navigation. Gehoert nicht zur Anwendung und ist
  // im Produktionsbuild nicht enthalten - siehe pruefseite/route.ts.
  ...pruefseiteRoute,
  { path: '**', redirectTo: 'notizbuecher' },
];
