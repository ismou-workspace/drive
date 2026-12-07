import { entityKey, useAppSession } from '@ismou-workspace/app-react';
import type { FileCategory } from '@ismou-workspace/ui';
import { useQueries } from '@tanstack/react-query';
import { useDebounce } from 'use-debounce';
import { useMessages } from '../../translations';
import type { DriveEntity, DriveFolderRef } from '../items/drive-entity';
import { categoryOf } from '../items/drive-item-labels';
import { folderQueryOptions, useRecentFiles, useSearchItems } from '../items/use-drive-items';

/** The query reaches the server once typing settles. */
export const SEARCH_DEBOUNCE_MS = 250;
/** The results of each kind shown while every kind shows. */
export const RESULTS_PER_KIND = 5;
/** The results shown once narrowed to one kind. */
export const RESULTS_OF_ONE_KIND = 50;
/** The recent files shown with nothing typed. */
export const RECENT_COUNT = 8;
/** The longest search a list takes (`DriveItemListParamsSchema`). */
const MAX_SEARCH_LENGTH = 100;

/** The kinds results are grouped by, in their order: folders, then files by what they hold. */
export const DRIVE_SEARCH_KINDS = ['folders', 'documents', 'media', 'other'] as const;
export type DriveSearchKind = (typeof DRIVE_SEARCH_KINDS)[number];

/** Each type of item (the marks lists draw) in its kind of result. */
const KIND_OF_CATEGORY: Readonly<Record<FileCategory, DriveSearchKind>> = {
  folder: 'folders',
  document: 'documents',
  spreadsheet: 'documents',
  presentation: 'documents',
  pdf: 'documents',
  text: 'documents',
  image: 'media',
  video: 'media',
  audio: 'other',
  archive: 'other',
  code: 'other',
  other: 'other',
};

export function searchKindOf(item: DriveEntity): DriveSearchKind {
  return KIND_OF_CATEGORY[categoryOf(item)];
}

/** Where an item is listed: the folder holding it, the top of the account's drive, or "Shared with me". */
export type DrivePlace =
  | { kind: 'folder'; folder: DriveFolderRef }
  | { kind: 'my-drive'; providerId: string }
  | { kind: 'shared' };

export function placeOf(item: DriveEntity, accountId: string): DrivePlace {
  // The item shared with the account is listed by itself: its folder is out of reach.
  const sharedItself = item.access.via?.id === item.id;
  if (item.parent && !sharedItself) {
    return {
      kind: 'folder',
      folder: {
        providerId: item.providerId,
        ownerId: item.ownerId,
        id: item.parent.id,
        via: item.access.via,
      },
    };
  }
  return item.ownerId === accountId
    ? { kind: 'my-drive', providerId: item.providerId }
    : { kind: 'shared' };
}

/**
 * The search across the drive: the items whose name holds the query (every provider, every
 * share), once typing settles, the last results kept meanwhile; with nothing typed, the files
 * changed last, read while the palette is open.
 */
export function useDriveSearch(query: string, { open }: { open: boolean }) {
  const typed = query.trim().slice(0, MAX_SEARCH_LENGTH);
  const [settled] = useDebounce(typed, SEARCH_DEBOUNCE_MS);
  const search = useSearchItems(settled);
  const recent = useRecentFiles({ enabled: open });
  const searching = typed !== '';
  return {
    searching,
    /** The results of the last search: none before the first one settles. */
    results: searching && settled ? search.data?.entities : undefined,
    recent: recent.files?.slice(0, RECENT_COUNT),
    loading: searching ? typed !== settled || search.isFetching : recent.query.isLoading,
    failed: searching ? search.isError : recent.query.isError,
  };
}

/**
 * Where each of `items` is, by name: its folder's (read once per folder, unless listed among
 * `items`), or the top of a drive's ("My Drive", "Shared with me"). `undefined` while a folder's
 * name loads, or when it can't be read.
 */
export function usePlaceNames(
  items: readonly DriveEntity[],
): (item: DriveEntity) => string | undefined {
  const t = useMessages();
  const { account } = useAppSession();
  const listed = new Map(items.map((item) => [entityKey(item), item.data.name]));
  const places = items.map((item) => placeOf(item, account.id));
  const unknown = new Map<string, DriveFolderRef>();
  for (const place of places) {
    if (place.kind !== 'folder') continue;
    const key = entityKey(place.folder);
    if (!listed.has(key)) unknown.set(`${key}:${place.folder.via?.id ?? ''}`, place.folder);
  }
  const folders = useQueries({
    queries: [...unknown.values()].map((folder) => folderQueryOptions(folder)),
    combine: (results) => results.flatMap((result) => (result.data ? [result.data.entity] : [])),
  });

  return (item: DriveEntity) => {
    const place = placeOf(item, account.id);
    if (place.kind === 'my-drive') return t.drive.myDrive;
    if (place.kind === 'shared') return t.drive.shared;
    const key = entityKey(place.folder);
    return listed.get(key) ?? folders.find((folder) => entityKey(folder) === key)?.data.name;
  };
}
