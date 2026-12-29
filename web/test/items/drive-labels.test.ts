import { describe, expect, it } from 'vitest';
import {
  describeContents,
  formatBytes,
  formatDateTime,
  formatDay,
  groupByPeriod,
  sortItems,
} from '../../src/features/items/drive-labels';
import { cutoffOf } from '../../src/features/items/use-drive-lists';
import { facetOf } from '../../src/pages/search.page';
import { en } from '../../src/translations/en';
import { item } from '../support/drive-app';

const at = (year: number, month: number, day: number, hours = 12, minutes = 0) =>
  new Date(year, month - 1, day, hours, minutes).toISOString();

const changed = (name: string, updatedAt: string, providerId = 'drive') =>
  item(name, { updatedAt, providerId });

describe('the periods of the recent files', () => {
  const groupsAt = (now: Date, dates: string[]) =>
    groupByPeriod(
      dates.map((date) => changed('a.txt', date)),
      en,
      'en',
      now,
    ).map((group) => [group.title, group.items.length]);

  it('goes by the calendar day, not by hours', () => {
    expect(
      groupsAt(new Date(2026, 7, 20, 0, 5), [
        at(2026, 8, 19, 23, 59),
        at(2026, 8, 18, 23, 59),
        at(2026, 8, 13),
        at(2026, 7, 31),
      ]),
    ).toEqual([
      ['Today and yesterday', 1],
      ['This week', 1],
      ['Earlier in August', 1],
      ['July', 1],
    ]);
  });

  it('keeps the last days of December in this week on New Year, and older ones apart', () => {
    expect(groupsAt(new Date(2027, 0, 2, 9), [at(2026, 12, 31), at(2026, 12, 20)])).toEqual([
      ['This week', 1],
      ['Older', 1],
    ]);
  });
});

describe('labels', () => {
  it('writes days, sizes and what a folder holds', () => {
    const now = new Date(2026, 7, 20, 12);
    expect(formatDay(at(2026, 8, 20), en, 'en', now)).toBe('Today');
    expect(formatDay(at(2026, 8, 19), en, 'en', now)).toBe('Yesterday');
    expect(formatDay(at(2025, 8, 12), en, 'en', now)).toBe('August 12, 2025');
    expect(formatBytes(999, en, 'en')).toBe('999 B');
    expect(formatBytes(2_400_000, en, 'en')).toBe('2.4 MB');
    expect(
      describeContents({ folders: 2, photos: 0, videos: 0, audio: 0, documents: 1, other: 0 }, en),
    ).toBe('2 folders, 1 document');
    expect(
      describeContents({ folders: 0, photos: 0, videos: 0, audio: 0, documents: 0, other: 0 }, en),
    ).toBe('Empty');
  });

  it('keeps folders first in every order', () => {
    const items = [item('b.txt', { size: 1 }), item('a.txt', { size: 9 }), item('z')];
    const names = (sort: 'name' | 'size') =>
      sortItems(items, sort, 'en').map((one) => one.data.name);
    expect(names('name')).toEqual(['z', 'a.txt', 'b.txt']);
    expect(names('size')).toEqual(['z', 'a.txt', 'b.txt']);
  });

  it('puts each family in one facet of the search', () => {
    expect(facetOf(item('Trips'))).toBe('folders');
    expect(facetOf(item('a.jpg', { contentType: 'image/jpeg' }))).toBe('media');
    expect(facetOf(item('a.pdf', { contentType: 'application/pdf' }))).toBe('documents');
    expect(facetOf(item('a.zip', { contentType: 'application/zip' }))).toBe('other');
  });
});

describe('the answers of several sources', () => {
  it('are whole down to the latest end of those that filled their page', () => {
    const items = [
      changed('a', at(2026, 8, 20)),
      changed('b', at(2026, 8, 10)),
      changed('c', at(2026, 8, 15), 'files'),
      changed('d', at(2026, 8, 5), 'files'),
      changed('e', at(2026, 8, 1), 'mail'),
    ];
    expect(cutoffOf(items, 2)).toBe(at(2026, 8, 10));
    expect(cutoffOf(items, 3)).toBeUndefined();
  });
});

describe('the dates of English', () => {
  it('are day first and on 24 hours, in the locale for dates', () => {
    const text = formatDateTime(at(2026, 8, 20, 17, 0), 'en-GB');
    expect(text).toContain('17:00');
    expect(text).not.toMatch(/PM|AM/);
    expect(text.indexOf('20')).toBeLessThan(text.indexOf('August'));
  });
});
