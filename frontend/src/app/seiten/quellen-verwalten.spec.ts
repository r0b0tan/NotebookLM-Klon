import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Api } from '../core/api';
import type { Message, Notebook, SignedUrl, Source } from '../core/api-model';
import { Toasts } from '../core/toasts';
import { Notizbuch } from './notizbuch';

/**
 * Quellen verwalten: umbenennen, erneut verarbeiten, herunterladen, entfernen.
 *
 * Geprueft wird an der ganzen Seite und nicht an der Dialogkomponente allein:
 * Die Dialoge sagen nichts zu, sie melden. Was wirklich zugesichert ist --
 * dass die Liste danach stimmt, dass der Betrachter keine entfernte Datei mehr
 * zeigt, dass eine Bestaetigung erscheint -- entsteht erst im Zusammenspiel.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Berichte',
  created_at: '2026-12-30T10:00:00Z',
  updated_at: '2026-12-30T10:00:00Z',
};

function quelle(felder: Partial<Source> = {}): Source {
  return {
    id: 'q-1',
    notebook_id: 'nb-1',
    filename: 'bericht.pdf',
    status: 'ready',
    error_code: null,
    page_count: 318,
    byte_size: 24_100_000,
    phase: null,
    phase_fertig: null,
    phase_gesamt: null,
    created_at: '2026-12-30T10:00:00Z',
    ...felder,
  };
}

class ApiDouble {
  quellen: Source[] = [quelle()];
  entfernt: string[] = [];
  umbenannt: { id: string; name: string }[] = [];
  erneut: string[] = [];
  dateiAufrufe: { id: string; download: boolean }[] = [];

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve([...this.quellen]);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([]);
  }
  source(id: string): Promise<Source> {
    return Promise.resolve(this.quellen.find((q) => q.id === id) ?? quelle());
  }
  quelleEntfernen(id: string): Promise<void> {
    this.entfernt.push(id);
    return Promise.resolve();
  }
  quelleUmbenennen(id: string, filename: string): Promise<Source> {
    this.umbenannt.push({ id, name: filename });
    return Promise.resolve(quelle({ id, filename }));
  }
  quelleErneutVerarbeiten(id: string): Promise<Source> {
    this.erneut.push(id);
    return Promise.resolve(quelle({ id, status: 'pending', error_code: null }));
  }
  dateiUrl(id: string, download = false): Promise<SignedUrl> {
    this.dateiAufrufe.push({ id, download });
    return Promise.resolve({ url: `https://speicher.example/${id}`, expires_in: 300 });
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

async function klick(fixture: Fixture, testid: string): Promise<void> {
  el(fixture, testid)!.click();
  await beruhigen(fixture);
}

/** Oeffnet "Quellen verwalten" ueber das Auslappen-Symbol im Kartenkopf. */
async function verwaltenOeffnen(fixture: Fixture): Promise<void> {
  await klick(fixture, 'quellen-verwalten');
}

