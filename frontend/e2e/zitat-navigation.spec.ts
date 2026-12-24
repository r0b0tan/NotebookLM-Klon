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
  readonly width: number;
  readonly height: number;
  readonly opaqueRatio: number;
}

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

/** Zustand des gerenderten Canvas: Groesse und Anteil deckender Pixel.
 *
 * Gemessen wird die Seite, die die Komponente selbst als gezeichnet meldet
 * (`data-rendered-page`). Das ist strenger als eine feste Seitennummer: Die
 * Behauptung der Komponente wird gegen die Pixel geprueft, die tatsaechlich
 * auf dem Canvas stehen. Seit der Betrachter nur noch die gebrauchte Seite
 * rendert (E-18), gibt es ohnehin nicht mehr zu jeder Seite ein Canvas.
 */
async function canvasState(page: Page): Promise<CanvasState> {
  return page.evaluate(() => {
    const viewer = document.querySelector<HTMLElement>('[data-testid="pdf-viewer"]');
    const nummer = viewer?.dataset['renderedPage'];
    if (!nummer || nummer === 'null') {
      throw new Error('Die Komponente meldet keine gerenderte Seite');
    }
    const canvas = document.querySelector<HTMLCanvasElement>(`canvas[data-page="${nummer}"]`);
    const context = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !context) {
      throw new Error(`Kein Canvas zur gemeldeten Seite ${nummer}`);
    }
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] >= 250) {
        opaque++;
      }
    }
    return {
      width: canvas.width,
      height: canvas.height,
      opaqueRatio: opaque / (canvas.width * canvas.height),
    };
  });
}

/** Wartet, bis gezeichnet wurde - und prueft, dass wirklich gezeichnet wurde.
 *
 * Die Groessenpruefung ist kein Beiwerk: ein nie bemaltes Canvas behaelt die
 * Standardmasse 300x150 und besteht sonst jede inhaltliche Pruefung, weil
 * seine Pixel transparent sind.
 */
async function waitUntilPainted(page: Page): Promise<void> {
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-painted', 'true');
  const state = await canvasState(page);
  expect(
    state.width === 300 && state.height === 150,
    'Canvas hat die Standardmasse 300x150 - es wurde nie gezeichnet',
  ).toBe(false);
  expect(
    state.opaqueRatio,
    'Canvas ist ueberwiegend transparent - die Seite wurde nicht gerendert',
  ).toBeGreaterThan(0.95);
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
  const seite = await markierung.getAttribute('data-page');
  const viewer = page.getByTestId('pdf-viewer');
  await expect(viewer).toHaveAttribute('data-rendered-page', String(seite));
  await expect(viewer).toHaveAttribute('data-painted', 'true');
}

async function setZoom(page: Page, zoom: number): Promise<void> {
  await page.getByTestId(`zoom-${zoom}`).click();
  // Auf die tatsaechlich gezeichnete Zoomstufe warten, nicht nur auf
  // "fertig": letzteres steht direkt nach dem Klick noch vom vorherigen
  // Rendern auf true.
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered-zoom', String(zoom));
  await waitUntilPainted(page);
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
