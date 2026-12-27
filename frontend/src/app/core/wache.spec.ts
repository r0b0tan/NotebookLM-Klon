import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree } from '@angular/router';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Auth } from './auth';
import { angemeldet } from './wache';

/**
 * Die Wache ist Bequemlichkeit, keine Sicherheit -- das steht so in `wache.ts`
 * und stimmt. Trotzdem haengt an ihr der Eindruck, den die Anwendung beim
 * Neuladen macht: Wartet sie `bereit()` nicht ab, landet ein angemeldeter
 * Nutzer nach jedem F5 kurz auf der Anmeldeseite.
 */

/** Ein Auth-Double, dessen Sitzungswiederherstellung von Hand gesteuert wird. */
class AuthDouble {
  readonly angemeldet = signal(false);
  /** Wird erst aufgeloest, wenn `fertigWerden()` gerufen wurde. */
  private aufloesen!: () => void;
  private readonly versprechen = new Promise<void>((r) => {
    this.aufloesen = r;
  });
  bereitGerufen = 0;

  bereit(): Promise<void> {
    this.bereitGerufen += 1;
    return this.versprechen;
  }

  /** Stellt die Sitzung fertig -- wie der Supabase-Client nach dem Laden. */
  fertigWerden(mitSitzung: boolean): void {
    this.angemeldet.set(mitSitzung);
    this.aufloesen();
  }
}

/** Nur `state.url` wird von der Wache gelesen. */
function zustand(url: string): RouterStateSnapshot {
  return { url } as RouterStateSnapshot;
}

const route = {} as ActivatedRouteSnapshot;

function wacheAufrufen(url: string): Promise<boolean | UrlTree> {
  return TestBed.runInInjectionContext(
    () => angemeldet(route, zustand(url)) as Promise<boolean | UrlTree>,
  );
}

describe('Wache angemeldet', () => {
  let auth: AuthDouble;

  beforeEach(() => {
    auth = new AuthDouble();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: Auth, useValue: auth },
      ],
    });
  });

  it('laesst einen angemeldeten Nutzer durch', async () => {
    auth.fertigWerden(true);

    await expect(wacheAufrufen('/notizbuecher')).resolves.toBe(true);
  });

  it('schickt einen nicht angemeldeten Nutzer zur Anmeldung', async () => {
    auth.fertigWerden(false);
    const router = TestBed.inject(Router);

    const ergebnis = await wacheAufrufen('/notizbuecher');

    expect(ergebnis).not.toBe(true);
    expect(router.serializeUrl(ergebnis as UrlTree)).toBe('/anmelden?weiter=%2Fnotizbuecher');
  });

  it('merkt sich die angefragte Adresse samt Notizbuch-ID', async () => {
    auth.fertigWerden(false);
    const router = TestBed.inject(Router);

    const ergebnis = await wacheAufrufen('/notizbuecher/abc-123');

    // Nach oben abgegrenzt: Es genuegt nicht, dass irgendein `weiter` gesetzt
    // ist -- es muss die Adresse sein, die der Nutzer wollte.
    const baum = router.parseUrl(router.serializeUrl(ergebnis as UrlTree));
    expect(baum.queryParams['weiter']).toBe('/notizbuecher/abc-123');
  });

  /**
   * Der eigentliche Grund fuer diese Datei. Beim Neuladen ist die Sitzung erst
   * wiederhergestellt, nachdem `bereit()` aufgeloest hat. Wer die Wache ohne
   * `await` schreibt, fragt `angemeldet()` zu frueh, bekommt `false` und wirft
   * einen angemeldeten Nutzer auf die Anmeldeseite.
   */
  it('wartet die Wiederherstellung der Sitzung ab, bevor sie urteilt', async () => {
    let entschieden = false;
    const lauf = wacheAufrufen('/notizbuecher').then((ergebnis) => {
      entschieden = true;
      return ergebnis;
    });

    // Mehrere Mikrotask-Runden: Haette die Wache nicht gewartet, waere sie
    // hier laengst mit `false` fertig.
    await Promise.resolve();
    await Promise.resolve();
    expect(entschieden).toBe(false);
    expect(auth.bereitGerufen).toBe(1);

    auth.fertigWerden(true);

    await expect(lauf).resolves.toBe(true);
  });
});
