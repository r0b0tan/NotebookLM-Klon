import { expect, test } from '@playwright/test';

const DOCS = ['simple','cropbox','rotated_90','rotated_180','rotated_270','rotated_cropbox','duplicate'];

test('ink je Dokument', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  for (const id of DOCS) {
    await page.goto('/');
    await page.getByTestId(`doc-${id}`).click();
    await expect(page.getByTestId('pdf-viewer')).toHaveAttribute('data-rendered-zoom', '1');
    const r = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('canvas[data-page="1"]')!;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i] + data[i+1] + data[i+2]) / 3 < 160) dark++;
      }
      return { w: c.width, h: c.height, inkRatio: dark / (c.width * c.height) };
    });
    console.log(`${id.padEnd(18)} canvas=${r.w}x${r.h}  ink=${(r.inkRatio*100).toFixed(3)}%`);
  }
  console.log('Browser-Fehler:', errors.length ? errors.slice(0,5) : 'keine');
});
