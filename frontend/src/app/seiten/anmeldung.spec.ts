import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ANMELDUNG_FEHLGESCHLAGEN, Auth } from '../core/auth';
import { Anmeldung } from './anmeldung';

/**
 * Die Anmeldeseite in Spectrum Glow.
 *
 * Geprueft wird, was die Referenz an Verhalten vorgibt: leere Felder werden
 * vor dem Absenden abgefangen und einzeln benannt, der Fokus springt in das
 * erste leere, eine Eingabe loescht die Markierung wieder, das Passwort laesst
 * sich sichtbar machen, und ein Fehlschlag steht als Banner im Formular.
 */

class AuthDouble {
  versuche: Array<{ email: string; passwort: string }> = [];
  fehler: Error | null = null;

  async anmelden(email: string, passwort: string): Promise<void> {
    this.versuche.push({ email, passwort });
    if (this.fehler) {
      throw this.fehler;
    }
  }
}

type Fixture = ComponentFixture<Anmeldung>;

async function beruhigen(fixture: Fixture): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
  await fixture.whenStable();
}

async function seite(auth: AuthDouble, weiter: string | null = null): Promise<Fixture> {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      // Mit echter Route: Sonst weist der Router jeden Sprung ab, und der
      // Test prueft an einem Fehlschlag entlang, den es nur im Test gibt.
      provideRouter([{ path: 'notizbuecher', children: [] }]),
      { provide: Auth, useValue: auth },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: new Map([['weiter', weiter]]) } },
      },
    ],
  });
  const fixture = TestBed.createComponent(Anmeldung);
  fixture.detectChanges();
  await beruhigen(fixture);
  return fixture;
}

function el<T extends HTMLElement>(fixture: Fixture, testid: string): T | null {
  return fixture.nativeElement.querySelector(`[data-testid="${testid}"]`);
}

async function tippen(fixture: Fixture, testid: string, wert: string): Promise<void> {
  const feld = el<HTMLInputElement>(fixture, testid)!;
  feld.value = wert;
  feld.dispatchEvent(new Event('input'));
  await beruhigen(fixture);
}

/** Steht die Meldung unter dem Feld wirklich da?
 *
 * Nicht ueber `textContent` pruefen: Die beiden `.field__error` bleiben wie in
 * der Referenz immer im Baum und werden nur versteckt -- sonst zeigte
 * `aria-describedby` auf eine Kennung, die es nicht gibt. Eine Zusicherung auf
 * den Text waere deshalb schon vor dem ersten Absenden erfuellt.
 */
function meldungSichtbar(fixture: Fixture, kennung: string): boolean {
  const span: HTMLElement | null = fixture.nativeElement.querySelector(`#${kennung}`);
  return span !== null && !span.hidden;
}

async function absenden(fixture: Fixture): Promise<void> {
  el<HTMLFormElement>(fixture, 'anmeldeformular')!.dispatchEvent(
    new Event('submit', { bubbles: true, cancelable: true }),
  );
  await beruhigen(fixture);
}

