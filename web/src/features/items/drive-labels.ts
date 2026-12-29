import type { Locale } from '@ismou-workspace/contracts';
import {
  type DriveFamily,
  type DriveFolderContents,
  driveItemFamily,
  driveItemKind,
} from '@ismou-workspace/drive-contracts';
import type { Kind } from '@ismou-workspace/ui/brand/kind-icons';
import { kindOf } from '@ismou-workspace/ui/brand/kind-icons';
import type { DriveMessages } from '../../translations/en';
import type { DriveEntity } from './drive-entity';

export const familyOf = (item: DriveEntity): DriveFamily => driveItemFamily(item.data);

const FAMILY_KINDS: Partial<Record<DriveFamily, Kind>> = {
  folder: 'folder',
  photo: 'image',
  video: 'video',
  audio: 'audio',
  document: 'document',
  spreadsheet: 'spreadsheet',
  presentation: 'presentation',
  pdf: 'pdf',
  archive: 'archive',
  code: 'code',
};

/** The drawing of an item: the apps' kinds (markdown, diagram) before its family's. */
export function kindIconOf(item: DriveEntity): Kind {
  const kind = driveItemKind(item.data);
  if (kind) return kind;
  return FAMILY_KINDS[familyOf(item)] ?? kindOf(item.data.contentType, item.data.name);
}

const UNITS = ['kilobytes', 'megabytes', 'gigabytes'] as const;

/** `2.4 MB`, `15 KB` (decimal units, like file managers). */
export function formatBytes(bytes: number, t: DriveMessages, locale: Locale): string {
  const { sizes } = t.labels;
  if (bytes < 1000) return sizes.bytes(new Intl.NumberFormat(locale).format(bytes));
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const number = new Intl.NumberFormat(locale, {
    maximumFractionDigits: value >= 10 ? 0 : 1,
  }).format(value);
  return sizes[UNITS[unit] ?? 'gigabytes'](number);
}

/** Days between the calendar days of two instants, in the person's own time. */
export function daysAgo(date: Date, now: Date): number {
  const day = (one: Date) => Date.UTC(one.getFullYear(), one.getMonth(), one.getDate());
  return Math.round((day(now) - day(date)) / 86_400_000);
}

/**
 * "Today", "Yesterday", "Tuesday", "12 August", with the year when it isn't this one. `locale` is
 * the one for dates: `useFormatLocale()`, not the texts' language.
 */
export function formatDay(
  iso: string | null,
  t: DriveMessages,
  locale: string,
  now = new Date(),
): string {
  if (!iso) return '';
  const date = new Date(iso);
  const days = daysAgo(date, now);
  if (days === 0) return t.labels.today;
  if (days === 1) return t.labels.yesterday;
  const format: Intl.DateTimeFormatOptions =
    days > 1 && days < 7
      ? { weekday: 'long' }
      : {
          day: 'numeric',
          month: 'long',
          ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
        };
  const text = new Intl.DateTimeFormat(locale, format).format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatDateTime(iso: string | null, locale: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' }).format(
    new Date(iso),
  );
}

/** `1:07`, or `1:02:07`. */
export function formatDuration(milliseconds: number): string {
  const whole = Math.max(0, Math.round(milliseconds / 1000));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const rest = String(whole % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** "2 folders, 6 photos, 1 document", or "Empty". */
export function describeContents(contents: DriveFolderContents, t: DriveMessages): string {
  const { labels } = t;
  const parts = (
    [
      [contents.folders, labels.folders],
      [contents.photos, labels.photos],
      [contents.videos, labels.videos],
      [contents.audio, labels.sounds],
      [contents.documents, labels.documents],
      [contents.other, labels.others],
    ] as const
  )
    .filter(([count]) => count > 0)
    .map(([count, say]) => say(count));
  return parts.join(', ') || labels.emptyFolder;
}

export interface Group<T> {
  id: string;
  /** None for a list in one piece. */
  title?: string;
  items: T[];
}

/**
 * Latest first, by period: today and yesterday, this week, earlier in the month, one group per
 * month of the year, then older.
 */
export function groupByPeriod(
  items: readonly DriveEntity[],
  t: DriveMessages,
  locale: string,
  now = new Date(),
): Group<DriveEntity>[] {
  const month = new Intl.DateTimeFormat(locale, { month: 'long' });
  const groups = new Map<string, Group<DriveEntity>>();
  for (const item of items) {
    const date = new Date(item.updatedAt ?? item.createdAt ?? 0);
    const days = daysAgo(date, now);
    const thisYear = date.getFullYear() === now.getFullYear();
    let id: string;
    let title: string;
    if (days <= 1) {
      id = 'today';
      title = t.groups.today;
    } else if (days <= 6) {
      id = 'week';
      title = t.groups.week;
    } else if (thisYear && date.getMonth() === now.getMonth()) {
      id = 'earlier';
      title = t.groups.earlier(month.format(date));
    } else if (thisYear) {
      id = `month-${date.getMonth()}`;
      const name = month.format(date);
      title = name.charAt(0).toUpperCase() + name.slice(1);
    } else {
      id = 'older';
      title = t.groups.older;
    }
    const group = groups.get(id) ?? { id, title, items: [] };
    group.items.push(item);
    groups.set(id, group);
  }
  return [...groups.values()];
}

/** Folders first, then by the order chosen. */
export function sortItems(
  items: readonly DriveEntity[],
  sort: 'updated' | 'name' | 'size',
  locale: Locale,
): DriveEntity[] {
  const names = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  const changed = (item: DriveEntity) => Date.parse(item.updatedAt ?? item.createdAt ?? '') || 0;
  const by = {
    name: (a: DriveEntity, b: DriveEntity) => names.compare(a.data.name, b.data.name),
    size: (a: DriveEntity, b: DriveEntity) => (b.data.size ?? 0) - (a.data.size ?? 0),
    updated: (a: DriveEntity, b: DriveEntity) => changed(b) - changed(a),
  }[sort];
  return items.toSorted(
    (a, b) => Number(b.data.kind === 'folder') - Number(a.data.kind === 'folder') || by(a, b),
  );
}
