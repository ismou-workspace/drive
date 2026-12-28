import type { EntityChangeInput } from '@ismou-workspace/app-server';
import { createSilentLogger } from '@ismou-workspace/server-kit';
import { describe, expect, it } from 'vitest';
import { createDriveItemRepository } from '../../../src/modules/drive-items/drive-item.repository';
import {
  createDrivePreviewService,
  type PreviewRunner,
} from '../../../src/modules/drive-items/drive-preview.service';
import { ADA, createPreviewStub, createStorageStub, pngFile } from '../../support/drive-test-app';
import { createDriveTestDatabase } from '../../support/drive-test-database';

/** A text file of Ada's, its content and thumbnail already stored. */
async function setUp(runPreview?: PreviewRunner) {
  const items = createDriveItemRepository(createDriveTestDatabase());
  const { storage, files } = createStorageStub();
  const previews = createPreviewStub();
  const changes: EntityChangeInput[] = [];
  const content = await storage.upload({ file: new Blob(['hello']), visibility: 'private' });
  const thumbnail = await storage.upload({ file: pngFile('old.png'), visibility: 'private' });
  const id = items.create(
    { ownerId: ADA, parent: null },
    {
      kind: 'file',
      name: 'notes.txt',
      createdBy: { accountId: ADA, appId: 'drive' },
      file: {
        fileId: content.id,
        thumbnailFileId: thumbnail.id,
        thumbnailSize: thumbnail.size,
        contentType: 'text/plain',
        size: 5,
      },
    },
  );
  const service = createDrivePreviewService({
    appId: 'drive',
    items,
    storage,
    changes: {
      entity: async (change) => {
        changes.push(change);
      },
    },
    runPreview: runPreview ?? previews.run,
    logger: createSilentLogger(),
  });
  const record = () => {
    const found = items.find(ADA, id);
    if (!found) throw new Error('The file is gone.');
    return found;
  };
  return { items, files, previews, changes, service, record, thumbnailId: thumbnail.id };
}

describe('the drive preview service', () => {
  it('keeps the picture answered as the thumbnail, dropping the old one, and says so', async () => {
    const { previews, changes, service, record, files, thumbnailId } = await setUp();
    previews.answerWith(() => new Response(pngFile('preview.png')));

    await service.preview(record());

    expect(changes).toEqual([
      { type: 'drive.item', ownerId: ADA, id: record().id, change: 'updated' },
    ]);
    expect(record().thumbnailFileId).not.toBe(thumbnailId);
    expect(files.has(thumbnailId)).toBe(false);
    expect(files.get(record().thumbnailFileId ?? '')?.stored.contentType).toBe('image/webp');
  });

  it('keeps the thumbnail it had when no app previews the kind', async () => {
    const { previews, changes, service, record, files, thumbnailId } = await setUp();

    await service.preview(record());

    expect(changes).toEqual([]);
    expect(previews.paths).toHaveLength(1);
    expect(record().thumbnailFileId).toBe(thumbnailId);
    expect(files.size).toBe(2);
  });

  it('keeps the thumbnail it had when the preview fails or isn’t a picture', async () => {
    const failing = await setUp(async () => {
      throw new Error('The core is unreachable.');
    });
    const garbled = await setUp(async () => new Response('not a picture'));

    await failing.service.preview(failing.record());
    await garbled.service.preview(garbled.record());

    expect(failing.record().thumbnailFileId).toBe(failing.thumbnailId);
    expect(garbled.record().thumbnailFileId).toBe(garbled.thumbnailId);
    expect(garbled.files.size).toBe(2);
  });

  it('drops a picture of a version replaced meanwhile', async () => {
    const { items, previews, changes, service, record, files, thumbnailId } = await setUp();
    const asked = record();
    previews.answerWith(() => {
      items.replaceContent(asked.id, {
        fileId: 'newer-version',
        size: 6,
        contentType: 'text/plain',
        by: { accountId: ADA, appId: 'drive' },
        mayMerge: false,
      });
      return new Response(pngFile('preview.png'));
    });

    await service.preview(asked);

    expect(changes).toEqual([]);
    expect(record().thumbnailFileId).toBe(thumbnailId);
    expect(files.size).toBe(2);
  });
});
