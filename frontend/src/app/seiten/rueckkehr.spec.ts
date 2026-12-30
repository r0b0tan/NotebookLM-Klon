import { provideZonelessChangeDetection } from '@angular/core';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Api } from '../core/api';
import type { Message, Notebook, NotebookListItem, Source } from '../core/api-model';
import { ApiError } from '../core/fehler';
import { Verbindung } from '../core/verbindung';
import { Notizbuch } from './notizbuch';
import { Notizbuecher } from './notizbuecher';

/**
 * Was die Seiten nachholen, wenn der Server wieder da ist.
 *
 * Nach drei gescheiterten Statusabfragen gibt eine Seite auf. Raeumte die
 * Rueckkehr nur das Banner weg, stuende ein Dokument danach fuer immer auf
 * „wird verarbeitet": Es fragte niemand mehr nach, und es sagte auch niemand
 * mehr, dass etwas nicht stimmt.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Berichte',
  created_at: '2026-12-30T10:00:00Z',
  updated_at: '2026-12-30T10:00:00Z',
};

function quelle(status: Source['status']): Source {
  return {
    id: 'q-1',
    notebook_id: 'nb-1',
    filename: 'bericht.pdf',
    status,
    error_code: null,
    page_count: 3,
    byte_size: 4000,
    phase: null,
    phase_fertig: null,
    phase_gesamt: null,
    created_at: '2026-12-30T10:00:00Z',
  };
}

/** Ein Server, der sich abschalten laesst - samt der Meldung an `Verbindung`. */
class ApiDouble {
  da = true;
  stand: Source['status'] = 'processing';
  statusabfragen = 0;
  listenabrufe = 0;

  private antworten<T>(wert: T): Promise<T> {
    const verbindung = TestBed.inject(Verbindung);
    if (!this.da) {
      verbindung.netzwerkfehler();
      return Promise.reject(new ApiError(0, 'network_error', 'weg'));
    }
    verbindung.erfolg();
    return Promise.resolve(wert);
  }

  notebook(): Promise<Notebook> {
    return this.antworten(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return this.antworten([quelle(this.stand)]);
  }
  messages(): Promise<Message[]> {
    return this.antworten([]);
  }
  source(): Promise<Source> {
    this.statusabfragen += 1;
    return this.antworten(quelle(this.stand));
  }
  dateiUrl(): Promise<{ url: string }> {
    return this.antworten({ url: 'blob:q-1' });
  }
  notebooks(): Promise<NotebookListItem[]> {
    this.listenabrufe += 1;
    return this.antworten([
      { ...NOTIZBUCH, source_count: 0, source_preview: [], last_question_at: null },
    ]);
  }
}

async function warten<T>(fixture: ComponentFixture<T>, ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
}

function aufbauen<T>(typ: Type<T>, api: ApiDouble): ComponentFixture<T> {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: Api, useValue: api },
    ],
  });
  return TestBed.createComponent(typ);
}

function status(fixture: ComponentFixture<unknown>): string | null {
  return (
    fixture.nativeElement.querySelector('[data-testid="quelle-q-1"]')?.dataset['status'] ?? null
  );
}

describe('Wenn der Server zurueckkehrt', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('fragt das Notizbuch den Stand offener Dokumente wieder ab', async () => {
    const api = new ApiDouble();
    const fixture = aufbauen(Notizbuch, api);
    fixture.componentRef.setInput('id', 'nb-1');
    await warten(fixture, 1500);
    expect(status(fixture)).toBe('processing');

    api.da = false;
    await warten(fixture, 10_000);
    const aufgegeben = api.statusabfragen;
    await warten(fixture, 10_000);
    // Aufgegeben ist aufgegeben: Bis hierhin fragt niemand mehr.
    expect(api.statusabfragen).toBe(aufgegeben);

    api.da = true;
    api.stand = 'ready';
    TestBed.inject(Verbindung).erfolg();
    await warten(fixture, 1500);

    expect(status(fixture)).toBe('ready');
    // Und danach ist Ruhe: kein Weiterfragen nach einem fertigen Dokument.
    const zuletzt = api.statusabfragen;
    await warten(fixture, 10_000);
    expect(api.statusabfragen).toBe(zuletzt);
  });

  it('laedt ein Notizbuch, das gar nicht erst angekommen ist', async () => {
    const api = new ApiDouble();
    api.da = false;
    api.stand = 'ready';
    const fixture = aufbauen(Notizbuch, api);
    fixture.componentRef.setInput('id', 'nb-1');
    await warten(fixture, 100);
    expect(status(fixture)).toBeNull();

    api.da = true;
    TestBed.inject(Verbindung).erfolg();
    await warten(fixture, 100);
    expect(status(fixture)).toBe('ready');
  });

  it('laedt die Uebersicht nach, wenn sie gescheitert war, und sonst nicht', async () => {
    const api = new ApiDouble();
    api.da = false;
    const fixture = aufbauen(Notizbuecher, api);
    await warten(fixture, 100);
    expect(fixture.nativeElement.querySelector('[data-testid="listenfehler"]')).not.toBeNull();
    expect(api.listenabrufe).toBe(1);

    api.da = true;
    TestBed.inject(Verbindung).erfolg();
    await warten(fixture, 100);
    expect(fixture.nativeElement.querySelector('[data-testid="listenfehler"]')).toBeNull();
    expect(api.listenabrufe).toBe(2);

    // Eine Liste, die steht, wird bei der naechsten Stoerung nicht neu geholt.
    TestBed.inject(Verbindung).netzwerkfehler();
    TestBed.inject(Verbindung).erfolg();
    await warten(fixture, 100);
    expect(api.listenabrufe).toBe(2);
  });
});
