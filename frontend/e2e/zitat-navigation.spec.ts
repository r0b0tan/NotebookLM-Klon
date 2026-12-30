import { expect, test, type Page } from '@playwright/test';

/**
 * Gegenprobe zur Zitat-Navigation im echten Browser.
 *
 * Die Backend-Tests sichern die Invarianten der Extraktion. Ob die Markierung
 * im Browser tatsaechlich ueber dem zitierten Text sitzt, laesst sich nur hier
 * pruefen - und zwar objektiv statt per Augenmass:
 *
 * Gemessen werden die Pixel des gerenderten Canvas unterhalb der Markierung.
 * Ist dort kein Text, ist die Markierung falsch platziert. Und weil zwei
 * identische Saetze identisch gerendert werden, muessen die Tintenprofile
 * beider Fundstellen uebereinstimmen - bei einer Verschiebung um eine Zeile
 * tun sie das nicht.
 */

interface InkMeasurement {
  readonly ratio: number;
  readonly profile: readonly number[];
  /** Anteil der Laengsachse der Markierung, ueber den sich Tinte erstreckt.
   *
   * Eine korrekt sitzende Markierung umschliesst den zitierten Text genau:
   * sie beginnt am ersten Buchstaben und endet am letzten, die Abdeckung
   * liegt also nahe 1. Eine seitlich verschobene Markierung ragt ueber das
   * Zeilenende hinaus - sie findet dort zwar noch Text, aber nicht mehr ueber
   * ihre ganze Laenge.
   */
  readonly coverage: number;
}

interface CanvasState {
  readonly page: number;
  readonly zoom: number;
  readonly width: number;
  readonly height: number;
  readonly opaqueRatio: number;
}

/** Woran ein brauchbarer Renderzustand zu erkennen ist.
 *
 * Leer gelassen heisst: irgendein fertiger Zustand genuegt. Gesetzt heisst:
 * **dieser** Zustand, und zwar in derselben Erhebung wie die Pixel.
 */
interface Erwartung {
  readonly zoom?: number;
  readonly seite?: number;
}

/** Frist fuer den vollstaendigen Renderzustand.
 *
 * Dieselbe Zeit, die Playwright einer `expect`-Zusicherung gibt und die
 * vorher fuer `data-painted` allein galt -- die Wartezeit waechst also nicht,
 * sie deckt nur jetzt den ganzen Zustand statt eines einzelnen Attributs.
 */
const RENDERZUSTAND_FRIST = 5_000;

/** Misst die Tinte (dunkle Pixel) im Canvas-Bereich unter der Markierung. */
async function measureInkUnderHighlight(page: Page): Promise<InkMeasurement> {
  return page.evaluate(() => {
    const highlight = document.querySelector<HTMLElement>('[data-testid="markierung"]');
    if (!highlight) {
      throw new Error('Keine Markierung im DOM');
    }
    const pageNumber = highlight.dataset['page'];
    const canvas = document.querySelector<HTMLCanvasElement>(`canvas[data-page="${pageNumber}"]`);
    const context = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !context) {
      throw new Error('Kein Canvas zur Markierung');
    }

    const canvasBox = canvas.getBoundingClientRect();
    const box = highlight.getBoundingClientRect();
    // Von CSS-Pixeln in Canvas-Pixel umrechnen (identisch, solange das Canvas
    // per CSS nicht skaliert wird - wird hier mitgeprueft).
    const scaleX = canvas.width / canvasBox.width;
    const scaleY = canvas.height / canvasBox.height;
    const x = Math.round((box.left - canvasBox.left) * scaleX);
    const y = Math.round((box.top - canvasBox.top) * scaleY);
    const w = Math.max(1, Math.round(box.width * scaleX));
    const h = Math.max(1, Math.round(box.height * scaleY));

    const { data } = context.getImageData(x, y, w, h);
    const columns = new Array<number>(w).fill(0);
    const rows = new Array<number>(h).fill(0);
    let dark = 0;
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4;
        // Alpha zuerst pruefen: ein ungezeichnetes Canvas liefert (0,0,0,0),
        // und das wuerde als tiefschwarze Tinte durchgehen.
        if (data[i + 3] < 250) {
          continue;
        }
        const luminance = (data[i] + data[i + 1] + data[i + 2]) / 3;
        if (luminance < 160) {
          dark++;
          columns[col]++;
          rows[row]++;
        }
      }
    }
    // Abdeckung entlang der laengeren Achse messen: bei gedrehten Seiten
    // steht der Text senkrecht, dann ist die Hoehe die Laengsachse.
    const along = w >= h ? columns : rows;
    const first = along.findIndex((v) => v > 0);
    const last = along.length - 1 - [...along].reverse().findIndex((v) => v > 0);
    const coverage = first === -1 ? 0 : (last - first + 1) / along.length;

    return { ratio: dark / (w * h), profile: columns.map((c) => c / h), coverage };
  });
}

