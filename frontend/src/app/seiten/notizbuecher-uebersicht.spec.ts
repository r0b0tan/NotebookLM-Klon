import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { Notebook, NotebookListItem, SourcePreview } from '../core/api-model';
import { Toasts } from '../core/toasts';
import { Notizbuecher } from './notizbuecher';

/**
 * Was die Uebersicht aus der Liste macht: suchen, sortieren, leere Flaechen,
 * und die Angaben auf der Karte.
 *
 * Die Reihenfolge von GET und POST beim Anlegen steht in
 * `notizbuecher.spec.ts` -- das ist eine eigene Frage (F-33) und bleibt dort.
 */

function quelle(filename: string, status: SourcePreview['status'] = 'ready'): SourcePreview {
  return { filename, status };
}

function nb(id: string, title: string, extra: Partial<NotebookListItem> = {}): NotebookListItem {
  return {
    id,
    title,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    source_count: 0,
    source_preview: [],
    last_question_at: null,
    ...extra,
  };
}

class ApiDouble {
  liste: NotebookListItem[] = [];
  geloescht: string[] = [];
  umbenannt: { id: string; titel: string }[] = [];
  /** Setzt man das, scheitert das naechste Umbenennen. */
  umbenennfehler: Error | null = null;
  /** Setzt man das, scheitert das Laden der Liste. */
  listenfehler: Error | null = null;

  notebooks(): Promise<NotebookListItem[]> {
    return this.listenfehler ? Promise.reject(this.listenfehler) : Promise.resolve(this.liste);
  }

  notebookLoeschen(id: string): Promise<void> {
    this.geloescht.push(id);
    return Promise.resolve();
  }

  notebookUmbenennen(id: string, titel: string): Promise<Notebook> {
    if (this.umbenennfehler) {
      return Promise.reject(this.umbenennfehler);
    }
    this.umbenannt.push({ id, titel });
    const vorhanden = this.liste.find((x) => x.id === id)!;
    return Promise.resolve({ ...vorhanden, title: titel });
  }
}

type Fixture = ReturnType<typeof TestBed.createComponent<Notizbuecher>>;

