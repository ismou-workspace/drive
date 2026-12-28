import type {
  CoreActivityClient,
  CoreChangesClient,
  CoreStorageClient,
  ProviderCall,
} from '@ismou-workspace/app-server';
import type { ReportedEntityChange, TrashEmptied } from '@ismou-workspace/contracts';
import {
  DRIVE_FILES_DEFAULT_LIMIT,
  DRIVE_ITEM_TYPE_ID,
  DRIVE_SEARCH_DEFAULT_LIMIT,
  DRIVE_VERSION_DAYS,
  DriveItemListParamsSchema,
  DriveItemNameSchema,
  type DriveVersion,
  MAX_COPIED_ITEMS,
} from '@ismou-workspace/drive-contracts';
import { HTTPException } from 'hono/http-exception';
import type { DriveIndexing } from '../indexing/drive-indexing.service';
import type { DrivePreferenceRepository } from '../preferences/drive-preference.repository';
import type { DriveItemVersionRepository } from '../versions/drive-item-version.repository';
import type {
  DriveItemPlacement,
  DriveItemRecord,
  DriveItemRepository,
  NewTreeNode,
  PlacedItem,
  RemovedItems,
} from './drive-item.repository';
import { freeName, nameKey } from './drive-item-name';
import { isWithin, pathIds } from './drive-item-path';
import type { DrivePreviewService } from './drive-preview.service';
import type { DriveThumbnailService } from './drive-thumbnail.service';

export const DAY_MS = 24 * 60 * 60 * 1000;
/** How many entries of the trash are deleted before their stored files go. */
const EXPIRY_BATCH = 200;

const notFound = () => new HTTPException(404, { message: 'Item not found.' });
const folderNotFound = () => new HTTPException(404, { message: 'Folder not found.' });
const nameTaken = (name: string) =>
  new HTTPException(409, { message: `An item named “${name}” is already there.` });
const notAFile = () => new HTTPException(409, { message: 'Only a file has content.' });
const versionNotFound = () => new HTTPException(404, { message: 'Version not found.' });
const inTrash = () =>
  new HTTPException(409, { message: 'This item is in the trash: restore it first.' });
const ownerOnlyAtTop = () =>
  new HTTPException(403, { message: 'Only the owner adds to the top of their drive.' });

/** How many stored files are deleted at once on the core: fast, without flooding it. */
const PARALLEL_FILE_DELETIONS = 8;
/** How many stored files are copied at once on the core. */
const PARALLEL_FILE_COPIES = 4;

/** Runs `task` on every value, `parallel` at a time; the first failure stops the others. */
async function eachInParallel<T>(
  values: readonly T[],
  parallel: number,
  task: (value: T) => Promise<void>,
): Promise<void> {
  const pending = [...values];
  let failed = false;
  const worker = async () => {
    for (let value = pending.shift(); value !== undefined && !failed; value = pending.shift()) {
      try {
        await task(value);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, values.length) }, worker));
}

/** What to do when a new folder's name is taken: refuse, or hand back the folder of that name. */
export type FolderConflict = 'fail' | 'reuse';

/** What an update asks: a new name, another folder of the owner, or the top of their drive. */
export interface DriveItemChange {
  name?: string;
  /** A folder id, `null` for the top of the owner's drive; unchanged when `undefined`. */
  parentId?: string | null;
}

