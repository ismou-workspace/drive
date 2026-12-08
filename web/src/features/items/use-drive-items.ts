import {
  entityQueryKeys,
  fetchKindTemplate,
  invalidateEntities,
  listEntities,
  readEntity,
  useAppSession,
  useEntities,
} from '@ismou-workspace/app-react';
import {
  DRIVE_ITEM_TYPE_ID,
  DRIVE_LIST_PARAMS,
  DriveItemSchema,
  type FolderCreation,
} from '@ismou-workspace/drive-contracts';
import { useLocale } from '@ismou-workspace/translations/react';
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  createFile,
  createFolder,
  deleteItem,
  fetchAncestors,
  moveItem,
  renameItem,
  restoreItem,
  trashItem,
} from '../../api/drive-items.api';
import { copyItem } from './drive-copy';
import {
  type DriveDestination,
  type DriveEntity,
  type DriveFolderRef,
  folderTarget,
} from './drive-entity';
import { useRememberProviders } from './drive-providers';
import type { NewFileKind } from './use-drive-kinds';

/** A list of drive items, from every provider (or `only` one); its providers are remembered. */
function useDriveList(
  params: Record<string, string>,
  { only, enabled = true }: { only?: string; enabled?: boolean } = {},
) {
  const query = useEntities(
    DRIVE_ITEM_TYPE_ID,
    DriveItemSchema,
    only ? { params, filter: { only: [only] } } : { params },
    { enabled },
  );
  useRememberProviders(query.data?.providers);
  return query;
}

/**
 * The top of what the account reaches in a space (a provider), or in every space: the top of
 * its own drive, and what others shared with it. One list for every space, told apart by
 * provider and owner; its providers are the spaces (`useDriveSpaces`).
 */
export function useTopItems({ space, enabled = true }: { space?: string; enabled?: boolean } = {}) {
  const { account } = useAppSession();
  const query = useDriveList({}, { enabled });
  const entities = query.data?.entities;
  // Kept while the list is: screens follow these arrays' identity.
  const inSpace = useMemo(
    () => entities?.filter((entity) => space === undefined || entity.providerId === space),
    [entities, space],
  );
  const own = useMemo(
    () => inSpace?.filter((entity) => entity.ownerId === account.id),
    [inSpace, account.id],
  );
  const shared = useMemo(
    () => inSpace?.filter((entity) => entity.ownerId !== account.id),
    [inSpace, account.id],
  );
  return { query, own, shared };
}

/** The spaces: every provider of drive items the account reaches, in the platform's order. */
export function useDriveSpaces() {
  const query = useTopItems().query;
  return { providers: query.data?.providers, error: query.error };
}

/** The items of a folder; idle without one. */
export function useFolderItems(folder: DriveFolderRef | undefined, { enabled = true } = {}) {
  const query = useDriveList(
    { [DRIVE_LIST_PARAMS.folder]: folder?.id ?? '' },
    { only: folder?.providerId, enabled: enabled && folder !== undefined },
  );
  const entities = query.data?.entities;
  const ownerId = folder?.ownerId;
  const items = useMemo(
    () => entities?.filter((entity) => entity.ownerId === ownerId),
    [entities, ownerId],
  );
  return { query, items };
}

/**
 * The entries of a space's trash: of the account's drive there, and what it trashed in drives
 * shared with it there.
 */
export function useTrashItems(space: string | undefined) {
  return useDriveList(
    { [DRIVE_LIST_PARAMS.trashed]: 'true' },
    { only: space, enabled: space !== undefined },
  );
}

/** Idle while the search is blank. */
export function useSearchItems(search: string) {
  const options = { params: { [DRIVE_LIST_PARAMS.search]: search } };
  const query = useQuery({
    queryKey: entityQueryKeys.list(DRIVE_ITEM_TYPE_ID, options),
    queryFn: ({ signal }) => listEntities(DRIVE_ITEM_TYPE_ID, DriveItemSchema, options, signal),
    enabled: search.length > 0,
    // Keeps the current results on screen while the next search loads.
    placeholderData: keepPreviousData,
  });
  useRememberProviders(query.data?.providers);
  return query;
}

/**
 * The files changed last, at every provider and in every share, the latest first; idle unless
 * `enabled`. A provider not knowing `recent` answers its top items: its folders are left out.
 */
export function useRecentFiles({ enabled }: { enabled: boolean }) {
  const query = useDriveList({ [DRIVE_LIST_PARAMS.recent]: 'true' }, { enabled });
  const entities = query.data?.entities;
  const files = useMemo(
    () =>
      entities
        ?.filter((entity) => entity.data.kind === 'file')
        .sort((left, right) => changedAt(right) - changedAt(left)),
    [entities],
  );
  return { query, files };
}

const changedAt = (entity: DriveEntity) => (entity.updatedAt ? Date.parse(entity.updatedAt) : 0);

