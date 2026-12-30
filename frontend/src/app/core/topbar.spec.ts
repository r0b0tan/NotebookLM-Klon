import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import type { Routes } from '@angular/router';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Auth } from './auth';
import { Topbar } from './topbar';

/**
 * Die Kopfleiste.
 *
 * Sie steht auf jeder Seite ausser der Anmeldung und traegt die beiden Wege
 * hinaus: zurueck zur Uebersicht und abmelden. Getestet war davon nichts --
 * das Abmelden lief beilaeufig in zwei Browsertests mit, der Weg zurueck in
 * keinem. Eine Kopfleiste, die nicht mehr zurueckfuehrt, ist auf jeder
 * Unterseite eine Sackgasse.
 */

/** Wie der echte Dienst: `email` ist ein Signal, keine Methode.
 *
 * Mit einer blossen Methode rechnet das `computed` in der Leiste nie neu --
 * der Test saehe dann eine Leiste, die es nicht gibt (F-47). */
class AuthDouble {
  abgemeldet = 0;
  readonly email = signal<string | null>('pruefer1@example.test');

  async abmelden(): Promise<void> {
    this.abgemeldet += 1;
    this.email.set(null);
  }
}

/** Leere Ziele -- geprueft wird, wohin gesprungen wird, nicht was dort steht. */
const WEGE: Routes = [
  { path: 'anmelden', children: [] },
  { path: 'notizbuecher', children: [] },
  { path: '', children: [] },
];

type Fixture = ComponentFixture<Topbar>;

async function aufbauen(krume: string | null = null): Promise<{
  fixture: Fixture;
  auth: AuthDouble;
  router: Router;
}> {
  const auth = new AuthDouble();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter(WEGE),
      { provide: Auth, useValue: auth },
    ],
  });
  const fixture = TestBed.createComponent(Topbar);
  fixture.componentRef.setInput('krume', krume);
  fixture.detectChanges();
  await fixture.whenStable();
  return { fixture, auth, router: TestBed.inject(Router) };
}

function el(fixture: Fixture, auswahl: string): HTMLElement | null {
  return fixture.nativeElement.querySelector(auswahl);
}

describe('Die Kopfleiste', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('fuehrt ueber die Marke zurueck zur Uebersicht', async () => {
    const { fixture } = await aufbauen('Ein Notizbuch');

    const marke = el(fixture, 'a.brand') as HTMLAnchorElement;
    expect(marke).not.toBeNull();
    // Der aufgeloeste Pfad, nicht das Attribut: `routerLink="/falsch"` waere
    // sonst genauso gruen.
    expect(marke.getAttribute('href')).toBe('/notizbuecher');
    expect(marke.textContent!.trim()).toContain('Notizbücher');
  });

  it('zeigt die Krume nur, wenn es eine gibt', async () => {
    const { fixture } = await aufbauen('Deutsche Bahn');
    expect(el(fixture, '[data-testid="krume"]')!.textContent).toBe('Deutsche Bahn');

    TestBed.resetTestingModule();
    const ohne = await aufbauen(null);
    expect(el(ohne.fixture, '[data-testid="krume"]')).toBeNull();
    expect(el(ohne.fixture, '.crumb')).toBeNull();
  });

  it('nennt den Teil der Adresse vor dem At-Zeichen, die ganze im title', async () => {
    const { fixture } = await aufbauen();

    expect(el(fixture, '.account span')!.textContent!.trim()).toBe('pruefer1');
    expect(el(fixture, '.account span')!.getAttribute('title')).toBe('pruefer1@example.test');
    // Nach oben abgegrenzt: Die Adresse steht nirgends sichtbar in der Leiste.
    expect(el(fixture, '.topbar')!.textContent).not.toContain('@example.test');
  });

  it('setzt die Initiale gross, auch ohne Adresse', async () => {
    const { fixture, auth } = await aufbauen();
    expect(el(fixture, '.avatar')!.textContent!.trim()).toBe('P');

    auth.email.set(null);
    fixture.detectChanges();
    // Kein leerer Kreis und kein Absturz: ein Fragezeichen.
    expect(el(fixture, '.avatar')!.textContent!.trim()).toBe('?');
  });

  it('meldet ab und fuehrt zur Anmeldung', async () => {
    const { fixture, auth, router } = await aufbauen('Ein Notizbuch');

    (el(fixture, '[data-testid="abmelden"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));

    expect(auth.abgemeldet).toBe(1);
    expect(router.url).toBe('/anmelden');
  });

  it('meldet erst ab und springt dann -- nicht umgekehrt', async () => {
    // Andersherum stuende die Anmeldeseite kurz da, waehrend die Sitzung noch
    // gilt; die Wache schickte den Nutzer dann wieder zurueck.
    const reihenfolge: string[] = [];
    const auth = new AuthDouble();
    const echtesAbmelden = auth.abmelden.bind(auth);
    auth.abmelden = async () => {
      reihenfolge.push('abmelden');
      await echtesAbmelden();
    };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(WEGE),
        { provide: Auth, useValue: auth },
      ],
    });
    const fixture = TestBed.createComponent(Topbar);
    fixture.componentRef.setInput('krume', null);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    const echteNavigation = router.navigate.bind(router);
    router.navigate = (...args: Parameters<Router['navigate']>) => {
      reihenfolge.push('springen');
      return echteNavigation(...args);
    };

    (el(fixture, '[data-testid="abmelden"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));

    expect(reihenfolge).toEqual(['abmelden', 'springen']);
  });
});
