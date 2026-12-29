import { describe, expect, it } from 'vitest';
import { WAVE_BARS, waveLevels } from '../../src/features/views/wave-levels';

describe('the wave of a sound', () => {
  it('has one bar per level, each between the preview’s lowest and highest', () => {
    const levels = waveLevels('file-1');
    expect(levels).toHaveLength(WAVE_BARS);
    for (const level of levels) {
      expect(level).toBeGreaterThanOrEqual(0.18);
      expect(level).toBeLessThanOrEqual(0.8);
    }
  });

  it('is the same for the same file, and drawn from the file’s id', () => {
    expect(waveLevels('file-1')).toEqual(waveLevels('file-1'));
    expect(waveLevels('file-1')).not.toEqual(waveLevels('file-2'));
  });
});