/** Position der Markierung relativ zum Canvas, als Anteil 0..1. */
async function relativeHighlightBox(page: Page) {
  return page.evaluate(() => {
    const highlight = document.querySelector<HTMLElement>('[data-testid="markierung"]');
    const pageNumber = highlight?.dataset['page'];
    const canvas = document.querySelector<HTMLCanvasElement>(`canvas[data-page="${pageNumber}"]`);
    if (!highlight || !canvas) {
      throw new Error('Markierung oder Canvas fehlt');
    }
    const c = canvas.getBoundingClientRect();
    const b = highlight.getBoundingClientRect();
    return {
      x: (b.left - c.left) / c.width,
      y: (b.top - c.top) / c.height,
      w: b.width / c.width,
      h: b.height / c.height,
      canvasWidth: c.width,
      canvasHeight: c.height,
    };
  });
}

/** Maximale Abweichung zweier Tintenprofile. */
function profileDistance(a: readonly number[], b: readonly number[]): number {
  const length = Math.min(a.length, b.length);
  let worst = Math.abs(a.length - b.length) > 2 ? 1 : 0;
  for (let i = 0; i < length; i++) {
    worst = Math.max(worst, Math.abs(a[i] - b[i]));
  }
  return worst;
}

/** Erhebt den vollstaendigen Renderzustand -- oder gar keinen.
 *
 * Gemessen wird die Seite, die die Komponente selbst als gezeichnet meldet
 * (`data-rendered-page`). Das ist strenger als eine feste Seitennummer: Die
 * Behauptung der Komponente wird gegen die Pixel geprueft, die tatsaechlich
 * auf dem Canvas stehen. Seit der Betrachter nur noch die gebrauchte Seite
 * rendert (E-18), gibt es ohnehin nicht mehr zu jeder Seite ein Canvas.
 *
 * **Alles in einem Zug, und zwar im Browser.** Vorher wartete der Test erst
 * auf `data-painted`, las danach `data-rendered-page` und mass dann die
 * Pixel -- drei Zeitpunkte, zwischen denen die Komponente neu laden kann.
 * Genau das ist am 29.12. passiert, siehe F-39. Diese Funktion liefert einen
 * Zustand nur, wenn alle Angaben **gleichzeitig** zusammenpassen, und wartet
 * sonst weiter: keine feste Wartezeit, sondern eine Bedingung.
 */
async function renderzustand(page: Page, erwartung: Erwartung = {}): Promise<CanvasState> {
  try {
    const handle = await page.waitForFunction(
      (soll: Erwartung) => {
        const viewer = document.querySelector<HTMLElement>('[data-testid="pdf-viewer"]');
        if (!viewer || viewer.dataset['painted'] !== 'true') {
          return null;
        }
        const gezeichneterZoom = Number(viewer.dataset['renderedZoom']);
        if (!Number.isFinite(gezeichneterZoom)) {
          return null;
        }
        if (soll.zoom !== undefined && gezeichneterZoom !== soll.zoom) {
          return null;
        }
        const nummer = viewer.dataset['renderedPage'];
        if (!nummer || nummer === 'null') {
          return null;
        }
        if (soll.seite !== undefined && Number(nummer) !== soll.seite) {
          return null;
        }
        const canvas = document.querySelector<HTMLCanvasElement>(`canvas[data-page="${nummer}"]`);
        const context = canvas?.getContext('2d', { willReadFrequently: true });
        if (!canvas || !context) {
          return null;
        }
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let opaque = 0;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] >= 250) {
            opaque++;
          }
        }
        // Erst hier steht fest, dass Seite, Zoom und Pixel aus demselben
        // Zustand stammen.
        return {
          page: Number(nummer),
          zoom: gezeichneterZoom,
          width: canvas.width,
          height: canvas.height,
          opaqueRatio: opaque / (canvas.width * canvas.height),
        };
      },
      erwartung,
      { timeout: RENDERZUSTAND_FRIST },
    );
    return await handle.jsonValue();
  } catch (fehler) {
    // Nichts wird verschluckt: Der Fehlschlag bleibt ein Fehlschlag, bekommt
    // aber den Befund mit, den die blosse Zeitueberschreitung nicht nennt.
    const erwartet = Object.entries(erwartung)
      .filter(([, wert]) => wert !== undefined)
      .map(([name, wert]) => `${name} ${wert}`)
      .join(', ');
    throw new Error(
      `Kein vollstaendiger Renderzustand innerhalb von ${RENDERZUSTAND_FRIST} ms` +
        `${erwartet ? ` (erwartet: ${erwartet})` : ''}: ${await renderbefund(page)}`,
      { cause: fehler },
    );
  }
}