describe('Anmeldung', () => {
  let auth: AuthDouble;

  beforeEach(() => {
    TestBed.resetTestingModule();
    auth = new AuthDouble();
  });

  describe('leere Felder', () => {
    it('zeigt vor dem ersten Absenden keine Meldung', async () => {
      // Die Gegenprobe zum Test darunter: Die Felder stehen immer im Baum.
      const fixture = await seite(auth);
      expect(meldungSichtbar(fixture, 'email-fehler')).toBe(false);
      expect(meldungSichtbar(fixture, 'passwort-fehler')).toBe(false);
    });

    it('benennt beide leeren Felder auf einmal, statt eines nach dem anderen', async () => {
      // Wer nur bis zum ersten Fehler prueft, laesst den Nutzer zweimal
      // absenden, um beide Meldungen zu sehen.
      const fixture = await seite(auth);

      await absenden(fixture);

      expect(meldungSichtbar(fixture, 'email-fehler')).toBe(true);
      expect(meldungSichtbar(fixture, 'passwort-fehler')).toBe(true);
    });

    it('versucht gar nicht erst, sich anzumelden', async () => {
      const fixture = await seite(auth);
      await absenden(fixture);
      expect(auth.versuche).toEqual([]);
    });

    it('setzt den Fokus in das erste leere Feld', async () => {
      const fixture = await seite(auth);
      await absenden(fixture);
      expect(document.activeElement).toBe(el(fixture, 'email'));
    });

    it('springt ins Passwort, wenn nur das fehlt', async () => {
      const fixture = await seite(auth);
      await tippen(fixture, 'email', 'wer@example.test');

      await absenden(fixture);

      expect(document.activeElement).toBe(el(fixture, 'passwort'));
    });

    it('meldet das Feld auch der Vorlesehilfe', async () => {
      const fixture = await seite(auth);
      await absenden(fixture);

      const feld = el(fixture, 'email')!;
      expect(feld.getAttribute('aria-invalid')).toBe('true');
      // Die Meldung muss mit dem Feld verbunden sein, sonst liest eine
      // Vorlesehilfe sie nie vor.
      const beschreibung = feld.getAttribute('aria-describedby')!;
      expect(fixture.nativeElement.querySelector(`#${beschreibung}`)).not.toBeNull();
    });

    it('nimmt die Markierung zurueck, sobald getippt wird', async () => {
      const fixture = await seite(auth);
      await absenden(fixture);
      expect(el(fixture, 'email')!.getAttribute('aria-invalid')).toBe('true');

      await tippen(fixture, 'email', 'w');

      expect(el(fixture, 'email')!.getAttribute('aria-invalid')).toBeNull();
    });

    it('laesst ein Feld aus Leerzeichen nicht durchgehen', async () => {
      const fixture = await seite(auth);
      await tippen(fixture, 'email', '   ');
      await tippen(fixture, 'passwort', 'geheim');

      await absenden(fixture);

      expect(auth.versuche).toEqual([]);
      expect(meldungSichtbar(fixture, 'email-fehler')).toBe(true);
    });
  });

  describe('Anmelden', () => {
    it('schickt die getrimmte E-Mail und das Passwort unveraendert', async () => {
      // Das Passwort darf nicht getrimmt werden - fuehrende Leerzeichen sind
      // erlaubte Zeichen.
      const fixture = await seite(auth);
      await tippen(fixture, 'email', '  wer@example.test  ');
      await tippen(fixture, 'passwort', ' geheim ');

      await absenden(fixture);

      expect(auth.versuche).toEqual([{ email: 'wer@example.test', passwort: ' geheim ' }]);
    });

    it('fuehrt nach dem Anmelden weiter', async () => {
      const fixture = await seite(auth);
      const router = TestBed.inject(Router);
      const sprung = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      await tippen(fixture, 'email', 'wer@example.test');
      await tippen(fixture, 'passwort', 'geheim');
      await absenden(fixture);

      expect(sprung).toHaveBeenCalledWith('/notizbuecher');
    });

    it('landet bei den Notizbuechern, wenn das Ziel aus der Adresse nicht existiert', async () => {
      // Sonst bliebe der Nutzer angemeldet auf der Anmeldeseite sitzen.
      const fixture = await seite(auth, '/gibt-es-nicht');
      await tippen(fixture, 'email', 'wer@example.test');
      await tippen(fixture, 'passwort', 'geheim');

      await absenden(fixture);

      expect(TestBed.inject(Router).url).toBe('/notizbuecher');
      expect(el(fixture, 'anmeldefehler')).toBeNull();
    });

    it('zeigt einen Fehlschlag als Banner im Formular', async () => {
      // Woertlich das, was der echte Dienst wirft. Ein ausgedachter Text
      // haette die Doppelung aus F-47 nie gezeigt.
      auth.fehler = new Error(ANMELDUNG_FEHLGESCHLAGEN);
      const fixture = await seite(auth);
      await tippen(fixture, 'email', 'wer@example.test');
      await tippen(fixture, 'passwort', 'falsch');

      await absenden(fixture);

      const banner = el(fixture, 'anmeldefehler')!;
      expect(banner).not.toBeNull();
      expect(banner.textContent).toContain('Anmeldung fehlgeschlagen.');
      expect(banner.textContent).toContain('E-Mail oder Passwort stimmt nicht.');
      // Und zwar jedes genau einmal: Solange der Dienst die Ueberschrift
      // selbst mitschickte, stand sie zweimal untereinander (F-47). Das faellt
      // nur auf, wenn man nach oben abgrenzt.
      expect(banner.textContent!.match(/Anmeldung fehlgeschlagen\./g)).toHaveLength(1);
      expect(banner.textContent!.match(/E-Mail oder Passwort stimmt nicht\./g)).toHaveLength(1);
      // Ein Fehler unterbricht die Vorlesehilfe, eine Warnung wartet.
      expect(banner.getAttribute('role')).toBe('alert');
    });

    it('gibt den Knopf nach einem Fehlschlag wieder frei', async () => {
      // Sonst sitzt der Nutzer nach einem Vertipper vor einer toten Seite.
      auth.fehler = new Error('kaputt');
      const fixture = await seite(auth);
      await tippen(fixture, 'email', 'wer@example.test');
      await tippen(fixture, 'passwort', 'falsch');

      await absenden(fixture);

      expect(el<HTMLButtonElement>(fixture, 'anmelden')!.disabled).toBe(false);
    });

    it('raeumt einen alten Fehler weg, bevor es neu versucht', async () => {
      auth.fehler = new Error('kaputt');
      const fixture = await seite(auth);
      await tippen(fixture, 'email', 'wer@example.test');
      await tippen(fixture, 'passwort', 'falsch');
      await absenden(fixture);
      expect(el(fixture, 'anmeldefehler')).not.toBeNull();

      auth.fehler = null;
      await absenden(fixture);

      expect(el(fixture, 'anmeldefehler')).toBeNull();
    });
  });

  describe('Passwort sichtbar machen', () => {
    it('schaltet den Feldtyp um', async () => {
      const fixture = await seite(auth);
      expect(el<HTMLInputElement>(fixture, 'passwort')!.type).toBe('password');

      el(fixture, 'passwort-zeigen')!.click();
      await beruhigen(fixture);

      expect(el<HTMLInputElement>(fixture, 'passwort')!.type).toBe('text');
    });

    it('sagt im Knopf, was er gerade tut', async () => {
      const fixture = await seite(auth);
      const knopf = el(fixture, 'passwort-zeigen')!;
      expect(knopf.getAttribute('aria-label')).toBe('Passwort anzeigen');
      expect(knopf.getAttribute('aria-pressed')).toBe('false');

      knopf.click();
      await beruhigen(fixture);

      expect(knopf.getAttribute('aria-label')).toBe('Passwort verbergen');
      expect(knopf.getAttribute('aria-pressed')).toBe('true');
    });

    it('sendet das Formular nicht ab', async () => {
      // Ein `<button>` ohne `type` in einem Formular ist ein Absendeknopf.
      const fixture = await seite(auth);
      el(fixture, 'passwort-zeigen')!.click();
      await beruhigen(fixture);
      expect(auth.versuche).toEqual([]);
      expect(meldungSichtbar(fixture, 'email-fehler')).toBe(false);
      expect(meldungSichtbar(fixture, 'passwort-fehler')).toBe(false);
    });
  });
});
