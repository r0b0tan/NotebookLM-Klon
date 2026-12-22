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
    const canvas = document.querySelector<HTMLCanvasElement>(
      `canvas[data-page="${pageNumber}"]`,
    );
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
        }
      }
    }
    return { ratio: dark / (w * h), profile: columns.map((c) => c / h) };
  });
}

/** Position der Markierung relativ zum Canvas, als Anteil 0..1. */
async function relativeHighlightBox(page: Page) {
  return page.evaluate(() => {
    const highlight = document.querySelector<HTMLElement>('[data-testid="markierung"]');
    const pageNumber = highlight?.dataset['page'];
    const canvas = document.querySelector<HTMLCanvasElement>(
      `canvas[data-page="${pageNumber}"]`,
    );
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

/** Zustand des ersten Canvas: Groesse und Anteil deckender Pixel. */
async function canvasState(page: Page): Promise<CanvasState> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-page="1"]');
    const context = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !context) {
      throw new Error('Kein Canvas');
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
  await page.goto('/');
  await page.getByTestId(`doc-${id}`).click();
  await expect(page.locator('canvas[data-page="1"]')).toBeVisible();
  await waitUntilPainted(page);
}

async function setZoom(page: Page, zoom: number): Promise<void> {
  await page.getByTestId(`zoom-${zoom}`).click();
  // Auf die tatsaechlich gezeichnete Zoomstufe warten, nicht nur auf
  // "fertig": letzteres steht direkt nach dem Klick noch vom vorherigen
  // Rendern auf true.
  await expect(page.getByTestId('pdf-viewer')).toHaveAttribute(
    'data-rendered-zoom',
    String(zoom),
  );
  await waitUntilPainted(page);
}

test.describe('Zitat-Navigation', () => {
  for (const zoom of [1, 1.75]) {
    test(`derselbe Satz zweimal, beide Fundstellen treffen (Zoom ${zoom * 100} %)`, async ({
      page,
    }) => {
      await openDocument(page, 'duplicate');
      await setZoom(page, zoom);

      await page.getByTestId('cite-duplicate-s1-1').click();
      await expect(page.getByTestId('markierung')).toBeVisible();
      const first = await measureInkUnderHighlight(page);
      const firstBox = await relativeHighlightBox(page);

      await page.getByTestId('cite-duplicate-s1-2').click();
      await expect(page.getByTestId('markierung')).toBeVisible();
      const second = await measureInkUnderHighlight(page);
      const secondBox = await relativeHighlightBox(page);

      // Unter beiden Markierungen steht tatsaechlich Text.
      expect(first.ratio).toBeGreaterThan(0.02);
      expect(second.ratio).toBeGreaterThan(0.02);

      // Es sind zwei verschiedene Stellen.
      expect(Math.abs(firstBox.y - secondBox.y)).toBeGreaterThan(0.2);

      // Und es ist zweimal derselbe Satz: die Tintenprofile muessen passen.
      expect(profileDistance(first.profile, second.profile)).toBeLessThan(0.2);
    });
  }

  test('Markierung skaliert mit dem Zoom, ohne zu verrutschen', async ({ page }) => {
    await openDocument(page, 'duplicate');
    await page.getByTestId('cite-duplicate-s1-1').click();

    await setZoom(page, 1);
    await expect(page.getByTestId('markierung')).toBeVisible();
    const small = await relativeHighlightBox(page);

    await setZoom(page, 1.75);
    await expect(page.getByTestId('markierung')).toBeVisible();
    const large = await relativeHighlightBox(page);

    // Die Seite wird groesser gerendert ...
    expect(large.canvasWidth).toBeGreaterThan(small.canvasWidth * 1.5);
    // ... die relative Lage der Markierung bleibt dieselbe.
    expect(large.x).toBeCloseTo(small.x, 2);
    expect(large.y).toBeCloseTo(small.y, 2);
    expect(large.w).toBeCloseTo(small.w, 2);
  });

  test('gedreht und beschnitten zugleich: Markierung sitzt auf dem Text', async ({
    page,
  }) => {
    await openDocument(page, 'rotated_cropbox');
    await page.getByTestId('cite-rotated_cropbox-s1-1').click();
    await expect(page.getByTestId('markierung')).toBeVisible();

    const ink = await measureInkUnderHighlight(page);
    expect(ink.ratio).toBeGreaterThan(0.02);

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
      await page.getByTestId(`cite-${id}-s1-1`).click();
      await expect(page.getByTestId('markierung')).toBeVisible();
      const ink = await measureInkUnderHighlight(page);
      expect(ink.ratio).toBeGreaterThan(0.02);
    });
  }
});