/** Was die Komponente im Augenblick des Fehlschlags meldet. */
async function renderbefund(page: Page): Promise<string> {
  return page.evaluate(() => {
    const viewer = document.querySelector<HTMLElement>('[data-testid="pdf-viewer"]');
    if (!viewer) {
      return 'Es gibt kein Element mit data-testid="pdf-viewer".';
    }
    const nummer = viewer.dataset['renderedPage'] ?? '(fehlt)';
    const canvas = document.querySelector(`canvas[data-page="${nummer}"]`);
    return (
      `data-painted=${viewer.dataset['painted'] ?? '(fehlt)'}, ` +
      `data-rendered-page=${nummer}, ` +
      `data-rendered-zoom=${viewer.dataset['renderedZoom'] ?? '(fehlt)'}, ` +
      `Canvas zur gemeldeten Seite: ${canvas ? 'ja' : 'nein'}`
    );
  });
}

/** Wartet, bis gezeichnet wurde - und prueft, dass wirklich gezeichnet wurde.
 *
 * Die Groessenpruefung ist kein Beiwerk: ein nie bemaltes Canvas behaelt die
 * Standardmasse 300x150 und besteht sonst jede inhaltliche Pruefung, weil
 * seine Pixel transparent sind.
 */
async function waitUntilPainted(page: Page, erwartung: Erwartung = {}): Promise<CanvasState> {
  const state = await renderzustand(page, erwartung);
  expect(
    state.width === 300 && state.height === 150,
    'Canvas hat die Standardmasse 300x150 - es wurde nie gezeichnet',
  ).toBe(false);
  expect(
    state.opaqueRatio,
    'Canvas ist ueberwiegend transparent - die Seite wurde nicht gerendert',
  ).toBeGreaterThan(0.95);
  return state;
}

async function openDocument(page: Page, id: string): Promise<void> {
  // Die Pruefseite liegt unter /pruefseite; die Wurzel gehoert jetzt der
  // Anwendung selbst.
  await page.goto('/pruefseite');
  await page.getByTestId(`doc-${id}`).click();
  await expect(page.locator('canvas[data-page="1"]')).toBeVisible();
  await waitUntilPainted(page);
}

/** Waehlt eine Fundstelle und wartet, bis *deren* Markierung im DOM steht.
 *
 * Auf [data-testid="markierung"] allein zu warten genuegt nicht: beim Wechsel
 * zwischen zwei Fundstellen ist die Bedingung schon durch die alte Markierung
 * erfuellt. Der Test misst dann die vorherige Stelle - und vergleicht sie im
 * schlimmsten Fall mit sich selbst, was jede Abweichung unsichtbar macht.
 */
