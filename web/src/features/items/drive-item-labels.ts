import type { Locale } from '@ismou-workspace/contracts';
import { useLocale } from '@ismou-workspace/translations/react';
import { type FileCategory, fileCategoryOf } from '@ismou-workspace/ui';
import { useMessages } from '../../translations';
import type { DriveMessages, ItemsSubject } from '../../translations/en';
import type { DriveEntity } from './drive-entity';

const UNITS = ['kilobytes', 'megabytes', 'gigabytes'] as const;

/** `2.4 MB`, `15 KB`, `120 bytes` (decimal units, like file managers), in `locale`. */
export function formatBytes(bytes: number, t: DriveMessages, locale: Locale): string {
  const { sizes } = t.labels;
  if (bytes < 1000) return sizes.bytes(bytes, new Intl.NumberFormat(locale).format(bytes));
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

export function categoryOf({ data }: DriveEntity): FileCategory {
  return data.kind === 'folder' ? 'folder' : fileCategoryOf(data.contentType, data.name);
}

/**
 * How the item's thumbnail fills its field: a photo or a film around its middle, anything else
 * (a document's first page) from its top.
 */
export function thumbnailFitOf(item: DriveEntity): 'center' | 'top' {
  const category = categoryOf(item);
  return category === 'image' || category === 'video' ? 'center' : 'top';
}

/** "Folder", "PDF document"... */
export function itemTypeLabel(item: DriveEntity, t: DriveMessages): string {
  return t.labels.types[categoryOf(item)];
}

/** What sentences about items say of them: the one item's name, or how many there are. */
export function subjectOf(items: readonly DriveEntity[]): ItemsSubject {
  return { count: items.length, name: items[0]?.data.name ?? '' };
}

/** Pictures and videos the viewer shows over the page (the drive serves them inline). */
const PREVIEWABLE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/ogg',
];

/** The type a file was stored with, without its parameters. */
const contentTypeOf = ({ data }: DriveEntity) => (data.contentType ?? '').split(';')[0]?.trim();

export function isPreviewable(item: DriveEntity): boolean {
  return item.data.kind === 'file' && PREVIEWABLE_TYPES.includes(contentTypeOf(item) ?? '');
}

/** Whether the file is a video (the viewer plays it; the rest are pictures). */
export function isVideo(item: DriveEntity): boolean {
  return contentTypeOf(item)?.startsWith('video/') ?? false;
}

/** A PDF opens in a tab of its own: the browser shows it as it can, or downloads it. */
export function opensInTab(item: DriveEntity): boolean {
  return item.data.kind === 'file' && contentTypeOf(item) === 'application/pdf';
}

/** Formatters are costly to build and every row uses one: built once per language. */
const dateFormats = new Map<string, Intl.DateTimeFormat>();
function dateFormat(locale: Locale, style: 'date' | 'date-time'): Intl.DateTimeFormat {
  const key = `${locale}:${style}`;
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(
      locale,
      style === 'date' ? { dateStyle: 'medium' } : { dateStyle: 'long', timeStyle: 'short' },
    );
    dateFormats.set(key, format);
  }
  return format;
}

/** What a row says under the name: its size and when it last changed, when known. */
export function itemSummary(item: DriveEntity, t: DriveMessages, locale: Locale): string {
  const { size } = item.data;
  const changed = item.updatedAt && dateFormat(locale, 'date').format(new Date(item.updatedAt));
  return [size !== null && formatBytes(size, t, locale), changed].filter(Boolean).join(' · ');
}

/** The labels above, in the language spoken here. */
export function useItemLabels() {
  const t = useMessages();
  const locale = useLocale();
  return {
    formatBytes: (bytes: number) => formatBytes(bytes, t, locale),
    formatDate: (date: string) => dateFormat(locale, 'date').format(new Date(date)),
    formatDateTime: (date: string) => dateFormat(locale, 'date-time').format(new Date(date)),
    formatPercent: (ratio: number) =>
      new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(ratio),
    itemTypeLabel: (item: DriveEntity) => itemTypeLabel(item, t),
    itemSummary: (item: DriveEntity) => itemSummary(item, t, locale),
  };
}
