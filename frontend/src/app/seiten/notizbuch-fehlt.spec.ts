import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { Answer, Message, Notebook, Source } from '../core/api-model';
import { ApiError } from '../core/fehler';
import { UploadAbgebrochen } from '../core/hochladen';
import { Toasts } from '../core/toasts';
import { Notizbuch } from './notizbuch';

/**
 * Das Notizbuch, das es nicht mehr gibt.
 *
 * Beobachtet von Christoph: Ein Tab stand noch auf einem geloeschten Notizbuch.
 * Die Seite zeigte „Nicht gefunden." und darunter die vollstaendige Ansicht
 * samt Upload. Zweimal drei Berichte gingen an eine Adresse, die es nicht gab,
 * und scheiterten einzeln (F-54).
 *
 * Zugesichert sind beide Wege dorthin: Das Notizbuch fehlt schon beim Laden,
 * oder es verschwindet, waehrend die Seite offen steht.
 */

const QUELLE: Source = {
  id: 'q-1',
  notebook_id: 'nb-1',
  filename: 'bericht.pdf',
  status: 'ready',
  error_code: null,
  page_count: 3,
  byte_size: 4000,
  phase: null,
  phase_fertig: null,
  phase_gesamt: null,
  created_at: '2026-12-31T10:00:00Z',
};

const nichtGefunden = () => new ApiError(404, 'not_found', 'Nicht gefunden.');

class ApiDouble {
  /** Notizbuecher, die der Server nicht mehr kennt. */
  readonly geloescht = new Set<string>();
  ladefehler: Error | null = null;
  uploads = 0;
  /** Haelt Uploads offen, bis der Test sie enden laesst. */
  uploadsOffenHalten = false;
  abgebrochen = 0;
  uploadScheitern: (fehler: Error) => void = () => undefined;
  /** Die Antwort auf die Frage nach der Obergrenze. */
  grenze: Promise<{ max_upload_bytes: number }> = Promise.resolve({ max_upload_bytes: 26_214_400 });

  private antwort<T>(id: string, wert: T): Promise<T> {
    if (this.ladefehler) {
      return Promise.reject(this.ladefehler);
    }
    return this.geloescht.has(id) ? Promise.reject(nichtGefunden()) : Promise.resolve(wert);
  }

  notebook(id: string): Promise<Notebook> {
    return this.antwort(id, {
      id,
      title: 'Berichte',
      created_at: '2026-12-31T10:00:00Z',
      updated_at: '2026-12-31T10:00:00Z',
    });
  }
  sources(id: string): Promise<Source[]> {
    return this.antwort(id, [QUELLE]);
  }
  messages(id: string): Promise<Message[]> {
    return this.antwort(id, []);
  }
  fragen(id: string): Promise<Answer> {
    return this.antwort(id, {} as Answer);
  }
  quelleHochladen(id: string): { ergebnis: Promise<Source>; abbrechen: () => void } {
    this.uploads += 1;
    if (this.uploadsOffenHalten) {
      const ergebnis = new Promise<Source>((_, ablehnen) => (this.uploadScheitern = ablehnen));
      const scheitern = this.uploadScheitern;
      return {
        ergebnis,
        abbrechen: () => {
          this.abgebrochen += 1;
          scheitern(new UploadAbgebrochen());
        },
      };
    }
    return { ergebnis: this.antwort(id, QUELLE), abbrechen: () => undefined };
  }
  grenzen(): Promise<{ max_upload_bytes: number }> {
    return this.grenze;
  }
  dateiUrl(): Promise<{ url: string }> {
    // Der Betrachter gehoert nicht hierher und soll keine Datei holen.
    return new Promise(() => undefined);
  }
}

const pdf = (name: string) => new File(['%PDF-'], name, { type: 'application/pdf' });

/** Die Stellen der Komponente, die sonst nur die Vorlage aufruft. */
interface Innen {
  dateienAnnehmen(dateien: File[]): Promise<void>;
  fragen(inhalt: string): Promise<void>;
  vollbildUmschalten(bereich: 'chat' | 'sources'): void;
}

