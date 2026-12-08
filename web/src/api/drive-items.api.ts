import {
  callEntityOperation,
  callEntityOperationJson,
  createEntity,
  deleteEntity,
  entityOperationUrl,
  entityTarget,
  listEntities,
  relayed,
  updateEntity,
} from '@ismou-workspace/app-react';
import {
  CORE_API_PATHS,
  ENTITY_PARAMS,
  entityResultSchema,
  fillPath,
  formatOwnedId,
  formatPointer,
} from '@ismou-workspace/contracts';
import {
  DRIVE_FILE_PART,
  DRIVE_ITEM_OPERATIONS,
  DRIVE_ITEM_TYPE_ID,
  DRIVE_LIST_PARAMS,
  DriveItemAncestorsSchema,
  DriveItemCopyResultSchema,
  DriveItemSchema,
  type FolderCreation,
} from '@ismou-workspace/drive-contracts';
import { fetchJson, readApiError, type UploadOptions, uploadForm } from '@ismou-workspace/web-kit';
import {
  type DriveDestination,
  type DriveEntity,
  type DriveFolderRef,
  folderTarget,
} from '../features/items/drive-entity';

/*
 * The drive's items, through the relay to the core, like any app's: the drive's own server is
 * only one of their providers.
 */

const DriveItemResultSchema = entityResultSchema(DriveItemSchema);

/** The items of a folder, at its provider and of its owner. */
export function listFolder(folder: DriveFolderRef, signal?: AbortSignal) {
  return listEntities(
    DRIVE_ITEM_TYPE_ID,
    DriveItemSchema,
    { filter: { only: [folder.providerId] }, params: { [DRIVE_LIST_PARAMS.folder]: folder.id } },
    signal,
  );
}

/** The folders above the item it reaches, from the topmost one down to its parent. */
export function fetchAncestors(item: DriveFolderRef, signal?: AbortSignal) {
  return fetchJson(
    entityOperationUrl(folderTarget(item), DRIVE_ITEM_OPERATIONS.ancestors),
    DriveItemAncestorsSchema,
    { signal },
  );
}

const parentOf = ({ folder }: DriveDestination) => folder ?? undefined;

export function createFolder(destination: DriveDestination, creation: FolderCreation) {
  return createEntity(
    {
      type: DRIVE_ITEM_TYPE_ID,
      providerId: destination.providerId,
      parent: parentOf(destination),
      body: creation,
    },
    DriveItemSchema,
  );
}

/**
 * A file created at the destination at once (a small one: a blank template); a name taken there
 * gets a number, the answer telling which.
 */
export function createFile(destination: DriveDestination, file: File) {
  const form = new FormData();
  form.set(DRIVE_FILE_PART, file, file.name);
  return createEntity(
    {
      type: DRIVE_ITEM_TYPE_ID,
      providerId: destination.providerId,
      parent: parentOf(destination),
      body: form,
    },
    DriveItemSchema,
  );
}

/** Where a creation at the destination is posted: in its folder, through its share. */
function creationPath({ providerId, folder }: DriveDestination): string {
  const path = relayed(
    fillPath(CORE_API_PATHS.providerEntities, { type: DRIVE_ITEM_TYPE_ID, providerId }),
  );
  if (!folder) return path;
  const query = new URLSearchParams({ [ENTITY_PARAMS.parent]: formatOwnedId(folder) });
  if (folder.via) query.set(ENTITY_PARAMS.via, formatPointer(folder.via));
  return `${path}?${query}`;
}

/** A file created at the destination, reporting how much of it went up. */
export function uploadFile(file: File, destination: DriveDestination, options?: UploadOptions) {
  const form = new FormData();
  // Named explicitly: for a file of a dropped folder, browsers send its path inside the folder.
  form.set(DRIVE_FILE_PART, file, file.name);
  return uploadForm(creationPath(destination), DriveItemResultSchema, form, options);
}

export function renameItem(item: DriveEntity, name: string) {
  return updateEntity(entityTarget(item), { body: { name } }, DriveItemSchema);
}

/** Into another folder of the item's owner, or to the top of the owner's drive (`null`). */
export function moveItem(item: DriveEntity, folderId: string | null) {
  return updateEntity(
    entityTarget(item),
    folderId === null ? { body: { root: true } } : { parentId: folderId },
    DriveItemSchema,
  );
}

/** A copy in a folder of the same owner (or the top of the owner's drive), made by its provider. */
export function copyItemInPlace(item: DriveEntity, folderId: string | null) {
  return callEntityOperationJson(
    entityTarget(item),
    DRIVE_ITEM_OPERATIONS.copy,
    DriveItemCopyResultSchema,
    { body: { parentId: folderId } },
  );
}

/** With everything below it: hidden everywhere until restored. */
export function trashItem(item: DriveEntity) {
  return callEntityOperation(entityTarget(item), DRIVE_ITEM_OPERATIONS.trash);
}

/** Back where it was. */
export function restoreItem(item: DriveEntity) {
  return callEntityOperation(entityTarget(item), DRIVE_ITEM_OPERATIONS.restore);
}

/** For good, with everything below it. */
export function deleteItem(item: DriveEntity) {
  return deleteEntity(entityTarget(item));
}

/** Where the browser shows the file (images and PDFs) or downloads it (anything else). */
export function contentUrl(item: DriveEntity): string {
  return entityOperationUrl(entityTarget(item), DRIVE_ITEM_OPERATIONS.content);
}

/** Its version in the address: a new picture is a new address, never an older one cached. */
export function thumbnailUrl(item: DriveEntity): string {
  const url = entityOperationUrl(entityTarget(item), DRIVE_ITEM_OPERATIONS.thumbnail);
  const version = item.data.thumbnailVersion;
  if (!version) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams({ v: version })}`;
}

/** The file's bytes, to make a copy of it elsewhere. */
export async function fetchContent(item: DriveEntity): Promise<Blob> {
  const response = await fetch(contentUrl(item), { credentials: 'same-origin' });
  if (!response.ok) throw await readApiError(response);
  return response.blob();
}
