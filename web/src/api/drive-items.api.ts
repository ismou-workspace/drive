import {
  callEntityOperation,
  callEntityOperationJson,
  createEntity,
  deleteEntity,
  entityOperationUrl,
  entityTarget,
  listEntities,
  readEntity,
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
  DriveItemAncestorsSchema,
  DriveItemCopyResultSchema,
  DriveItemSchema,
  DriveReplaceResultSchema,
  DriveVersionListSchema,
  type FolderCreation,
} from '@ismou-workspace/drive-contracts';
import { fetchJson, readApiError, type UploadOptions, uploadForm } from '@ismou-workspace/web-kit';
import {
  type Destination,
  type DriveEntity,
  type FolderRef,
  folderTarget,
} from '../features/items/drive-entity';

/*
 * The drive's items, through the relay to the core, like any app's: the drive's own server is
 * only one of their providers.
 */

const DriveItemResultSchema = entityResultSchema(DriveItemSchema);

export function listItems(params: Record<string, string>, only?: string, signal?: AbortSignal) {
  return listEntities(
    DRIVE_ITEM_TYPE_ID,
    DriveItemSchema,
    only ? { params, filter: { only: [only] } } : { params },
    signal,
  );
}

/** What a folder holds. */
export async function listFolder(folder: FolderRef, signal?: AbortSignal) {
  const list = await listItems({ folder: folder.id }, folder.providerId, signal);
  return {
    ...list,
    entities: list.entities.filter((entity) => entity.ownerId === folder.ownerId),
  };
}

export async function readItem(ref: FolderRef, signal?: AbortSignal) {
  return readEntity(folderTarget(ref), DriveItemSchema, signal);
}

export function fetchAncestors(item: FolderRef, signal?: AbortSignal) {
  return fetchJson(
    entityOperationUrl(folderTarget(item), DRIVE_ITEM_OPERATIONS.ancestors),
    DriveItemAncestorsSchema,
    { signal },
  );
}

export async function createFolder(destination: Destination, creation: FolderCreation) {
  const { entity } = await createEntity(
    {
      type: DRIVE_ITEM_TYPE_ID,
      providerId: destination.providerId,
      parent: destination.folder ?? undefined,
      ...(destination.placeId && { placeId: destination.placeId }),
      body: creation,
    },
    DriveItemSchema,
  );
  return entity;
}

/** A file made at the destination at once; a name taken there gets a number. */
export async function createFile(destination: Destination, file: File) {
  const form = new FormData();
  form.set(DRIVE_FILE_PART, file, file.name);
  const { entity } = await createEntity(
    {
      type: DRIVE_ITEM_TYPE_ID,
      providerId: destination.providerId,
      parent: destination.folder ?? undefined,
      ...(destination.placeId && { placeId: destination.placeId }),
      body: form,
    },
    DriveItemSchema,
  );
  return entity;
}

function creationPath({ providerId, folder, placeId }: Destination): string {
  const path = relayed(
    fillPath(CORE_API_PATHS.providerEntities, { type: DRIVE_ITEM_TYPE_ID, providerId }),
  );
  const query = new URLSearchParams();
  if (folder) {
    query.set(ENTITY_PARAMS.parent, formatOwnedId(folder));
    if (folder.via) query.set(ENTITY_PARAMS.via, formatPointer(folder.via));
  } else if (placeId) query.set(ENTITY_PARAMS.place, placeId);
  return query.size === 0 ? path : `${path}?${query}`;
}

/** A file created at the destination, reporting how much of it went up. */
export async function uploadFile(file: File, destination: Destination, options?: UploadOptions) {
  const form = new FormData();
  // Named explicitly: for a file of a dropped folder, browsers send its path inside the folder.
  form.set(DRIVE_FILE_PART, file, file.name);
  const { entity } = await uploadForm(
    creationPath(destination),
    DriveItemResultSchema,
    form,
    options,
  );
  return entity;
}

export async function renameItem(item: DriveEntity, name: string) {
  const { entity } = await updateEntity(entityTarget(item), { body: { name } }, DriveItemSchema);
  return entity;
}

/** Into another folder of the item's owner, or to the top of the owner's drive (`null`). */
export async function moveItem(item: DriveEntity, folderId: string | null) {
  const { entity } = await updateEntity(
    entityTarget(item),
    folderId === null ? { body: { root: true } } : { parentId: folderId },
    DriveItemSchema,
  );
  return entity;
}

/** A copy in a folder of the same owner (or the top of the owner's drive), made by its provider. */
export function copyItem(item: DriveEntity, folderId: string | null) {
  return callEntityOperationJson(
    entityTarget(item),
    DRIVE_ITEM_OPERATIONS.copy,
    DriveItemCopyResultSchema,
    { body: { parentId: folderId } },
  );
}

export const trashItem = (item: DriveEntity) =>
  callEntityOperation(entityTarget(item), DRIVE_ITEM_OPERATIONS.trash);

export const restoreItem = (item: DriveEntity) =>
  callEntityOperation(entityTarget(item), DRIVE_ITEM_OPERATIONS.restore);

export const deleteItem = (item: DriveEntity) => deleteEntity(entityTarget(item));

export function fetchVersions(item: DriveEntity, signal?: AbortSignal) {
  return fetchJson(
    entityOperationUrl(entityTarget(item), DRIVE_ITEM_OPERATIONS.versions),
    DriveVersionListSchema,
    { signal },
  );
}

export function restoreVersion(item: DriveEntity, version: number) {
  return callEntityOperationJson(
    entityTarget(item),
    DRIVE_ITEM_OPERATIONS.restoreVersion,
    DriveReplaceResultSchema,
    { body: { version } },
  );
}

export async function replaceContent(item: DriveEntity, file: File) {
  const form = new FormData();
  form.set(DRIVE_FILE_PART, file, item.data.name);
  const response = await fetch(
    entityOperationUrl(entityTarget(item), DRIVE_ITEM_OPERATIONS.replaceContent),
    { method: 'PUT', body: form, credentials: 'same-origin' },
  );
  if (!response.ok) throw await readApiError(response);
  return DriveReplaceResultSchema.parse(await response.json());
}

const withParam = (url: string, name: string, value: string) =>
  `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams({ [name]: value })}`;

/** Where the browser shows the file (pictures, PDFs, sounds) or downloads it. */
export function contentUrl(item: DriveEntity, version?: number): string {
  const url = entityOperationUrl(entityTarget(item), DRIVE_ITEM_OPERATIONS.content);
  return version === undefined ? url : withParam(url, 'version', String(version));
}

/** Its version in the address: a new picture is a new address, never an older one cached. */
export function thumbnailUrl(item: DriveEntity): string {
  const url = entityOperationUrl(entityTarget(item), DRIVE_ITEM_OPERATIONS.thumbnail);
  const version = item.data.thumbnailVersion;
  return version ? withParam(url, 'v', version) : url;
}

export async function fetchContent(item: DriveEntity, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(contentUrl(item), { credentials: 'same-origin', ...init });
  if (!response.ok) throw await readApiError(response);
  return response;
}
