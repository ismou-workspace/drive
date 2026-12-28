import {
  entityKey,
  entityQueryKeys,
  sourcesOf,
  useAppSession,
  useDirectoryAccounts,
} from '@ismou-workspace/app-react';
import type { ProviderSummary } from '@ismou-workspace/contracts';
import {
  DRIVE_ITEM_TYPE_ID,
  DRIVE_LIST_LIMIT,
  DRIVE_TOPICS,
} from '@ismou-workspace/drive-contracts';
import { keepPreviousData, useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { fetchPreferences } from '../../api/drive.api';
import { fetchAncestors, listFolder, listItems, readItem } from '../../api/drive-items.api';
import { type DriveEntity, type FolderRef, parseKey } from './drive-entity';

const key = (...parts: unknown[]) => [...entityQueryKeys.lists(DRIVE_ITEM_TYPE_ID), ...parts];

/**
 * The top of everything: the account's own at each source and what others shared with it. Its
 * providers are the sources.
 */
export function useTopItems(enabled = true) {
  return useQuery({
    queryKey: key('top'),
    queryFn: ({ signal }) => listItems({}, undefined, signal),
    enabled,
  });
}

/** The providers of drive items, their places as sources, and which of them don't answer. */
export function useProviders() {
  const query = useTopItems();
  const providers = query.data?.providers;
  return useMemo(() => {
    const byId = new Map<string, ProviderSummary>((providers ?? []).map((one) => [one.id, one]));
    return {
      providers: byId,
      sources: sourcesOf(providers ?? []),
      silent: (providers ?? []).filter((one) => one.consented && !one.available),
      known: providers !== undefined,
    };
  }, [providers]);
}

export function useFolder(ref: FolderRef | undefined) {
  return useQuery({
    queryKey: key('one', ref),
    queryFn: ({ signal }) => readItem(ref as FolderRef, signal),
    enabled: ref !== undefined,
    retry: false,
  });
}

export function useFolderItems(ref: FolderRef | undefined) {
  return useQuery({
    queryKey: key('folder', ref?.providerId, ref?.ownerId, ref?.id),
    queryFn: ({ signal }) => listFolder(ref as FolderRef, signal),
    enabled: ref !== undefined,
  });
}

export function useAncestors(ref: FolderRef | undefined) {
  return useQuery({
    queryKey: key('ancestors', ref),
    queryFn: ({ signal }) => fetchAncestors(ref as FolderRef, signal),
    enabled: ref !== undefined,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useTrashList(enabled = true) {
  return useQuery({
    queryKey: key('trash'),
    queryFn: ({ signal }) => listItems({ trashed: 'true' }, undefined, signal),
    enabled,
  });
}

export function useSearchList(search: string) {
  return useQuery({
    queryKey: key('search', search),
    queryFn: ({ signal }) => listItems({ search }, undefined, signal),
    enabled: search.length > 0,
    placeholderData: keepPreviousData,
  });
}

/** What each source answers at once. */
export const PAGE = 200;

const changedAt = (item: DriveEntity) => item.updatedAt ?? item.createdAt ?? '';

/**
 * Where the answers of several sources stop being whole: the latest of the last dates of those
 * that filled their page. Anything older waits for the next answers, or it would appear above
 * what was already read.
 */
export function cutoffOf(items: readonly DriveEntity[], page: number): string | undefined {
  const bySource = Map.groupBy(items, (item) => item.providerId);
  const lasts = [...bySource.values()]
    .filter((own) => own.length >= page)
    .map((own) => own.map(changedAt).toSorted()[0] as string);
  return lasts.toSorted().at(-1);
}

export interface FilesOptions {
  sort: 'updated' | 'name' | 'size';
  families: string;
  enabled?: boolean;
}

/** Every live file in reach: latest first by pages, or sorted by name or size in one answer. */
export function useFiles({ sort, families, enabled = true }: FilesOptions) {
  const paged = sort === 'updated';
  const query = useInfiniteQuery({
    queryKey: key('files', sort, families),
    queryFn: ({ pageParam, signal }) =>
      listItems(
        {
          files: 'true',
          sort,
          limit: String(paged ? PAGE : DRIVE_LIST_LIMIT),
          ...(families && { families }),
          ...(pageParam && { before: pageParam }),
        },
        undefined,
        signal,
      ),
    initialPageParam: '',
    getNextPageParam: (last) => (paged ? cutoffOf(last.entities, PAGE) : undefined),
    enabled,
  });
  const pages = query.data?.pages;
  const files = useMemo(() => {
    const all = new Map<string, DriveEntity>();
    for (const page of pages ?? []) {
      for (const item of page.entities) all.set(entityKey(item), item);
    }
    const last = pages?.at(-1);
    const cutoff = paged && last ? cutoffOf(last.entities, PAGE) : undefined;
    const items = [...all.values()].filter((item) => !cutoff || changedAt(item) >= cutoff);
    return paged ? items.toSorted((a, b) => changedAt(b).localeCompare(changedAt(a))) : items;
  }, [pages, paged]);
  const truncated =
    !paged &&
    (pages?.[0] &&
      [...Map.groupBy(pages[0].entities, (item) => item.providerId).values()].some(
        (own) => own.length >= DRIVE_LIST_LIMIT,
      )) === true;
  return { query, files, truncated };
}

/** Things read one by one: "Shared by you" holds only their keys. */
export function useItemsByKey(keys: readonly string[]) {
  return useQueries({
    queries: keys.map((one) => {
      const ref = parseKey(one);
      return {
        queryKey: key('one', ref && { ...ref, via: null }),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          readItem({ ...(ref as FolderRef), via: null }, signal),
        enabled: ref !== null,
        retry: false,
      };
    }),
    combine: (results) => ({
      items: results.flatMap((result) => (result.data ? [result.data.entity] : [])),
      pending: results.some((result) => result.isPending),
    }),
  });
}

export function usePreferences() {
  const query = useQuery({
    queryKey: [DRIVE_TOPICS.preferences],
    queryFn: ({ signal }) => fetchPreferences(signal),
  });
  return query.data ?? { newFilesIn: 'drive', trashDays: 30 as const, openWith: {} };
}

/** The name of an account: the signed-in one, or from the directory. */
export function useNames(ids: readonly string[]) {
  const { account } = useAppSession();
  const accounts = useDirectoryAccounts([...new Set(ids.filter((id) => id !== account.id))]);
  return (id: string) => (id === account.id ? account.name : accounts.get(id)?.name);
}
