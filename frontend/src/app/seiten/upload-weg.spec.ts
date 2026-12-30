import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { Message, Notebook, PublicConfig, Source } from '../core/api-model';
import { Notizbuch } from './notizbuch';

/**
 * Die Wege, auf denen eine Datei in ein Notizbuch kommt.
 *
 * Drei Eingaenge fuehren zum selben Dialog: „+ PDF“ im Kartenkopf, „PDFs
 * auswählen“ in der leeren Ablageflaeche und das Ziehen auf die Karte. Und
 * eines gilt fuer alle drei: Die Groessengrenze kommt vom Backend, nicht aus
 * dem Bundle.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Berichte',
  created_at: '2026-12-30T10:00:00Z',
  updated_at: '2026-12-30T10:00:00Z',
};

const GRENZEN: PublicConfig = {
  supabase_url: 'https://instanz.example',
  supabase_anon_key: 'anon',
  llm_provider: 'fake',
  max_upload_bytes: 1000,
  max_pages_per_pdf: 400,
};

function pdf(name = 'akte.pdf', groesse = 10): File {
  return new File([new Uint8Array(groesse)], name, { type: 'application/pdf' });
}

class ApiDouble {
  grenzenAufrufe = 0;
  hochgeladen: string[] = [];
  /* Als Erzeuger und nicht als fertige Zusage: Ein `Promise.reject(...)`, das
     schon bei der Zuweisung entsteht, hat bis zum `await` im Test niemanden,
     der es abfaengt -- Node meldet dann eine unbehandelte Abweisung, und
     Vitest warnt, der Lauf koenne falsch gruen sein. */
  grenzenAntwort: () => Promise<PublicConfig> = () => Promise.resolve(GRENZEN);

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve([]);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([]);
  }
  grenzen(): Promise<PublicConfig> {
    this.grenzenAufrufe += 1;
    return this.grenzenAntwort();
  }
  quelleHochladen(_nb: string, datei: File) {
    this.hochgeladen.push(datei.name);
    return { ergebnis: new Promise<Source>(() => undefined), abbrechen: () => undefined };
  }
}

type Fixture = ComponentFixture<Notizbuch>;

async function beruhigen(fixture: Fixture): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
  await fixture.whenStable();
}

async function seite(api: ApiDouble): Promise<Fixture> {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: Api, useValue: api },
    ],
  });
  const fixture = TestBed.createComponent(Notizbuch);
  fixture.componentRef.setInput('id', 'nb-1');
  fixture.detectChanges();
  await beruhigen(fixture);
  return fixture;
}

function el(fixture: Fixture, testid: string): HTMLElement | null {
  return fixture.nativeElement.querySelector(`[data-testid="${testid}"]`);
}

/** Stellt ein Ablegen auf einem Element nach. */
async function ablegen(fixture: Fixture, ziel: Element, dateien: File[]): Promise<void> {
  const ereignis = new Event('drop', { bubbles: true }) as Event & {
    dataTransfer: { files: File[] };
  };
  Object.defineProperty(ereignis, 'dataTransfer', { value: { files: dateien } });
  ziel.dispatchEvent(ereignis);
  await beruhigen(fixture);
}

describe('Der Weg zum Upload', () => {
  let api: ApiDouble;

  beforeEach(() => {
    TestBed.resetTestingModule();
    api = new ApiDouble();
  });

  it('öffnet den Dialog über die leere Ablagefläche', async () => {
    const fixture = await seite(api);
    expect(el(fixture, 'dialog-upload')).toBeNull();

    el(fixture, 'pdfs-waehlen')!.click();
    await beruhigen(fixture);

    expect(el(fixture, 'dialog-upload')).not.toBeNull();
    expect(el(fixture, 'dialog-upload')!.textContent).toContain('Berichte');
  });

  describe('Ziehen und Ablegen', () => {
    it('nimmt eine auf die Karte gezogene Datei an', async () => {
      const fixture = await seite(api);
      const karte = fixture.nativeElement.querySelector('#sources');

      await ablegen(fixture, karte, [pdf()]);

      expect(api.hochgeladen).toEqual(['akte.pdf']);
      // Der Dialog geht dabei auf: Sonst liefe der Upload unsichtbar, und ein
      // Fehlschlag haette keinen Ort, an dem er stehen koennte.
      expect(el(fixture, 'dialog-upload')).not.toBeNull();
    });

    it('nimmt mehrere Dateien auf einmal an', async () => {
      const fixture = await seite(api);
      const karte = fixture.nativeElement.querySelector('#sources');

      await ablegen(fixture, karte, [pdf('a.pdf'), pdf('b.pdf')]);

      expect(el(fixture, 'upload-liste')!.querySelectorAll('.upload-item')).toHaveLength(2);
    });

    it('markiert die Ablagefläche, solange etwas darüber hängt', async () => {
      const fixture = await seite(api);
      const karte = fixture.nativeElement.querySelector('#sources');

      karte.dispatchEvent(new Event('dragover', { bubbles: true }));
      await beruhigen(fixture);

      expect(el(fixture, 'keine-quellen')!.classList.contains('is-over')).toBe(true);

      karte.dispatchEvent(new Event('dragleave', { bubbles: true }));
      await beruhigen(fixture);

      expect(el(fixture, 'keine-quellen')!.classList.contains('is-over')).toBe(false);
    });
  });

  describe('die Größengrenze kommt vom Backend', () => {
    it('weist eine zu große Datei ab, ohne sie zu senden', async () => {
      const fixture = await seite(api);
      const karte = fixture.nativeElement.querySelector('#sources');

      await ablegen(fixture, karte, [pdf('riesig.pdf', 2000)]);

      expect(api.grenzenAufrufe).toBe(1);
      expect(api.hochgeladen).toEqual([]);
      expect(el(fixture, 'upload-liste')!.textContent).toContain('zu groß');
    });

    it('lädt im Zweifel trotzdem hoch, wenn die Grenze nicht zu erfahren ist', async () => {
      // Die Gegenrichtung waere schlimmer: Eine geratene Grenze wiese im
      // Zweifel eine Datei ab, die durchgegangen waere. Kommt die
      // Konfiguration nicht, entscheidet das Backend -- so wie vor Paket 3.
      api.grenzenAntwort = () => Promise.reject(new Error('kaputt'));
      const fixture = await seite(api);
      const karte = fixture.nativeElement.querySelector('#sources');

      await ablegen(fixture, karte, [pdf('riesig.pdf', 2000)]);

      expect(api.hochgeladen).toEqual(['riesig.pdf']);
    });
  });

  describe('der Dialog darf zu', () => {
    it('bricht wartende Uploads beim Schließen nicht ab', async () => {
      // Der Nutzer hat fuenf Dateien gewaehlt und macht den Dialog zu. Wuerden
      // die wartenden Zeilen dabei weggeraeumt, kaeme die Haelfte nie an --
      // und niemand saehe, dass sie fehlt.
      const fixture = await seite(api);
      const karte = fixture.nativeElement.querySelector('#sources');
      await ablegen(fixture, karte, [pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')]);

      el(fixture, 'upload-fertig')!.click();
      await beruhigen(fixture);
      el(fixture, 'pdfs-waehlen')!.click();
      await beruhigen(fixture);

      expect(el(fixture, 'upload-liste')!.querySelectorAll('.upload-item')).toHaveLength(3);
    });
  });
});
