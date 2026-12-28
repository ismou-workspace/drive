import { CORE_API_PATHS, fillPath } from '@ismou-workspace/contracts';
import {
  DRIVE_FILE_PART,
  DRIVE_ITEM_ACTIONS,
  DRIVE_ITEM_OPERATIONS,
  DRIVE_ITEM_TYPE_ID,
} from '@ismou-workspace/drive-contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  ADA,
  ada,
  createDriveTest,
  type DriveEntity,
  graceIn,
  operationPath,
  pngFile,
  textFile,
} from './support/drive-test-app';

const previewPath = (item: DriveEntity, kind: string) =>
  `${fillPath(CORE_API_PATHS.entityAction, {
    type: DRIVE_ITEM_TYPE_ID,
    providerId: 'drive',
    ownerId: ADA,
    entityId: item.id,
    action: DRIVE_ITEM_ACTIONS.preview,
  })}?kind=${kind}`;

/** A picture an app answers as a preview. */
const picture = () => new Response(pngFile('preview.png'));

describe('a new version of a file', () => {
  it('replaces its bytes, keeping its type, and drops the old ones', async () => {
    const test = createDriveTest();
    const notes = await test.uploadFile(ada, textFile('notes.txt', 'hello'));
    const stored = test.storage.files.size;

    const response = await test.replaceContent(
      ada,
      notes.id,
      new File(['hello, world'], 'whatever.bin', { type: 'application/octet-stream' }),
    );

    expect(response.status).toBe(200);
    const after = await test.json<DriveEntity>(test.read(ada, notes.id));
    expect(after.data).toMatchObject({ name: 'notes.txt', contentType: 'text/plain', size: 12 });
    expect(Date.parse(after.updatedAt ?? '')).toBeGreaterThanOrEqual(
      Date.parse(notes.updatedAt ?? ''),
    );
    expect(await (await test.content(ada, notes.id)).text()).toBe('hello, world');
    // The bytes before it are kept as a version.
    expect(test.storage.files.size).toBe(stored + 1);
  });

  it('makes a new thumbnail of a picture the drive reads', async () => {
    const test = createDriveTest();
    const photo = await test.uploadFile(ada, pngFile('photo.png'));
    const [before] = [...test.storage.files.keys()].slice(-1);

    expect((await test.replaceContent(ada, photo.id, pngFile('other.png'))).status).toBe(200);

    const after = await test.json<DriveEntity>(test.read(ada, photo.id));
    expect(after.data.hasThumbnail).toBe(true);
    // The old picture goes; the old bytes stay as a version.
    expect(test.storage.files.has(before ?? '')).toBe(false);
    expect(test.storage.files.size).toBe(3);
  });

  it('is saved within a shared folder, by whoever may write there', async () => {
    const test = createDriveTest();
    const team = await test.createFolder(ada, 'Team');
    const brief = await test.uploadFile(ada, textFile('brief.txt'), team.id);
    const secret = await test.uploadFile(ada, textFile('secret.txt'));

    const saved = await test.replaceContent(graceIn(team.id), brief.id, textFile('x', 'edited'));
    const outside = await test.replaceContent(graceIn(team.id), secret.id, textFile('x'));

    expect(saved.status).toBe(200);
    expect(await (await test.content(ada, brief.id)).text()).toBe('edited');
    expect(outside.status).toBe(404);
  });

  it('is refused to a reader, for a folder and in the trash', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    const notes = await test.uploadFile(ada, textFile('notes.txt'));
    const old = await test.uploadFile(ada, textFile('old.txt'));
    await test.trash(ada, old.id);
    const form = new FormData();
    form.set(DRIVE_FILE_PART, textFile('notes.txt', 'edited'));

    const asReader = await test.call(
      ada,
      'PUT',
      operationPath(notes.id, DRIVE_ITEM_OPERATIONS.replaceContent),
      { body: form, permission: 'read' },
    );

    expect(asReader.status).toBe(403);
    expect((await test.replaceContent(ada, folder.id, textFile('x'))).status).toBe(409);
    expect((await test.replaceContent(ada, old.id, textFile('x'))).status).toBe(409);
    expect(await (await test.content(ada, notes.id)).text()).toBe('hello');
  });
});

describe('previews made by other apps', () => {
  it('asks the core for a picture of an uploaded file of a known kind, and keeps it', async () => {
    const test = createDriveTest();
    test.previews.answerWith(picture);

    const notes = await test.uploadFile(ada, textFile('notes.txt'));

    expect(test.previews.paths).toEqual([previewPath(notes, 'document')]);
    await vi.waitFor(async () => {
      const after = await test.json<DriveEntity>(test.read(ada, notes.id));
      expect(after.data.hasThumbnail).toBe(true);
    });
    const thumbnail = await test.thumbnail(ada, notes.id);
    expect(thumbnail.status).toBe(200);
    expect(thumbnail.headers.get('content-type')).toBe('image/webp');
  });

  it('asks again for a new version', async () => {
    const test = createDriveTest();
    const sheet = await test.uploadFile(ada, new File(['a,b'], 'sheet.csv', { type: 'text/csv' }));

    await test.replaceContent(ada, sheet.id, new File(['a,b,c'], 'sheet.csv'));

    expect(test.previews.paths).toEqual([
      previewPath(sheet, 'spreadsheet'),
      previewPath(sheet, 'spreadsheet'),
    ]);
  });

  it('never asks for pictures the drive reads, nor files of no known kind', async () => {
    const test = createDriveTest();

    await test.uploadFile(ada, pngFile('photo.png'));
    await test.uploadFile(ada, new File(['zip'], 'archive.zip', { type: 'application/zip' }));

    expect(test.previews.paths).toEqual([]);
  });

  it('keeps the file as it is when no app previews its kind', async () => {
    const test = createDriveTest();

    const notes = await test.uploadFile(ada, textFile('notes.txt'));

    expect(test.previews.paths).toHaveLength(1);
    const after = await test.json<DriveEntity>(test.read(ada, notes.id));
    expect(after.data.hasThumbnail).toBe(false);
    expect((await test.thumbnail(ada, notes.id)).status).toBe(404);
  });
});

describe('a part of a content', () => {
  const part = async (range: string) => {
    const test = createDriveTest();
    const file = await test.uploadFile(
      ada,
      new File(['0123456789'], 'clip.mp4', { type: 'video/mp4' }),
    );
    const token = await test.core.providerToken({
      ownerId: ADA,
      appId: 'drive',
      permission: 'drive.item:read',
    });
    return test.app.request(operationPath(file.id, DRIVE_ITEM_OPERATIONS.content), {
      headers: { authorization: `Bearer ${token}`, range },
    });
  };

  it('answers a middle slice, for a video to be sought', async () => {
    const response = await part('bytes=2-5');

    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(response.headers.get('content-length')).toBe('4');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(await response.text()).toBe('2345');
  });

  it('refuses a range past the end', async () => {
    expect((await part('bytes=20-')).status).toBe(416);
  });

  it('serves sounds inline, and pictures that run scripts as attachments', async () => {
    const test = createDriveTest();
    const sound = await test.uploadFile(ada, new File(['x'], 'a.mp3', { type: 'audio/mpeg' }));
    const svg = await test.uploadFile(
      ada,
      new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }),
    );

    expect((await test.content(ada, sound.id)).headers.get('content-disposition')).toMatch(
      /^inline;/,
    );
    expect((await test.content(ada, svg.id)).headers.get('content-disposition')).toMatch(
      /^attachment;/,
    );
  });
});
