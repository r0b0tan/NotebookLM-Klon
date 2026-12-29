import { describe, expect, it } from 'vitest';

import type { SourcePreview } from './api-model';
import { QUELLENFARBEN, quellenfarbe, spektrum } from './quellenfarbe';

function quelle(filename: string, status: SourcePreview['status']): SourcePreview {
  return { filename, status };
}

const BEREIT = (n: number): SourcePreview[] =>
  Array.from({ length: n }, (_, i) => quelle(`d${i}.pdf`, 'ready'));

describe('Quellenfarbe', () => {
  it('die erste Quelle bekommt die erste Farbe', () => {
    expect(quellenfarbe(0)).toBe('var(--src-1)');
  });

  it('jede der fuenf Stellen bekommt eine eigene Farbe', () => {
    const farben = new Set(Array.from({ length: QUELLENFARBEN }, (_, i) => quellenfarbe(i)));
    expect(farben.size, 'Zwei Quellen duerfen nicht dieselbe Farbe tragen').toBe(QUELLENFARBEN);
  });

  it('ab der sechsten Quelle beginnt die Reihe von vorn', () => {
    expect(quellenfarbe(QUELLENFARBEN)).toBe(quellenfarbe(0));
  });
});

describe('Spektrum-Streifen', () => {
  it('ohne Quellen bleibt er grau', () => {
    expect(spektrum([])).toBe('var(--border)');
  });

  it('eine Quelle, die noch verarbeitet wird, faerbt ihn nicht', () => {
    // Die Zustandsreferenz: "Die Quellenfarbe bekommt eine PDF erst, wenn sie
    // bereit ist." Ein Streifen, der sich schon beim Hochladen faerbt, sagt
    // etwas zu, was die Antworten noch nicht halten.
    expect(spektrum([quelle('laeuft.pdf', 'processing')])).toBe('var(--border)');
    expect(spektrum([quelle('kaputt.pdf', 'failed')])).toBe('var(--border)');
    expect(spektrum([quelle('wartet.pdf', 'pending')])).toBe('var(--border)');
  });

  it('die erste bereite Quelle faerbt ihn', () => {
    expect(spektrum([quelle('laeuft.pdf', 'processing'), quelle('fertig.pdf', 'ready')])).toBe(
      'var(--src-1)',
    );
  });

  it('zwei bereite Quellen teilen ihn in zwei gleiche Haelften', () => {
    // Genau der Wert, den die Referenzkarte zeigt.
    expect(spektrum(BEREIT(2))).toBe(
      'linear-gradient(90deg, var(--src-1) 0% 50%, var(--src-2) 50% 100%)',
    );
  });

  it('die Abschnitte sind lueckenlos und enden bei hundert Prozent', () => {
    const streifen = spektrum(BEREIT(3));
    const grenzen = [...streifen.matchAll(/([\d.]+)% ([\d.]+)%/g)].map(([, von, bis]) => [
      Number(von),
      Number(bis),
    ]);
    expect(grenzen.length).toBe(3);
    expect(grenzen[0][0], 'Der Streifen beginnt bei null').toBe(0);
    expect(grenzen.at(-1)![1], 'und endet bei hundert').toBe(100);
    for (let i = 1; i < grenzen.length; i += 1) {
      expect(grenzen[i][0], `Luecke vor Abschnitt ${i}`).toBe(grenzen[i - 1][1]);
    }
  });

  it('nur bereite Quellen zaehlen fuer die Breite der Abschnitte', () => {
    // Nach unten abgegrenzt: Die nicht bereite Quelle darf keinen Platz
    // beanspruchen. Zaehlte sie mit, waeren es drei Drittel statt zwei
    // Haelften -- und ein Drittel des Streifens bliebe farblos.
    const gemischt = [...BEREIT(2), quelle('laeuft.pdf', 'processing')];
    expect(spektrum(gemischt)).toBe(spektrum(BEREIT(2)));
  });
});
