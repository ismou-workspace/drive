/*
 * Materialized paths of drive items: `/<root id>/…/<own id>/`, each id followed by a slash.
 */

const SEPARATOR = '/';

/** The path of a new item: under its parent's, or at the root. */
export function childPath(parentPath: string | null, itemId: string): string {
  return `${parentPath ?? SEPARATOR}${itemId}${SEPARATOR}`;
}

/** The ids of the path, from the root down to the item itself. */
export function pathIds(path: string): string[] {
  return path.split(SEPARATOR).filter(Boolean);
}

/**
 * The bounds of every path starting with `path` (the item and everything below it), as an
 * index-friendly range: `from <= p < to`. `to` swaps the trailing slash for `0`, the very next
 * character, so it sorts right after every path continuing this one.
 */
export function subtreeRange(path: string): { from: string; to: string } {
  return { from: path, to: `${path.slice(0, -SEPARATOR.length)}0` };
}

/** Whether `path` is `ancestorPath` itself or lies below it. */
export function isWithin(path: string, ancestorPath: string): boolean {
  return path.startsWith(ancestorPath);
}