/** Reading one folder where `folder` says it is: one query wherever the folder is read. */
export function folderQueryOptions(folder: DriveFolderRef | undefined) {
  return queryOptions({
    queryKey: [...entityQueryKeys.lists(DRIVE_ITEM_TYPE_ID), 'one', folder],
    queryFn: ({ signal }) =>
      readEntity(folderTarget(folder as DriveFolderRef), DriveItemSchema, signal),
    enabled: folder !== undefined,
    retry: false,
  });
}

/** One folder, read where the address says it is; idle without one. */
export function useFolder(folder: DriveFolderRef | undefined) {
  const query = useQuery(folderQueryOptions(folder));
  const provider = query.data?.provider;
  useRememberProviders(useMemo(() => provider && [provider], [provider]));
  return query;
}

/** The folders above an item the account reaches; idle without one. */
export function useAncestors(item: DriveFolderRef | undefined) {
  return useQuery({
    queryKey: [...entityQueryKeys.lists(DRIVE_ITEM_TYPE_ID), 'ancestors', item],
    queryFn: ({ signal }) => fetchAncestors(item as DriveFolderRef, signal),
    enabled: item !== undefined,
    retry: false,
    // Keeps the trail on screen while the next folder's loads.
    placeholderData: keepPreviousData,
  });
}

/** Refreshes every list: a change shows wherever the item is listed. */
export function useRefreshDrive() {
  const queryClient = useQueryClient();
  return () => invalidateEntities(queryClient, DRIVE_ITEM_TYPE_ID);
}

export function useCreateFolder() {
  const refresh = useRefreshDrive();
  return useMutation({
    mutationFn: ({
      destination,
      ...creation
    }: FolderCreation & { destination: DriveDestination }) => createFolder(destination, creation),
    onSuccess: () => refresh(),
  });
}

/** The blank template of a kind, in the language spoken; idle without one. */
export function useKindTemplate(newKind: NewFileKind | undefined) {
  const locale = useLocale();
  const kind = newKind?.kind;
  return useQuery({
    // Under the type's kinds: an app changing (its templates with it) refreshes it.
    queryKey: [
      ...entityQueryKeys.kinds(DRIVE_ITEM_TYPE_ID),
      'template',
      kind?.appId,
      kind?.kind,
      locale,
    ],
    queryFn: ({ signal }) =>
      fetchKindTemplate(DRIVE_ITEM_TYPE_ID, kind?.appId ?? '', kind?.kind ?? '', locale, signal),
    enabled: kind !== undefined,
    retry: false,
  });
}

/**
 * A file of a kind created at the destination from its template, under `name` (the template's
 * extension added); a name taken there gets a number.
 */
export function useCreateFile() {
  const refresh = useRefreshDrive();
  return useMutation({
    mutationFn: ({
      template,
      name,
      destination,
    }: {
      template: File;
      name: string;
      destination: DriveDestination;
    }) => createFile(destination, new File([template], name, { type: template.type })),
    onSuccess: () => refresh(),
  });
}

export function useRenameItem() {
  const refresh = useRefreshDrive();
  return useMutation({
    mutationFn: ({ item, name }: { item: DriveEntity; name: string }) => renameItem(item, name),
    onSuccess: () => refresh(),
  });
}

export interface ItemsMove {
  items: readonly DriveEntity[];
  /** A folder of their owner, or the top of the owner's drive (`null`). */
  folderId: string | null;
}

/** Moves several items one after the other; the first refusal stops the rest. */
export function useMoveItems() {
  const refresh = useRefreshDrive();
  return useMutation({
    mutationFn: async ({ items, folderId }: ItemsMove) => {
      for (const item of items) await moveItem(item, folderId);
    },
    onSettled: () => refresh(),
  });
}

export interface ItemsCopy {
  items: readonly DriveEntity[];
  destination: DriveDestination;
}

/** Copies several items one after the other; the first refusal stops the rest. */
export function useCopyItems() {
  const refresh = useRefreshDrive();
  const { account } = useAppSession();
  return useMutation({
    mutationFn: async ({ items, destination }: ItemsCopy) => {
      for (const item of items) await copyItem(item, destination, account.id);
    },
    onSettled: () => refresh(),
  });
}

/** Moves several items to the trash; the first refusal stops the rest. */
export function useTrashItemsMutation() {
  const refresh = useRefreshDrive();
  return useMutation({
    mutationFn: async (items: readonly DriveEntity[]) => {
      for (const item of items) await trashItem(item);
    },
    onSettled: () => refresh(),
  });
}

/** Takes several items out of the trash; the first refusal stops the rest. */
export function useRestoreItems() {
  const refresh = useRefreshDrive();
  return useMutation({
    mutationFn: async (items: readonly DriveEntity[]) => {
      for (const item of items) await restoreItem(item);
    },
    onSettled: () => refresh(),
  });
}

/** Deletes items for good (folders with everything in them); the first refusal stops the rest. */
export function useDeleteItems() {
  const refresh = useRefreshDrive();
  return useMutation({
    mutationFn: async (items: readonly DriveEntity[]) => {
      for (const item of items) await deleteItem(item);
    },
    onSettled: () => refresh(),
  });
}
