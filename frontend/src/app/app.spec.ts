import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { App } from './app';
import { Api } from './core/api';
import { Auth } from './core/auth';
import { Verbindung } from './core/verbindung';

/**
 * Der Ausweg im Verbindungsbanner.
 *
 * Das Banner verschwindet erst nach dem naechsten geglueckten Aufruf, und von
 * selbst fragt die Anwendung nicht nach -- beides so vorgegeben (E-35). Ohne
 * Knopf stand es deshalb auch dann noch da, wenn der Server laengst zurueck
 * war, und sagte „Fragen und Uploads sind gerade nicht möglich". Die Referenz
 * zeigt an dieser Stelle „Erneut versuchen".
 */

class ApiDouble {
  aufrufe = 0;
  antwort: () => Promise<unknown> = () => Promise.resolve([]);
  notebooks(): Promise<unknown> {
    this.aufrufe += 1;
    return this.antwort();
  }
}

type Fixture = ComponentFixture<App>;

describe('Das Verbindungsbanner', () => {
  let api: ApiDouble;
  const angemeldet = signal(true);

  beforeEach(() => {
    TestBed.resetTestingModule();
    api = new ApiDouble();
    angemeldet.set(true);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: Api, useValue: api },
        {
          provide: Auth,
          useValue: { angemeldet, abmeldungAbsichtlich: signal(false), email: signal('a@b.test') },
        },
      ],
    });
  });

  async function beruhigen(fixture: Fixture): Promise<void> {
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function gestoert(): Promise<Fixture> {
    const fixture = TestBed.createComponent(App);
    TestBed.inject(Verbindung).netzwerkfehler();
    await beruhigen(fixture);
    return fixture;
  }

  function el(fixture: Fixture, testid: string): HTMLElement | null {
    return fixture.nativeElement.querySelector(`[data-testid="${testid}"]`);
  }

  it('fragt von sich aus nicht nach', async () => {
    const fixture = await gestoert();
    expect(el(fixture, 'verbindungsbanner')).not.toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(api.aufrufe).toBe(0);
  });

  it('verschwindet, wenn „Erneut versuchen" durchkommt', async () => {
    const fixture = await gestoert();
    api.antwort = () => {
      TestBed.inject(Verbindung).erfolg();
      return Promise.resolve([]);
    };

    el(fixture, 'verbindung-erneut')!.click();
    await beruhigen(fixture);

    // Genau ein Aufruf, kein Nachfassen.
    expect(api.aufrufe).toBe(1);
    expect(el(fixture, 'verbindungsbanner')).toBeNull();
  });

  it('bleibt stehen und laesst sich wieder druecken, wenn der Server noch weg ist', async () => {
    const fixture = await gestoert();
    api.antwort = () => Promise.reject(new Error('weg'));

    const knopf = el(fixture, 'verbindung-erneut') as HTMLButtonElement;
    knopf.click();
    await beruhigen(fixture);

    expect(el(fixture, 'verbindungsbanner')).not.toBeNull();
    expect(knopf.disabled).toBe(false);
    knopf.click();
    await beruhigen(fixture);
    expect(api.aufrufe).toBe(2);
  });

  it('schickt bei ungeduldigem Klicken nur einen Versuch los', async () => {
    const fixture = await gestoert();
    api.antwort = () => new Promise(() => undefined);

    const knopf = el(fixture, 'verbindung-erneut') as HTMLButtonElement;
    knopf.click();
    knopf.click();
    await beruhigen(fixture);

    expect(api.aufrufe).toBe(1);
    expect(knopf.disabled).toBe(true);
  });

  it('bietet den Knopf nur an, wenn jemand angemeldet ist', async () => {
    // Ohne Sitzung scheitert der Aufruf schon vor dem Netz. Der Knopf taete
    // dann sichtbar nichts.
    angemeldet.set(false);
    const fixture = await gestoert();
    expect(el(fixture, 'verbindungsbanner')).not.toBeNull();
    expect(el(fixture, 'verbindung-erneut')).toBeNull();
  });
});
