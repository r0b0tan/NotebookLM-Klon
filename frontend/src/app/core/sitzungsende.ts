import { Injectable, effect, inject } from '@angular/core';
import { Router } from '@angular/router';

import { Auth } from './auth';
import { Toasts } from './toasts';

/** Was dem Nutzer gesagt wird, wenn seine Sitzung von aussen endet. */
export const SITZUNG_ABGELAUFEN = 'Die Sitzung ist abgelaufen. Bitte melde dich neu an.';

/**
 * Faengt das Ende einer Sitzung ab, das nicht vom Nutzer ausgeht.
 *
 * Vorher endete sie lautlos: Supabase meldet die abgelaufene oder widerrufene
 * Sitzung, `App` nimmt die Kopfleiste weg, und zurueck bleibt eine Seite mit
 * dem Streifen „Nicht angemeldet." -- ohne Kopfleiste, ohne Abmelden-Knopf,
 * ohne Link zur Anmeldung. Wer nicht weiss, dass Neuladen hilft, sitzt fest.
 * Die Wache (`wache.ts`) greift nur bei einer Navigation, und von selbst
 * navigiert dort niemand mehr.
 *
 * Drei Dinge machen den Unterschied zwischen hilfreich und lästig:
 *
 * * **Nur der Uebergang** von angemeldet zu abgemeldet zaehlt. Beim Start ist
 *   die Sitzung kurz `null`, bis `getSession()` geantwortet hat; wer darauf
 *   reagiert, wirft jeden Nutzer beim Laden hinaus.
 * * **Nicht beim Abmelden auf Wunsch.** Dann springt die Kopfleiste selbst
 *   zur Anmeldung, und zwar ohne `weiter` -- sonst landete man nach dem
 *   naechsten Anmelden ungefragt wieder im alten Notizbuch.
 * * **Mit `weiter`.** Nach dem Neuanmelden geht es dort weiter, wo die
 *   Sitzung geendet hat. Denselben Weg nimmt die Wache fuer einen tiefen
 *   Link, und die Anmeldeseite kennt ihn bereits.
 *
 * Warum nicht in `Api` auf 401 reagieren: Ein einzelner 401 ist kein Beweis.
 * Die Statusschleife im Notizbuch vertraegt bewusst drei Fehlschlaege, bevor
 * sie aufgibt; ein Rauswurf beim ersten misslungenen Abruf waere eine
 * Verschlechterung. Hier zaehlt, was der Auth-Client selbst sagt.
 */
@Injectable({ providedIn: 'root' })
export class Sitzungsende {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);

  /** `null`, solange noch nichts beobachtet wurde. */
  private vorher: boolean | null = null;

  constructor() {
    effect(() => {
      const jetzt = this.auth.angemeldet();
      const vorher = this.vorher;
      this.vorher = jetzt;

      if (vorher !== true || jetzt) {
        return;
      }
      if (this.auth.abmeldungAbsichtlich()) {
        return;
      }
      const weg = this.router.url;
      if (weg.startsWith('/anmelden')) {
        return;
      }
      // Warnung, nicht Fehler: Es ist nichts kaputt, und der Weg hinaus ist
      // schon eingeschlagen -- die Anmeldeseite steht gleich da. Die Meldung
      // sagt nur, warum.
      this.toasts.zeigen('Sitzung abgelaufen', { art: 'warnung', text: SITZUNG_ABGELAUFEN });
      void this.router.navigate(['/anmelden'], { queryParams: { weiter: weg } });
    });
  }
}
