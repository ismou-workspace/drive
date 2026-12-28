import { randomUUID } from 'node:crypto';
import {
  DRIVE_KEPT_VERSIONS,
  type DriveFamily,
  type DriveFileSort,
  type DriveItemKind,
  driveItemFamily,
} from '@ismou-workspace/drive-contracts';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { DriveDatabase } from '../../database/drive-database';
import { driveItemVersions } from '../versions/drive-item-version.entity';
import { driveItems } from './drive-item.entity';
import { nameKey } from './drive-item-name';
import { childPath, isWithin, pathIds, subtreeRange } from './drive-item-path';

type DriveItemRow = typeof driveItems.$inferSelect;

/** One item of an owner's drive, with what the server alone needs to know of it. */
export interface DriveItemRecord {
  id: string;
  ownerId: string;
  /** `null` at the top of its owner's drive. */
  parentId: string | null;
  path: string;
  kind: DriveItemKind;
  name: string;
  contentType: string | null;
  size: number | null;
  /** The content on the core storage (files). */
  fileId: string | null;
  thumbnailFileId: string | null;
  /** The picture or video, in pixels; videos and sounds, how long. */
  width: number | null;
  height: number | null;
  durationMs: number | null;
  /** Files only. */
  version: number | null;
  contentChangedAt: Date | null;
  /** When the current content was made, and by whom. */
  versionMadeAt: Date;
  versionBy: { accountId: string; appId: string };
  /** Everything in the trash: when it is deleted for good. */
  expiresAt: Date | null;
  /** In the trash, by itself or with a folder above it. */
  inTrash: boolean;
  /** Set on the entry of the trash only (the item moved there by itself). */
  trashedAt: Date | null;
  createdBy: { accountId: string; appId: string };
  createdAt: Date;
  updatedAt: Date;
}

/** An item a change of its folder reached too (trashed, restored or deleted along). */
export interface PlacedItem {
  id: string;
  /** `null` at the top of its owner's drive. */
  parentId: string | null;
}

/** What the indexing job read in a file. */
export interface IndexedFacts {
  width: number | null;
  height: number | null;
  durationMs: number | null;
  text: string;
}

/** The removed items, and their core storage files, to delete once the rows are gone. */
export interface RemovedItems {
  count: number;
  /** What their contents, pictures and versions weighed. */
  bytes: number;
  /** Every removed item, the subtree's root included. */
  items: PlacedItem[];
  fileIds: string[];
}

/** Where a new item goes: its owner, and its folder (`null`: the top of the owner's drive). */
export interface DriveItemPlacement {
  ownerId: string;
  parent: { id: string; path: string } | null;
}

export interface StoredContent {
  fileId: string;
  thumbnailFileId: string | null;
  thumbnailSize: number | null;
  contentType: string;
  size: number;
}

/** How long the same hand saving again keeps no new version. */
const SAME_VERSION_MS = 60 * 60 * 1000;

/** A file's new content on the core storage. */
export interface NewContent {
  fileId: string;
  contentType: string;
  by: { accountId: string; appId: string };
  /**
   * Whether it may take the place of the current version, made within the hour by the same
   * account through the same app (an editor saving often).
   */
  mayMerge: boolean;
  size: number;
  /** A picture of the new version; `undefined` keeps the current one until another comes. */
  thumbnailFileId?: string | null;
  thumbnailSize?: number | null;
}

export interface NewDriveItem {
  kind: DriveItemKind;
  name: string;
  createdBy: { accountId: string; appId: string };
  file?: StoredContent;
}

/** An item of a subtree, as copying it needs: what it is and where it sits in the subtree. */
export interface SubtreeNode {
  id: string;
  /** `null` for the subtree's root. */
  parentId: string | null;
  kind: DriveItemKind;
  name: string;
  file: StoredContent | null;
}

/** An item to create in a tree: `parentKey` is another node's `key` (`null`: the tree's root). */
export interface NewTreeNode {
  key: string;
  parentKey: string | null;
  item: NewDriveItem;
}

/** What narrows a list to part of a drive. */
export interface Listing {
  /** Only these families of files (every one when empty). */
  families?: readonly DriveFamily[];
  /** Only within this path (the shared item's). */
  subtree?: string | undefined;
}

export interface FilesListing extends Listing {
  sort: DriveFileSort;
  /** Only those changed strictly before (sorted by `updated`). */
  before?: Date | undefined;
  limit: number;
}