async function selectCitation(page: Page, id: string): Promise<void> {
  await page.getByTestId(`cite-${id}`).click();
  // .first(), weil ein Beleg aus mehreren Zeilen besteht und dann mehrere
  // Markierungen erzeugt. Die Bedingung bleibt dieselbe: Es wird gewartet,
  // bis mindestens eine Markierung *dieser* Fundstelle im DOM steht.
  const markierung = page.locator(`[data-testid="markierung"][data-citation="${id}"]`).first();
  await expect(markierung).toBeVisible();

  // Und dann, dass die Seite darunter wirklich gezeichnet ist.
  //
  // Seit der Betrachter nur die gebrauchte Seite rendert (E-18), kann ein
  // Beleg einen Seitenwechsel ausloesen. Die Markierung steht sofort im DOM,
  // die Pixel brauchen laenger - und `data-painted` steht in diesem Moment
  // noch vom vorherigen Durchgang auf true. Wer nur darauf wartet, misst ein
  // leeres Canvas und bekommt null Tinte unter einer korrekt sitzenden
  // Markierung. Dieselbe Falle wie bei der Zoomstufe (F-04), nur fuer die
  // Seite: Es braucht die Angabe, *was* gezeichnet wurde.
  //
  // Beides zusammen, nicht nacheinander: Seite und Fertig-Signal in zwei
  // Zusicherungen hintereinander koennen beide einmal gegolten haben, ohne je
  // gleichzeitig zu gelten -- siehe F-39.
  const seite = Number(await markierung.getAttribute('data-page'));
  expect(Number.isInteger(seite), 'Die Markierung nennt keine Seite').toBe(true);
  const state = await waitUntilPainted(page, { seite });
  expect(state.page, 'Gezeichnet wurde eine andere Seite als die der Markierung').toBe(seite);
}

async function setZoom(page: Page, zoom: number): Promise<void> {
  await page.getByTestId(`zoom-${zoom}`).click();
  // Auf die tatsaechlich gezeichnete Zoomstufe warten, nicht nur auf
  // "fertig": letzteres steht direkt nach dem Klick noch vom vorherigen
  // Rendern auf true. Die Zoomstufe ist Teil desselben Zustands wie die
  // Pixel, deshalb wird sie dort geprueft und nicht in einem eigenen Schritt
  // davor.
  const state = await waitUntilPainted(page, { zoom });
  expect(state.zoom, 'Gezeichnet wurde eine andere Zoomstufe').toBe(zoom);
}

