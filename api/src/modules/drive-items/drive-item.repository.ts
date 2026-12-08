import { randomUUID } from 'node:crypto';
import type { DriveItemKind } from '@ismou-workspace/drive-contracts';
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
  ne,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { DriveDatabase } from '../../database/drive-database';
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
  /** Folders: it holds a folder outside the trash. */
  hasFolders: boolean;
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

/** The removed items, and their core storage files, to delete once the rows are gone. */
export interface RemovedItems {
  count: number;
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
  contentType: string;
  size: number;
}

/** A file's new version on the core storage. */
export interface NewContent {
  fileId: string;
  size: number;
  /** A picture of the new version; `undefined` keeps the current one until another comes. */
  thumbnailFileId?: string | null;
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
const RECENT_ORDER = [desc(driveItems.updatedAt), desc(driveItems.createdAt)];

const inSubtree = (path: string): SQL | undefined => {
  const { from, to } = subtreeRange(path);
  return and(gte(driveItems.path, from), lt(driveItems.path, to));
};

const live = eq(driveItems.inTrash, false);

const toRecord = (row: DriveItemRow, hasFolders: boolean): DriveItemRecord => ({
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
  hasFolders,
  inTrash: row.inTrash,
  trashedAt: row.trashedAt,
  createdBy: { accountId: row.createdByAccountId, appId: row.createdByAppId },
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const removedOf = (
  rows: Pick<DriveItemRow, 'id' | 'parentId' | 'fileId' | 'thumbnailFileId'>[],
): RemovedItems => ({
  count: rows.length,
  items: rows.map(({ id, parentId }) => ({ id, parentId })),
  fileIds: rows.flatMap((row) => [row.fileId, row.thumbnailFileId]).filter((id) => id !== null),
});

/**
 * The items of each owner's drive, read and written by owner: whoever else reaches them goes
 * through a share the core keeps, which the service checks against the materialized paths.
 */
export function createDriveItemRepository(database: DriveDatabase) {
  /**
   * Whether the row holds a folder outside the trash (the sidebar's tree). Drizzle leaves the
   * columns of a select list unqualified: the outer row's id is named in full.
   */
  const hasFolders = sql<number>`exists (select 1 from ${driveItems} as subfolder where subfolder.parent_id = "drive_items"."id" and subfolder.kind = 'folder' and subfolder.in_trash = 0)`;
  const selection = { row: driveItems, hasFolders };

  /** The owner's items matching `where`, as records, in `order`. */
  function select(
    ownerId: string,
    where: SQL | undefined,
    order: SQL[] = LISTING_ORDER,
    limit?: number,
  ) {
    const query = database
      .select(selection)
      .from(driveItems)
      .where(and(eq(driveItems.ownerId, ownerId), where))
      .orderBy(...order);
    const rows = limit === undefined ? query.all() : query.limit(limit).all();
    return rows.map(({ row, hasFolders }) => toRecord(row, hasFolders === 1));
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
            parentId: parent?.id ?? null,
            path,
            ownerId: placement.ownerId,
            fileId: item.file?.fileId ?? null,
            thumbnailFileId: item.file?.thumbnailFileId ?? null,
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
          subtree === undefined ? undefined : inSubtree(subtree),
          trashedBy === undefined ? undefined : eq(driveItems.trashedByAccountId, trashedBy),
        ),
        [sql`${driveItems.trashedAt} desc`],
      );
    },

    /**
     * The owner's live items whose name holds `search` (within `subtree` when given), as a plain
     * substring (`instr`): `%` and `_` typed by the account are not wildcards.
     */
    search(ownerId: string, search: string, limit: number, subtree?: string): DriveItemRecord[] {
      return select(
        ownerId,
        and(
          sql`instr(${driveItems.nameKey}, ${nameKey(search)}) > 0`,
          live,
          subtree === undefined ? undefined : inSubtree(subtree),
        ),
        LISTING_ORDER,
        limit,
      );
    },

    /** The owner's live files changed last (within `subtree` when given), the latest first. */
    recent(ownerId: string, limit: number, subtree?: string): DriveItemRecord[] {
      return select(
        ownerId,
        and(
          eq(driveItems.kind, 'file'),
          live,
          subtree === undefined ? undefined : inSubtree(subtree),
        ),
        RECENT_ORDER,
        limit,
      );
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
                contentType: row.contentType,
                size: row.size,
              }
            : null,
      }));
    },

    createTree,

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
    },

    /**
     * A new version of a file: its content (and its thumbnail, unless `undefined` keeps it).
     * Returns the stored files it no longer refers to, or `undefined` when the file is gone.
     */
    replaceContent(itemId: string, content: NewContent): string[] | undefined {
      return database.transaction((transaction) => {
        const current = transaction
          .select({ fileId: driveItems.fileId, thumbnailFileId: driveItems.thumbnailFileId })
          .from(driveItems)
          .where(and(eq(driveItems.id, itemId), eq(driveItems.kind, 'file')))
          .get();
        if (!current) return undefined;
        const replacesThumbnail = content.thumbnailFileId !== undefined;
        transaction
          .update(driveItems)
          .set({
            fileId: content.fileId,
            size: content.size,
            ...(replacesThumbnail ? { thumbnailFileId: content.thumbnailFileId } : {}),
            updatedAt: new Date(),
          })
          .where(eq(driveItems.id, itemId))
          .run();
        return [current.fileId, replacesThumbnail ? current.thumbnailFileId : null].filter(
          (id) => id !== null,
        );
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
      thumbnailFileId: string,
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
          .set({ thumbnailFileId })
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

    /**
     * Puts the item in the trash, everything below it with it. Returns the items below it that
     * were live until then.
     */
    trash(record: DriveItemRecord, accountId: string): PlacedItem[] {
      return database.transaction((transaction) => {
        const below = transaction
          .select({ id: driveItems.id, parentId: driveItems.parentId })
          .from(driveItems)
          .where(and(inSubtree(record.path), live, ne(driveItems.id, record.id)))
          .all();
        transaction
          .update(driveItems)
          .set({ trashedAt: new Date(), trashedByAccountId: accountId })
          .where(eq(driveItems.id, record.id))
          .run();
        transaction.update(driveItems).set({ inTrash: true }).where(inSubtree(record.path)).run();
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
            .set({ inTrash: false })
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
          .select({
            id: driveItems.id,
            parentId: driveItems.parentId,
            fileId: driveItems.fileId,
            thumbnailFileId: driveItems.thumbnailFileId,
          })
          .from(driveItems)
          .where(inSubtree(record.path))
          .all();
        transaction.delete(driveItems).where(inSubtree(record.path)).run();
        return removedOf(rows);
      });
    },

    /** Deletes every item of an account's drive, whoever added them. */
    deleteOwnedBy(ownerId: string): RemovedItems {
      return database.transaction((transaction) => {
        const rows = transaction
          .select({
            id: driveItems.id,
            parentId: driveItems.parentId,
            fileId: driveItems.fileId,
            thumbnailFileId: driveItems.thumbnailFileId,
          })
          .from(driveItems)
          .where(eq(driveItems.ownerId, ownerId))
          .all();
        transaction.delete(driveItems).where(eq(driveItems.ownerId, ownerId)).run();
        return removedOf(rows);
      });
    },
  };
}

export type DriveItemRepository = ReturnType<typeof createDriveItemRepository>;
