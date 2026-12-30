import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Source } from '../core/api-model';
import { Fenster } from '../core/fenster';
import { ChatKarte } from './chat-karte';

/**
 * Nach der Antwort steht der Cursor wieder im Fragefeld.
 *
 * Solange die Antwort laeuft, ist das Feld gesperrt, und ein gesperrtes Feld
 * verliert den Fokus. Vorher bekam er ihn nicht zurueck: Wer nachhaken wollte,
 * musste nach jeder Antwort erst wieder ins Feld klicken.
 */

const QUELLE = { id: 'q-1', filename: 'a.pdf', status: 'ready' } as Source;

type Fixture = ComponentFixture<ChatKarte>;

async function aufbauen(schmal = false): Promise<Fixture> {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  TestBed.inject(Fenster).setzenFuerTest(schmal);
  const fixture = TestBed.createComponent(ChatKarte);
  fixture.componentRef.setInput('verlauf', []);
  fixture.componentRef.setInput('quellen', [QUELLE]);
  fixture.componentRef.setInput('spektrum', 'red');
  await fixture.whenStable();
  return fixture;
}

/** Eine Frage und ihre Antwort, aus Sicht der Karte. */
async function runde(fixture: Fixture, dazwischen?: () => void): Promise<void> {
  fixture.componentRef.setInput('fragt', true);
  await fixture.whenStable();
  // Der Browser nimmt einem gesperrten Feld den Fokus, jsdom nicht.
  (document.activeElement as HTMLElement | null)?.blur();
  dazwischen?.();
  fixture.componentRef.setInput('fragt', false);
  await fixture.whenStable();
}

function imFeld(): boolean {
  return (document.activeElement as HTMLElement | null)?.dataset['testid'] === 'frage';
}

describe('Der Fokus nach einer Antwort', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    (document.activeElement as HTMLElement | null)?.blur();
  });

  it('kehrt ins Fragefeld zurueck, auch beim zweiten Mal', async () => {
    const fixture = await aufbauen();
    await runde(fixture);
    expect(imFeld()).toBe(true);
    await runde(fixture);
    expect(imFeld()).toBe(true);
  });

  it('draengt sich beim Oeffnen nicht auf', async () => {
    await aufbauen();
    expect(imFeld()).toBe(false);
  });

  it('nimmt ihn niemandem weg, der inzwischen woanders ist', async () => {
    const fixture = await aufbauen();
    const anderswo = document.createElement('button');
    document.body.append(anderswo);

    await runde(fixture, () => anderswo.focus());

    expect(document.activeElement).toBe(anderswo);
    anderswo.remove();
  });

  it('bleibt auf schmalen Geraeten weg', async () => {
    // Dort oeffnet ein Fokus die Bildschirmtastatur - und die verdeckt genau
    // die Antwort, auf die der Nutzer gewartet hat.
    const fixture = await aufbauen(true);
    await runde(fixture);
    expect(imFeld()).toBe(false);
  });
});
