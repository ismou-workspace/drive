import {
  copyAcrossSources,
  type EntitySource,
  moveAcrossSources,
} from '@ismou-workspace/app-react';
import {
  copyItem,
  createFile,
  createFolder,
  fetchContent,
  listFolder,
  moveItem,
  restoreItem,
  trashItem,
} from '../../api/drive-items.api';
import { type Destination, type DriveEntity, isFolder, refOf } from '../items/drive-entity';
import { withFreeName } from './names';

type SourceDestination = Parameters<typeof moveAcrossSources>[0]['to'];

/** Same source and same owner: the provider moves and copies by itself. */
export const sameSpace = (item: DriveEntity, to: Destination, me: string) =>
  item.providerId === to.providerId && item.ownerId === (to.folder?.ownerId ?? me);

/** Where a thing is now, to take a move back. */
export const parentOf = (item: DriveEntity): string | null => item.parent?.id ?? null;

export const moveWithin = (item: DriveEntity, to: Destination) =>
  moveItem(item, to.folder?.id ?? null);

export const copyWithin = (item: DriveEntity, folderId: string | null) => copyItem(item, folderId);

function sourceDestination(to: Destination): SourceDestination {
  const { folder } = to;
  return {
    source: {
      providerId: to.providerId,
      ...(to.placeId && { placeId: to.placeId }),
      name: to.name,
    } as EntitySource,
    ...(folder && { parent: { ownerId: folder.ownerId, id: folder.id, via: folder.via } }),
  };
}

function destinationOf({ source, parent }: SourceDestination): Destination {
  return {
    providerId: source.providerId,
    ...(source.placeId && { placeId: source.placeId }),
    folder: parent ? { providerId: source.providerId, ...parent } : null,
    name: source.name,
  };
}

async function createAt(item: DriveEntity, to: SourceDestination): Promise<DriveEntity> {
  const destination = destinationOf(to);
  if (isFolder(item)) {
    return withFreeName(item.data.name, (name) => createFolder(destination, { name }));
  }
  const content = await (await fetchContent(item)).blob();
  const type = item.data.contentType ?? content.type;
  return createFile(destination, new File([content], item.data.name, { type }));
}

async function childrenOf(item: DriveEntity): Promise<DriveEntity[]> {
  return isFolder(item) ? (await listFolder(refOf(item))).entities : [];
}

export interface Copied {
  copied: number;
  total: number;
  /** The copies of the things asked, not of what they hold. */
  copies: DriveEntity[];
  /** What stopped it short. */
  error?: unknown;
}

/** Copies things to another source or owner, folders with what they hold. */
export async function copyAcross(items: readonly DriveEntity[], to: Destination): Promise<Copied> {
  const copies: DriveEntity[] = [];
  const asked = new Set<unknown>(items);
  const into = sourceDestination(to);
  const result = await copyAcrossSources({
    items: [...items],
    to: into,
    children: (item) => childrenOf(item as DriveEntity),
    create: async (item, at) => {
      const made = await createAt(item as DriveEntity, at);
      if (asked.has(item)) copies.push(made);
      return made;
    },
  });
  return {
    copied: result.copied,
    total: result.total,
    copies,
    ...(result.error !== undefined && { error: result.error }),
  };
}

export type Moved =
  | { status: 'moved'; undo: (() => Promise<void>) | null }
  /** The copy is short: nothing was deleted. */
  | { status: 'partial'; copied: number; total: number; copy: DriveEntity | null }
  | { status: 'failed' };

/** Copies to another source, reads the copy back, then puts the original in the trash. */
export async function moveAcross(item: DriveEntity, to: Destination): Promise<Moved> {
  let short: Copied | null = null;
  const result = await moveAcrossSources({
    entity: item,
    to: sourceDestination(to),
    create: async (original, at) => {
      const done = await copyAcross([original], destinationOf(at));
      const copy = done.copies[0];
      if (done.error !== undefined || !copy) {
        short = done;
        throw done.error ?? new Error('Nothing was copied.');
      }
      return copy;
    },
    matches: (copy, original) =>
      copy.data.kind === original.data.kind &&
      (original.data.size === null ||
        isFolder(original) ||
        !!original.data.contentType?.startsWith('application/vnd.google-apps') ||
        copy.data.size === original.data.size),
    remove: async (entity) => {
      await trashItem(entity);
      return () => restoreItem(entity);
    },
  });
  if (result.status === 'moved') return { status: 'moved', undo: result.undo };
  const partial = short as Copied | null;
  if (partial && partial.total > 0) {
    return {
      status: 'partial',
      copied: partial.copied,
      total: partial.total,
      copy: partial.copies[0] ?? null,
    };
  }
  return { status: 'failed' };
}