test.describe('Zitat-Navigation', () => {
  for (const zoom of [1, 1.75]) {
    test(`derselbe Satz zweimal, beide Fundstellen treffen (Zoom ${zoom * 100} %)`, async ({
      page,
    }) => {
      await openDocument(page, 'duplicate');
      await setZoom(page, zoom);

      await selectCitation(page, 'duplicate-s1-1');
      const first = await measureInkUnderHighlight(page);
      const firstBox = await relativeHighlightBox(page);

      await selectCitation(page, 'duplicate-s1-2');
      const second = await measureInkUnderHighlight(page);
      const secondBox = await relativeHighlightBox(page);

      // Unter beiden Markierungen steht tatsaechlich Text ...
      expect(first.ratio).toBeGreaterThan(0.02);
      expect(second.ratio).toBeGreaterThan(0.02);
      // ... und zwar ueber die gesamte Laenge der Markierung.
      expect(first.coverage).toBeGreaterThan(0.9);
      expect(second.coverage).toBeGreaterThan(0.9);

      // Es sind zwei verschiedene Stellen.
      expect(Math.abs(firstBox.y - secondBox.y)).toBeGreaterThan(0.2);

      // Und es ist zweimal derselbe Satz: die Tintenprofile muessen passen.
      expect(profileDistance(first.profile, second.profile)).toBeLessThan(0.2);
    });
  }

  test('Markierung skaliert mit dem Zoom, ohne zu verrutschen', async ({ page }) => {
    await openDocument(page, 'duplicate');
    await selectCitation(page, 'duplicate-s1-1');

    await setZoom(page, 1);
    const small = await relativeHighlightBox(page);

    await setZoom(page, 1.75);
    const large = await relativeHighlightBox(page);

    // Die Seite wird groesser gerendert ...
    expect(large.canvasWidth).toBeGreaterThan(small.canvasWidth * 1.5);
    // ... die relative Lage der Markierung bleibt dieselbe.
    expect(large.x).toBeCloseTo(small.x, 2);
    expect(large.y).toBeCloseTo(small.y, 2);
    expect(large.w).toBeCloseTo(small.w, 2);
  });

  test('die vergroesserte Seite laesst sich mit der Maus in jede Ecke ziehen', async ({ page }) => {
    // Schmal genug, dass die Seite bei 175 % in beide Richtungen uebersteht.
    await page.setViewportSize({ width: 900, height: 700 });
    await openDocument(page, 'duplicate');
    await setZoom(page, 1.75);

    const viewer = page.getByTestId('pdf-viewer');
    await viewer.evaluate((v) => v.scrollTo(0, 0));
    await viewer.scrollIntoViewIfNeeded();
    const box = (await viewer.boundingBox())!;
    const mitte = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const lage = () =>
      viewer.evaluate((v) => ({
        x: v.scrollLeft,
        y: v.scrollTop,
        maxX: v.scrollWidth - v.clientWidth,
        maxY: v.scrollHeight - v.clientHeight,
      }));
    const ziehen = async (dx: number, dy: number) => {
      await page.mouse.move(mitte.x, mitte.y);
      await page.mouse.down();
      await page.mouse.move(mitte.x + dx, mitte.y + dy, { steps: 5 });
      await page.mouse.up();
    };

    const anfang = await lage();
    expect(anfang.maxX, 'Seitlich steht nichts ueber').toBeGreaterThan(100);
    expect(anfang.maxY, 'Nach unten steht nichts ueber').toBeGreaterThan(100);

    // Die Seite folgt der Maus genau: nach links oben gezogen, kommt zum
    // Vorschein, was rechts unten liegt.
    await ziehen(-80, -60);
    expect(await lage()).toMatchObject({ x: 80, y: 60 });

    // Nach dem Loslassen bewegt die Maus nichts mehr.
    await page.mouse.move(mitte.x + 50, mitte.y + 50);
    expect(await lage()).toMatchObject({ x: 80, y: 60 });

    // Ueber den Rand des Betrachters hinaus und dort losgelassen: Der Zug geht
    // draussen weiter, und die Seite klebt danach nicht an der Maus.
    await viewer.evaluate((v) => v.scrollTo(0, 0));
    await page.mouse.move(box.x + 40, mitte.y);
    await page.mouse.down();
    await page.mouse.move(box.x - 10, mitte.y, { steps: 5 });
    expect(await lage()).toMatchObject({ x: 50, y: 0 });
    await page.mouse.up();
    await page.mouse.move(mitte.x, mitte.y);
    expect(await lage()).toMatchObject({ x: 50, y: 0 });

    // Bis in die gegenueberliegende Ecke und zurueck.
    for (let i = 0; i < 12; i++) {
      await ziehen(-300, -250);
    }
    const ecke = await lage();
    expect(Math.abs(ecke.x - ecke.maxX)).toBeLessThanOrEqual(1);
    expect(Math.abs(ecke.y - ecke.maxY)).toBeLessThanOrEqual(1);
    for (let i = 0; i < 12; i++) {
      await ziehen(300, 250);
    }
    expect(await lage()).toMatchObject({ x: 0, y: 0 });
  });

  test('der Mauszeiger verspricht das Ziehen nur, wo es etwas zu ziehen gibt', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 700 });
    await openDocument(page, 'duplicate');
    const seite = page.locator('[data-page-wrapper]');
    const zeiger = () => seite.evaluate((s) => getComputedStyle(s).cursor);

    await setZoom(page, 1.75);
    await seite.hover();
    expect(await zeiger()).toBe('grab');
    await page.mouse.down();
    expect(await zeiger()).toBe('grabbing');
    await page.mouse.up();

    // Hoch genug, dass die Seite bei 100 % ganz hineinpasst.
    await page.setViewportSize({ width: 1300, height: 1500 });
    await setZoom(page, 1);
    await seite.hover();
    expect(await zeiger()).toBe('auto');
  });

  test('gedreht und beschnitten zugleich: Markierung sitzt auf dem Text', async ({ page }) => {
    await openDocument(page, 'rotated_cropbox');
    await selectCitation(page, 'rotated_cropbox-s1-1');

    const ink = await measureInkUnderHighlight(page);
    expect(ink.ratio).toBeGreaterThan(0.02);
    expect(ink.coverage).toBeGreaterThan(0.9);

    const box = await relativeHighlightBox(page);
    // Die Seite ist quer: breiter als hoch.
    expect(box.canvasWidth).toBeGreaterThan(box.canvasHeight);
    // Ein waagerechter Satz wird durch die Drehung zu einem schmalen,
    // hohen Streifen.
    expect(box.h).toBeGreaterThan(box.w * 4);
  });

  for (const id of ['simple', 'cropbox', 'rotated_90', 'rotated_180', 'rotated_270']) {
    test(`Markierung trifft Text in ${id}`, async ({ page }) => {
      await openDocument(page, id);
      await selectCitation(page, `${id}-s1-1`);
      const ink = await measureInkUnderHighlight(page);
      expect(ink.ratio).toBeGreaterThan(0.02);
      expect(ink.coverage, 'Die Markierung reicht ueber den zitierten Text hinaus').toBeGreaterThan(
        0.9,
      );
    });
  }
});

