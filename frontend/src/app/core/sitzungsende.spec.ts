import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Routes } from '@angular/router';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '../app';
import { Auth } from './auth';
import { SITZUNG_ABGELAUFEN, Sitzungsende } from './sitzungsende';
import { Toasts } from './toasts';

/**
 * Das Ende einer Sitzung, das nicht vom Nutzer ausgeht.
 *
 * Gemessen worden ist der Zustand vorher: Nach dem Wegfall des Tokens blieb
 * eine Seite ohne Kopfleiste stehen, mit dem Streifen „Nicht angemeldet." und
 * ohne jeden Weg hinaus. Was hier gilt, ist deshalb nicht nur „es springt
 * irgendwohin", sondern auch, wann es **nicht** springt: beim Laden und beim
 * Abmelden auf Wunsch.
 */

const WEGE: Routes = [
  { path: 'anmelden', children: [] },
  { path: 'notizbuecher/:id', children: [] },
  { path: 'notizbuecher', children: [] },
  { path: '', children: [] },
];

class AuthDouble {
  readonly angemeldet = signal(false);
  readonly abmeldungAbsichtlich = signal(false);
  /** Nur fuer die Kopfleiste, die der Rahmen im angemeldeten Zustand zeigt. */
  readonly email = signal<string | null>('pruefer1@example.test');
  async abmelden(): Promise<void> {
    this.angemeldet.set(false);
  }
}

async function aufbauen(): Promise<{
  auth: AuthDouble;
  router: Router;
  toasts: Toasts;
}> {
  const auth = new AuthDouble();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter(WEGE),
      { provide: Auth, useValue: auth },
    ],
  });
  return { auth, router: TestBed.inject(Router), toasts: TestBed.inject(Toasts) };
}

/** Laesst den Effekt laufen. */
async function wirken(): Promise<void> {
  TestBed.tick();
  await new Promise((r) => setTimeout(r, 0));
  TestBed.tick();
  await new Promise((r) => setTimeout(r, 0));
}

describe('Wenn die Sitzung von aussen endet', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('fuehrt zur Anmeldung und merkt sich, wo der Nutzer war', async () => {
    const { auth, router, toasts } = await aufbauen();
    await router.navigateByUrl('/notizbuecher/nb-1');
    TestBed.inject(Sitzungsende);
    auth.angemeldet.set(true);
    await wirken();

    auth.angemeldet.set(false);
    await wirken();

    expect(router.url).toBe('/anmelden?weiter=%2Fnotizbuecher%2Fnb-1');
    // Die Meldung steht im Zusatz, die Art ist eine Warnung: Nichts ist
    // kaputt, es ist nur etwas von selbst passiert.
    expect(toasts.alle().map((t) => [t.art, t.titel, t.text])).toEqual([
      ['warnung', 'Sitzung abgelaufen', SITZUNG_ABGELAUFEN],
    ]);
  });

  it('bleibt beim Laden still, solange die Sitzung noch unbekannt ist', async () => {
    // Beim Start steht die Sitzung kurz auf `null`, bis `getSession()`
    // geantwortet hat. Wer darauf reagiert, wirft jeden Nutzer hinaus, bevor
    // er ueberhaupt angefangen hat.
    const { auth, router, toasts } = await aufbauen();
    await router.navigateByUrl('/notizbuecher/nb-1');
    TestBed.inject(Sitzungsende);

    await wirken();
    auth.angemeldet.set(false);
    await wirken();

    expect(router.url).toBe('/notizbuecher/nb-1');
    expect(toasts.alle()).toHaveLength(0);
  });

  it('haelt sich heraus, wenn der Nutzer selbst abmeldet', async () => {
    // Dann springt die Kopfleiste, und zwar ohne `weiter`: Beim naechsten
    // Anmelden soll niemand ungefragt im alten Notizbuch landen.
    const { auth, router, toasts } = await aufbauen();
    await router.navigateByUrl('/notizbuecher/nb-1');
    TestBed.inject(Sitzungsende);
    auth.angemeldet.set(true);
    await wirken();

    auth.abmeldungAbsichtlich.set(true);
    auth.angemeldet.set(false);
    await wirken();

    expect(router.url).toBe('/notizbuecher/nb-1');
    expect(toasts.alle()).toHaveLength(0);
  });

  it('meldet nichts, wenn der Nutzer ohnehin auf der Anmeldeseite steht', async () => {
    // Sonst erschiene der Hinweis auch nach einem misslungenen Anmeldeversuch.
    const { auth, router, toasts } = await aufbauen();
    await router.navigateByUrl('/anmelden');
    TestBed.inject(Sitzungsende);
    auth.angemeldet.set(true);
    await wirken();

    auth.angemeldet.set(false);
    await wirken();

    expect(router.url).toBe('/anmelden');
    expect(toasts.alle()).toHaveLength(0);
  });

  it('wird vom Rahmen ueberhaupt angefordert', async () => {
    // Alle Tests hier oben erzeugen den Dienst selbst. Ohne diesen hier
    // waeren sie gruen, auch wenn ihn in der Anwendung niemand anfordert --
    // dann liefe er nie, und das gemessene Verhalten bliebe genau so, wie es
    // vorher war. Deshalb einmal ueber den echten Rahmen.
    const auth = new AuthDouble();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(WEGE),
        { provide: Auth, useValue: auth },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/notizbuecher/nb-1');

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    auth.angemeldet.set(true);
    await wirken();

    auth.angemeldet.set(false);
    await wirken();

    expect(router.url).toBe('/anmelden?weiter=%2Fnotizbuecher%2Fnb-1');
  });

  it('meldet sich bei jedem neuen Ende wieder', async () => {
    // Nach dem Neuanmelden ist der Fall nicht erledigt: Laeuft die zweite
    // Sitzung auch ab, braucht der Nutzer denselben Hinweis.
    const { auth, router, toasts } = await aufbauen();
    await router.navigateByUrl('/notizbuecher/nb-1');
    TestBed.inject(Sitzungsende);

    auth.angemeldet.set(true);
    await wirken();
    auth.angemeldet.set(false);
    await wirken();
    expect(router.url).toContain('weiter=');

    await router.navigateByUrl('/notizbuecher/nb-2');
    auth.angemeldet.set(true);
    await wirken();
    auth.angemeldet.set(false);
    await wirken();

    expect(router.url).toBe('/anmelden?weiter=%2Fnotizbuecher%2Fnb-2');
    expect(toasts.alle().map((t) => t.text)).toEqual([SITZUNG_ABGELAUFEN, SITZUNG_ABGELAUFEN]);
  });
});