/** SQLite's limit of bound variables is far above this: large lists go in several queries. */
const MAX_IDS_PER_QUERY = 500;

function chunks<T>(values: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < values.length; start += MAX_IDS_PER_QUERY) {
    result.push(values.slice(start, start + MAX_IDS_PER_QUERY));
  }
  return result;
}

/** Folders first, then by name (whatever the case and the accents), then the oldest first. */
const LISTING_ORDER = [
  sql`case when ${driveItems.kind} = 'folder' then 0 else 1 end`,
  asc(driveItems.nameKey),
  asc(driveItems.createdAt),
];

/** The last changed first; the last created first among those changed at once. */
const FILE_ORDERS: Record<DriveFileSort, SQL[]> = {
  updated: [desc(driveItems.updatedAt), desc(driveItems.createdAt), asc(driveItems.id)],
  name: [asc(driveItems.nameKey), asc(driveItems.createdAt)],
  size: [desc(driveItems.size), asc(driveItems.nameKey)],
};

const inSubtree = (path: string): SQL | undefined => {
  const { from, to } = subtreeRange(path);
  return and(gte(driveItems.path, from), lt(driveItems.path, to));
};

const live = eq(driveItems.inTrash, false);

/** The names of the items' rows in the search table, `drive_item_search` (FTS5). */
const forgetText = (itemIds: readonly string[]) =>
  sql`delete from drive_item_search where item_id in (select value from json_each(${JSON.stringify(itemIds)}))`;

/** Every word of `search`, each as the start of a word of the text; `undefined` without one. */
function matchOf(search: string): string | undefined {
  const words = search.match(/[\p{L}\p{N}]+/gu);
  return words?.map((word) => `"${word}"*`).join(' ');
}

const ofFamilies = (families: readonly DriveFamily[] | undefined) =>
  families?.length ? inArray(driveItems.family, [...families]) : undefined;

const within = (subtree: string | undefined) =>
  subtree === undefined ? undefined : inSubtree(subtree);

const familyOf = (kind: DriveItemKind, name: string, contentType: string | null) =>
  driveItemFamily({ kind, name, contentType });

