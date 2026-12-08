import type { CoreChangesClient, CoreStorageClient } from '@ismou-workspace/app-server';
import { CORE_API_PATHS, fillPath, isAcceptedImageType } from '@ismou-workspace/contracts';
import {
  DRIVE_ITEM_ACTIONS,
  DRIVE_ITEM_TYPE_ID,
  type DriveFileKind,
  driveItemKind,
} from '@ismou-workspace/drive-contracts';
import type { Logger } from '@ismou-workspace/server-kit';
import { normalizeImage } from '@ismou-workspace/server-kit/images';
import type { DriveItemRecord, DriveItemRepository } from './drive-item.repository';

/**
 * How long a preview may take: longer than the core gives the handling app (two minutes), so a
 * slow conversion (a large spreadsheet, a Document Server starting) is never thrown away here.
 */
const PREVIEW_TIMEOUT_MS = 130_000;

/**
 * Calls the core as the drive itself (`platform.core.asApp`): the core runs the `preview` action
 * at an app handling the file's kind and passes its answer on.
 */
export type PreviewRunner = (path: string, init: RequestInit) => Promise<Response>;

/** What a preview is made of: a file's version, at its owner. */
export type PreviewedFile = Pick<
  DriveItemRecord,
  'id' | 'ownerId' | 'kind' | 'name' | 'contentType' | 'fileId'
>;

export interface DrivePreviewServiceOptions {
  /** The drive's app id: the provider of its items. */
  appId: string;
  items: Pick<DriveItemRepository, 'replaceThumbnail'>;
  storage: Pick<CoreStorageClient, 'upload' | 'delete'>;
  /** Tells the pages showing the file that its picture changed (live updates). */
  changes: Pick<CoreChangesClient, 'entity'>;
  runPreview: PreviewRunner;
  logger: Logger;
}

/**
 * Thumbnails made by other apps: for a file of a kind they handle (a document, a spreadsheet...)
 * the drive asks the core to run `preview`, and keeps the picture answered as the file's
 * thumbnail. Pictures the drive reads itself never go there. A preview is a bonus: when no app
 * makes one, or it fails, the file keeps the thumbnail it had.
 */
export function createDrivePreviewService({
  appId,
  items,
  storage,
  changes,
  runPreview,
  logger,
}: DrivePreviewServiceOptions) {
  /** The kind an app previews the file as, or `undefined` when no app is asked. */
  function previewKind(file: PreviewedFile): DriveFileKind | undefined {
    if (!file.fileId || (file.contentType && isAcceptedImageType(file.contentType))) {
      return undefined;
    }
    return driveItemKind(file);
  }

  /** Stores the picture as the thumbnail of that version, unless a newer one replaced it. */
  async function keep(file: PreviewedFile & { fileId: string }, picture: Blob) {
    const stored = await storage.upload({ file: picture, visibility: 'private' });
    const set = items.replaceThumbnail(file.id, file.fileId, stored.id);
    if (set) {
      void changes.entity({
        type: DRIVE_ITEM_TYPE_ID,
        ownerId: file.ownerId,
        id: file.id,
        change: 'updated',
      });
    }
    const unused = set ? set.replaced : stored.id;
    if (unused) await storage.delete(unused).catch(() => undefined);
  }

  /** Makes the file's thumbnail through the core; never throws. */
  async function preview(file: PreviewedFile): Promise<void> {
    const kind = previewKind(file);
    const { fileId } = file;
    if (!kind || !fileId) return;
    const path = fillPath(CORE_API_PATHS.entityAction, {
      type: DRIVE_ITEM_TYPE_ID,
      providerId: appId,
      ownerId: file.ownerId,
      entityId: file.id,
      action: DRIVE_ITEM_ACTIONS.preview,
    });
    const context = { itemId: file.id, kind };
    try {
      const response = await runPreview(`${path}?${new URLSearchParams({ kind })}`, {
        signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS),
        method: 'POST',
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 404) logger.debug(context, 'No app previews this kind of file.');
        else logger.warn({ ...context, status: response.status }, 'The preview of a file failed.');
        return;
      }
      await keep({ ...file, fileId }, await normalizeImage(await response.blob()));
    } catch (error) {
      logger.warn({ ...context, err: error }, 'The preview of a file failed.');
    }
  }

  return {
    preview,

    /** Asks for the file's thumbnail in the background: the request it follows doesn't wait. */
    schedule(file: PreviewedFile): void {
      void preview(file);
    },
  };
}

export type DrivePreviewService = ReturnType<typeof createDrivePreviewService>;
