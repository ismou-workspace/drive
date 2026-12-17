import { describe, expect, it } from 'vitest';
import { freeName, nameKey } from '../../../src/modules/drive-items/drive-item-name';

const taken = (...names: string[]) => new Set(names.map(nameKey));

describe('drive item names', () => {
  it('compares names without case nor accents', () => {
    expect(nameKey('École.PDF')).toBe(nameKey('ecole.pdf'));
  });

  it('keeps a free name, and numbers a taken one before its extension', () => {
    expect(freeName('report.pdf', taken('notes.txt'))).toBe('report.pdf');
    expect(freeName('Report.pdf', taken('report.pdf'))).toBe('Report (2).pdf');
    expect(freeName('Photos', taken('photos'))).toBe('Photos (2)');
  });

  it('takes the first number left, and treats a leading dot as no extension', () => {
    expect(freeName('a.txt', taken('a.txt', 'a (2).txt', 'a (4).txt'))).toBe('a (3).txt');
    expect(freeName('.env', taken('.env'))).toBe('.env (2)');
    expect(freeName('archive.tar.gz', taken('archive.tar.gz'))).toBe('archive.tar (2).gz');
  });
});