describe('Quellen verwalten', () => {
  let api: ApiDouble;

  beforeEach(() => {
    TestBed.resetTestingModule();
    api = new ApiDouble();
  });

  describe('die Liste', () => {
    it('nennt Seitenzahl und Groesse einer bereiten Quelle', async () => {
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);

      expect(el(fixture, 'angabe-q-1')?.textContent).toContain('318 Seiten');
      expect(el(fixture, 'angabe-q-1')?.textContent).toContain('24,1 MB');
    });

    it('zaehlt die PDFs', async () => {
      api.quellen = [quelle(), quelle({ id: 'q-2' })];
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);

      expect(el(fixture, 'verwalten-anzahl')?.textContent).toContain('2 PDFs');
    });

    it('nennt bei einer gescheiterten Quelle Grund und naechsten Schritt', async () => {
      api.quellen = [quelle({ status: 'failed', error_code: 'no_extractable_text' })];
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);

      const angabe = el(fixture, 'angabe-q-1')!;
      expect(angabe.textContent).toContain('Kein auslesbarer Text');
      expect(angabe.textContent).toContain('Bitte ein PDF mit auslesbarem Text hochladen.');
      // Die Referenz faerbt diese Zeile; ohne die Klasse sieht sie aus wie
      // eine beliebige Zusatzangabe.
      expect(angabe.classList.contains('src-row__meta--error')).toBe(true);
    });

    it('zeigt den Fortschritt einer laufenden Verarbeitung', async () => {
      api.quellen = [
        quelle({ status: 'processing', phase: 'lesen', phase_fertig: 84, phase_gesamt: 318 }),
      ];
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);

      expect(el(fixture, 'angabe-q-1')?.textContent).toContain('Seite 84 von 318');
    });

    it('gibt die Quellenfarbe erst einer bereiten Quelle', async () => {
      // So sagt es die Referenz ausdruecklich. Eine Quelle, die noch nicht
      // antwortet, soll nicht schon mitreden wie eine, die es tut.
      api.quellen = [quelle({ status: 'processing' })];
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);

      const punkt = fixture.nativeElement.querySelector('[data-testid="zeile-q-1"] .dot');
      expect(punkt.style.getPropertyValue('--c')).toBe('var(--border)');
    });
  });

  describe('erneut verarbeiten', () => {
    it('bietet den Knopf nur an, wenn ein zweiter Versuch etwas aendern kann', async () => {
      api.quellen = [quelle({ status: 'failed', error_code: 'ingestion_interrupted' })];
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);

      await klick(fixture, 'erneut-q-1');

      expect(api.erneut).toEqual(['q-1']);
    });

    it('bietet ihn bei einem dauerhaften Fehler gar nicht erst an', async () => {
      // Ein Dokument ohne auslesbaren Text hat beim zweiten Versuch immer noch
      // keinen. Das Backend weist das mit 409 ab -- der Knopf waere ein
      // Versprechen, das niemand halten kann.
      api.quellen = [quelle({ status: 'failed', error_code: 'no_extractable_text' })];
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);

      expect(el(fixture, 'erneut-q-1')).toBeNull();
    });

    it('schliesst bei Esc nur das Menue, nicht den ganzen Dialog', async () => {
      // Beide horchen auf `document`, und dort entscheidet die Reihenfolge der
      // Anmeldung, nicht die Verschachtelung. Der Dialog entsteht zuerst --
      // ohne Gegenmassnahme nahm sein Horcher das Esc zuerst und raeumte Menue
      // und Dialog zugleich weg. Gefunden am 2026-12-30 im Abgleich.
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);
      await klick(fixture, 'menue-q-1');
      expect(fixture.nativeElement.querySelector('.menu')).not.toBeNull();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await beruhigen(fixture);

      expect(fixture.nativeElement.querySelector('.menu')).toBeNull();
      expect(el(fixture, 'dialog-verwalten')).not.toBeNull();

      // Und das zweite Esc schliesst dann den Dialog.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await beruhigen(fixture);

      expect(el(fixture, 'dialog-verwalten')).toBeNull();
    });

    it('laesst eine gescheiterte Quelle trotzdem entfernen', async () => {
      // Sonst waere sie nicht mehr wegzubekommen: In der Referenz steht in der
      // Fehlerzeile nur der Knopf, und das Menue fehlt.
      api.quellen = [quelle({ status: 'failed', error_code: 'ingestion_interrupted' })];
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);

      expect(el(fixture, 'menue-q-1')).not.toBeNull();
    });
  });

  describe('umbenennen', () => {
    async function dialogOeffnen(fixture: Fixture): Promise<void> {
      await klick(fixture, 'menue-q-1');
      await klick(fixture, 'umbenennen-q-1');
    }

    it('speichert den neuen Namen und bestaetigt ihn', async () => {
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);
      await dialogOeffnen(fixture);

      const feld = el(fixture, 'quelle-name') as HTMLInputElement;
      expect(feld.value).toBe('bericht.pdf');
      feld.value = 'Geschäftsbericht 2024.pdf';
      feld.dispatchEvent(new Event('input'));
      await beruhigen(fixture);

      await klick(fixture, 'quelle-speichern');

      expect(api.umbenannt).toEqual([{ id: 'q-1', name: 'Geschäftsbericht 2024.pdf' }]);
      // Am Dienst und nicht am DOM: Die Bestaetigungen zeichnet `app.ts`
      // ausserhalb dieser Seite, damit sie beim Seitenwechsel nicht
      // verschwinden.
      // Erfolg: Der Titel sagt, was passiert ist, der Zusatz nennt die Datei.
      expect(
        TestBed.inject(Toasts)
          .alle()
          .map((t) => [t.art, t.titel, t.text]),
      ).toEqual([['erfolg', 'Quelle gespeichert', '„Geschäftsbericht 2024.pdf“']]);
    });

    it('weist einen Namen aus lauter Leerzeichen ab, ohne den Server zu fragen', async () => {
      // Erst trimmen, dann pruefen -- dieselbe Reihenfolge wie in der Tabelle
      // (`length(btrim(filename))`). Sonst antwortet die Datenbank mit 23514,
      // und der Nutzer liest "Unerwarteter Fehler" (F-38).
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);
      await dialogOeffnen(fixture);

      const feld = el(fixture, 'quelle-name') as HTMLInputElement;
      feld.value = '   ';
      feld.dispatchEvent(new Event('input'));
      await beruhigen(fixture);

      await klick(fixture, 'quelle-speichern');

      expect(api.umbenannt).toEqual([]);
      expect(el(fixture, 'quelle-name-fehler')?.textContent).toContain(
        'Bitte gib einen Namen ein.',
      );
      expect(feld.getAttribute('aria-invalid')).toBe('true');
    });

    it('schickt den Namen getrimmt ab', async () => {
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);
      await dialogOeffnen(fixture);

      const feld = el(fixture, 'quelle-name') as HTMLInputElement;
      feld.value = '  Bericht.pdf  ';
      feld.dispatchEvent(new Event('input'));
      await beruhigen(fixture);

      await klick(fixture, 'quelle-speichern');

      expect(api.umbenannt).toEqual([{ id: 'q-1', name: 'Bericht.pdf' }]);
    });
  });

  describe('entfernen', () => {
    async function dialogOeffnen(fixture: Fixture): Promise<void> {
      await klick(fixture, 'menue-q-1');
      await klick(fixture, 'entfernen-q-1');
    }

    it('fragt vorher nach und nennt dabei die Datei', async () => {
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);
      await dialogOeffnen(fixture);

      const dialog = el(fixture, 'dialog-quelle-entfernen')!;
      expect(dialog.textContent).toContain('bericht.pdf');
      // Der Satz, den das Schema einhaelt: chunks per cascade weg, citations
      // per set null erhalten.
      expect(dialog.textContent).toContain('Der bisherige Chat bleibt.');
      expect(dialog.getAttribute('role')).toBe('alertdialog');
      expect(api.entfernt).toEqual([]);
    });

    it('nimmt bei Esc nur die Rueckfrage zurueck, nicht auch die Liste', async () => {
      // Zwei Dialoge uebereinander, beide horchen auf `document`: Ohne
      // Gegenmassnahme raeumte ein einziges Esc beide weg. Der Nutzer wollte
      // nur das Loeschen zuruecknehmen und stand wieder in der Ansicht.
      // Gefunden am 2026-12-30 im Abgleich.
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);
      await dialogOeffnen(fixture);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await beruhigen(fixture);

      expect(el(fixture, 'dialog-quelle-entfernen')).toBeNull();
      expect(el(fixture, 'dialog-verwalten')).not.toBeNull();
      expect(api.entfernt).toEqual([]);
    });

    it('entfernt erst auf Bestaetigung und nimmt die Zeile aus der Liste', async () => {
      const fixture = await seite(api);
      await verwaltenOeffnen(fixture);
      await dialogOeffnen(fixture);

      await klick(fixture, 'quelle-entfernen-bestaetigen');

      expect(api.entfernt).toEqual(['q-1']);
      expect(el(fixture, 'zeile-q-1')).toBeNull();
      // Neutral, nicht Erfolg: Loeschen ist kein Gewinn, den man feiert --
      // so haelt es auch die Referenz ("Notizbuch geloescht").
      expect(
        TestBed.inject(Toasts)
          .alle()
          .map((t) => [t.art, t.titel, t.text]),
      ).toEqual([['neutral', 'Quelle entfernt', 'bericht.pdf']]);
    });

    it('raeumt den Betrachter, wenn die entfernte Quelle darin stand', async () => {
      // Eine einzelne bereite Quelle waehlt die Seite von sich aus. Bliebe die
      // Signed URL stehen, zeigte der Betrachter danach eine Datei, die es
      // nicht mehr gibt -- und beim naechsten Laden einen Fehler.
      const fixture = await seite(api);
      expect(el(fixture, 'pdf-viewer')).not.toBeNull();

      await verwaltenOeffnen(fixture);
      await dialogOeffnen(fixture);
      await klick(fixture, 'quelle-entfernen-bestaetigen');

      expect(el(fixture, 'pdf-viewer')).toBeNull();
    });
  });

  describe('herunterladen', () => {
    it('holt eine eigene URL mit Dateinamen, nicht die des Betrachters', async () => {
      // Ohne `download` traegt die URL kein Content-Disposition, und der
      // Browser zeigt die Datei an, statt sie zu speichern: Das
      // `download`-Attribut gilt bei fremder Herkunft nicht.
      const fixture = await seite(api);
      const klickAufAnker = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);

      await verwaltenOeffnen(fixture);
      await klick(fixture, 'menue-q-1');
      await klick(fixture, 'herunterladen-q-1');

      expect(api.dateiAufrufe).toContainEqual({ id: 'q-1', download: true });
      expect(klickAufAnker).toHaveBeenCalledTimes(1);
      klickAufAnker.mockRestore();
    });
  });
});