const toRecord = (row: DriveItemRow): DriveItemRecord => ({
  id: row.id,
  ownerId: row.ownerId,
  parentId: row.parentId,
  path: row.path,
  kind: row.kind,
  name: row.name,
  contentType: row.contentType,
  size: row.size,
  fileId: row.fileId,
  thumbnailFileId: row.thumbnailFileId,
  width: row.width,
  height: row.height,
  durationMs: row.durationMs,
  version: row.kind === 'file' ? row.version : null,
  contentChangedAt: row.contentChangedAt,
  versionMadeAt: row.versionMadeAt,
  versionBy: { accountId: row.versionByAccountId, appId: row.versionByAppId },
  expiresAt: row.expiresAt,
  inTrash: row.inTrash,
  trashedAt: row.trashedAt,
  createdBy: { accountId: row.createdByAccountId, appId: row.createdByAppId },
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

type RemovedRow = Pick<
  DriveItemRow,
  'id' | 'parentId' | 'fileId' | 'thumbnailFileId' | 'size' | 'thumbnailSize'
>;

const REMOVED_COLUMNS = {
  id: driveItems.id,
  parentId: driveItems.parentId,
  fileId: driveItems.fileId,
  thumbnailFileId: driveItems.thumbnailFileId,
  size: driveItems.size,
  thumbnailSize: driveItems.thumbnailSize,
};

interface VersionFile {
  fileId: string;
  size: number;
}

const removedOf = (rows: RemovedRow[], versions: VersionFile[]): RemovedItems => ({
  count: rows.length,
  bytes:
    rows.reduce((sum, row) => sum + (row.size ?? 0) + (row.thumbnailSize ?? 0), 0) +
    versions.reduce((sum, { size }) => sum + size, 0),
  items: rows.map(({ id, parentId }) => ({ id, parentId })),
  fileIds: [
    ...rows.flatMap((row) => [row.fileId, row.thumbnailFileId]).filter((id) => id !== null),
    ...versions.map(({ fileId }) => fileId),
  ],
});

type Transaction = Parameters<Parameters<DriveDatabase['transaction']>[0]>[0];

/** Drops the earlier versions of the items; returns their stored files. */
function removeVersions(transaction: Transaction, rows: readonly RemovedRow[]): VersionFile[] {
  return chunks(rows.map(({ id }) => id)).flatMap((ids) =>
    transaction
      .delete(driveItemVersions)
      .where(inArray(driveItemVersions.itemId, ids))
      .returning({ fileId: driveItemVersions.fileId, size: driveItemVersions.size })
      .all(),
  );
}

/**
 * The items of each owner's drive, read and written by owner: whoever else reaches them goes
 * through a share the core keeps, which the service checks against the materialized paths.
 */
export function createDriveItemRepository(database: DriveDatabase) {
  /** The owner's items matching `where`, as records, in `order`. */
  function select(
    ownerId: string,
    where: SQL | undefined,
    order: SQL[] = LISTING_ORDER,
    limit?: number,
  ) {
    const query = database
      .select()
      .from(driveItems)
      .where(and(eq(driveItems.ownerId, ownerId), where))
      .orderBy(...order);
    const rows = limit === undefined ? query.all() : query.limit(limit).all();
    return rows.map(toRecord);
  }

  /**
   * Creates a tree of items under `placement` at once, `nodes` parents first: all of them or
   * none. Returns the id of its root, the first node.
   */
  function createTree(placement: DriveItemPlacement, nodes: readonly NewTreeNode[]): string {
    return database.transaction((transaction) => {
      const created = new Map<string, { id: string; path: string }>();
      const now = new Date();
      for (const { key, parentKey, item } of nodes) {
        const parent = parentKey === null ? placement.parent : created.get(parentKey);
        if (parentKey !== null && !parent) throw new Error(`No parent ${parentKey} for ${key}.`);
        const id = randomUUID();
        const path = childPath(parent?.path ?? null, id);
        transaction
          .insert(driveItems)
          .values({
            id,
            kind: item.kind,
            name: item.name,
            nameKey: nameKey(item.name),
            family: familyOf(item.kind, item.name, item.file?.contentType ?? null),
            parentId: parent?.id ?? null,
            path,
            ownerId: placement.ownerId,
            fileId: item.file?.fileId ?? null,
            thumbnailFileId: item.file?.thumbnailFileId ?? null,
            thumbnailSize: item.file?.thumbnailSize ?? null,
            versionMadeAt: now,
            versionByAccountId: item.createdBy.accountId,
            versionByAppId: item.createdBy.appId,
            contentType: item.file?.contentType ?? null,
            size: item.file?.size ?? null,
            createdByAccountId: item.createdBy.accountId,
            createdByAppId: item.createdBy.appId,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        created.set(key, { id, path });
      }
      const root = nodes[0] && created.get(nodes[0].key);
      if (!root) throw new Error('An empty tree.');
      return root.id;
    });
  }

  return {
    /** Live or in the trash: the service decides what each action accepts. */
    find(ownerId: string, itemId: string): DriveItemRecord | undefined {
      return select(ownerId, eq(driveItems.id, itemId))[0];
    },

    /** The owner's live items at the top of their drive. */
    listTop(ownerId: string): DriveItemRecord[] {
      return select(ownerId, and(isNull(driveItems.parentId), live));
    },

    /** The live items of a folder. */
    listChildren(ownerId: string, folderId: string): DriveItemRecord[] {
      return select(ownerId, and(eq(driveItems.parentId, folderId), live));
    },

    /**
     * The entries of the owner's trash, the latest first: within `subtree` only, and moved
     * there by `trashedBy` only, when given.
     */
    listTrash(
      ownerId: string,
      { subtree, trashedBy }: { subtree?: string; trashedBy?: string } = {},
    ): DriveItemRecord[] {
      return select(
        ownerId,
        and(
          isNotNull(driveItems.trashedAt),
          within(subtree),
          trashedBy === undefined ? undefined : eq(driveItems.trashedByAccountId, trashedBy),
        ),
        [sql`${driveItems.trashedAt} desc`],
      );
    },

    /**
     * The owner's live items whose name holds `search` (those starting with it first), then the
     * files whose text holds its words. Names are matched as a plain substring (`instr`): `%`
     * and `_` typed by the account are not wildcards.
     */
    search(ownerId: string, search: string, limit: number, listing: Listing = {}) {
      const position = sql`instr(${driveItems.nameKey}, ${nameKey(search)})`;
      const reach = and(live, ofFamilies(listing.families), within(listing.subtree));
      const named = select(
        ownerId,
        and(sql`${position} > 0`, reach),
        [sql`case when ${position} = 1 then 0 else 1 end`, ...LISTING_ORDER],
        limit,
      );
      const match = matchOf(search);
      if (!match || named.length >= limit) return named;
      const inText = sql`${driveItems.id} in (select item_id from drive_item_search where drive_item_search match ${match})`;
      return [
        ...named,
        ...select(
          ownerId,
          and(inText, sql`${position} = 0`, reach),
          FILE_ORDERS.updated,
          limit - named.length,
        ),
      ];
    },

    /**
     * The live file waiting to be read longest ago changed last, its content not yet indexed;
     * `skipping` those given.
     */
    nextToIndex(skipping: ReadonlySet<string>) {
      const row = database
        .select()
        .from(driveItems)
        .where(
          and(
            eq(driveItems.kind, 'file'),
            live,
            or(isNull(driveItems.indexedFileId), ne(driveItems.indexedFileId, driveItems.fileId)),
            skipping.size > 0 ? notInArray(driveItems.id, [...skipping]) : undefined,
          ),
        )
        .orderBy(desc(driveItems.updatedAt))
        .limit(1)
        .get();
      return row?.fileId ? { ...toRecord(row), fileId: row.fileId } : undefined;
    },

    /** Keeps what was read of `fileId`; `false` when the item holds another content by now. */
    saveIndex(itemId: string, fileId: string, { text, ...facts }: IndexedFacts): boolean {
      return database.transaction((transaction) => {
        const current = transaction
          .select({ name: driveItems.name })
          .from(driveItems)
          .where(and(eq(driveItems.id, itemId), eq(driveItems.fileId, fileId)))
          .get();
        if (!current) return false;
        transaction
          .update(driveItems)
          .set({ ...facts, indexedFileId: fileId })
          .where(eq(driveItems.id, itemId))
          .run();
        transaction.run(forgetText([itemId]));
        if (text) {
          transaction.run(
            sql`insert into drive_item_search (item_id, name, text) values (${itemId}, ${current.name}, ${text})`,
          );
        }
        return true;
      });
    },

    /**
     * The owner's live files, whatever their folder. Latest first, a page never stops between
     * files changed at the same instant (the next one asks for strictly older ones): it then
     * holds a few more than `limit`.
     */
    listFiles(ownerId: string, { families, subtree, sort, before, limit }: FilesListing) {
      const where = and(eq(driveItems.kind, 'file'), live, ofFamilies(families), within(subtree));
      const older = before && lt(driveItems.updatedAt, before);
      const page = select(ownerId, and(where, older), FILE_ORDERS[sort], limit);
      const last = page.at(-1);
      if (sort !== 'updated' || page.length < limit || !last) return page;
      const tied = select(
        ownerId,
        and(where, eq(driveItems.updatedAt, last.updatedAt)),
        FILE_ORDERS[sort],
      );
      const listed = new Set(page.map(({ id }) => id));
      return [...page, ...tied.filter(({ id }) => !listed.has(id))];
    },

    /** The folders above the item, from its root down to its parent. */
    listAncestors(record: DriveItemRecord): DriveItemRecord[] {
      const ids = pathIds(record.path).slice(0, -1);
      if (ids.length === 0) return [];
      const byId = new Map(
        select(record.ownerId, inArray(driveItems.id, ids)).map((ancestor) => [
          ancestor.id,
          ancestor,
        ]),
      );
      return ids.flatMap((id) => byId.get(id) ?? []);
    },

    /** Whether an item is in the trash (by itself or with a folder above it). */
    isInTrash(itemId: string): boolean {
      const row = database
        .select({ inTrash: driveItems.inTrash })
        .from(driveItems)
        .where(eq(driveItems.id, itemId))
        .get();
      return row?.inTrash ?? false;
    },

    /** The names taken among the live items of a folder (or the top of a drive), as name keys. */
    takenNames(ownerId: string, parentId: string | null): Set<string> {
      const rows = database
        .select({ nameKey: driveItems.nameKey })
        .from(driveItems)
        .where(
          and(
            eq(driveItems.ownerId, ownerId),
            parentId ? eq(driveItems.parentId, parentId) : isNull(driveItems.parentId),
            live,
          ),
        )
        .all();
      return new Set(rows.map((row) => row.nameKey));
    },

    /** A live folder of that name in a folder (or the top of a drive), if there is one. */
    findFolderNamed(ownerId: string, parentId: string | null, name: string) {
      return select(
        ownerId,
        and(
          parentId ? eq(driveItems.parentId, parentId) : isNull(driveItems.parentId),
          eq(driveItems.nameKey, nameKey(name)),
          eq(driveItems.kind, 'folder'),
          live,
        ),
      )[0];
    },

    /**
     * The live items of the subtree under `record` (itself first), parents before children: what
     * a copy reproduces. What is in the trash below it is left out, with what it holds.
     */
    listLiveSubtree(record: DriveItemRecord): SubtreeNode[] {
      const rows = database
        .select()
        .from(driveItems)
        .where(and(inSubtree(record.path), live))
        .orderBy(sql`length(${driveItems.path})`, ...LISTING_ORDER)
        .all();
      return rows.map((row) => ({
        id: row.id,
        parentId: row.id === record.id ? null : row.parentId,
        kind: row.kind,
        name: row.name,
        file:
          row.fileId && row.contentType !== null && row.size !== null
            ? {
                fileId: row.fileId,
                thumbnailFileId: row.thumbnailFileId,
                thumbnailSize: row.thumbnailSize,
                contentType: row.contentType,
                size: row.size,
              }
            : null,
      }));
    },

    createTree,

    /** Runs `change` in one transaction: all of it, or nothing. */
    atomically<Result>(change: () => Result): Result {
      return database.transaction(change);
    },

    /** Whether anything lies in the folder, in the trash or not. */
    hasChildren(folderId: string): boolean {
      return (
        database
          .select({ id: driveItems.id })
          .from(driveItems)
          .where(eq(driveItems.parentId, folderId))
          .limit(1)
          .get() !== undefined
      );
    },

    /** Returns the id of the created item. */
    create(placement: DriveItemPlacement, newItem: NewDriveItem): string {
      return createTree(placement, [{ key: 'item', parentKey: null, item: newItem }]);
    },

    rename(itemId: string, name: string): void {
      database
        .update(driveItems)
        .set({ name, nameKey: nameKey(name), updatedAt: new Date() })
        .where(eq(driveItems.id, itemId))
        .run();
      const row = database.select().from(driveItems).where(eq(driveItems.id, itemId)).get();
      if (!row) return;
      database
        .update(driveItems)
        .set({ family: familyOf(row.kind, name, row.contentType) })
        .where(eq(driveItems.id, itemId))
        .run();
      database.run(sql`update drive_item_search set name = ${name} where item_id = ${itemId}`);
    },

    /**
     * A new content of a file (and its thumbnail, unless `undefined` keeps it). The content
     * before it is kept as an earlier version, the oldest beyond `DRIVE_KEPT_VERSIONS` going.
     * Returns the version now and the stored files no longer referred to, or `undefined` when
     * the file is gone.
     */
    replaceContent(
      itemId: string,
      content: NewContent,
    ): { version: number; unused: string[] } | undefined {
      return database.transaction((transaction) => {
        const current = transaction
          .select()
          .from(driveItems)
          .where(and(eq(driveItems.id, itemId), eq(driveItems.kind, 'file')))
          .get();
        if (!current?.fileId || current.contentType === null || current.size === null) {
          return undefined;
        }
        const now = new Date();
        const merges =
          content.mayMerge &&
          current.versionByAccountId === content.by.accountId &&
          current.versionByAppId === content.by.appId &&
          now.getTime() - current.versionMadeAt.getTime() < SAME_VERSION_MS;
        const version = merges ? current.version : current.version + 1;
        const replacesThumbnail = content.thumbnailFileId !== undefined;
        const unused = replacesThumbnail ? [current.thumbnailFileId] : [];
        if (merges) unused.push(current.fileId);
        else {
          transaction
            .insert(driveItemVersions)
            .values({
              itemId,
              version: current.version,
              fileId: current.fileId,
              contentType: current.contentType,
              size: current.size,
              createdByAccountId: current.versionByAccountId,
              createdByAppId: current.versionByAppId,
              createdAt: current.versionMadeAt,
              replacedAt: now,
            })
            .run();
          const dropped = transaction
            .delete(driveItemVersions)
            .where(
              and(
                eq(driveItemVersions.itemId, itemId),
                lt(driveItemVersions.version, version - DRIVE_KEPT_VERSIONS),
              ),
            )
            .returning({ fileId: driveItemVersions.fileId })
            .all();
          unused.push(...dropped.map(({ fileId }) => fileId));
        }
        transaction
          .update(driveItems)
          .set({
            fileId: content.fileId,
            size: content.size,
            width: null,
            height: null,
            durationMs: null,
            ...(replacesThumbnail
              ? {
                  thumbnailFileId: content.thumbnailFileId,
                  thumbnailSize: content.thumbnailSize ?? null,
                }
              : {}),
            ...(!merges && {
              version,
              versionMadeAt: now,
              versionByAccountId: content.by.accountId,
              versionByAppId: content.by.appId,
            }),
            contentChangedAt: now,
            updatedAt: now,
          })
          .where(eq(driveItems.id, itemId))
          .run();
        transaction.run(forgetText([itemId]));
        return { version, unused: unused.filter((id) => id !== null) };
      });
    },

    /**
     * Sets a file's thumbnail, as long as its content is still `fileId`: a picture of a version
     * replaced since is stale. Returns the thumbnail it replaces (`null`: none), or `undefined`
     * when it was not set.
     */
    replaceThumbnail(
      itemId: string,
      fileId: string,
      thumbnail: { id: string; size: number },
    ): { replaced: string | null } | undefined {
      return database.transaction((transaction) => {
        const current = transaction
          .select({ thumbnailFileId: driveItems.thumbnailFileId })
          .from(driveItems)
          .where(and(eq(driveItems.id, itemId), eq(driveItems.fileId, fileId)))
          .get();
        if (!current) return undefined;
        transaction
          .update(driveItems)
          .set({ thumbnailFileId: thumbnail.id, thumbnailSize: thumbnail.size })
          .where(eq(driveItems.id, itemId))
          .run();
        return { replaced: current.thumbnailFileId };
      });
    },

    /** Moves the item under `parent` (`null`: the top of its owner's drive), its subtree along. */
    move(record: DriveItemRecord, parent: { id: string; path: string } | null): void {
      const oldPath = record.path;
      const newPath = childPath(parent?.path ?? null, record.id);
      database.transaction((transaction) => {
        transaction
          .update(driveItems)
          .set({ parentId: parent?.id ?? null, updatedAt: new Date() })
          .where(eq(driveItems.id, record.id))
          .run();
        transaction
          .update(driveItems)
          .set({ path: sql`${newPath} || substr(${driveItems.path}, ${oldPath.length + 1})` })
          .where(inSubtree(oldPath))
          .run();
      });
    },

    /** What an account's files weigh, pictures and versions counted: live, and in the trash. */
    usage(ownerId: string): { bytes: number; trashBytes: number } {
      const sumBy = (table: 'items' | 'versions') =>
        database
          .select({
            inTrash: driveItems.inTrash,
            bytes:
              table === 'items'
                ? sql<number>`coalesce(sum(coalesce(${driveItems.size}, 0) + coalesce(${driveItems.thumbnailSize}, 0)), 0)`
                : sql<number>`coalesce(sum(${driveItemVersions.size}), 0)`,
          })
          .from(driveItems);
      const rows = [
        ...sumBy('items').where(eq(driveItems.ownerId, ownerId)).groupBy(driveItems.inTrash).all(),
        ...sumBy('versions')
          .innerJoin(driveItemVersions, eq(driveItemVersions.itemId, driveItems.id))
          .where(eq(driveItems.ownerId, ownerId))
          .groupBy(driveItems.inTrash)
          .all(),
      ];
      const total = (inTrash: boolean) =>
        rows.filter((row) => row.inTrash === inTrash).reduce((sum, row) => sum + row.bytes, 0);
      return { bytes: total(false), trashBytes: total(true) };
    },

    /** Every live item of an owner with its stored content, folders before what they hold. */
    listExport(ownerId: string) {
      return database
        .select()
        .from(driveItems)
        .where(and(eq(driveItems.ownerId, ownerId), live))
        .orderBy(sql`length(${driveItems.path})`, ...LISTING_ORDER)
        .all()
        .map(toRecord);
    },

    /** The entries of every trash whose time has passed. */
    expired(now: Date, limit: number): DriveItemRecord[] {
      return database
        .select()
        .from(driveItems)
        .where(and(isNotNull(driveItems.trashedAt), lte(driveItems.expiresAt, now)))
        .orderBy(asc(driveItems.expiresAt))
        .limit(limit)
        .all()
        .map(toRecord);
    },

    /** Every entry of an owner's trash now lasts `keptMs` from when it got there. */
    setTrashDuration(ownerId: string, keptMs: number): void {
      database.transaction((transaction) => {
        // The outer entries first: one trashed before its folder keeps its own date.
        const entries = transaction
          .select({ path: driveItems.path, trashedAt: driveItems.trashedAt })
          .from(driveItems)
          .where(and(eq(driveItems.ownerId, ownerId), isNotNull(driveItems.trashedAt)))
          .orderBy(sql`length(${driveItems.path})`)
          .all();
        for (const { path, trashedAt } of entries) {
          if (!trashedAt) continue;
          transaction
            .update(driveItems)
            .set({ expiresAt: new Date(trashedAt.getTime() + keptMs) })
            .where(inSubtree(path))
            .run();
        }
      });
    },

    /** How many entries of an owner's trash got there before `date`. */
    countTrashedBefore(ownerId: string, date: Date): number {
      return select(ownerId, and(isNotNull(driveItems.trashedAt), lt(driveItems.trashedAt, date)))
        .length;
    },

    /**
     * Puts the item in the trash, everything below it with it, for `keptMs`. Returns the items
     * below it that were live until then.
     */
    trash(record: DriveItemRecord, accountId: string, keptMs: number): PlacedItem[] {
      return database.transaction((transaction) => {
        const now = new Date();
        const below = transaction
          .select({ id: driveItems.id, parentId: driveItems.parentId })
          .from(driveItems)
          .where(and(inSubtree(record.path), live, ne(driveItems.id, record.id)))
          .all();
        transaction
          .update(driveItems)
          .set({ trashedAt: now, trashedByAccountId: accountId })
          .where(eq(driveItems.id, record.id))
          .run();
        // What was trashed before keeps its own date.
        transaction
          .update(driveItems)
          .set({ inTrash: true, expiresAt: new Date(now.getTime() + keptMs) })
          .where(and(inSubtree(record.path), live))
          .run();
        return below;
      });
    },

    /**
     * Takes the item out of the trash, with what it holds, except what was moved to the trash
     * by itself before: that stays there. Returns the items below it restored with it.
     */
    restore(record: DriveItemRecord): PlacedItem[] {
      return database.transaction((transaction) => {
        const trashedInside = transaction
          .select({ path: driveItems.path })
          .from(driveItems)
          .where(
            and(
              inSubtree(record.path),
              isNotNull(driveItems.trashedAt),
              ne(driveItems.id, record.id),
            ),
          )
          .all();
        const subtree = transaction
          .select({ id: driveItems.id, parentId: driveItems.parentId, path: driveItems.path })
          .from(driveItems)
          .where(inSubtree(record.path))
          .all();
        const restored = subtree.filter(
          ({ path }) => !trashedInside.some((trashed) => isWithin(path, trashed.path)),
        );
        transaction
          .update(driveItems)
          .set({ trashedAt: null, trashedByAccountId: null })
          .where(eq(driveItems.id, record.id))
          .run();
        for (const ids of chunks(restored.map(({ id }) => id))) {
          transaction
            .update(driveItems)
            .set({ inTrash: false, expiresAt: null })
            .where(inArray(driveItems.id, ids))
            .run();
        }
        return restored
          .filter(({ id }) => id !== record.id)
          .map(({ id, parentId }) => ({ id, parentId }));
      });
    },

    /** Deletes the item and everything below it. */
    deleteTree(record: DriveItemRecord): RemovedItems {
      return database.transaction((transaction) => {
        const rows = transaction
          .select(REMOVED_COLUMNS)
          .from(driveItems)
          .where(inSubtree(record.path))
          .all();
        const versions = removeVersions(transaction, rows);
        transaction.delete(driveItems).where(inSubtree(record.path)).run();
        transaction.run(forgetText(rows.map(({ id }) => id)));
        return removedOf(rows, versions);
      });
    },

    /** Deletes every item of an account's drive, whoever added them. */
    deleteOwnedBy(ownerId: string): RemovedItems {
      return database.transaction((transaction) => {
        const rows = transaction
          .select(REMOVED_COLUMNS)
          .from(driveItems)
          .where(eq(driveItems.ownerId, ownerId))
          .all();
        const versions = removeVersions(transaction, rows);
        transaction.delete(driveItems).where(eq(driveItems.ownerId, ownerId)).run();
        transaction.run(forgetText(rows.map(({ id }) => id)));
        return removedOf(rows, versions);
      });
    },
  };
}

export type DriveItemRepository = ReturnType<typeof createDriveItemRepository>;
