import type { EntityTarget } from '@ismou-workspace/app-react';
import { type Entity, type EntityPointer, fillPath } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_TYPE_ID, type DriveItem } from '@ismou-workspace/drive-contracts';
import { DRIVE_WEB_PARAMS, DRIVE_WEB_PATHS } from '../../app.paths';

/** A file or a folder, as the core answers it: the envelope around the item's data. */
export type DriveEntity = Entity<DriveItem>;

/** An item as a place: what opening it or adding to it needs. */
export interface FolderRef {
  providerId: string;
  ownerId: string;
  id: string;
  /** The shared item it is reached through; `null` for the owner. */
  via: EntityPointer | null;
}

/** Where new items go: a folder, or the top of the account's own drive at a source. */
export interface Destination {
  providerId: string;
  /** A source with several places (a bridge's). */
  placeId?: string;
  /** `null`: the top. */
  folder: FolderRef | null;
  /** For display: the folder's name, or "My Drive". */
  name: string;
}

export const refOf = (item: DriveEntity): FolderRef => ({
  providerId: item.providerId,
  ownerId: item.ownerId,
  id: item.id,
  via: item.access.via,
});

export const folderTarget = (ref: FolderRef): EntityTarget => ({
  type: DRIVE_ITEM_TYPE_ID,
  ...ref,
});

export const viaPointer = (id: string | null | undefined): EntityPointer | null =>
  id ? { type: DRIVE_ITEM_TYPE_ID, id } : null;

export const isFolder = (item: DriveEntity) => item.data.kind === 'folder';

export function folderPath(ref: FolderRef): string {
  const path = fillPath(DRIVE_WEB_PATHS.folder, {
    providerId: ref.providerId,
    ownerId: ref.ownerId,
    folderId: ref.id,
  });
  if (!ref.via) return path;
  return `${path}?${new URLSearchParams({ [DRIVE_WEB_PARAMS.via]: ref.via.id })}`;
}

/** What `entityKey` holds. */
export function parseKey(key: string): Omit<FolderRef, 'via'> | null {
  try {
    const parts: unknown = JSON.parse(key);
    if (!Array.isArray(parts) || parts.length !== 3) return null;
    const [providerId, ownerId, id] = parts.map(String);
    return providerId && ownerId && id ? { providerId, ownerId, id } : null;
  } catch {
    return null;
  }
}

/** Whether the account reaches it through a share of exactly this item. */
export const isShareRoot = (item: DriveEntity) => item.access.via?.id === item.id;
