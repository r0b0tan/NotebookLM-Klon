import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { KONTEN } from './konten';

/**
 * Der Weg, den ein Pruefer geht: anmelden, PDF hochladen, fragen, aufs Zitat
 * klicken, nachhaken, neu laden.
 *
 * Bewusst am Stueck und durch die Oberflaeche. Die Backend-Tests sichern die
 * Kette bis zum Zitat; ob daraus eine bedienbare Anwendung wird, zeigt erst
 * dieser Weg. Jeder Test legt sein eigenes Notizbuch an und raeumt es wieder
 * weg, damit Laeufe sich nicht gegenseitig beeinflussen.
 */

const FIXTURE = '../backend/tests/fixtures/rag.pdf';
const OHNE_TEXT = '../backend/tests/fixtures/no_text.pdf';
const GROSS = '../backend/tests/fixtures/gross.pdf';
const MEHRSEITIG = '../backend/tests/fixtures/multipage.pdf';
const GROSS_FRAGE = 'Wie lautet die Notfallkennung?';
const GROSS_SEITE = 180;
const ZWEITE_FRAGE = 'Was regelt Anhang 42?';
const ZWEITE_SEITE = 42;
const FRAGE = 'Wie lang ist die Kuendigungsfrist?';

/** Meldet ab und wartet, bis die Abmeldung wirklich durch ist.
 *
 * Das Warten ist nicht kosmetisch: Wer direkt nach dem Klick navigiert,
 * ueberholt die Abmeldung. Die Wache sieht dann noch eine gueltige Sitzung,
 * laesst den Aufruf durch - und das Anmeldeformular erscheint nie.
 */
async function abmelden(page: Page): Promise<void> {
  await page.getByTestId('abmelden').click();
  await expect(page.getByTestId('anmeldeformular')).toBeVisible({ timeout: 20_000 });
}

async function anmelden(page: Page, konto = KONTEN.eins): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('anmeldeformular')).toBeVisible();
  await page.getByTestId('email').fill(konto.email);
  await page.getByTestId('passwort').fill(konto.passwort);
  await page.getByTestId('anmelden').click();
  await expect(page.getByTestId('neu-oeffnen')).toBeVisible({ timeout: 20_000 });
}

/** Haengt die Fehlermeldung der Seite an einen Fehlschlag an.
 *
 * Ohne das steht im Protokoll nur "Erwartet: 'Privat 1798...', Erhalten: ''" --
 * die Seite hat die Meldung dann zwar angezeigt, aber niemand liest sie. Genau
 * diese Luecke hat bei F-11 gefehlt: Der Fehlschlag war da, die Ursache nicht
 * zu sehen.
 */
async function mitSeitenfehler<T>(page: Page, was: () => Promise<T>): Promise<T> {
  try {
    return await was();
  } catch (fehler) {
    const feld = page.getByTestId('seitenfehler');
    const meldung = (await feld.count()) ? await feld.first().innerText() : null;
    const adresse = page.url();
    throw new Error(
      `${(fehler as Error).message}\n\n` +
        `Meldung der Seite: ${meldung ?? '(keine)'}\n` +
        `Adresse: ${adresse}`,
    );
  }
}

/** Legt ein Notizbuch mit eindeutigem Titel an und oeffnet es. */
async function notizbuchAnlegen(page: Page, zweck: string): Promise<string> {
  const titel = `${zweck} ${Date.now()}`;
  await page.getByTestId('neu-oeffnen').click();
  await page.getByTestId('neuer-titel').fill(titel);
  await page.getByTestId('anlegen').click();
  await page.getByRole('link', { name: titel }).click();
  await mitSeitenfehler(page, () =>
    expect(page.getByTestId('krume')).toHaveText(titel, { timeout: 20_000 }),
  );
  return titel;
}

async function hochladen(page: Page, datei: string): Promise<void> {
  // Seit Paket 4 steht auf schmalen Geraeten ein Bereich zur Zeit da, und beim
  // Oeffnen ist das der Chat. Beide Wege zum Upload-Dialog liegen aber in der
  // Quellenkarte -- also erst umschalten. Kein Nachgeben der Pruefung: Auf dem
  // Telefon macht der Nutzer genau diesen Schritt auch.
  const umschalter = page.getByTestId('ansicht-quellen');
  const umgeschaltet = await umschalter.isVisible();
  if (umgeschaltet) {
    await umschalter.click();
    await expect(page.locator('.workspace')).toHaveAttribute('data-view', 'sources');
  }

  // Zwei Wege, und sie unterscheiden sich: Im leeren Notizbuch waehlt die
  // Ablageflaeche die Datei unmittelbar aus -- dort gibt es keinen Dialog, der
  // erst aufgehen muesste. Sonst fuehrt "+ PDF" im Kartenkopf zum Dialog und
  // dessen Eingabe nimmt die Datei. Hier steht deshalb der Weg, den auch ein
  // Mensch nimmt, nicht ein fuer beide passend gemachter Mittelweg.
  const leer = page.getByTestId('dateien-leer');
  if (await leer.count()) {
    await leer.setInputFiles(datei);
  } else {
    await page.getByTestId('pdf-hinzufuegen').click();
    await page.getByTestId('dateien').setInputFiles(datei);
  }

  // Auf den Endzustand warten, nicht auf eine feste Zeit: Das Einlesen laeuft
  // im Backend als Hintergrundaufgabe.
  await expect(page.locator('[data-testid^="quelle-"]').first()).not.toHaveAttribute(
    'data-status',
    /pending|processing/,
    { timeout: 90_000 },
  );

  // Der Dialog darf offen bleiben, waehrend verarbeitet wird -- fuer die
  // folgenden Pruefungen muss er aber weg: Sein Schleier liegt ueber der
  // Ansicht, und ein Klick darunter ginge ins Leere.
  await page.getByTestId('upload-fertig').click();
  await expect(page.getByTestId('dialog-upload')).toHaveCount(0);

  // Zurueck in den Chat, wenn der Helfer selbst umgeschaltet hat: Was danach
  // kommt -- fragen, Belege anklicken -- spielt dort. Ein Helfer, der die
  // Ansicht verstellt zurueckgibt, verschoebe jeden folgenden Test.
  if (umgeschaltet) {
    await page.getByTestId('ansicht-chat').click();
    await expect(page.locator('.workspace')).toHaveAttribute('data-view', 'chat');
  }
}

/** Welche Eintraege des offenen Menues sich nicht ueber die ganze Hoehe treffen lassen.
 *
 * Gefragt wird der Browser, was an der Stelle liegt. `toBeVisible()` genuegt
 * nicht: Es sieht Kaesten und Stile, aber nicht, dass ein `overflow: hidden`
 * weiter oben den Eintrag wegschneidet. Und `click()` rollt den Eintrag vorher
 * ins Bild, auch in Behaeltern, die ein Mensch nicht rollen kann -- deshalb
 * liefen alle Laeufe gruen, die ihr Notizbuch ueber dieses Menue loeschen (F-56).
 */
async function unerreichbareEintraege(page: Page): Promise<string[]> {
  return page.getByRole('menu').evaluate((menue) => {
    const eintraege = Array.from(menue.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    if (eintraege.length === 0) {
      return ['(Menue ohne Eintraege)'];
    }
    return eintraege
      .filter((eintrag) => {
        const { left, width, top, bottom } = eintrag.getBoundingClientRect();
        return [top + 2, (top + bottom) / 2, bottom - 2].some(
          (y) => !eintrag.contains(document.elementFromPoint(left + width / 2, y)),
        );
      })
      .map((eintrag) => eintrag.textContent?.trim() ?? '');
  });
}

/** Was auf einem Element liegt oder es aus dem Fenster schiebt; leer heisst frei.
 *
 * Neun Punkte statt der Mitte: Eine Meldung verdeckt einen Knopf oft nur zum
 * Teil. Und wie beim Menue wird der Browser gefragt, denn `click()` wartet oder
 * rollt sich den Weg frei (F-60).
 */
async function verdeckt(page: Page, pruefname: string): Promise<string[]> {
  return page.getByTestId(pruefname).evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    if (width === 0) {
      return ['(ohne Flaeche)'];
    }
    const darauf = new Set<string>();
    for (const x of [0.1, 0.5, 0.9]) {
      for (const y of [0.1, 0.5, 0.9]) {
        const oben = document.elementFromPoint(left + width * x, top + height * y);
        if (!oben) {
          darauf.add('(ausserhalb des Fensters)');
        } else if (!element.contains(oben)) {
          darauf.add(oben.closest('[data-testid]')?.getAttribute('data-testid') ?? oben.tagName);
        }
      }
    }
    return [...darauf];
  });
}

