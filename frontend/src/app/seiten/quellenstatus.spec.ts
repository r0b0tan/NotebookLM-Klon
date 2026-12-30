import { describe, expect, it } from 'vitest';

import type { Source } from '../core/api-model';
import { ausweg, fehlschlagText, wiederholbar } from './quellenstatus';

function gescheitert(error_code: string): Source {
  return { filename: 'akte.pdf', status: 'failed', error_code } as Source;
}

describe('Was bei einer gescheiterten Quelle angeboten wird', () => {
  it('verspricht bei einer beschaedigten Datei keinen zweiten Versuch', () => {
    // Dieselben Bytes bleiben beim zweiten Lesen beschaedigt.
    const quelle = gescheitert('pdf_unreadable');
    expect(wiederholbar(quelle)).toBe(false);
    expect(ausweg(quelle)).toBe('Bitte eine unbeschädigte Fassung hochladen.');
    expect(fehlschlagText(quelle)).toBe(
      'akte.pdf: Datei konnte nicht gelesen werden. Bitte eine unbeschädigte Fassung hochladen.',
    );
  });

  it('laesst eine Stoerung weiterhin wiederholen', () => {
    for (const code of ['embedding_failed', 'ingestion_interrupted', 'upload_failed']) {
      expect(wiederholbar(gescheitert(code)), code).toBe(true);
    }
  });
});
