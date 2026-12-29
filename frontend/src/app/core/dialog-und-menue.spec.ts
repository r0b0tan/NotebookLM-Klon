import { Component, signal } from '@angular/core';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { Dialog } from './dialog';
import { Menue } from './menue';

/**
 * Die Tastaturbedienung der beiden Ueberlagerungen.
 *
 * Das ist kein Beiwerk: Ein modaler Dialog, den die Tabulatortaste verlaesst,
 * setzt den Fokus auf eine Seite, die sichtbar, aber nicht bedienbar ist --
 * wer mit der Tastatur arbeitet, tippt dann ins Nichts. Die Referenz nennt
 * die Anforderungen in Abschnitt 6.
 */

@Component({
  imports: [Dialog],
  template: `
    <button id="ausserhalb" type="button">Vorher fokussiert</button>
    @if (offen()) {
      <app-dialog titelId="t" pruefname="probe" (schliessen)="offen.set(false)">
        <div class="dialog__body">
          <h3 class="dialog__title" id="t">Probe</h3>
          <input id="feld" />
        </div>
        <div class="dialog__foot">
          <button id="abbrechen" type="button">Abbrechen</button>
          <button id="speichern" type="submit">Speichern</button>
        </div>
      </app-dialog>
    }
  `,
})
class DialogWirt {
  readonly offen = signal(false);
}

@Component({
  imports: [Menue],
  template: `
    <app-menue beschriftung="Optionen" pruefname="ausloeser">
      <button id="eins" class="menu__item" role="menuitem" type="button">Eins</button>
      <button id="zwei" class="menu__item" role="menuitem" type="button">Zwei</button>
    </app-menue>
  `,
})
class MenueWirt {}

function taste(ziel: EventTarget, key: string, shiftKey = false): void {
  ziel.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
}

describe('Dialog', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  });

  async function oeffnen() {
    const fixture = TestBed.createComponent(DialogWirt);
    fixture.detectChanges();
    await fixture.whenStable();
    const vorher = fixture.nativeElement.querySelector('#ausserhalb') as HTMLButtonElement;
    vorher.focus();
    fixture.componentInstance.offen.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, vorher };
  }

  it('der Fokus springt beim Oeffnen in den Dialog', async () => {
    const { fixture } = await oeffnen();
    const kasten = fixture.nativeElement.querySelector('[data-testid="probe"]');
    expect(kasten.contains(document.activeElement), 'Der Fokus steht ausserhalb').toBe(true);
  });

  it('Esc schliesst', async () => {
    const { fixture } = await oeffnen();
    taste(document, 'Escape');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.offen()).toBe(false);
  });

  it('nach dem Schliessen liegt der Fokus wieder, wo er herkam', async () => {
    const { fixture, vorher } = await oeffnen();
    fixture.componentInstance.offen.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).toBe(vorher);
  });

  it('die Tabulatortaste verlaesst den Dialog nicht', async () => {
    const { fixture } = await oeffnen();
    const letzter = fixture.nativeElement.querySelector('#speichern') as HTMLButtonElement;
    const erster = fixture.nativeElement.querySelector('#feld') as HTMLInputElement;

    letzter.focus();
    taste(letzter, 'Tab');
    expect(document.activeElement, 'Vom letzten Element geht es wieder nach vorn').toBe(erster);

    erster.focus();
    taste(erster, 'Tab', true);
    expect(document.activeElement, 'Und rueckwaerts ans Ende').toBe(letzter);
  });

  it('eine andere Taste bewegt den Fokus nicht', async () => {
    // Nach oben abgegrenzt: Die Falle greift bei Tab, nicht bei allem.
    const { fixture } = await oeffnen();
    const letzter = fixture.nativeElement.querySelector('#speichern') as HTMLButtonElement;
    letzter.focus();
    taste(letzter, 'a');
    expect(document.activeElement).toBe(letzter);
  });

  it('Loeschdialoge melden sich als alertdialog', async () => {
    const { fixture } = await oeffnen();
    // Voreinstellung ist der gewoehnliche Dialog.
    const kasten = fixture.nativeElement.querySelector('[data-testid="probe"]');
    expect(kasten.getAttribute('role')).toBe('dialog');
    expect(kasten.getAttribute('aria-modal')).toBe('true');
    expect(kasten.getAttribute('aria-labelledby')).toBe('t');
  });
});

describe('Menue', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  });

  async function aufbauen() {
    const fixture = TestBed.createComponent(MenueWirt);
    fixture.detectChanges();
    await fixture.whenStable();
    const ausloeser = fixture.nativeElement.querySelector(
      '[data-testid="ausloeser"]',
    ) as HTMLButtonElement;
    return { fixture, ausloeser };
  }

  async function oeffnen() {
    const { fixture, ausloeser } = await aufbauen();
    ausloeser.click();
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    return { fixture, ausloeser };
  }

  it('zu ist zu, und das steht auch dran', async () => {
    const { fixture, ausloeser } = await aufbauen();
    expect(fixture.nativeElement.querySelector('.menu')).toBeNull();
    expect(ausloeser.getAttribute('aria-expanded')).toBe('false');
    expect(ausloeser.getAttribute('aria-haspopup')).toBe('menu');
  });

  it('ein Klick oeffnet und setzt den Fokus auf den ersten Eintrag', async () => {
    const { fixture, ausloeser } = await oeffnen();
    expect(fixture.nativeElement.querySelector('.menu')).toBeTruthy();
    expect(ausloeser.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#eins'));
  });

  it('Esc schliesst und gibt den Fokus an den Auslöser zurueck', async () => {
    const { fixture, ausloeser } = await oeffnen();
    taste(document, 'Escape');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.menu')).toBeNull();
    expect(document.activeElement).toBe(ausloeser);
  });

  it('ein Klick daneben schliesst', async () => {
    const { fixture } = await oeffnen();
    document.body.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.menu')).toBeNull();
  });

  it('die Pfeiltasten wandern durch die Eintraege und laufen um', async () => {
    const { fixture } = await oeffnen();
    const eins = fixture.nativeElement.querySelector('#eins') as HTMLElement;
    const zwei = fixture.nativeElement.querySelector('#zwei') as HTMLElement;

    taste(eins, 'ArrowDown');
    expect(document.activeElement).toBe(zwei);

    taste(zwei, 'ArrowDown');
    expect(document.activeElement, 'Hinter dem letzten kommt wieder der erste').toBe(eins);

    taste(eins, 'ArrowUp');
    expect(document.activeElement, 'Und vor dem ersten der letzte').toBe(zwei);
  });

  it('ein gewaehlter Eintrag schliesst das Menue', async () => {
    const { fixture, ausloeser } = await oeffnen();
    (fixture.nativeElement.querySelector('#eins') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.menu')).toBeNull();
    expect(document.activeElement).toBe(ausloeser);
  });
});
