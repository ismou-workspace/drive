import { describe, expect, it } from 'vitest';
import {
  childPath,
  isWithin,
  pathIds,
  subtreeRange,
} from '../../../src/modules/drive-items/drive-item-path';

const ROOT = '0a7d3c52-6f1e-4b8a-9c2d-1e4f5a6b7c8d';
const CHILD = 'f5b9e1f3-2c4d-4e6f-8a1b-3c5d7e9f0a2b';

describe('drive item paths', () => {
  it('lists the ids from the root down to the item', () => {
    const path = childPath(childPath(null, ROOT), CHILD);

    expect(path).toBe(`/${ROOT}/${CHILD}/`);
    expect(pathIds(path)).toEqual([ROOT, CHILD]);
  });

  it('bounds the item and everything below it, and nothing else', () => {
    const root = childPath(null, ROOT);
    const { from, to } = subtreeRange(root);
    const inRange = (path: string) => path >= from && path < to;

    expect(inRange(root)).toBe(true);
    expect(inRange(childPath(root, CHILD))).toBe(true);
    expect(inRange(childPath(root, 'ffffffff-ffff-4fff-bfff-ffffffffffff'))).toBe(true);
    // A sibling sharing the root id as a prefix of its own.
    expect(inRange(`/${ROOT}0/`)).toBe(false);
    expect(inRange(`/${ROOT.slice(0, -1)}e/`)).toBe(false);
    expect(isWithin(childPath(root, CHILD), root)).toBe(true);
  });
});