async function aufraeumen(page: Page, titel: string): Promise<void> {
  // Kein `page.once('dialog', ...)` mehr: Geloescht wird seit der Uebernahme
  // der Design-Referenz ueber einen eigenen Dialog, nicht ueber das
  // `confirm()` des Browsers.
  await page.goto('/notizbuecher');
  const karte = page.locator('a.nb-card').filter({ hasText: titel });
  if (await karte.count()) {
    await karte.getByRole('button', { name: /^Optionen für/ }).click();
    await karte.getByRole('menuitem', { name: 'Notizbuch löschen' }).click();
    await page.getByTestId('loeschen-bestaetigen').click();
    await expect(karte).toHaveCount(0);
  }
}

test.describe('Ein Notizbuch benutzen', () => {
  /* Antworten der API mit Fehlerstatus mitschreiben.
   *
   * Die Oberflaeche faengt Fehler ab und zeigt eine Meldung -- aus Sicht des
   * Tests bleibt dann nur ein leeres Feld. Welcher Aufruf mit welchem Status
   * gescheitert ist, steht sonst nirgends. Bei F-11 war genau das das Problem:
   * Der Fehlschlag war reproduzierbar genug, um zu nerven, und zu selten, um
   * ihn zu sehen.
   */
  test.beforeEach(async ({ page }, testInfo) => {
    page.on('response', (antwort) => {
      if (antwort.url().includes('/api/') && antwort.status() >= 400) {
        testInfo.annotations.push({
          type: 'api-fehler',
          description: `${antwort.status()} ${antwort.request().method()} ${antwort.url()}`,
        });
        console.log(`[api] ${antwort.status()} ${antwort.request().method()} ${antwort.url()}`);
      }
    });
    page.on('console', (nachricht) => {
      if (nachricht.type() === 'error') {
        console.log(`[browser] ${nachricht.text()}`);
      }
    });
  });

  test('von der Anmeldung bis zur Fundstelle und zurueck nach dem Neuladen', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Durchklicken');

    try {
      // --- PDF hochladen ---
      await expect(page.getByTestId('keine-quellen')).toBeVisible();
      await hochladen(page, FIXTURE);
      await expect(page.locator('[data-testid^="quelle-"]').first()).toHaveAttribute(
        'data-status',
        'ready',
      );

      // --- Frage stellen ---
      await page.getByTestId('frage').fill(FRAGE);
      await page.getByTestId('absenden').click();
      await expect(page.locator('[data-rolle="assistant"]')).toHaveCount(1, {
        timeout: 30_000,
      });

      const antwort = page.locator('[data-rolle="assistant"]').first();
      await expect(antwort).toContainText('Kuendigungsfrist');
      // Die Belegziffer muss anklickbar sein, nicht nur dastehen.
      await expect(antwort.getByTestId('beleg-1')).toBeVisible();
      await expect(antwort).toContainText('S. 2');

      // --- Aufs Zitat klicken ---
      await antwort.getByTestId('beleg-1').click();
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-painted', 'true', {
        timeout: 30_000,
      });
      const markierung = page.locator('[data-testid="markierung"]').first();
      await expect(markierung).toBeVisible();
      // Die Markierung muss auf der Seite liegen, die der Beleg nennt.
      await expect(markierung).toHaveAttribute('data-page', '2');

      // --- Nachhaken ---
      await page.getByTestId('frage').fill('Und wie ist die Haftung geregelt?');
      await page.getByTestId('absenden').click();
      await expect(page.locator('[data-rolle="assistant"]')).toHaveCount(2, {
        timeout: 30_000,
      });
      await expect(page.locator('[data-rolle]')).toHaveCount(4);

      // --- Neu laden ---
      await page.reload();
      await expect(page.getByTestId('krume')).toHaveText(titel, {
        timeout: 20_000,
      });
      await expect(page.locator('[data-rolle]')).toHaveCount(4);

      /*
       * Gefragt wird, ob die erste Frage den Neuladen ueberlebt hat -- nicht,
       * an welcher Stelle sie steht. `first()` sicherte hier beides zugleich
       * zu, und das zweite sichert die Anwendung nicht zu: Die Reihenfolge
       * haengt allein an `created_at`, und der Zeitstempel ist nicht monoton
       * (F-37). Gemessen in einem von dreizehn vollen Laeufen stand nach dem
       * Neuladen die Folgefrage vorn, und der Test scheiterte an einer
       * Reihenfolge, die er gar nicht pruefen wollte.
       */
      await expect(page.locator('[data-rolle="user"]').filter({ hasText: FRAGE })).toHaveCount(1);

      // Und der Sprung funktioniert danach weiterhin - Seite und Rechtecke
      // haengen am gespeicherten Zitat, nicht nur an der Antwort von vorhin.
      //
      // Die Antwort ueber ihren Gegenstand waehlen, aus demselben Grund: Der
      // Beleg der Folgefrage zeigt auf eine andere Seite, und bei vertauschter
      // Reihenfolge pruefte der Rest des Tests stillschweigend das falsche
      // Zitat.
      await page
        .locator('[data-rolle="assistant"]')
        .filter({ hasText: 'Kuendigungsfrist' })
        .getByTestId('beleg-1')
        .click();
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-painted', 'true', {
        timeout: 30_000,
      });
      await expect(page.locator('[data-testid="markierung"]').first()).toHaveAttribute(
        'data-page',
        '2',
      );
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('ohne Quelle laesst sich nichts fragen', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Leer');
    try {
      await expect(page.getByTestId('absenden')).toBeDisabled();
      await expect(page.getByTestId('keine-bereite-quelle')).toBeVisible();
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('die Sortierung klappt im Stil der App auf und laesst sich waehlen', async ({ page }) => {
    await anmelden(page);
    const sortierung = page.getByTestId('sortierung');
    const eintraege = sortierung.getByRole('option');
    await sortierung.click();

    // Die Liste des Systems liegt ausserhalb der Seite: Dort haette kein Eintrag
    // eine Flaeche, und `elementFromPoint` faende ihn nicht. Nur eine Liste, die
    // die Seite selbst zeichnet, traegt auch deren Farben.
    await expect(eintraege).toHaveText(['Zuletzt bearbeitet', 'Name', 'Anzahl PDFs']);
    await expect
      .poll(() =>
        eintraege.evaluateAll(
          (alle) =>
            alle.filter((eintrag) => {
              const r = eintrag.getBoundingClientRect();
              const treffer = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return r.height > 0 && treffer !== null && eintrag.contains(treffer);
            }).length,
        ),
      )
      .toBe(3);

    await eintraege.filter({ hasText: 'Name' }).click();
    await expect(sortierung).toHaveValue('name');
    await expect(eintraege.first()).toBeHidden();
  });

  test('ein PDF ohne Text sagt, woran es lag', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Gescannt');
    try {
      await hochladen(page, OHNE_TEXT);
      const quelle = page.locator('[data-testid^="quelle-"]').first();
      await expect(quelle).toHaveAttribute('data-status', 'failed');
      await expect(quelle).toContainText('Kein auslesbarer Text');
      // Und die Oberflaeche laesst dann auch keine Frage zu.
      await expect(page.getByTestId('absenden')).toBeDisabled();

      // Ein Toast sagt es zusaetzlich -- der Status an der Quelle allein
      // genuegt nicht: Dort wechselt nach langer Wartezeit nur ein Wort, und
      // genau das wurde uebersehen.
      //
      // Frueher stand hier ein Streifen, der bis zum Wegklicken blieb. Seit
      // der Umstellung auf Toasts ist eine nicht lesbare Quelle eine
      // **Warnung** und damit ein Ereignis: Sie meldet, dass es passiert ist,
      // und geht nach ihrer Zeit. Was weiterhin gilt, traegt die Karte -- das
      // wird unten gegengeprueft, und zwar **nachdem** der Toast weg ist.
      const toast = page.locator('[data-testid="toasts"] .toast');
      await expect(toast).toHaveCount(1);
      await expect(toast).toHaveClass(/toast--warning/);
      await expect(toast).toContainText('Kein auslesbarer Text');
      await expect(toast).toContainText('Bitte ein PDF mit auslesbarem Text hochladen.');

      // Er geht von allein, und das ist hier die eigentliche Aussage: Die
      // Restzeit laeuft ueber eine CSS-Animation ab, die es nur im Browser
      // gibt. Fehlte das Blatt, bliebe der Toast ewig stehen und legte sich
      // ueber die Bedienelemente darunter -- genau so war es, bis Abschnitt 7
      // der Referenz nachgezogen wurde. Das Wegklicken braucht kein CSS und
      // ist in `toasts.spec.ts` zugesichert.
      await expect(toast).toHaveCount(0, { timeout: 15_000 });

      // Erst jetzt die Karte: Sie sagt es immer noch. Das ist strenger als
      // vorher -- der alte Test hat nie geprueft, dass die Angabe den
      // Streifen ueberlebt.
      await expect(quelle).toContainText('Kein auslesbarer Text');

      // Und "Erneut verarbeiten" wird gar nicht erst angeboten: Das Dokument
      // haette beim zweiten Versuch immer noch keinen Text.
      const id = (await quelle.getAttribute('data-testid'))!.replace('quelle-', '');
      await expect(page.getByTestId(`erneut-${id}`)).toHaveCount(0);
      await expect(page.getByTestId(`ausweg-${id}`)).toContainText('auslesbarem Text');
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('das zweite Konto sieht das Notizbuch des ersten nicht', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Privat');
    const adresse = page.url();

    try {
      await abmelden(page);
      await anmelden(page, KONTEN.zwei);
      // Seitenweit und nicht nur im Raster: Hat das zweite Konto gar kein
      // Notizbuch, rendert die Uebersicht statt des Rasters einen
      // Leerzustand. Eine Suche *innerhalb* des Rasters faende dann nichts,
      // weil es das Raster nicht gibt -- und waere gruen, ohne etwas geprueft
      // zu haben.
      await expect(page.getByText(titel)).toHaveCount(0);

      // Auch der direkte Aufruf der Adresse hilft nicht. Fremdes sieht aus wie
      // Geloeschtes: ein Hinweis **statt** der Ansicht, nicht ueber ihr (F-54).
      await page.goto(adresse);
      await expect(page.getByTestId('notizbuch-fehlt')).toContainText(
        'Dieses Notizbuch gibt es nicht',
        { timeout: 20_000 },
      );
      await expect(page.locator('.workspace')).toHaveCount(0);
      await expect(page.getByText(titel)).toHaveCount(0);

      await abmelden(page);
      await anmelden(page);
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('ein Zitat auf Seite 180 rendert genau diese Seite', async ({ page }) => {
    /*
     * E-18 am echten Fall des Auftraggebers.
     *
     * Das Dokument hat 200 Seiten, die gesuchte Stelle steht auf Seite 180.
     * Geprueft wird nicht nur, dass die Markierung richtig sitzt, sondern dass
     * der Betrachter *nur diese eine Seite* gezeichnet hat: Genau ein Canvas im
     * DOM, und zwar das der Seite 180. Rendert er alle Seiten, kostet dieser
     * Klick bei einem echten Dokument Sekunden und hunderte Megabyte - fuer 179
     * Seiten, die niemand ansieht.
     */
    // 200 Seiten einlesen, zwei Fragen, zwei Seitenwechsel: Das dauert laenger
    // als die uebliche Grenze.
    test.setTimeout(180_000);

    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Grosses Dokument');

    try {
      await hochladen(page, GROSS);
      await expect(page.locator('[data-testid^="quelle-"]').first()).toHaveAttribute(
        'data-status',
        'ready',
      );
      await expect(page.locator('[data-testid^="quelle-"]').first()).toContainText('200 Seiten');

      await page.getByTestId('frage').fill(GROSS_FRAGE);
      await page.getByTestId('absenden').click();
      await expect(page.locator('[data-rolle="assistant"]')).toHaveCount(1, {
        timeout: 60_000,
      });

      const antwort = page.locator('[data-rolle="assistant"]').first();
      await expect(antwort).toContainText(`S. ${GROSS_SEITE}`);

      await antwort.getByTestId('beleg-1').click();
      const viewer = page.getByTestId('pdf-viewer');
      await expect(viewer).toHaveAttribute('data-painted', 'true', { timeout: 60_000 });

      // Die Komponente behauptet, Seite 180 gezeichnet zu haben ...
      await expect(viewer).toHaveAttribute('data-rendered-page', String(GROSS_SEITE));
      await expect(viewer).toHaveAttribute('data-page-count', '200');

      // ... und genau das steht auch im DOM, nur das.
      await expect(page.locator('canvas[data-page]')).toHaveCount(1);
      await expect(page.locator(`canvas[data-page="${GROSS_SEITE}"]`)).toBeVisible();
      await expect(page.locator('canvas[data-page="1"]')).toHaveCount(0);

      // Die Markierung sitzt auf dieser Seite und ist nicht seitenfuellend.
      const markierung = page.getByTestId('markierung').first();
      await expect(markierung).toHaveAttribute('data-page', String(GROSS_SEITE));

      const anteil = await page.evaluate((seite) => {
        const canvas = document.querySelector<HTMLCanvasElement>(`canvas[data-page="${seite}"]`);
        const marken = [...document.querySelectorAll<HTMLElement>('[data-testid="markierung"]')];
        if (!canvas || marken.length === 0) {
          throw new Error('Canvas oder Markierung fehlt');
        }
        const hoehe = marken.reduce((summe, m) => summe + m.offsetHeight, 0);
        return hoehe / canvas.height;
      }, GROSS_SEITE);
      expect(anteil, 'Markierung deckt die halbe Seite oder mehr').toBeLessThan(0.5);
      expect(anteil, 'Markierung ist unsichtbar klein').toBeGreaterThan(0.01);

      // Und die Seite ist wirklich bemalt, nicht nur bemasst (F-03).
      const gezeichnet = await page.evaluate((seite) => {
        const canvas = document.querySelector<HTMLCanvasElement>(`canvas[data-page="${seite}"]`);
        const kontext = canvas?.getContext('2d', { willReadFrequently: true });
        if (!canvas || !kontext) {
          throw new Error('Kein Canvas');
        }
        const { data } = kontext.getImageData(0, 0, canvas.width, canvas.height);
        let deckend = 0;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] >= 250) {
            deckend++;
          }
        }
        return { breite: canvas.width, deckend: deckend / (canvas.width * canvas.height) };
      }, GROSS_SEITE);
      expect(gezeichnet.breite).toBeGreaterThan(300);
      expect(gezeichnet.deckend).toBeGreaterThan(0.95);

      /*
       * Zweite Frage, andere Seite, dasselbe Dokument.
       *
       * Ohne diesen Teil war der Test aus dem falschen Grund gruen: Beim
       * *Laden* eines Dokuments bestimmt die anliegende Fundstelle die
       * Startseite, dafuer braucht es keinen Seitenwechsel. Erst der Sprung
       * von 180 nach 42 im bereits geladenen Dokument prueft, dass eine neue
       * Fundstelle die gerenderte Seite wirklich umstellt. Eine Gegenprobe,
       * die den Zusammenhang kappt, laesst diesen Teil rot werden - den
       * vorherigen nicht.
       */
      await page.getByTestId('frage').fill(ZWEITE_FRAGE);
      await page.getByTestId('absenden').click();
      await expect(page.locator('[data-rolle="assistant"]')).toHaveCount(2, {
        timeout: 60_000,
      });

      /*
       * Die zweite Antwort ueber ihren Gegenstand finden, nicht ueber ihre
       * Position.
       *
       * Hier stand `nth(1)`. Das unterstellt, dass die Oberflaeche die
       * Wortmeldungen in der Reihenfolge zeigt, in der gefragt wurde -- und
       * genau das sichert sie nicht zu: Sortiert wird allein nach
       * `created_at`, und dieser Zeitstempel ist nicht monoton. Springt die
       * Uhr der Datenbank zurueck, rutscht die juengere Runde nach oben,
       * `nth(1)` zeigt auf die *erste* Antwort, und der Test scheitert mit
       * "Seite 180" statt "Seite 42" -- gemessen in einem von zwoelf bis
       * fuenfzehn vollen Laeufen, obwohl beide Antworten richtig zitieren.
       * Siehe F-37.
       *
       * Der Gegenstand ist der richtige Anker: Welche Antwort zur zweiten
       * Frage gehoert, haengt nicht daran, an welcher Stelle sie steht. Die
       * Zusicherung selbst bleibt angreifbar -- gesucht wird nach "Anhang 42",
       * geprueft wird die Seitenzahl.
       */
      const zweite = page.locator('[data-rolle="assistant"]').filter({ hasText: 'Anhang 42' });
      await expect(zweite).toHaveCount(1);
      await expect(zweite).toContainText(`S. ${ZWEITE_SEITE}`);
      await zweite.getByTestId('beleg-1').click();

      await expect(viewer).toHaveAttribute('data-rendered-page', String(ZWEITE_SEITE), {
        timeout: 30_000,
      });
      await expect(page.locator('canvas[data-page]')).toHaveCount(1);
      await expect(page.locator(`canvas[data-page="${GROSS_SEITE}"]`)).toHaveCount(0);
      await expect(page.getByTestId('markierung').first()).toHaveAttribute(
        'data-page',
        String(ZWEITE_SEITE),
      );
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('zoomen und die Markierung ausblenden, ohne die Stelle zu verlieren', async ({ page }) => {
    /*
     * E-39: die Werkzeugleiste an der echten Karte.
     *
     * Dass die Markierung bei 175 % auf dem Text sitzt, prueft
     * `zitat-navigation.spec.ts` an den Pixeln. Hier geht es um das, was erst
     * in der Karte entsteht: die Leiste links, die gezeichnete Stufe, die
     * gehaltene Bildmitte und der Schalter.
     */
    /** Alles in einem Zug, sonst mischen sich zwei Renderzustaende (F-39). */
    async function zustand(zoom: number) {
      const griff = await page.waitForFunction((soll) => {
        const viewer = document.querySelector<HTMLElement>('[data-testid="pdf-viewer"]');
        const canvas = viewer?.querySelector('canvas');
        if (
          !viewer ||
          !canvas ||
          viewer.dataset['painted'] !== 'true' ||
          Number(viewer.dataset['renderedZoom']) !== soll
        ) {
          return null;
        }
        const rahmen = viewer.getBoundingClientRect();
        const blatt = canvas.getBoundingClientRect();
        const marke = viewer.querySelector('[data-testid="markierung"]')?.getBoundingClientRect();
        return {
          breite: canvas.width,
          mitte: (rahmen.top + viewer.clientHeight / 2 - blatt.top) / blatt.height,
          marke: marke
            ? {
                x: (marke.left - blatt.left) / blatt.width,
                y: (marke.top - blatt.top) / blatt.height,
                w: marke.width / blatt.width,
              }
            : null,
        };
      }, zoom);
      return (await griff.jsonValue())!;
    }

    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Zoom');

    try {
      await hochladen(page, FIXTURE);
      await page.getByTestId('frage').fill(FRAGE);
      await page.getByTestId('absenden').click();
      const antwort = page.locator('[data-rolle="assistant"]').first();
      await antwort.getByTestId('beleg-1').click({ timeout: 60_000 });
      const viewer = page.getByTestId('pdf-viewer');
      const markierung = page.getByTestId('markierung').first();
      await expect(markierung).toBeVisible();
      const normal = await zustand(1);

      // Die Leiste steht links neben dem Dokument, von oben nach unten, und
      // beide sind gleich hoch.
      const leiste = (await page.getByTestId('werkzeugleiste').boundingBox())!;
      const flaeche = (await viewer.boundingBox())!;
      expect(leiste.x + leiste.width).toBeLessThanOrEqual(flaeche.x + 1);
      expect(leiste.height).toBeGreaterThan(leiste.width * 4);
      expect(Math.abs(leiste.height - flaeche.height)).toBeLessThanOrEqual(1);

      // Darin von oben nach unten Stufe, Plus, Minus, Auge -- und das Ganze in
      // der Mitte, nicht am oberen Rand.
      const kaesten = [];
      for (const kennung of [
        'zoom-stufe',
        'zoom-groesser',
        'zoom-kleiner',
        'markierung-umschalten',
      ]) {
        kaesten.push((await page.getByTestId(kennung).boundingBox())!);
      }
      for (let i = 1; i < kaesten.length; i++) {
        expect(kaesten[i].y).toBeGreaterThanOrEqual(kaesten[i - 1].y + kaesten[i - 1].height);
      }
      const oben = kaesten[0].y - leiste.y;
      const letzter = kaesten[kaesten.length - 1];
      const unten = leiste.y + leiste.height - (letzter.y + letzter.height);
      expect(Math.abs(oben - unten), 'Die Knoepfe stehen nicht mittig').toBeLessThanOrEqual(2);

      // Drei schnelle Klicks: Gezeichnet wird am Ende die letzte Stufe, und
      // die Markierung sitzt an derselben Stelle der Seite.
      for (let i = 0; i < 3; i++) {
        await page.getByTestId('zoom-groesser').click();
      }
      await expect(page.getByTestId('zoom-stufe')).toHaveText('175 %');
      const gross = await zustand(1.75);
      expect(gross.breite / normal.breite).toBeCloseTo(1.75, 1);
      expect(gross.marke!.x).toBeCloseTo(normal.marke!.x, 2);
      expect(gross.marke!.y).toBeCloseTo(normal.marke!.y, 2);
      expect(gross.marke!.w).toBeCloseTo(normal.marke!.w, 2);

      // Weit weg von der Markierung lesen und weiter zoomen: Die Stelle in der
      // Bildmitte bleibt, statt dass der Betrachter zur Markierung springt.
      await viewer.evaluate((v) => {
        const blatt = v.querySelector('canvas')!.getBoundingClientRect();
        const rahmen = v.getBoundingClientRect();
        v.scrollTop += blatt.top + blatt.height * 0.75 - rahmen.top - v.clientHeight / 2;
      });
      const vorher = await zustand(1.75);
      expect(vorher.mitte).toBeCloseTo(0.75, 2);
      expect(Math.abs(vorher.mitte - vorher.marke!.y), 'Die Markierung ist zu nah').toBeGreaterThan(
        0.2,
      );
      await page.getByTestId('zoom-groesser').click();
      expect((await zustand(2)).mitte).toBeCloseTo(0.75, 2);

      // Ausblenden nimmt nur die Markierung weg, Einblenden springt nicht.
      await page.getByTestId('markierung-umschalten').click();
      await expect(page.getByTestId('markierung')).toHaveCount(0);
      expect((await zustand(2)).mitte).toBeCloseTo(0.75, 2);
      await page.getByTestId('markierung-umschalten').click();
      await expect(markierung).toBeAttached();
      expect((await zustand(2)).mitte).toBeCloseTo(0.75, 2);

      // Auch in der Karte folgt die Seite der gedrueckten Maus. Die Karte ist
      // selbst Ablageflaeche fuer Dateien und darf das nicht abfangen.
      const lage = () => viewer.evaluate((v) => ({ x: v.scrollLeft, y: v.scrollTop }));
      const davor = await lage();
      const griff = { x: flaeche.x + flaeche.width / 2, y: flaeche.y + flaeche.height / 2 };
      await page.mouse.move(griff.x, griff.y);
      await page.mouse.down();
      await page.mouse.move(griff.x + 90, griff.y + 70, { steps: 5 });
      await page.mouse.up();
      const danach = await lage();
      expect(davor.x - danach.x).toBeCloseTo(90, 0);
      expect(davor.y - danach.y).toBeCloseTo(70, 0);

      // Der Klick auf den Beleg blendet wieder ein und holt die Stelle zurueck.
      await page.getByTestId('markierung-umschalten').click();
      await expect(page.getByTestId('markierung')).toHaveCount(0);
      await antwort.getByTestId('beleg-1').click();
      await expect(markierung).toBeInViewport();
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('eine eingetippte Seitenzahl springt zur Seite', async ({ page }) => {
    /*
     * Die Grenzfaelle der Eingabe prueft `quellen-karte.spec.ts`. Hier geht es
     * um das, was erst im Browser entsteht: Der Klick markiert die Zahl, sodass
     * Tippen sie ersetzt, der Betrachter zeichnet die Seite, und Escape laesst
     * das Vollbild der Karte stehen.
     */
    test.setTimeout(120_000);

    /** Feld und gezeichnete Seite in einem Zug (F-39). */
    async function stehtAuf(seite: number): Promise<void> {
      await page.waitForFunction((soll) => {
        const viewer = document.querySelector<HTMLElement>('[data-testid="pdf-viewer"]');
        const feld = document.querySelector<HTMLInputElement>('[data-testid="seite-eingabe"]');
        return (
          viewer?.dataset['painted'] === 'true' &&
          viewer.dataset['renderedPage'] === String(soll) &&
          feld?.value === String(soll)
        );
      }, seite);
    }

    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Seite eingeben');

    try {
      await hochladen(page, GROSS);
      const feld = page.getByTestId('seite-eingabe');
      const vollbild = page.getByTestId('quellen-vollbild');
      await stehtAuf(1);

      // Ohne die Markierung bliebe die 1 stehen, und hier stuende 181.
      await feld.click();
      await page.keyboard.type('18');
      await expect(feld).toHaveValue('18');
      await page.keyboard.press('Enter');
      await stehtAuf(18);
      await expect(feld).not.toBeFocused();

      // Das erste Escape verwirft die Eingabe, erst das zweite beendet das
      // Vollbild.
      await vollbild.click();
      await expect(vollbild).toHaveAttribute('aria-pressed', 'true');
      await feld.click();
      await page.keyboard.type('42');
      await page.keyboard.press('Escape');
      await stehtAuf(18);
      await expect(vollbild).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(vollbild).toHaveAttribute('aria-pressed', 'false');

      // Zu gross, und verlassen mit einem Klick ins Dokument statt mit Enter.
      await feld.click();
      await page.keyboard.type('999');
      await page.getByTestId('pdf-viewer').click();
      await stehtAuf(200);
      await expect(page.getByTestId('seite-vor')).toBeDisabled();
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('Aussehen und Verhalten schalten bei derselben Breite um', async ({ page }) => {
    // Die Grenze steht an zwei Orten: in der Medienabfrage von `styles.css`
    // und in `core/fenster.ts`. Gehen sie auseinander, gibt es einen Streifen,
    // in dem die Seite mobil aussieht und sich breit verhaelt -- der
    // Umschalter steht da, aber ein Beleg oeffnet keine Blase, oder umgekehrt.
    //
    // Geprueft wird deshalb nicht die Zahl, sondern die Wirkung, und zwar
    // beiderseits der Grenze. Ein Vergleich der Zahlen waere auch dann gruen,
    // wenn die Medienabfrage gar nicht mehr griffe.
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Grenze');
    try {
      await hochladen(page, FIXTURE);
      await page.getByTestId('frage').fill(FRAGE);
      await page.getByTestId('absenden').click();
      await expect(page.locator('[data-rolle="assistant"]')).toHaveCount(1, { timeout: 30_000 });

      const umschalter = page.locator('.segmented');
      const karte = page.locator('#sources');
      const beleg = page.locator('[data-rolle="assistant"]').first().getByTestId('beleg-1');

      for (const [breite, mobil] of [
        [767, true],
        [768, false],
      ] as const) {
        await page.setViewportSize({ width: breite, height: 800 });
        await page.waitForTimeout(200);

        // Erst warten, bis der Klick angekommen ist -- die Belegziffer traegt
        // dann `is-active` --, und danach beides in **einem** Zug erheben.
        // Ohne das Warten misst der Test, wie schnell Angular ist; ohne den
        // einen Zug misst er zwei Zeitpunkte. Dieselbe Lehre wie F-39.
        await beleg.click();
        await expect(beleg).toHaveClass(/is-active/);
        const stand = await page.evaluate(() => {
          const leiste = document.querySelector('.segmented');
          const quellen = document.querySelector('#sources');
          if (!leiste || !quellen) {
            return null;
          }
          return {
            umschalterSichtbar: getComputedStyle(leiste).display !== 'none',
            blase: quellen.classList.contains('sheet') && quellen.classList.contains('is-open'),
          };
        });

        expect(stand, `Bei ${breite} Pixeln fehlt Umschalter oder Quellenkarte`).not.toBeNull();
        expect(stand, `Bei ${breite} Pixeln`).toEqual({
          umschalterSichtbar: mobil,
          blase: mobil,
        });

        if (mobil) {
          await page.getByTestId('sheet-schliessen').click();
        }
      }

      // Der Umschalter ist nicht nur sichtbar, er schaltet auch.
      await page.setViewportSize({ width: 393, height: 764 });
      await umschalter.getByTestId('ansicht-quellen').click();
      await expect(page.locator('.workspace')).toHaveAttribute('data-view', 'sources');
      await expect(karte).toBeVisible();
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('bei offener Blase bleibt der Tabulator in der Blase', async ({ page }) => {
    // Der Schleier haelt die Maus ab, nicht die Tastatur. Gemessen hat eine
    // Probe genau das: Tab lief erst durch Belegziffer und Fragefeld hinter
    // dem Schleier. Seitdem ist der Chat `inert`, solange die Blase offen
    // ist. Das laesst sich nur im Browser pruefen -- jsdom setzt `inert`
    // nicht um, dort stuende nur das Attribut.
    await page.setViewportSize({ width: 390, height: 844 });
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Tastatur');
    try {
      await hochladen(page, FIXTURE);
      await page.getByTestId('frage').fill(FRAGE);
      await page.getByTestId('absenden').click();
      await expect(page.locator('[data-rolle="assistant"]')).toHaveCount(1, { timeout: 30_000 });

      const beleg = page.locator('[data-rolle="assistant"]').first().getByTestId('beleg-1');
      await beleg.scrollIntoViewIfNeeded();
      await beleg.click();
      await expect(page.locator('#sources')).toHaveClass(/is-open/, { timeout: 30_000 });

      // Zehn Mal Tab und jedes Mal fragen, wo der Fokus steht -- in einem
      // Zug erhoben, damit Lage und Ziel zusammen gelten (F-39).
      const stationen: string[] = [];
      for (let i = 0; i < 10; i++) {
        await page.keyboard.press('Tab');
        stationen.push(
          await page.evaluate(() => {
            const a = document.activeElement as HTMLElement | null;
            if (!a || a === document.body) {
              return 'ausserhalb';
            }
            if (a.closest('#sources')) {
              return 'blase';
            }
            if (a.closest('app-chat-karte')) {
              return 'CHAT';
            }
            return 'rahmen';
          }),
        );
      }

      expect(
        stationen.filter((s) => s === 'CHAT'),
        `Der Fokus lief hinter den Schleier: ${stationen.join(' -> ')}`,
      ).toHaveLength(0);
      // Nach unten abgegrenzt: Die Blase selbst muss erreichbar bleiben,
      // sonst waere die Pruefung auch mit einer unbedienbaren Seite gruen.
      expect(
        stationen.filter((s) => s === 'blase').length,
        `Die Blase war gar nicht erreichbar: ${stationen.join(' -> ')}`,
      ).toBeGreaterThan(1);
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('die Quellenleiste gibt „+ PDF“ wieder frei, wenn man sie schiebt', async ({ page }) => {
    // Auf schmalen Geraeten steht "Quellen verwalten" in der Quellenleiste,
    // festgeklebt am rechten Rand (Paket 4). Bei mehreren Quellen scrollt die
    // Leiste waagerecht, und am Anfang liegt der Knopf ueber "+ PDF". Das ist
    // gewollt -- aber "+ PDF" muss nach dem Schieben vollstaendig frei und
    // anklickbar sein. Faellt `flex: none` weg oder wird der Farbverlauf
    // breiter, waere der Upload auf dem Telefon unerreichbar, und bisher
    // haette das kein Test bemerkt.
    await page.setViewportSize({ width: 390, height: 844 });
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Leiste');
    try {
      await hochladen(page, FIXTURE);
      await hochladen(page, MEHRSEITIG);
      await page.getByTestId('ansicht-quellen').click();
      await expect(page.locator('.workspace')).toHaveAttribute('data-view', 'sources');

      const leiste = page.getByTestId('quellenliste');
      const plus = page.getByTestId('pdf-hinzufuegen');
      const punkte = page.getByTestId('quellen-verwalten');

      // Der ⋯-Knopf liegt im Bild, egal wie weit die Leiste geschoben ist.
      // Dafuer klebt er.
      for (const wohin of ['anfang', 'ende'] as const) {
        await leiste.evaluate((e, w) => {
          e.scrollLeft = w === 'ende' ? e.scrollWidth : 0;
        }, wohin);
        const kasten = await punkte.boundingBox();
        expect(kasten, `⋯ fehlt am ${wohin}`).not.toBeNull();
        expect(kasten!.x, `⋯ links aus dem Bild am ${wohin}`).toBeGreaterThanOrEqual(-1);
        expect(kasten!.x + kasten!.width, `⋯ rechts aus dem Bild am ${wohin}`).toBeLessThanOrEqual(
          391,
        );
      }

      // Und ganz nach rechts geschoben gibt er "+ PDF" frei. Beides in einem
      // Zug erhoben: Ob der Knopf frei liegt, haengt an beiden Kaesten
      // zugleich (F-39).
      const lage = await page.evaluate(() => {
        const l = document.querySelector('[data-testid="quellenliste"]')!;
        l.scrollLeft = l.scrollWidth;
        const r = (sel: string) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
        const rp = r('[data-testid="pdf-hinzufuegen"]');
        const rk = r('[data-testid="quellen-verwalten"]');
        if (!rp || !rk) {
          return null;
        }
        return { ueberlappung: Math.round(rp.right - rk.left), plusBreite: Math.round(rp.width) };
      });
      expect(lage, 'einer der beiden Knoepfe fehlt').not.toBeNull();
      expect(lage!.plusBreite, '„+ PDF“ hat keine Breite').toBeGreaterThan(0);
      expect(lage!.ueberlappung, '„+ PDF“ bleibt vom ⋯ verdeckt').toBeLessThanOrEqual(0);

      // Nach oben abgegrenzt: nicht nur sichtbar, sondern auch benutzbar.
      await plus.click();
      await expect(page.getByTestId('dateien')).toHaveCount(1);
    } finally {
      await aufraeumen(page, titel);
    }
  });

  // Schmal, weil dort jede Karte flach ist. Am Rechner braucht es dafuer drei
  // Notizbuecher: In der Zeile mit der Kachel "+ Neues Notizbuch" streckt diese
  // die Karten auf 220 Pixel, und das Menue passt zufaellig hinein.
  test('das Menue einer Notizbuchkarte ist ganz zu sehen und nimmt den Fokus', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Menue');
    try {
      await page.goto('/notizbuecher');
      const karte = page.locator('a.nb-card').filter({ hasText: titel });
      const ausloeser = karte.getByRole('button', { name: /^Optionen für/ });
      await ausloeser.click();
      const umbenennen = page.getByRole('menuitem', { name: 'Umbenennen' });
      await expect(umbenennen).toBeVisible();
      expect(await unerreichbareEintraege(page), 'Abgeschnittene Eintraege').toEqual([]);

      // Es haengt an seinem Knopf und nicht irgendwo im Fenster.
      const knopf = (await ausloeser.boundingBox())!;
      const kasten = (await page.getByRole('menu').boundingBox())!;
      expect(Math.abs(kasten.x + kasten.width - (knopf.x + knopf.width))).toBeLessThanOrEqual(1);
      expect(Math.abs(kasten.y - (knopf.y + knopf.height))).toBeLessThanOrEqual(8);

      // Ohne den Fokus im Menue traefe Enter den Ausloeser und schloesse es.
      await expect(umbenennen).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('dialog-umbenennen')).toBeVisible();
      await page.keyboard.press('Escape');

      // Reicht der Platz darunter nicht, geht es nach oben auf.
      const unterkante = knopf.y + knopf.height;
      await page.setViewportSize({ width: 390, height: Math.ceil(unterkante) + 40 });
      await ausloeser.click();
      await expect(umbenennen).toBeVisible();
      expect(await unerreichbareEintraege(page), 'Abgeschnitten am unteren Rand').toEqual([]);
    } finally {
      await page.setViewportSize({ width: 390, height: 844 });
      await aufraeumen(page, titel);
    }
  });

  test('das Menue einer Quelle ist im Dialog ganz zu sehen', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Quellenmenue');
    try {
      await hochladen(page, FIXTURE);
      await page.getByTestId('quellen-verwalten').click();
      await page
        .getByTestId('dialog-verwalten')
        .getByRole('button', { name: /^Optionen für/ })
        .click();
      await expect(page.getByRole('menuitem', { name: 'Umbenennen' })).toBeVisible();
      expect(await unerreichbareEintraege(page), 'Abgeschnittene Eintraege').toEqual([]);

      // Escape gilt nur dem Menue, der Dialog darunter bleibt offen.
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(page.getByTestId('dialog-verwalten')).toBeVisible();
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('„PDFs hinzufügen“ öffnet den Upload vor „Quellen verwalten“', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Dialoge');
    try {
      await hochladen(page, FIXTURE);
      await page.getByTestId('quellen-verwalten').click();
      const verwalten = page.getByTestId('dialog-verwalten');
      await verwalten.getByRole('button', { name: 'PDFs hinzufügen' }).click();

      const upload = page.getByTestId('dialog-upload');
      await expect(upload).toBeVisible();
      const vorn = await upload.evaluate((dialog) => {
        const { x, y, width, height } = dialog.getBoundingClientRect();
        return dialog.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
      expect(vorn, 'Der Upload-Dialog liegt obenauf').toBe(true);

      // Escape nimmt nur den oberen Dialog weg.
      await page.keyboard.press('Escape');
      await expect(upload).toHaveCount(0);
      await expect(verwalten).toBeVisible();
    } finally {
      await aufraeumen(page, titel);
    }
  });

  // Ohne Hoechsthoehe wuchs der Dialog mit jeder Quelle, am Telefon nach oben aus
  // dem Bild. Die Ueberschrift und die ersten Quellen waren dann nicht mehr zu
  // erreichen, am Rechner fehlte „Fertig“ (F-65).
  test('viele Quellen schieben keinen Dialog aus dem Fenster', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Viele Quellen');
    const verwalten = page.getByTestId('dialog-verwalten');
    const optionen = verwalten.getByRole('button', { name: /^Optionen für/ });
    const oeffnen = async (width: number, height: number) => {
      await page.setViewportSize({ width, height });
      const umschalter = page.getByTestId('ansicht-quellen');
      if (await umschalter.isVisible()) {
        await umschalter.click();
      }
      await page.getByTestId('quellen-verwalten').click();
      await expect(verwalten).toBeVisible();
      return (await verwalten.boundingBox())!;
    };
    const schliessen = async () => {
      await page.getByTestId('verwalten-fertig').click();
      await expect(verwalten).toHaveCount(0);
    };
    try {
      await hochladen(page, FIXTURE);

      // Am Telefon fuellt er das Fenster schon mit einer Quelle, am Rechner nicht.
      expect(await oeffnen(390, 844)).toEqual({ x: 0, y: 0, width: 390, height: 844 });
      await schliessen();
      expect((await oeffnen(1280, 720)).height).toBeLessThan(400);
      await schliessen();

      // Dieselbe Datei mit einem Kommentar am Ende gilt nicht als Dublette.
      const pdf = readFileSync(MEHRSEITIG);
      await page.getByTestId('pdf-hinzufuegen').click();
      await page.getByTestId('dateien').setInputFiles(
        Array.from({ length: 8 }, (_, i) => ({
          name: `quelle-${i + 1}.pdf`,
          mimeType: 'application/pdf',
          buffer: Buffer.concat([pdf, Buffer.from(`\n% ${i}\n`)]),
        })),
      );
      await expect(page.locator('[data-testid^="quelle-"][data-status="ready"]')).toHaveCount(9, {
        timeout: 60_000,
      });
      // „Notizbuch angelegt“ liegt vier Sekunden lang unten im Fenster, hier also
      // auf dem Fuss des Dialogs. Ist das Einlesen schneller, traefe die Pruefung
      // die Meldung statt der Groesse des Dialogs.
      await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
      expect(await verdeckt(page, 'upload-fertig'), '„Fertig“ beim Hochladen').toEqual([]);
      await page.getByTestId('upload-fertig').click();

      for (const [breite, hoehe] of [
        [390, 844],
        [375, 600],
        [844, 390],
        [1280, 560],
      ]) {
        const groesse = `${breite} x ${hoehe}`;
        const kasten = await oeffnen(breite, hoehe);
        expect(kasten.y, `Oberkante bei ${groesse}`).toBeGreaterThanOrEqual(0);
        expect(kasten.y + kasten.height, `Unterkante bei ${groesse}`).toBeLessThanOrEqual(hoehe);

        await expect(optionen).toHaveCount(9);
        for (const knopf of [optionen.last(), optionen.first()]) {
          await knopf.click();
          expect(await unerreichbareEintraege(page), `Menue bei ${groesse}`).toEqual([]);
          await page.keyboard.press('Escape');
          await expect(page.getByRole('menu')).toHaveCount(0);
          // Gerollt wird nur die Liste. Ueberschrift und Knoepfe bleiben stehen.
          expect(await verdeckt(page, 'verwalten-anzahl'), `Kopf bei ${groesse}`).toEqual([]);
          expect(await verdeckt(page, 'verwalten-fertig'), `Fuss bei ${groesse}`).toEqual([]);
        }
        await schliessen();
      }
    } finally {
      await page.setViewportSize({ width: 1280, height: 720 });
      await aufraeumen(page, titel);
    }
  });

  test('eine gescheiterte Frage verdeckt keinen Knopf', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Meldung');
    try {
      await hochladen(page, FIXTURE);
      await page.route('**/api/notebooks/*/messages', (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({
              status: 502,
              json: {
                detail: { code: 'answer_failed', message: 'Bitte später erneut versuchen.' },
              },
            })
          : route.continue(),
      );
      await page.getByTestId('frage').fill(FRAGE);
      await page.getByTestId('absenden').click();
      // Ein Fehler bleibt stehen, bis man ihn schliesst. Was er verdeckt, ist weg.
      const meldung = page.locator('.toast--error');
      await expect(meldung).toHaveCount(1);
      // Solange sie einschwebt, liegt sie noch unter dem Fensterrand.
      await expect(meldung).not.toHaveClass(/is-entering/);

      for (const [width, height] of [
        [1920, 1080],
        [1280, 800],
        [800, 900],
        [390, 844],
      ]) {
        await page.setViewportSize({ width, height });
        await expect
          .poll(() => verdeckt(page, 'absenden'), { message: `„Fragen“ bei ${width} Pixeln` })
          .toEqual([]);
        // Nach oben abgegrenzt: Die Meldung ist ganz zu sehen und steht unten.
        const kasten = (await meldung.boundingBox())!;
        expect(kasten.y, `Meldung bei ${width} Pixeln`).toBeGreaterThan(height / 2);
        expect(kasten.y + kasten.height).toBeLessThanOrEqual(height);
      }

      // Im Dialog liegt unten kein Fragefeld, ueber dem die Meldung stehen muesste.
      // Wiche sie trotzdem aus, laege sie dort auf „Fertig“.
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.getByTestId('pdf-hinzufuegen').click();
      await page.getByTestId('dateien').setInputFiles([MEHRSEITIG, OHNE_TEXT]);
      await expect(page.locator('.upload-item')).toHaveCount(2);
      await expect.poll(() => verdeckt(page, 'upload-fertig')).toEqual([]);
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('das Verbindungsbanner schiebt das Fragefeld nicht aus dem Fenster', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Banner');
    try {
      await hochladen(page, FIXTURE);
      // So antwortet der Proxy, wenn das Backend weg ist (F-59).
      await page.route('**/api/notebooks/*/messages', (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({ status: 502, contentType: 'text/plain', body: '' })
          : route.continue(),
      );
      await page.getByTestId('frage').fill(FRAGE);
      await page.getByTestId('absenden').click();
      await expect(page.getByTestId('verbindungsbanner')).toBeVisible();

      for (const [width, height] of [
        [1280, 720],
        [390, 844],
      ]) {
        await page.setViewportSize({ width, height });
        await expect
          .poll(() => verdeckt(page, 'absenden'), { message: `„Fragen“ bei ${width} Pixeln` })
          .toEqual([]);
        await expect
          .poll(() => verdeckt(page, 'verbindung-erneut'), {
            message: `Banner bei ${width} Pixeln`,
          })
          .toEqual([]);
      }
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('mehrere Belege bleiben auf dem Telefon auseinanderzuhalten', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Belege');
    try {
      await hochladen(page, FIXTURE);
      // Das Modell-Double belegt jede Antwort genau einmal, hier braucht es zwei.
      await page.route('**/api/notebooks/*/messages', async (route) => {
        if (route.request().method() !== 'GET') {
          return route.continue();
        }
        const antwort = await route.fetch();
        const verlauf = await antwort.json();
        for (const nachricht of verlauf) {
          const [beleg] = nachricht.citations;
          if (beleg) {
            nachricht.citations = [beleg, { ...beleg, marker: 2 }];
            nachricht.content = 'Erstens [1]. Zweitens [2].';
          }
        }
        return route.fulfill({ response: antwort, json: verlauf });
      });
      await page.getByTestId('frage').fill(FRAGE);
      await page.getByTestId('absenden').click();

      const erster = (await page.getByTestId('belegquelle-1').boundingBox())!;
      const zweiter = (await page.getByTestId('belegquelle-2').boundingBox())!;
      expect(zweiter.y, 'Die Belege stehen nebeneinander').toBe(erster.y);
      expect(zweiter.x - (erster.x + erster.width), 'Abstand').toBeGreaterThanOrEqual(4);

      await page.getByTestId('beleg-1').click();
      await expect(page.getByTestId('fundstelle-anzeige')).toHaveText(/Fundstelle 1 von 2/);
      await page.getByTestId('sheet-vollbild').click();
      await expect(page.getByTestId('zurueck-zur-antwort')).toBeVisible();
      for (const name of ['fundstelle-anzeige', 'fundstelle-vor', 'zurueck-zur-antwort']) {
        await expect.poll(() => verdeckt(page, name), { message: name }).toEqual([]);
      }
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('auf einem schmalen Geraet bleibt alles erreichbar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Mobil');
    try {
      await hochladen(page, FIXTURE);
      await page.getByTestId('frage').fill(FRAGE);
      await page.getByTestId('absenden').click();
      await expect(page.locator('[data-rolle="assistant"]')).toHaveCount(1, {
        timeout: 30_000,
      });

      const beleg = page.locator('[data-rolle="assistant"]').first().getByTestId('beleg-1');
      await beleg.scrollIntoViewIfNeeded();
      await expect(beleg).toBeVisible();
      await beleg.click();
      await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-painted', 'true', {
        timeout: 30_000,
      });

      // Nichts darf seitlich aus dem Bild laufen - sonst ist die Seite auf dem
      // Telefon nur mit horizontalem Scrollen bedienbar.
      //
      // Geprueft werden beide Scrollbereiche. Das Dokument allein genuegt
      // nicht: Die Seite fuellt die Fensterhoehe, der Inhalt scrollt in einem
      // inneren Behaelter, und eine zu breite Spalte zeigte sich dort als
      // waagerechter Balken, waehrend documentElement unauffaellig blieb.
      //
      // Hier stand `document.querySelector('main')` mit einem stillen
      // Ersatzwert `: 0`. Das Notizbuch bringt aber gar kein `<main>` mit --
      // sein Scrollbereich ist der Wirtskasten der Komponente. Die Pruefung
      // fiel damit unbemerkt auf die Haelfte zurueck und haette eine zu breite
      // Spalte im inneren Behaelter nicht mehr gesehen. Statt eines
      // Ersatzwertes gibt es deshalb `null`, und `null` ist ein Fehlschlag --
      // dieselbe Lehre wie in F-20 und F-29: Eine Pruefung, die nichts findet,
      // darf nicht aussehen wie eine bestandene.
      const ueberbreite = await page.evaluate(() => {
        const dok = document.documentElement;
        const haupt = document.querySelector('main, app-notizbuch');
        if (!haupt) {
          return null;
        }
        return Math.max(dok.scrollWidth - dok.clientWidth, haupt.scrollWidth - haupt.clientWidth);
      });
      expect(
        ueberbreite,
        'Der Scrollbereich der Seite wurde nicht gefunden - die Pruefung haette nichts geprueft',
      ).not.toBeNull();
      expect(ueberbreite, 'Die Seite ist breiter als das Gerät').toBeLessThanOrEqual(1);
    } finally {
      await aufraeumen(page, titel);
    }
  });
});

/**
 * Das PDF am Telefon (E-39): mit Beruehrung und drei Geraetepixeln je CSS-Pixel.
 *
 * Die Zusicherungen grenzen nach beiden Seiten ab. „Die Fundstelle ist ganz zu
 * sehen" waere auch bei einer briefmarkengrossen Seite wahr.
 */
test.describe('Das PDF am Telefon', () => {
  // Ohne `isMobile` beachtet der Browser die Viewport-Angabe nicht, und zwei
  // Finger vergroessern die Anwendung nie.
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
  });

  /** Zwei Finger um einen Punkt, deren Abstand sich der Reihe nach aendert. */
  async function zweiFinger(page: Page, x: number, y: number, abstaende: number[]) {
    const sitzung = await page.context().newCDPSession(page);
    for (const [i, abstand] of abstaende.entries()) {
      await sitzung.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [
          { x: x - abstand / 2, y, id: 0 },
          { x: x + abstand / 2, y, id: 1 },
        ],
      });
    }
    await sitzung.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sitzung.detach();
  }

  const appZoom = (page: Page) => page.evaluate(() => window.visualViewport!.scale);

  /** Was zu sehen ist, in einem Zug erhoben (F-39). Masse relativ zum Betrachter. */
  async function bild(page: Page, soll: { seite: number; zoomUeber?: number; zoomUnter?: number }) {
    const griff = await page.waitForFunction(({ seite, zoomUeber, zoomUnter }) => {
      const viewer = document.querySelector<HTMLElement>('[data-testid="pdf-viewer"]');
      const canvas = viewer?.querySelector('canvas');
      const zoom = Number(viewer?.dataset['renderedZoom']);
      if (
        !viewer ||
        !canvas ||
        // Ausgeblendet misst alles 0, und „gezeichnet“ bleibt dabei stehen.
        viewer.clientWidth === 0 ||
        viewer.dataset['painted'] !== 'true' ||
        Number(viewer.dataset['renderedPage']) !== seite ||
        zoom <= (zoomUeber ?? 0) ||
        zoom >= (zoomUnter ?? Infinity)
      ) {
        return null;
      }
      const rahmen = viewer.getBoundingClientRect();
      const blatt = canvas.getBoundingClientRect();
      const zeilen = [...viewer.querySelectorAll('[data-testid="markierung"]')].map((m) =>
        m.getBoundingClientRect(),
      );
      return {
        zoom,
        fenster: { breite: viewer.clientWidth, hoehe: viewer.clientHeight, ...rahmen.toJSON() },
        blatt: {
          links: blatt.left - rahmen.left,
          oben: blatt.top - rahmen.top,
          breite: blatt.width,
        },
        canvasBreite: canvas.width,
        waagerechtVerdeckt: viewer.scrollWidth - viewer.clientWidth,
        gescrollt: viewer.scrollTop,
        stelle: zeilen.length
          ? {
              links: Math.min(...zeilen.map((z) => z.left)) - rahmen.left,
              rechts: Math.max(...zeilen.map((z) => z.right)) - rahmen.left,
              oben: Math.min(...zeilen.map((z) => z.top)) - rahmen.top,
              unten: Math.max(...zeilen.map((z) => z.bottom)) - rahmen.top,
            }
          : null,
      };
    }, soll);
    return (await griff.jsonValue())!;
  }

  function ganzZuSehen(b: Awaited<ReturnType<typeof bild>>): void {
    const stelle = b.stelle!;
    expect(stelle.links, 'links abgeschnitten').toBeGreaterThanOrEqual(0);
    expect(stelle.rechts, 'rechts abgeschnitten').toBeLessThanOrEqual(b.fenster.breite);
    expect(stelle.oben, 'oben abgeschnitten').toBeGreaterThanOrEqual(0);
    expect(stelle.unten, 'unten abgeschnitten').toBeLessThanOrEqual(b.fenster.hoehe);
    // Und so gross wie moeglich: Entweder fuellt sie die Breite, oder 100 % sind erreicht.
    if (b.zoom < 1) {
      expect(stelle.rechts - stelle.links).toBeGreaterThan(b.fenster.breite * 0.85);
    }
    expect(b.zoom).toBeLessThanOrEqual(1);
  }

  test('Fundstelle ganz zu sehen, mit zwei Fingern zoomen, blaettern', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Telefon');
    try {
      await hochladen(page, FIXTURE);
      await page.getByTestId('frage').fill(FRAGE);
      await page.getByTestId('absenden').click();
      const beleg = page.locator('[data-rolle="assistant"]').first().getByTestId('beleg-1');
      await beleg.click({ timeout: 60_000 });
      await expect(page.getByTestId('sheet-seite')).toHaveText('S. 2 / 3');

      // Die Blase faehrt herein und aendert ihre Hoehe mit einer Bewegung.
      // Die Finger brauchen ihren festen Platz im Fenster.
      const stehtStill = () =>
        expect
          .poll(() => page.locator('#sources').evaluate((e) => e.getAnimations().length))
          .toBe(0);
      await stehtStill();
      const anfang = await bild(page, { seite: 2 });
      ganzZuSehen(anfang);
      expect(anfang.canvasBreite / anfang.blatt.breite, 'unscharf gezeichnet').toBeCloseTo(3, 1);

      // Schmaler geworden, etwa nach dem Drehen: kleiner, aber wieder ganz.
      await page.setViewportSize({ width: 320, height: 700 });
      await expect
        .poll(async () => (await bild(page, { seite: 2 })).zoom)
        .toBeLessThan(anfang.zoom);
      await expect(async () => ganzZuSehen(await bild(page, { seite: 2 }))).toPass();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(async () => (await bild(page, { seite: 2 })).zoom).toBe(anfang.zoom);
      await stehtStill();
      await expect(async () => ganzZuSehen(await bild(page, { seite: 2 }))).toPass();

      // Zwei Finger auf der Fundstelle, auf den doppelten Abstand gezogen.
      const vorher = await bild(page, { seite: 2 });
      const x = vorher.fenster.x + vorher.fenster.breite / 2;
      const y = vorher.fenster.y + (vorher.stelle!.oben + vorher.stelle!.unten) / 2;
      await zweiFinger(page, x, y, [100, 120, 150, 180, 200]);

      const nachher = await bild(page, { seite: 2, zoomUeber: vorher.zoom * 1.5 });
      expect(nachher.zoom / vorher.zoom).toBeCloseTo(2, 1);
      expect(nachher.blatt.breite / vorher.blatt.breite).toBeCloseTo(2, 1);
      // Was zwischen den Fingern lag, liegt dort noch.
      const unterFingern = (b: typeof vorher) => ({
        x: (x - b.fenster.x - b.blatt.links) / b.blatt.breite,
        y: (y - b.fenster.y - b.blatt.oben) / b.blatt.breite,
      });
      expect(unterFingern(nachher).x).toBeCloseTo(unterFingern(vorher).x, 2);
      expect(unterFingern(nachher).y).toBeCloseTo(unterFingern(vorher).y, 2);
      // Gezoomt ist die Seite, nicht die Anwendung.
      expect(await appZoom(page)).toBe(1);

      // Und kleiner als der Bildschirm wird sie nicht.
      await zweiFinger(page, x, y, [300, 150, 20]);
      const klein = await bild(page, { seite: 2, zoomUnter: vorher.zoom });
      expect(klein.waagerechtVerdeckt).toBe(0);
      expect(klein.blatt.breite).toBeGreaterThan(klein.fenster.breite * 0.9);

      // Blaettern: Die neue Seite beginnt oben, die Fundstelle bleibt auf ihrer.
      await page.getByTestId('sheet-seite-vor').click();
      const dritte = await bild(page, { seite: 3 });
      expect(dritte.gescrollt).toBe(0);
      expect(dritte.stelle).toBeNull();
      await expect(page.getByTestId('sheet-seite-vor')).toBeDisabled();

      // Derselbe Beleg noch einmal: zurueck auf seine Seite, wieder ganz zu sehen.
      await page.getByTestId('sheet-schliessen').click();
      await beleg.click();
      await expect.poll(async () => (await bild(page, { seite: 2 })).zoom).toBe(anfang.zoom);
      ganzZuSehen(await bild(page, { seite: 2 }));
      await page.getByTestId('sheet-schliessen').click();

      // In der Ansicht „Quellen“ passt die ganze Seite in die Breite.
      await page.getByTestId('ansicht-quellen').click();
      await expect.poll(async () => (await bild(page, { seite: 2 })).waagerechtVerdeckt).toBe(0);
      const quellen = await bild(page, { seite: 2 });
      expect(quellen.blatt.breite).toBeGreaterThan(quellen.fenster.breite * 0.9);
    } finally {
      await aufraeumen(page, titel);
    }
  });

  test('unter „Quellen“ zoomen nur die Finger, und nur das PDF', async ({ page }) => {
    await anmelden(page);
    const titel = await notizbuchAnlegen(page, 'Telefonzoom');
    try {
      await hochladen(page, FIXTURE);
      await page.getByTestId('ansicht-quellen').click();
      const anfang = await bild(page, { seite: 1 });

      // Ohne Leiste gehoert der Seite das ganze Fenster. Die Seitenzahl bleibt.
      await expect(page.getByTestId('werkzeugleiste')).toHaveCount(0);
      await expect(page.getByTestId('seite-eingabe')).toBeVisible();
      expect(anfang.fenster.breite).toBeGreaterThan(380);
      expect(anfang.waagerechtVerdeckt).toBe(0);
      expect(anfang.blatt.breite).toBeGreaterThan(anfang.fenster.breite * 0.9);

      const x = anfang.fenster.x + anfang.fenster.breite / 2;
      const y = anfang.fenster.y + 200;
      const stelleUnter = (b: typeof anfang, px: number, py: number) => ({
        x: (px - b.fenster.x - b.blatt.links) / b.blatt.breite,
        y: (py - b.fenster.y - b.blatt.oben) / b.blatt.breite,
      });

      // Auf und wieder ganz zusammen: Danach gilt die Seite als eingepasst und
      // folgt dem Fenster, auch ohne einen Knopf dafuer.
      await zweiFinger(page, x, y, [100, 150, 200]);
      const gross = await bild(page, { seite: 1, zoomUeber: anfang.zoom * 1.5 });
      expect(gross.zoom / anfang.zoom).toBeCloseTo(2, 1);
      await zweiFinger(page, x, y, [300, 150, 20]);
      await expect.poll(async () => (await bild(page, { seite: 1 })).zoom).toBe(anfang.zoom);
      await page.setViewportSize({ width: 320, height: 700 });
      const schmaler = await bild(page, { seite: 1, zoomUnter: anfang.zoom });
      expect(schmaler.waagerechtVerdeckt).toBe(0);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(async () => (await bild(page, { seite: 1 })).zoom).toBe(anfang.zoom);

      // Einmal tippen tut nichts, auch zweimal mit Pause nicht.
      await page.touchscreen.tap(x + 60, y);
      await page.waitForTimeout(600);
      await page.touchscreen.tap(x + 60, y);
      await page.waitForTimeout(600);
      expect((await bild(page, { seite: 1 })).zoom).toBe(anfang.zoom);

      // Doppelt getippt wird es doppelt so gross, und die Stelle bleibt liegen.
      await page.touchscreen.tap(x + 60, y);
      await page.touchscreen.tap(x + 60, y);
      const getippt = await bild(page, { seite: 1, zoomUeber: anfang.zoom * 1.5 });
      expect(getippt.zoom / anfang.zoom).toBeCloseTo(2, 1);
      expect(stelleUnter(getippt, x + 60, y).x).toBeCloseTo(stelleUnter(anfang, x + 60, y).x, 2);
      expect(stelleUnter(getippt, x + 60, y).y).toBeCloseTo(stelleUnter(anfang, x + 60, y).y, 2);

      // Und noch einmal: wieder eingepasst.
      await page.touchscreen.tap(x, y);
      await page.touchscreen.tap(x, y);
      await expect.poll(async () => (await bild(page, { seite: 1 })).zoom).toBe(anfang.zoom);
      expect((await bild(page, { seite: 1 })).waagerechtVerdeckt).toBe(0);

      // Neben dem PDF vergroessern zwei Finger nicht die ganze Anwendung.
      for (const neben of ['seitenwechsler', 'ansicht-quellen', 'krume']) {
        const kasten = (await page.getByTestId(neben).boundingBox())!;
        await zweiFinger(page, x, kasten.y + kasten.height / 2, [60, 90, 120, 160]);
        await page.waitForTimeout(200);
        expect(await appZoom(page), neben).toBe(1);
      }
    } finally {
      await aufraeumen(page, titel);
    }
  });
});