/**
 * Das letzte Glied der Kette.
 *
 * Die Tests oben rechnen die Rechtecke selbst aus der Extraktion aus. Sie
 * pruefen damit den Viewer, nicht den Weg dorthin. Hier kommen die Rechtecke
 * unveraendert aus einer echten API-Antwort: hochgeladenes PDF, eingelesen,
 * gechunkt, eingebettet, gefragt, belegt. Erzeugt von
 * `backend/scripts/export_pipeline_citation.py`.
 *
 * Geht unterwegs ein Offset verloren oder wird ein Rechteck falsch
 * normalisiert, sitzt die Markierung hier daneben - und nur hier faellt es auf.
 */
test.describe('Beleg aus dem vollstaendigen Durchlauf', () => {
  async function pipelineDocument(page: Page) {
    const response = await page.request.get('/spike/spike-data.json');
    expect(response.ok(), 'spike-data.json fehlt - zuerst export_spike_data.py ausfuehren').toBe(
      true,
    );
    const daten = (await response.json()) as {
      documents: ReadonlyArray<{
        id: string;
        citations: ReadonlyArray<{ id: string; page: number; rects: unknown[] }>;
      }>;
    };
    const dokument = daten.documents.find((d) => d.id === 'pipeline');
    expect(
      dokument,
      'Kein Durchlauf-Dokument exportiert - zuerst ' +
        'export_pipeline_citation.py gegen ein laufendes lokales Supabase ausfuehren',
    ).toBeDefined();
    return dokument!;
  }

  test('die Markierung sitzt auf dem belegten Text', async ({ page }) => {
    const dokument = await pipelineDocument(page);
    const beleg = dokument.citations[0];

    await openDocument(page, 'pipeline');
    await selectCitation(page, beleg.id);

    const ink = await measureInkUnderHighlight(page);
    expect(ink.ratio, 'Unter der Markierung ist kein Text').toBeGreaterThan(0.02);
    expect(ink.coverage, 'Die Markierung reicht ueber den belegten Text hinaus').toBeGreaterThan(
      0.9,
    );
  });

  test('die Markierung landet auf der Seite, die die API genannt hat', async ({ page }) => {
    const dokument = await pipelineDocument(page);
    const beleg = dokument.citations[0];
    // Der Beleg des Fixtures liegt bewusst nicht auf Seite 1: Nur so faellt
    // auf, wenn der Viewer die Markierung auf der falschen Seite zeichnet.
    expect(beleg.page).toBeGreaterThan(1);

    await openDocument(page, 'pipeline');
    await selectCitation(page, beleg.id);

    await expect(
      page.locator(`[data-testid="markierung"][data-citation="${beleg.id}"]`).first(),
    ).toHaveAttribute('data-page', String(beleg.page));
  });

  test('die Markierung haelt auch bei 175 Prozent', async ({ page }) => {
    const dokument = await pipelineDocument(page);
    const beleg = dokument.citations[0];

    await openDocument(page, 'pipeline');
    await selectCitation(page, beleg.id);
    await setZoom(page, 1.75);
    await expect(
      page.locator(`[data-testid="markierung"][data-citation="${beleg.id}"]`).first(),
    ).toBeVisible();

    const ink = await measureInkUnderHighlight(page);
    expect(ink.ratio).toBeGreaterThan(0.02);
    expect(ink.coverage).toBeGreaterThan(0.9);
  });
});