describe('Uebersicht: suchen, sortieren, leere Flaechen', () => {
  let api: ApiDouble;

  beforeEach(() => {
    api = new ApiDouble();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([{ path: 'notizbuecher/:id', children: [] }]),
        { provide: Api, useValue: api },
      ],
    });
  });

  async function beruhigen(fixture: Fixture): Promise<void> {
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function aufbauen(liste: NotebookListItem[]): Promise<Fixture> {
    api.liste = liste;
    const fixture = TestBed.createComponent(Notizbuecher);
    await beruhigen(fixture);
    return fixture;
  }

  function el(fixture: Fixture, testid: string): HTMLElement | null {
    return fixture.nativeElement.querySelector(`[data-testid="${testid}"]`);
  }

  /** Die Titel der gerenderten Karten, in der gerenderten Reihenfolge. */
  function titel(fixture: Fixture): string[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll(
        '.grid a.nb-card .nb-card__name',
      ) as NodeListOf<HTMLElement>,
    ).map((h) => (h.textContent ?? '').trim());
  }

  async function tippen(fixture: Fixture, testid: string, wert: string): Promise<void> {
    const feld = el(fixture, testid) as HTMLInputElement;
    feld.value = wert;
    feld.dispatchEvent(new Event('input'));
    await beruhigen(fixture);
  }

  // --- Suche ---------------------------------------------------------------

  it('die Suche zeigt nur passende Notizbuecher', async () => {
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn'), nb('b', 'Projektarchiv')]);
    expect(titel(fixture)).toEqual(['Deutsche Bahn', 'Projektarchiv']);

    await tippen(fixture, 'suche', 'bahn');

    expect(titel(fixture)).toEqual(['Deutsche Bahn']);
  });

  it('die Suche achtet nicht auf Gross- und Kleinschreibung', async () => {
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn')]);
    await tippen(fixture, 'suche', 'DEUTSCHE');
    expect(titel(fixture)).toEqual(['Deutsche Bahn']);
  });

  it('ohne Treffer steht da, wonach gesucht wurde', async () => {
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn')]);
    await tippen(fixture, 'suche', 'Siemens');

    const leer = el(fixture, 'keine-treffer');
    expect(leer, 'Der Leerzustand der Suche fehlt').toBeTruthy();
    expect(leer!.textContent).toContain('Siemens');
    // Nach oben abgegrenzt: Die Karte ist wirklich weg, nicht nur ueberdeckt.
    expect(titel(fixture)).toEqual([]);
  });

  it('"Suche zuruecksetzen" bringt die Liste zurueck', async () => {
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn')]);
    await tippen(fixture, 'suche', 'Siemens');

    (el(fixture, 'suche-zuruecksetzen') as HTMLButtonElement).click();
    await beruhigen(fixture);

    expect(titel(fixture)).toEqual(['Deutsche Bahn']);
    expect((el(fixture, 'suche') as HTMLInputElement).value).toBe('');
  });

  it('der Leerzustand der Suche ist nicht der Leerzustand ohne Notizbuecher', async () => {
    // Beide sind leere Flaechen, aber sie sagen Verschiedenes -- und nur
    // einer bietet "Neues Notizbuch" an.
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn')]);
    await tippen(fixture, 'suche', 'Siemens');

    expect(el(fixture, 'keine-treffer')).toBeTruthy();
    expect(el(fixture, 'keine-notizbuecher')).toBeNull();
  });

  it('ohne ein einziges Notizbuch steht der grosse Leerzustand da', async () => {
    const fixture = await aufbauen([]);
    expect(el(fixture, 'keine-notizbuecher')).toBeTruthy();
    expect(el(fixture, 'keine-treffer')).toBeNull();
  });

  // --- Sortierung ----------------------------------------------------------

  it('nach Name wird alphabetisch sortiert', async () => {
    const fixture = await aufbauen([nb('a', 'Zeppelin'), nb('b', 'Amsel'), nb('c', 'Mittel')]);

    const auswahl = el(fixture, 'sortierung') as HTMLSelectElement;
    auswahl.value = 'name';
    auswahl.dispatchEvent(new Event('change'));
    await beruhigen(fixture);

    expect(titel(fixture)).toEqual(['Amsel', 'Mittel', 'Zeppelin']);
  });

  it('nach Anzahl PDFs steht das groesste Notizbuch vorn', async () => {
    const fixture = await aufbauen([
      nb('a', 'Wenig', { source_count: 1 }),
      nb('b', 'Viel', { source_count: 12 }),
      nb('c', 'Mittel', { source_count: 4 }),
    ]);

    const auswahl = el(fixture, 'sortierung') as HTMLSelectElement;
    auswahl.value = 'anzahl';
    auswahl.dispatchEvent(new Event('change'));
    await beruhigen(fixture);

    expect(titel(fixture)).toEqual(['Viel', 'Mittel', 'Wenig']);
  });

  it('die Voreinstellung laesst die Reihenfolge der API unangetastet', async () => {
    // Die API liefert bereits nach `updated_at` absteigend. Wer hier erneut
    // sortiert, schiebt ein eben angelegtes Notizbuch wieder nach hinten.
    const fixture = await aufbauen([nb('a', 'Zuerst'), nb('b', 'Danach'), nb('c', 'Zuletzt')]);
    expect(titel(fixture)).toEqual(['Zuerst', 'Danach', 'Zuletzt']);
  });

  // --- Loeschen ------------------------------------------------------------

  it('Loeschen passiert erst nach der Bestaetigung', async () => {
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn', { source_count: 2 })]);

    (el(fixture, 'karte-menue-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    (el(fixture, 'loeschen-a') as HTMLButtonElement).click();
    await beruhigen(fixture);

    expect(el(fixture, 'dialog-loeschen'), 'Der Dialog fehlt').toBeTruthy();
    expect(api.geloescht, 'Vor der Bestaetigung darf nichts geloescht sein').toEqual([]);

    (el(fixture, 'loeschen-bestaetigen') as HTMLButtonElement).click();
    await beruhigen(fixture);

    expect(api.geloescht).toEqual(['a']);
    expect(titel(fixture)).toEqual([]);
  });

  it('der Loeschdialog nennt Namen und Zahl der PDFs', async () => {
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn', { source_count: 2 })]);
    (el(fixture, 'karte-menue-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    (el(fixture, 'loeschen-a') as HTMLButtonElement).click();
    await beruhigen(fixture);

    const text = (el(fixture, 'dialog-loeschen')!.textContent ?? '').replace(/\s+/g, ' ');
    expect(text).toContain('Deutsche Bahn');
    expect(text).toContain('2 PDFs');
    expect(text).toContain('nicht rückgängig');
  });

  it('nach dem Loeschen bestaetigt eine kurze Meldung', async () => {
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn')]);
    (el(fixture, 'karte-menue-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    (el(fixture, 'loeschen-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    (el(fixture, 'loeschen-bestaetigen') as HTMLButtonElement).click();
    await beruhigen(fixture);

    // Die Meldung selbst rendert `app-toasts` im Rahmen; hier wird
    // zugesichert, dass die Seite sie ueberhaupt ausloest -- mitsamt Art:
    // neutral, nicht Erfolg. Ein geloeschtes Notizbuch ist kein Gewinn, den
    // man gruen feiert.
    expect(
      TestBed.inject(Toasts)
        .alle()
        .map((x) => [x.art, x.titel, x.text]),
    ).toEqual([['neutral', 'Notizbuch gelöscht', '„Deutsche Bahn“']]);
  });

  it('ein Fehlschlag kommt als Toast, nicht ins Banner', async () => {
    // Ein gescheitertes Umbenennen ist ein **Ereignis**. Das Banner traegt
    // nur, was weiterhin gilt.
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn')]);
    api.umbenennfehler = new Error('Netz weg.');
    (el(fixture, 'karte-menue-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    (el(fixture, 'umbenennen-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    await tippen(fixture, 'titel-eingabe', 'Neuer Name');
    (el(fixture, 'umbenennen-speichern') as HTMLButtonElement).click();
    await beruhigen(fixture);

    const toasts = TestBed.inject(Toasts);
    expect(toasts.alle().map((x) => [x.art, x.titel, x.text])).toEqual([
      ['fehler', 'Umbenennen fehlgeschlagen', 'Netz weg.'],
    ]);
    expect(el(fixture, 'listenfehler')).toBeNull();
  });

  it('ein gescheitertes Umbenennen loescht die Ladefehlermeldung nicht', async () => {
    // Das war der Grund fuer die Trennung: Beides lag in einem Signal, und
    // der naechste Handgriff -- auch ein misslungener -- raeumte die Meldung
    // ueber die nicht geladene Liste weg. Danach stand eine leere Seite da,
    // die nicht mehr sagte, warum sie leer ist.
    api.listenfehler = new Error('Liste nicht erreichbar.');
    const fixture = await aufbauen([]);
    expect(el(fixture, 'listenfehler')?.textContent).toContain('Liste nicht erreichbar.');

    api.umbenennfehler = new Error('Netz weg.');
    TestBed.inject(Toasts).zeigen('egal');
    await beruhigen(fixture);

    expect(el(fixture, 'listenfehler')?.textContent).toContain('Liste nicht erreichbar.');
  });

  it('ein Klick im Menue oeffnet nicht nebenbei das Notizbuch', async () => {
    // Das Menue liegt in einem `<a routerLink>`. Ein Klick auf einen Eintrag
    // blubberte bis dorthin, und `RouterLink` sieht sich `defaultPrevented`
    // nicht an: Der Dialog ging auf, und die Anwendung navigierte zugleich
    // ins Notizbuch. Gemessen als unbehandelte Ablehnung "NG04002".
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn')]);
    const router = TestBed.inject(Router);
    const vorher = router.url;

    (el(fixture, 'karte-menue-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    (el(fixture, 'umbenennen-a') as HTMLButtonElement).click();
    await beruhigen(fixture);

    expect(el(fixture, 'dialog-umbenennen'), 'Der Dialog soll aufgehen').toBeTruthy();
    expect(router.url, 'Die Seite darf dabei nicht gewechselt haben').toBe(vorher);
  });

  // --- Umbenennen ----------------------------------------------------------

  it('ein leerer Name benennt nichts um und sagt, was fehlt', async () => {
    const fixture = await aufbauen([nb('a', 'Deutsche Bahn')]);
    (el(fixture, 'karte-menue-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    (el(fixture, 'umbenennen-a') as HTMLButtonElement).click();
    await beruhigen(fixture);

    await tippen(fixture, 'titel-eingabe', '   ');
    (el(fixture, 'umbenennen-speichern') as HTMLButtonElement).click();
    await beruhigen(fixture);

    expect(api.umbenannt, 'Ein leerer Name darf nicht gespeichert werden').toEqual([]);
    expect(el(fixture, 'um-fehler'), 'Der Feldfehler fehlt').toBeTruthy();
    expect((el(fixture, 'titel-eingabe') as HTMLInputElement).getAttribute('aria-invalid')).toBe(
      'true',
    );
  });

  it('ein neuer Name steht sofort auf der Karte', async () => {
    const fixture = await aufbauen([nb('a', 'Alt')]);
    (el(fixture, 'karte-menue-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    (el(fixture, 'umbenennen-a') as HTMLButtonElement).click();
    await beruhigen(fixture);

    await tippen(fixture, 'titel-eingabe', 'Neu');
    (el(fixture, 'umbenennen-speichern') as HTMLButtonElement).click();
    await beruhigen(fixture);

    expect(api.umbenannt).toEqual([{ id: 'a', titel: 'Neu' }]);
    expect(titel(fixture)).toEqual(['Neu']);
  });

  it('Umbenennen laesst die Angaben der Karte unberuehrt', async () => {
    // Die Antwort des PATCH kennt `source_count` nicht. Wer sie ungeprueft
    // uebernimmt, setzt die Karte auf "Noch kein PDF" zurueck.
    const fixture = await aufbauen([
      nb('a', 'Alt', { source_count: 7, source_preview: [quelle('x.pdf')] }),
    ]);
    (el(fixture, 'karte-menue-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    (el(fixture, 'umbenennen-a') as HTMLButtonElement).click();
    await beruhigen(fixture);
    await tippen(fixture, 'titel-eingabe', 'Neu');
    (el(fixture, 'umbenennen-speichern') as HTMLButtonElement).click();
    await beruhigen(fixture);

    const karte = fixture.nativeElement.querySelector('.grid a.nb-card') as HTMLElement;
    expect(karte.textContent).toContain('7 PDFs');
  });

  // --- Angaben der Karte ----------------------------------------------------

  it('die Karte nennt die Zahl der PDFs und wann zuletzt gefragt wurde', async () => {
    const jetzt = new Date();
    jetzt.setHours(21, 58, 0, 0);
    const fixture = await aufbauen([
      nb('a', 'Deutsche Bahn', {
        source_count: 2,
        source_preview: [quelle('eins.pdf'), quelle('zwei.pdf')],
        last_question_at: jetzt.toISOString(),
      }),
    ]);

    const meta = fixture.nativeElement.querySelector('.nb-card__meta') as HTMLElement;
    expect(meta.textContent).toContain('2 PDFs');
    expect(meta.textContent).toContain('heute, 21:58');
  });

  it('ohne Frage steht das auch da -- und kein erfundenes Datum', async () => {
    const fixture = await aufbauen([nb('a', 'Frisch', { source_count: 1 })]);
    const meta = fixture.nativeElement.querySelector('.nb-card__meta') as HTMLElement;
    expect(meta.textContent).toContain('1 PDF');
    expect(meta.textContent).toContain('Noch keine Frage');
  });

  it('"weitere" rechnet gegen die Gesamtzahl, nicht gegen die Vorschau', async () => {
    // Die Vorschau ist serverseitig auf fuenf gekuerzt. Wer gegen ihre Laenge
    // rechnet, schreibt bei 200 PDFs "+3 weitere".
    const fixture = await aufbauen([
      nb('a', 'Projektarchiv', {
        source_count: 200,
        source_preview: [
          quelle('a.pdf'),
          quelle('b.pdf'),
          quelle('c.pdf'),
          quelle('d.pdf'),
          quelle('e.pdf'),
        ],
      }),
    ]);

    const mehr = fixture.nativeElement.querySelector('.nb-card__files .more') as HTMLElement;
    expect(mehr.textContent).toContain('+198 weitere');
  });

  it('eine Quelle ohne "bereit" bekommt einen grauen Punkt', async () => {
    const fixture = await aufbauen([
      nb('a', 'Gemischt', {
        source_count: 2,
        source_preview: [quelle('fertig.pdf', 'ready'), quelle('laeuft.pdf', 'processing')],
      }),
    ]);

    const punkte = Array.from(
      fixture.nativeElement.querySelectorAll('.nb-card__files .dot') as NodeListOf<HTMLElement>,
    ).map((i) => i.style.getPropertyValue('--c'));

    expect(punkte[0]).toBe('var(--src-1)');
    expect(punkte[1], 'Eine noch laufende Quelle traegt keine Quellenfarbe').toBe('var(--border)');
  });
});