export interface DriveItemServiceOptions {
  /** The drive's app id: what comes through it is the account's own doing. */
  appId: string;
  items: DriveItemRepository;
  versions: Pick<DriveItemVersionRepository, 'list' | 'find' | 'removeReplacedBefore'>;
  preferences: Pick<DrivePreferenceRepository, 'get'>;
  /** File contents and thumbnails are private files of this app on the core storage. */
  storage: Pick<CoreStorageClient, 'upload' | 'read' | 'delete'>;
  /** Reports to the core's activity log (fire and forget). */
  activity: Pick<CoreActivityClient, 'record'>;
  /**
   * Reports what changes beyond the item the core wrote (live updates, fire and forget): a
   * copy, what a folder held when it was trashed, restored or deleted.
   */
  changes: Pick<CoreChangesClient, 'entity'>;
  /** The thumbnails the drive makes itself (pictures, videos). */
  thumbnails: Pick<DriveThumbnailService, 'handles' | 'make'>;
  /** Pictures of the files other apps preview, made in the background. */
  previews: Pick<DrivePreviewService, 'schedule'>;
  /** Reads new contents in the background: sizes, durations, words. */
  indexing: Pick<DriveIndexing, 'wake'>;
}

/**
 * The drive of each owner, as the core calls it: for the call's owner only, and only for what
 * lies within the shared item when the call comes through a share. An item out of reach is
 * indistinguishable from none. Items in the trash are only read, restored or deleted; names
 * are unique in a folder.
 */
