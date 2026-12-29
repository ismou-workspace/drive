import { useAppSession, useSetCompactRows, useSourceFilter } from '@ismou-workspace/app-react';
import type { MenuItem } from '@ismou-workspace/ui';
import {
  ArrowsVerticalIcon,
  ClockIcon,
  FileTextIcon,
  FilmStripIcon,
  type Icon,
  ImageIcon,
  ListIcon,
  SquaresFourIcon,
  TableIcon,
  TextAaIcon,
  UsersIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { DRIVE_WEB_PARAMS } from '../../app.paths';
import { useMessages } from '../../translations';
import { useProviders } from '../items/use-drive-lists';
import { usePhone } from './use-phone';

export type View = 'wall' | 'list';
export type Sort = 'updated' | 'name' | 'size';
export const ONLY = ['photos', 'documents', 'spreadsheets', 'media', 'shared-by-you'] as const;
export type Only = (typeof ONLY)[number];

/** What each "Show only" line looks like: the icon of its kind of file. */
const ONLY_ICONS: Record<Only, Icon> = {
  photos: ImageIcon,
  documents: FileTextIcon,
  spreadsheets: TableIcon,
  media: FilmStripIcon,
  'shared-by-you': UsersIcon,
};

/** The families each "Show only" asks the files list for. */
export const ONLY_FAMILIES: Record<Only, string> = {
  photos: 'photo',
  documents: 'document,pdf',
  spreadsheets: 'spreadsheet',
  media: 'video,audio',
  'shared-by-you': '',
};

const SORT_ICONS: Record<Sort, Icon> = {
  updated: ClockIcon,
  name: TextAaIcon,
  size: ArrowsVerticalIcon,
};

const VIEW_KEY = 'drive:view';
const SORT_KEY = 'drive:sort';

/** Kept for next time; a browser without storage forgets. */
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing: the address keeps it.
  }
};
const remembered = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export interface DisplayOptions {
  /** Which parts the page has: "Show only" and the sources. */
  only?: boolean;
  sources?: boolean;
  /** Every page sorts but the trash, latest first. */
  sorting?: boolean;
}

/** How a page shows its things: what the address says, else what was chosen last. */
export function useDisplay({ only = false, sources = false, sorting = true }: DisplayOptions) {
  const t = useMessages();
  const [params, setParams] = useSearchParams();
  const phone = usePhone();
  const { preferences } = useAppSession();
  const setCompactRows = useSetCompactRows();
  const [, setRemembered] = useState(0);
  const { sources: all } = useProviders();
  const filter = useSourceFilter(sources ? all : [], 'drive');

  const oneOf = <T extends string>(values: readonly T[], value: string | null) =>
    values.find((candidate) => candidate === value);
  const view: View =
    oneOf<View>(['wall', 'list'], params.get(DRIVE_WEB_PARAMS.view)) ??
    oneOf<View>(['wall', 'list'], remembered(VIEW_KEY)) ??
    'wall';
  const sort: Sort = sorting
    ? (oneOf<Sort>(['updated', 'name', 'size'], params.get(DRIVE_WEB_PARAMS.sort)) ??
      oneOf<Sort>(['updated', 'name', 'size'], remembered(SORT_KEY)) ??
      'updated')
    : 'updated';
  const shown = only ? oneOf(ONLY, params.get(DRIVE_WEB_PARAMS.only)) : undefined;

  const set = (name: string, value: string | undefined) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === undefined) next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace: true },
    );
  const choose = (storageKey: string, name: string, value: string) => {
    remember(storageKey, value);
    setRemembered((count) => count + 1);
    set(name, value);
  };

  const readOnly = new Set(all.filter((source) => !source.writable).map((source) => source.key));
  const items: MenuItem[] = [];
  if (sources) {
    items.push(
      ...filter.items.map((item) =>
        typeof item === 'object' && 'id' in item && readOnly.has(item.id)
          ? { ...item, hint: t.display.readOnly }
          : item,
      ),
    );
  }
  if (only) {
    items.push({ heading: t.display.show });
    items.push(
      ...[undefined, ...ONLY].map((value) => ({
        id: `only:${value ?? 'all'}`,
        label: value
          ? t.display.only[value === 'shared-by-you' ? 'shared' : value]
          : t.display.everything,
        ...(value && { icon: ONLY_ICONS[value] }),
        checked: shown === value,
        onSelect: () => set(DRIVE_WEB_PARAMS.only, value),
      })),
    );
  }
  items.push({ heading: t.display.view });
  items.push(
    ...(['wall', 'list'] as const).map((value) => ({
      id: `view:${value}`,
      label: value === 'wall' ? t.display.grid : t.display.list,
      icon: value === 'wall' ? SquaresFourIcon : ListIcon,
      checked: view === value,
      onSelect: () => choose(VIEW_KEY, DRIVE_WEB_PARAMS.view, value),
    })),
  );
  if (sorting) {
    items.push({ heading: t.display.sortBy });
    items.push(
      ...(['updated', 'name', 'size'] as const).map((value) => ({
        id: `sort:${value}`,
        label: t.display.sorts[value],
        icon: SORT_ICONS[value],
        checked: sort === value,
        onSelect: () => choose(SORT_KEY, DRIVE_WEB_PARAMS.sort, value),
      })),
    );
  }
  if (view === 'list' && !phone) {
    items.push({ heading: t.display.rowHeight });
    items.push(
      ...([false, true] as const).map((compact) => ({
        id: `rows:${compact}`,
        label: compact ? t.display.compact : t.display.comfortable,
        checked: preferences.compactRows === compact,
        onSelect: () => void setCompactRows(compact),
      })),
    );
  }

  return {
    view,
    sort,
    only: shown,
    /** The source chosen hides the others' things. */
    shows: filter.shows,
    filtered: filter.active || shown !== undefined,
    /** The lines of `Display`. */
    items,
    /** What is hiding things, as pills under the words. */
    tags: [
      ...(filter.active
        ? [
            {
              id: 'source',
              label:
                all.find((source) => source.key === params.get('source'))?.name ??
                t.create.onYourServer,
              onRemove: () => set('source', undefined),
            },
          ]
        : []),
      ...(shown
        ? [
            {
              id: 'only',
              label: t.display.only[shown === 'shared-by-you' ? 'shared' : shown],
              onRemove: () => set(DRIVE_WEB_PARAMS.only, undefined),
            },
          ]
        : []),
    ],
    clear: () =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('source');
        next.delete(DRIVE_WEB_PARAMS.only);
        return next;
      }),
  };
}