describe('Ein Notizbuch, das es nicht mehr gibt', () => {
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

  async function beruhigen(fixture: ComponentFixture<Notizbuch>): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 0));
      fixture.detectChanges();
      await fixture.whenStable();
    }
  }

  async function seite(): Promise<ComponentFixture<Notizbuch>> {
    const fixture = TestBed.createComponent(Notizbuch);
    fixture.componentRef.setInput('id', 'nb-1');
    fixture.detectChanges();
    await beruhigen(fixture);
    return fixture;
  }

  const innen = (fixture: ComponentFixture<Notizbuch>) =>
    fixture.componentInstance as unknown as Innen;
  const finde = (fixture: ComponentFixture<Notizbuch>, auswahl: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(auswahl);

  /** Der Hinweis steht da, und nichts, womit man weiterarbeiten koennte. */
  function erwarteNurHinweis(fixture: ComponentFixture<Notizbuch>): void {
    expect(finde(fixture, '[data-testid="notizbuch-fehlt"]')).not.toBeNull();
    expect(finde(fixture, '[data-testid="zur-uebersicht"]')?.getAttribute('href')).toBe(
      '/notizbuecher',
    );
    expect(finde(fixture, '.workspace')).toBeNull();
    expect(finde(fixture, 'app-upload-dialog')).toBeNull();
    expect(finde(fixture, '[data-testid="seitenfehler"]')).toBeNull();
  }

  it('bietet beim Laden keinen Upload an, sondern den Weg zur Uebersicht', async () => {
    api.geloescht.add('nb-1');
    const fixture = await seite();

    erwarteNurHinweis(fixture);
    expect(finde(fixture, '[role="alert"]')?.textContent).toContain('gibt es nicht');
  });

  it('laesst die Ansicht bei jedem anderen Fehler stehen', async () => {
    // Nach oben abgegrenzt: Ein ueberlasteter Server ist kein geloeschtes
    // Notizbuch. Wer hier „gibt es nicht" liest, haelt seine Daten fuer weg.
    api.ladefehler = new ApiError(500, 'unknown', 'Unerwarteter Fehler.');
    const fixture = await seite();

    expect(finde(fixture, '[data-testid="notizbuch-fehlt"]')).toBeNull();
    expect(finde(fixture, '.workspace')).not.toBeNull();
    expect(finde(fixture, '[data-testid="seitenfehler"]')).not.toBeNull();
  });

  it('bricht den Upload nach der ersten Datei ab, wenn es inzwischen geloescht ist', async () => {
    const fixture = await seite();
    expect(finde(fixture, '.workspace')).not.toBeNull();

    api.geloescht.add('nb-1');
    await innen(fixture).dateienAnnehmen([pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')]);
    await beruhigen(fixture);

    expect(api.uploads).toBe(1);
    erwarteNurHinweis(fixture);
  });

  it('sagt es auch nach einer Frage, ohne zusaetzlichen Toast', async () => {
    const fixture = await seite();

    api.geloescht.add('nb-1');
    await innen(fixture).fragen('Wie hoch ist der Umsatz?');
    await beruhigen(fixture);

    erwarteNurHinweis(fixture);
    expect(TestBed.inject(Toasts).alle()).toHaveLength(0);
  });

  it('gibt nach einer Frage ins Leere auch die wartenden Uploads auf', async () => {
    // Der Upload-Dialog ist dann weg, und mit ihm jeder Knopf zum Abbrechen.
    const fixture = await seite();
    api.uploadsOffenHalten = true;
    await innen(fixture).dateienAnnehmen([pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')]);
    await beruhigen(fixture);
    expect(api.uploads).toBe(1);

    api.geloescht.add('nb-1');
    await innen(fixture).fragen('Wie hoch ist der Umsatz?');
    // Endet die laufende Datei anders als mit 404, rueckte sonst die naechste nach.
    api.uploadScheitern(new ApiError(502, 'upload_failed', 'Ging nicht.'));
    await beruhigen(fixture);

    expect(api.uploads).toBe(1);
    expect(api.abgebrochen).toBe(1);
    erwarteNurHinweis(fixture);

    // Der Dialog darf im naechsten Notizbuch nicht von selbst wieder aufgehen.
    fixture.componentRef.setInput('id', 'nb-2');
    fixture.detectChanges();
    await beruhigen(fixture);
    expect(finde(fixture, '.workspace')).not.toBeNull();
    expect(finde(fixture, 'app-upload-dialog')).toBeNull();
  });

  it('beginnt keinen Upload, wenn es waehrend der Auswahl verschwindet', async () => {
    // Zwischen Auswahl und erstem Upload liegt die Frage nach der Obergrenze.
    const fixture = await seite();
    let antworten: () => void = () => undefined;
    api.grenze = new Promise((fertig) => {
      antworten = () => fertig({ max_upload_bytes: 26_214_400 });
    });
    const auswahl = innen(fixture).dateienAnnehmen([pdf('a.pdf')]);

    api.geloescht.add('nb-1');
    await innen(fixture).fragen('Wie hoch ist der Umsatz?');
    antworten();
    await auswahl;
    await beruhigen(fixture);

    expect(api.uploads).toBe(0);
    erwarteNurHinweis(fixture);
  });

  it('nimmt den Schleier des Vollbilds mit weg', async () => {
    // Er haengt am `body` und bliebe sonst ueber dem Hinweis liegen.
    const fixture = await seite();
    innen(fixture).vollbildUmschalten('chat');
    await beruhigen(fixture);
    expect(document.body.classList.contains('has-fullscreen')).toBe(true);

    api.geloescht.add('nb-1');
    await innen(fixture).fragen('Wie hoch ist der Umsatz?');
    await beruhigen(fixture);

    expect(document.body.classList.contains('has-fullscreen')).toBe(false);
  });

  it('zeigt das naechste Notizbuch wieder ganz normal', async () => {
    api.geloescht.add('nb-1');
    const fixture = await seite();

    fixture.componentRef.setInput('id', 'nb-2');
    fixture.detectChanges();
    await beruhigen(fixture);

    expect(finde(fixture, '[data-testid="notizbuch-fehlt"]')).toBeNull();
    expect(finde(fixture, '.workspace')).not.toBeNull();
  });
});
