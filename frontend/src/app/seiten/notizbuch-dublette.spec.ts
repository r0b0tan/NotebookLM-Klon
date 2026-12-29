import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import { ApiError } from '../core/fehler';
import type { Message, Notebook, Source } from '../core/api-model';
import { Notizbuch } from './notizbuch';

/**
 * Was die Oberflaeche zeigt, wenn dieselbe Datei ein zweites Mal kommt.
 *
 * Das Backend weist die Dublette mit 409 und einer Meldung ab, die den
 * vorhandenen Dateinamen nennt. Die Seite hat dafuer **keinen eigenen Text** --
 * sie zeigt die Meldung des Servers. Genau das wird hier zugesichert, denn es
 * ist eine stille Abhaengigkeit: Wer in `hochladen` den Fehler kuenftig durch
 * einen eigenen Satz ersetzt, verliert den Dateinamen, ohne dass ein Test im
 * Backend das merkt.
 *
 * Die Namensliste `FEHLER_TEXT` in der Komponente greift hier bewusst nicht:
 * Sie uebersetzt den `error_code` einer **vorhandenen** Quelle. Bei einer
 * Dublette entsteht gar keine Quelle.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Berichte',
  created_at: '2026-12-29T10:00:00Z',
  updated_at: '2026-12-29T10:00:00Z',
};

const MELDUNG = 'Dieses Dokument liegt in diesem Notizbuch bereits als „bericht.pdf“ vor.';

class ApiDouble {
  uploads = 0;

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve([]);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([]);
  }
  quelleHochladen(): Promise<Source> {
    this.uploads += 1;
    return Promise.reject(new ApiError(409, 'duplicate_source', MELDUNG));
  }
}

/** Ein Change-Ereignis eines Datei-Eingabefeldes, nachgestellt. */
function dateiEreignis(): Event {
  const eingabe = { files: [new File(['%PDF-'], 'bericht.pdf')], value: 'bericht.pdf' };
  return { target: eingabe } as unknown as Event;
}

describe('Dieselbe Datei ein zweites Mal', () => {
  let api: ApiDouble;

  beforeEach(() => {
    TestBed.resetTestingModule();
    api = new ApiDouble();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: Api, useValue: api },
      ],
    });
  });

  /** Laesst Mikrotasks und Timer durchlaufen und rendert neu.
   *
   * `whenStable()` allein genuegt nicht -- es flusht keine Mikrotasks, und die
   * Komponente laedt ihre Daten in `then`-Ketten. Ohne diesen Schritt rendert
   * das Template nichts, und jede Abfrage auf das DOM liefe ins Leere.
   */
  async function beruhigen(fixture: ComponentFixture<Notizbuch>): Promise<void> {
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function seite(): Promise<ComponentFixture<Notizbuch>> {
    const fixture = TestBed.createComponent(Notizbuch);
    fixture.componentRef.setInput('id', 'nb-1');
    fixture.detectChanges();
    await beruhigen(fixture);
    return fixture;
  }

  it('zeigt die Meldung des Servers, mitsamt dem vorhandenen Dateinamen', async () => {
    const fixture = await seite();
    const komponente = fixture.componentInstance as unknown as {
      hochladen(ereignis: Event): Promise<void>;
    };

    await komponente.hochladen(dateiEreignis());
    await beruhigen(fixture);

    const banner = fixture.nativeElement.querySelector('[data-testid="seitenfehler"]');
    expect(banner).not.toBeNull();
    // Nach oben abgegrenzt: nicht irgendein Fehlertext, sondern der Satz des
    // Servers mit dem Namen der Quelle, die schon da ist.
    expect(banner.textContent).toContain('bericht.pdf');
    expect(banner.textContent).toContain('liegt in diesem Notizbuch bereits');
  });

  it('legt keine Quelle in der Liste an', async () => {
    const fixture = await seite();
    const komponente = fixture.componentInstance as unknown as {
      hochladen(ereignis: Event): Promise<void>;
    };

    await komponente.hochladen(dateiEreignis());
    await beruhigen(fixture);

    // Der abgewiesene Upload darf die Liste nicht anfassen: Eine Zeile, die
    // nur in der Oberflaeche existiert, verschwindet beim naechsten Neuladen
    // wieder -- und bis dahin sieht der Nutzer die Dublette, die es nicht gibt.
    expect(fixture.nativeElement.querySelector('[data-testid="quellenliste"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="keine-quellen"]')).not.toBeNull();
    expect(api.uploads).toBe(1);
  });
});
