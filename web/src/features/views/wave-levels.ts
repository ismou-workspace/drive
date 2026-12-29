/** Bars in the wave of a sound, as the preview draws them. */
export const WAVE_BARS = 22;

/** A number from an id, so that a file always has the same wave. */
function seedOf(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) % 7;
}

/** The height of each bar of a sound's wave, from 0 to 1, made from its id as the preview does. */
export function waveLevels(id: string): number[] {
  const seed = seedOf(id);
  return Array.from(
    { length: WAVE_BARS },
    (_, bar) => 0.18 + Math.abs(Math.sin(bar * 1.7 + seed) * Math.cos(bar * 0.6)) * 0.62,
  );
}
