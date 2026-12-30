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
 *
 * Seit Paket 3 steht der Satz nicht mehr im Seitenbanner, sondern in der Zeile
 * der abgewiesenen Datei im Upload-Dialog -- dort, wo der Nutzer gerade
 * hinsieht. Der Gegenstand der Zusicherung ist derselbe geblieben: der Satz
 * des Servers, mitsamt dem Namen der Quelle, die schon da ist.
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
  quelleHochladen(): { ergebnis: Promise<Source>; abbrechen: () => void } {
    this.uploads += 1;
    return {
      ergebnis: Promise.reject(new ApiError(409, 'duplicate_source', MELDUNG)),
      abbrechen: () => undefined,
    };
  }
  grenzen(): Promise<{ max_upload_bytes: number }> {
    return Promise.resolve({ max_upload_bytes: 26_214_400 });
  }
}

/** Eine PDF-Datei, die die Vorabpruefung besteht -- abgewiesen wird sie erst
 *  vom Server, und genau darum geht es hier. */
function pdf(): File {
  return new File(['%PDF-'], 'bericht.pdf', { type: 'application/pdf' });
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

  async function hochladenLassen(fixture: ComponentFixture<Notizbuch>): Promise<void> {
    const komponente = fixture.componentInstance as unknown as {
      dateienAnnehmen(dateien: File[]): Promise<void>;
    };
    await komponente.dateienAnnehmen([pdf()]);
    await beruhigen(fixture);
  }

  it('zeigt die Meldung des Servers, mitsamt dem vorhandenen Dateinamen', async () => {
    const fixture = await seite();

    await hochladenLassen(fixture);

    const zeile = fixture.nativeElement.querySelector('[data-testid^="meldung-"]');
    expect(zeile).not.toBeNull();
    // Nach oben abgegrenzt: nicht irgendein Fehlertext, sondern der Satz des
    // Servers mit dem Namen der Quelle, die schon da ist.
    expect(zeile.textContent).toContain('bericht.pdf');
    expect(zeile.textContent).toContain('liegt in diesem Notizbuch bereits');
  });

  it('legt keine Quelle in der Liste an', async () => {
    const fixture = await seite();

    await hochladenLassen(fixture);

    // Der abgewiesene Upload darf die Liste nicht anfassen: Eine Zeile, die
    // nur in der Oberflaeche existiert, verschwindet beim naechsten Neuladen
    // wieder -- und bis dahin sieht der Nutzer die Dublette, die es nicht gibt.
    expect(fixture.nativeElement.querySelector('[data-testid="quellenliste"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="keine-quellen"]')).not.toBeNull();
    expect(api.uploads).toBe(1);
  });
});
