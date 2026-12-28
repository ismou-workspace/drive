import { ApiError } from '@ismou-workspace/web-kit';
import type { DriveMessages } from '../../translations/en';

/** What is wrong with a name typed, if anything. */
export function nameError(name: string, t: DriveMessages['names']): string | undefined {
  if (!name.trim()) return t.empty;
  if (/[/\\]/.test(name)) return t.slashes;
  return name.trim().length > 255 ? t.tooLong : undefined;
}

export const isTaken = (error: unknown) => error instanceof ApiError && error.status === 409;

/** Where the name stops before its extension: what a rename selects. */
export function stemLength(name: string): number {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? dot : name.length;
}

/** `name`, then `name (2)`, `name (3)`…: until the drive takes one. */
export async function withFreeName<T>(
  name: string,
  make: (name: string) => Promise<T>,
): Promise<T> {
  const stem = stemLength(name);
  for (let number = 1; ; number += 1) {
    try {
      return await make(
        number === 1 ? name : `${name.slice(0, stem)} (${number})${name.slice(stem)}`,
      );
    } catch (error) {
      if (!isTaken(error) || number >= 50) throw error;
    }
  }
}