export function createDriveItemService({
  appId,
  items,
  versions,
  preferences,
  storage,
  activity,
  changes,
  previews,
  thumbnails,
  indexing,
}: DriveItemServiceOptions) {
  /** Whether the record lies within the call's shared item (or there is none). */
  function isReachable({ within }: ProviderCall, record: DriveItemRecord): boolean {
    return (
      !within || (within.type === DRIVE_ITEM_TYPE_ID && pathIds(record.path).includes(within.id))
    );
  }

  /** The owner's item, live or in the trash, within the call's reach. */
  function getItem(call: ProviderCall, itemId: string): DriveItemRecord {
    const record = items.find(call.ownerId, itemId);
    if (!record || !isReachable(call, record)) throw notFound();
    return record;
  }

  function getLiveItem(call: ProviderCall, itemId: string): DriveItemRecord {
    const record = getItem(call, itemId);
    if (record.inTrash) throw inTrash();
    return record;
  }

  function getFile(call: ProviderCall, itemId: string): DriveItemRecord {
    const record = getItem(call, itemId);
    if (record.kind !== 'file') throw notAFile();
    return record;
  }

  function getLiveFile(call: ProviderCall, itemId: string): DriveItemRecord {
    const record = getLiveItem(call, itemId);
    if (record.kind !== 'file') throw notAFile();
    return record;
  }

  /** A live folder of the owner within the call's reach. */
  function getFolder(call: ProviderCall, folderId: string): DriveItemRecord {
    const record = items.find(call.ownerId, folderId);
    if (record?.kind !== 'folder' || record.inTrash || !isReachable(call, record)) {
      throw folderNotFound();
    }
    return record;
  }

  /** Where a new item goes: in a folder of the owner, or at the top of their drive (`null`). */
  function placementOf(call: ProviderCall, parentId: string | null): DriveItemPlacement {
    if (parentId === null) {
      if (call.within) throw ownerOnlyAtTop();
      return { ownerId: call.ownerId, parent: null };
    }
    const folder = getFolder(call, parentId);
    return { ownerId: call.ownerId, parent: { id: folder.id, path: folder.path } };
  }

  /** Refuses a name already taken among the live items of a folder (or the top of a drive). */
  function assertNameFree(ownerId: string, parentId: string | null, name: string) {
    if (items.takenNames(ownerId, parentId).has(nameKey(name))) throw nameTaken(name);
  }

  /** The item as it is after a change the call was allowed to make. */
  function reread(call: ProviderCall, itemId: string): DriveItemRecord {
    const record = items.find(call.ownerId, itemId);
    if (!record) throw notFound();
    return record;
  }

  /**
   * Drops stored files no item refers to any more, a few at a time. The rows are already gone:
   * a core that fails to delete only leaves unreferenced files behind, which must not fail the
   * request.
   */
  async function discardFiles(fileIds: readonly string[]): Promise<void> {
    const pending = [...fileIds];
    const worker = async () => {
      for (let fileId = pending.pop(); fileId; fileId = pending.pop()) {
        await storage.delete(fileId).catch(() => undefined);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_FILE_DELETIONS }, worker));
  }

  /**
   * The file's thumbnail, made by the drive (a picture's, a video's frame) and stored. A file
   * it can't read, or a storage refusing it, only means no thumbnail.
   */
  async function storeThumbnail(file: File) {
    const picture = await thumbnails.make(file);
    return (
      picture && storage.upload({ file: picture, visibility: 'private' }).catch(() => undefined)
    );
  }

  async function replace(
    call: ProviderCall,
    record: DriveItemRecord,
    file: File,
    mayMerge: boolean,
  ): Promise<number> {
    const content = new File([file], record.name, { type: record.contentType ?? file.type });
    const [stored, thumbnail] = await Promise.all([
      storage.upload({ file: content, visibility: 'private' }),
      storeThumbnail(content),
    ]);
    const replaced = items.replaceContent(record.id, {
      fileId: stored.id,
      size: stored.size,
      contentType: stored.contentType,
      by: { accountId: call.actorId, appId: call.appId },
      mayMerge,
      thumbnailFileId: thumbnails.handles(content) ? (thumbnail?.id ?? null) : undefined,
      thumbnailSize: thumbnail?.size ?? null,
    });
    if (!replaced) {
      // Deleted meanwhile.
      await discardFiles([stored.id, ...(thumbnail ? [thumbnail.id] : [])]);
      throw notFound();
    }
    await discardFiles(replaced.unused);
    previews.schedule(reread(call, record.id));
    indexing.wake();
    return replaced.version;
  }

  /**
   * Tells who reaches them that the items below the one the core wrote changed with it: whoever
   * holds a share on one of them, and not on what lies above, hears of it so.
   */
  function reportBelow(
    ownerId: string,
    below: readonly PlacedItem[],
    change: ReportedEntityChange,
  ) {
    for (const { id, parentId } of below) {
      void changes.entity({ type: DRIVE_ITEM_TYPE_ID, ownerId, id, change, parentId });
    }
  }

  /** A stored copy of a stored file (a copied item's content or thumbnail). */
  async function copyStored(fileId: string, contentType: string): Promise<string> {
    const content = await (await storage.read(fileId)).blob();
    const stored = await storage.upload({
      file: new Blob([content], { type: contentType }),
      visibility: 'private',
    });
    return stored.id;
  }

  /** Deletes a tree and reports every item of it gone; its stored files are the caller's. */
  function remove(record: DriveItemRecord): RemovedItems {
    const removed = items.deleteTree(record);
    reportBelow(record.ownerId, removed.items, 'deleted');
    return removed;
  }

  return {
    getItem,

    /** Whether the owner's item lies within `ancestorId` (the ancestor itself included). */
    contains(ownerId: string, ancestorId: string, itemId: string): boolean {
      const record = items.find(ownerId, itemId);
      return record !== undefined && pathIds(record.path).includes(ancestorId);
    },

    /**
     * What a list answers (`DriveItemListParams`): a search, files whatever their folder, the
     * trash, a folder's items, or the top of what the call reaches (the owner's top items, or
     * the shared item itself).
     */
    list(call: ProviderCall, rawParams: Record<string, string>): DriveItemRecord[] {
      const params = DriveItemListParamsSchema.safeParse(rawParams);
      if (!params.success) {
        throw new HTTPException(400, {
          message: params.error.issues[0]?.message ?? 'Invalid list parameters.',
        });
      }
      const { folder, search, trashed, files, families, sort, before, limit } = params.data;
      // Lists go to every share of the account: what lies out of this one's reach is nothing.
      const shared = call.within ? items.find(call.ownerId, call.within.id) : undefined;
      if (call.within && (call.within.type !== DRIVE_ITEM_TYPE_ID || !shared)) return [];
      const subtree = shared?.path;

      if (search) {
        return items.search(call.ownerId, search, limit ?? DRIVE_SEARCH_DEFAULT_LIMIT, {
          families,
          subtree,
        });
      }
      if (files) {
        return items.listFiles(call.ownerId, {
          families,
          sort,
          before: before ? new Date(before) : undefined,
          limit: limit ?? DRIVE_FILES_DEFAULT_LIMIT,
          subtree,
        });
      }
      if (trashed) {
        // Through a share, an account sees in its trash what it moved there itself.
        return items.listTrash(call.ownerId, {
          subtree,
          trashedBy: call.within ? call.actorId : undefined,
        });
      }
      if (folder) {
        const record = items.find(call.ownerId, folder);
        const listable = record?.kind === 'folder' && !record.inTrash && isReachable(call, record);
        return listable ? items.listChildren(call.ownerId, folder) : [];
      }
      if (shared) return shared.inTrash ? [] : [shared];
      return items.listTop(call.ownerId);
    },

    /** The folders above the item, from the topmost the call reaches down to its parent. */
    ancestors(call: ProviderCall, itemId: string): DriveItemRecord[] {
      const ancestors = items.listAncestors(getItem(call, itemId));
      const { within } = call;
      if (!within) return ancestors;
      const start = ancestors.findIndex((ancestor) => ancestor.id === within.id);
      return start < 0 ? [] : ancestors.slice(start);
    },

    /** `reuse`: hands back the folder already named so, instead of refusing (merged uploads). */
    createFolder(
      call: ProviderCall,
      parentId: string | null,
      name: string,
      ifExists: FolderConflict,
    ): DriveItemRecord {
      const placement = placementOf(call, parentId);
      const holderId = placement.parent?.id ?? null;
      if (ifExists === 'reuse') {
        const existing = items.findFolderNamed(call.ownerId, holderId, name);
        if (existing) return existing;
      }
      assertNameFree(call.ownerId, holderId, name);
      const itemId = items.create(placement, {
        kind: 'folder',
        name,
        createdBy: { accountId: call.actorId, appId: call.appId },
      });
      return reread(call, itemId);
    },

    /**
     * Stores the file as a private file of the core storage, with a thumbnail when it is a
     * picture or a video the drive can read. A name already taken gets a number: "report (2).pdf".
     */
    async uploadFile(call: ProviderCall, parentId: string | null, file: File) {
      // Browsers may name a file of a dropped folder by its path inside it: the name is the end.
      const sentName = file.name.split(/[/\\]/).at(-1) ?? '';
      const name = DriveItemNameSchema.safeParse(sentName);
      if (!name.success) {
        const reason = name.error.issues[0]?.message ?? 'It is not a valid name.';
        throw new HTTPException(400, { message: `“${sentName}” can't be a file name: ${reason}` });
      }
      placementOf(call, parentId);
      const [stored, thumbnail] = await Promise.all([
        storage.upload({ file, visibility: 'private' }),
        storeThumbnail(file),
      ]);
      let placement: DriveItemPlacement;
      try {
        // Checked again after the uploads: the folder may be gone meanwhile.
        placement = placementOf(call, parentId);
      } catch (error) {
        await discardFiles([stored.id, ...(thumbnail ? [thumbnail.id] : [])]);
        throw error;
      }
      const taken = items.takenNames(call.ownerId, placement.parent?.id ?? null);
      const itemId = items.create(placement, {
        kind: 'file',
        name: freeName(name.data, taken),
        createdBy: { accountId: call.actorId, appId: call.appId },
        file: {
          fileId: stored.id,
          thumbnailFileId: thumbnail?.id ?? null,
          thumbnailSize: thumbnail?.size ?? null,
          contentType: stored.contentType,
          size: stored.size,
        },
      });
      void activity.record({
        level: 'info',
        action: 'drive:file-uploaded',
        accountId: call.actorId,
        details: { itemId, ownerId: call.ownerId, parentId, size: stored.size },
      });
      const created = reread(call, itemId);
      previews.schedule(created);
      indexing.wake();
      return created;
    },

    /**
     * A new content of a file (an editor saving it): its type stays the file's, and the bytes
     * before it become an earlier version. A picture or a video the drive reads gets a new
     * thumbnail at once; anything else keeps its thumbnail until an app previews the new
     * version. Answers the version now.
     */
    async replaceContent(call: ProviderCall, itemId: string, file: File): Promise<number> {
      // A save through the drive itself is a choice the account made: always kept.
      return replace(call, getLiveFile(call, itemId), file, call.appId !== appId);
    },

    /** The file as it is, then its earlier versions, the latest first. */
    versions(call: ProviderCall, itemId: string): DriveVersion[] {
      const record = getFile(call, itemId);
      return [
        {
          version: record.version ?? 1,
          size: record.size ?? 0,
          contentType: record.contentType ?? '',
          createdAt: record.versionMadeAt.toISOString(),
          createdBy: record.versionBy,
        },
        ...versions.list(itemId).map((earlier) => ({
          version: earlier.version,
          size: earlier.size,
          contentType: earlier.contentType,
          createdAt: earlier.createdAt.toISOString(),
          createdBy: { accountId: earlier.createdByAccountId, appId: earlier.createdByAppId },
        })),
      ];
    },

    /** A new version with the bytes of an earlier one: nothing is lost. */
    async restoreVersion(call: ProviderCall, itemId: string, version: number): Promise<number> {
      const record = getLiveFile(call, itemId);
      if (version === record.version) return version;
      const earlier = versions.find(itemId, version);
      if (!earlier) throw versionNotFound();
      const content = await (await storage.read(earlier.fileId)).blob();
      const file = new File([content], record.name, { type: earlier.contentType });
      return replace(call, record, file, false);
    },

    /**
     * Renames the item and moves it: into another folder of its owner, or to the top of their
     * drive (the owner only). Items never change owner by moving, and a folder never goes
     * inside itself.
     */
    update(call: ProviderCall, itemId: string, change: DriveItemChange): DriveItemRecord {
      const record = getLiveItem(call, itemId);
      const name = change.name ?? record.name;
      const moves = change.parentId !== undefined && change.parentId !== record.parentId;
      let target: DriveItemPlacement['parent'] = null;
      if (moves && change.parentId) {
        const folder = getFolder(call, change.parentId);
        if (isWithin(folder.path, record.path)) {
          throw new HTTPException(409, { message: 'A folder cannot move inside itself.' });
        }
        target = { id: folder.id, path: folder.path };
      } else if (moves && call.within) {
        throw ownerOnlyAtTop();
      }
      const parentId = moves ? (target?.id ?? null) : record.parentId;
      // Changing only the case of its own name, where it is, is fine.
      if (moves || nameKey(name) !== nameKey(record.name)) {
        assertNameFree(call.ownerId, parentId, name);
      }
      if (name !== record.name) items.rename(itemId, name);
      if (moves) items.move(record, target);
      return reread(call, itemId);
    },

    /** Runs changes of this drive together: all of them, or none. */
    atomically<Result>(change: () => Result): Result {
      return items.atomically(change);
    },

    /** Moves an item into another folder of its owner; answers where from and to. */
    move(call: ProviderCall, itemId: string, parentId: string | null) {
      const from = getLiveItem(call, itemId).parentId;
      this.update(call, itemId, { parentId });
      return { item: itemId, from, to: parentId };
    },

    /** Deletes a folder holding nothing; a folder holding anything stays. */
    dropIfEmpty(call: ProviderCall, folderId: string): PlacedItem | undefined {
      const record = getLiveItem(call, folderId);
      if (record.kind !== 'folder' || record.id === call.within?.id) return undefined;
      if (items.hasChildren(folderId)) return undefined;
      items.deleteTree(record);
      return { id: record.id, parentId: record.parentId };
    },

    /**
     * Copies the item into a folder of its owner, or to the top of their drive (`null`): a
     * folder with everything live below it, the files' contents and thumbnails duplicated on the
     * core storage. The copy takes a free name where it lands; the items below keep theirs.
     */
    async copy(call: ProviderCall, itemId: string, parentId: string | null): Promise<string> {
      const source = getLiveItem(call, itemId);
      const placement = placementOf(call, parentId);
      if (placement.parent && isWithin(placement.parent.path, source.path)) {
        throw new HTTPException(409, { message: 'A folder cannot be copied inside itself.' });
      }
      const nodes = items.listLiveSubtree(source);
      if (nodes.length > MAX_COPIED_ITEMS) {
        throw new HTTPException(413, {
          message: `A copy is limited to ${MAX_COPIED_ITEMS} items: copy its folders one by one.`,
        });
      }

      // The contents first: stored files nobody refers to are dropped if anything fails.
      const copiedFiles = new Map<string, string>();
      try {
        await eachInParallel(
          nodes.flatMap(({ file }) => (file ? [file] : [])),
          PARALLEL_FILE_COPIES,
          async ({ fileId, thumbnailFileId, contentType }) => {
            copiedFiles.set(fileId, await copyStored(fileId, contentType));
            if (thumbnailFileId) {
              copiedFiles.set(thumbnailFileId, await copyStored(thumbnailFileId, 'image/webp'));
            }
          },
        );
      } catch (error) {
        await discardFiles([...copiedFiles.values()]);
        throw error instanceof HTTPException
          ? error
          : new HTTPException(502, { message: 'The files could not be copied.' });
      }

      let copyId: string;
      try {
        // Checked again after the copies: the folder may be gone meanwhile.
        const landing = placementOf(call, parentId);
        const taken = items.takenNames(call.ownerId, landing.parent?.id ?? null);
        const tree = nodes.map(
          ({ id, parentId: sourceParentId, kind, name, file }, index): NewTreeNode => ({
            key: id,
            parentKey: index === 0 ? null : sourceParentId,
            item: {
              kind,
              name: index === 0 ? freeName(name, taken) : name,
              createdBy: { accountId: call.actorId, appId: call.appId },
              file: file
                ? {
                    ...file,
                    fileId: copiedFiles.get(file.fileId) ?? file.fileId,
                    thumbnailFileId: file.thumbnailFileId
                      ? (copiedFiles.get(file.thumbnailFileId) ?? null)
                      : null,
                  }
                : undefined,
            },
          }),
        );
        copyId = items.createTree(landing, tree);
      } catch (error) {
        await discardFiles([...copiedFiles.values()]);
        throw error;
      }
      void activity.record({
        level: 'info',
        action: 'drive:item-copied',
        accountId: call.actorId,
        details: { itemId, copyId, ownerId: call.ownerId, count: nodes.length },
      });
      indexing.wake();
      // The core reports the item copied; the copy, with all it holds, is new where it landed.
      void changes.entity({
        type: DRIVE_ITEM_TYPE_ID,
        ownerId: call.ownerId,
        id: copyId,
        change: 'created',
        parentId,
      });
      return copyId;
    },

    /** Moves it to the trash, with everything below it: hidden everywhere, restorable. */
    trash(call: ProviderCall, itemId: string): void {
      const record = getLiveItem(call, itemId);
      const keptMs = preferences.get(call.ownerId).trashDays * DAY_MS;
      reportBelow(call.ownerId, items.trash(record, call.actorId, keptMs), 'updated');
    },

    /**
     * Puts an entry of the trash back where it was. Its folder must be out of the trash; a name
     * taken there since gets a number.
     */
    restore(call: ProviderCall, itemId: string): void {
      const record = getItem(call, itemId);
      if (record.trashedAt === null) {
        throw new HTTPException(409, {
          message: record.inTrash
            ? 'It is in the trash with its folder: restore the folder.'
            : 'This item is not in the trash.',
        });
      }
      if (record.parentId && items.isInTrash(record.parentId)) {
        throw new HTTPException(409, { message: 'Its folder is in the trash: restore it first.' });
      }
      const name = freeName(record.name, items.takenNames(record.ownerId, record.parentId));
      if (name !== record.name) items.rename(itemId, name);
      reportBelow(call.ownerId, items.restore(record), 'updated');
    },

    /** For good, with everything below it and their stored files. */
    async delete(call: ProviderCall, itemId: string): Promise<void> {
      const record = getItem(call, itemId);
      const removed = items.deleteTree(record);
      // The core reports the item it deleted itself.
      reportBelow(
        call.ownerId,
        removed.items.filter(({ id }) => id !== itemId),
        'deleted',
      );
      void activity.record({
        level: 'info',
        action: 'drive:item-deleted',
        accountId: call.actorId,
        details: { itemId, ownerId: call.ownerId, kind: record.kind, count: removed.count },
      });
      await discardFiles(removed.fileIds);
    },

    /** Deletes for good every entry of the account's trash, with what it holds. */
    async emptyTrash(accountId: string): Promise<TrashEmptied> {
      let count = 0;
      let bytes = 0;
      const unused: string[] = [];
      for (const entry of items.listTrash(accountId)) {
        // Gone already with a folder above it.
        if (!items.find(accountId, entry.id)) continue;
        const removed = remove(entry);
        count += removed.count;
        bytes += removed.bytes;
        unused.push(...removed.fileIds);
      }
      await discardFiles(unused);
      return { items: count, bytes };
    },

    /**
     * Deletes for good what the trash kept long enough, and the earlier versions past their
     * days. Each account is told once, in its activity.
     */
    async expire(now = new Date()): Promise<void> {
      const counts = new Map<string, number>();
      for (;;) {
        const batch = items.expired(now, EXPIRY_BATCH);
        if (batch.length === 0) break;
        const unused: string[] = [];
        for (const entry of batch) {
          if (!items.find(entry.ownerId, entry.id)) continue;
          const removed = remove(entry);
          counts.set(entry.ownerId, (counts.get(entry.ownerId) ?? 0) + removed.count);
          unused.push(...removed.fileIds);
        }
        await discardFiles(unused);
      }
      for (const [accountId, count] of counts) {
        void activity.record({
          level: 'info',
          action: 'drive:trash-expired',
          accountId,
          details: { count },
        });
      }
      const oldest = new Date(now.getTime() - DRIVE_VERSION_DAYS * DAY_MS);
      await discardFiles(versions.removeReplacedBefore(oldest));
    },

    /** The file's content, relayed from the core storage (from the trash too, to look at it). */
    async readContent(
      call: ProviderCall,
      itemId: string,
      { version, range }: { version?: number | undefined; range?: string | undefined } = {},
    ) {
      const record = getItem(call, itemId);
      if (!record.fileId) throw new HTTPException(404, { message: 'A folder has no content.' });
      let { fileId, contentType } = record;
      if (version !== undefined && version !== record.version) {
        const earlier = versions.find(itemId, version);
        if (!earlier) throw versionNotFound();
        ({ fileId, contentType } = earlier);
      }
      const response = await storage.read(fileId, range ? { range } : undefined);
      return { name: record.name, contentType, response };
    },

    async readThumbnail(call: ProviderCall, itemId: string): Promise<Response> {
      const { thumbnailFileId } = getItem(call, itemId);
      if (!thumbnailFileId) throw new HTTPException(404, { message: 'No thumbnail.' });
      return storage.read(thumbnailFileId);
    },

    /** The account is gone: its whole drive goes, whoever added to it. */
    async deleteDriveOf(accountId: string): Promise<RemovedItems> {
      const removed = items.deleteOwnedBy(accountId);
      await discardFiles(removed.fileIds);
      return removed;
    },
  };
}

export type DriveItemService = ReturnType<typeof createDriveItemService>;
