import type { CoreChangesClient, CoreStorageClient } from '@ismou-workspace/app-server';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import type { Logger } from '@ismou-workspace/server-kit';
import type { DriveItemRecord, DriveItemRepository } from '../drive-items/drive-item.repository';
import { documentText, textSourceOf } from './document-text';
import { isMedia, mediaFacts, NO_MEDIA_FACTS } from './media-facts';

export interface DriveIndexingOptions {
  items: Pick<DriveItemRepository, 'nextToIndex' | 'saveIndex'>;
  storage: Pick<CoreStorageClient, 'read'>;
  changes: Pick<CoreChangesClient, 'entity'>;
  logger: Logger;
}

/**
 * Reads the files nobody has read yet, one at a time and the latest first, for their sizes,
 * durations and words. A file that can't be read counts as read: it is tried again only when
 * its bytes change.
 */
export function createDriveIndexing({ items, storage, changes, logger }: DriveIndexingOptions) {
  let running: Promise<void> | undefined;
  let woken = false;

  const bytesOf = async (fileId: string) =>
    Buffer.from(await (await storage.read(fileId)).arrayBuffer());

  /** What the file says; nothing of one that isn't what its name and type say. */
  async function facts(file: DriveItemRecord & { fileId: string }, bytes: Buffer) {
    const contentType = file.contentType ?? '';
    const unreadable = (error: unknown) => {
      logger.debug({ err: error }, 'A file could not be read for search.');
      return undefined;
    };
    const [media, text] = await Promise.all([
      isMedia(contentType)
        ? mediaFacts(contentType, bytes, async () =>
            file.thumbnailFileId ? bytesOf(file.thumbnailFileId) : undefined,
          ).catch(unreadable)
        : undefined,
      documentText(file, bytes).catch(unreadable),
    ]);
    return { ...(media ?? NO_MEDIA_FACTS), text: text ?? '' };
  }

  async function index(file: DriveItemRecord & { fileId: string }) {
    const readable = isMedia(file.contentType) || textSourceOf(file) !== undefined;
    const found = readable
      ? await facts(file, await bytesOf(file.fileId))
      : { ...NO_MEDIA_FACTS, text: '' };
    const saved = items.saveIndex(file.id, file.fileId, found);
    if (saved && (found.width !== null || found.durationMs !== null)) {
      void changes.entity({
        type: DRIVE_ITEM_TYPE_ID,
        ownerId: file.ownerId,
        id: file.id,
        change: 'updated',
      });
    }
  }

  async function drain() {
    // Files the storage didn't give: left for the next waking, not to block the others.
    const unread = new Set<string>();
    do {
      woken = false;
      for (let file = items.nextToIndex(unread); file; file = items.nextToIndex(unread)) {
        try {
          await index(file);
        } catch (error) {
          unread.add(file.id);
          logger.warn({ err: error }, 'A file was not indexed.');
        }
      }
    } while (woken);
  }

  return {
    /** Something may be waiting to be read; returns at once. */
    wake(): void {
      woken = true;
      running ??= drain().finally(() => {
        running = undefined;
        if (woken) this.wake();
      });
    },

    /** Once everything waiting has been read (tests). */
    async idle(): Promise<void> {
      while (running) await running;
    },
  };
}

export type DriveIndexing = ReturnType<typeof createDriveIndexing>;
