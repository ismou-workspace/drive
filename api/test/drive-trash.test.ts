import { describe, expect, it } from 'vitest';
import {
  ada,
  createDriveTest,
  type DriveEntity,
  graceIn,
  namesOf,
  pngFile,
  textFile,
} from './support/drive-test-app';

describe('trash', () => {
  it('hides an item with what it holds, until it is restored', async () => {
    const test = createDriveTest();
    const projects = await test.createFolder(ada, 'Projects');
    await test.uploadFile(ada, textFile('plan.txt'), projects.id);

    expect((await test.trash(ada, projects.id)).status).toBe(204);

    expect(await test.list(ada)).toEqual([]);
    expect(await test.list(ada, { folder: projects.id })).toEqual([]);
    expect(await test.list(ada, { search: 'plan' })).toEqual([]);
    const [entry] = await test.list(ada, { trashed: 'true' });
    expect(entry).toMatchObject({ id: projects.id, data: { trashedAt: expect.any(String) } });

    expect((await test.restore(ada, projects.id)).status).toBe(204);
    expect(namesOf(await test.list(ada))).toEqual(['Projects']);
    expect(namesOf(await test.list(ada, { folder: projects.id }))).toEqual(['plan.txt']);
  });

  it('changes nothing in the trash but restoring it, or deleting it', async () => {
    const test = createDriveTest();
    const file = await test.uploadFile(ada, textFile('a.txt'));
    await test.trash(ada, file.id);

    expect((await test.rename(ada, file.id, 'b.txt')).status).toBe(409);
    expect((await test.trash(ada, file.id)).status).toBe(409);
    expect((await test.copy(ada, file.id, null)).status).toBe(409);
    // Still there to look at.
    expect((await test.content(ada, file.id)).status).toBe(200);
  });

  it('restores an item only once its folder is out of the trash', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    const file = await test.uploadFile(ada, textFile('a.txt'), folder.id);
    await test.trash(ada, file.id);
    await test.trash(ada, folder.id);

    expect((await test.restore(ada, file.id)).status).toBe(409);
    await test.restore(ada, folder.id);
    // Trashed by itself before its folder: it stays in the trash.
    expect(await test.list(ada, { folder: folder.id })).toEqual([]);
    expect((await test.restore(ada, file.id)).status).toBe(204);
    expect(namesOf(await test.list(ada, { folder: folder.id }))).toEqual(['a.txt']);
  });

  it('numbers a restored item whose name was taken meanwhile', async () => {
    const test = createDriveTest();
    const first = await test.uploadFile(ada, textFile('a.txt'));
    await test.trash(ada, first.id);
    await test.uploadFile(ada, textFile('a.txt'));

    await test.restore(ada, first.id);

    expect(namesOf(await test.list(ada))).toEqual(['a (2).txt', 'a.txt']);
  });

  it('shows, through a share, what the acting account trashed there', async () => {
    const test = createDriveTest();
    const team = await test.createFolder(ada, 'Team');
    const byGrace = await test.uploadFile(ada, textFile('grace.txt'), team.id);
    const byAda = await test.uploadFile(ada, textFile('ada.txt'), team.id);
    const grace = graceIn(team.id);

    await test.trash(grace, byGrace.id);
    await test.trash(ada, byAda.id);

    expect(namesOf(await test.list(grace, { trashed: 'true' }))).toEqual(['grace.txt']);
    expect(namesOf(await test.list(ada, { trashed: 'true' })).sort()).toEqual([
      'ada.txt',
      'grace.txt',
    ]);
    expect((await test.restore(grace, byGrace.id)).status).toBe(204);
  });

  it('deletes for good, with what it holds and its stored files', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    const photo = await test.uploadFile(ada, pngFile('photo.png'), folder.id);
    await test.uploadFile(ada, textFile('kept.txt'));

    expect((await test.remove(ada, folder.id)).status).toBe(204);

    expect((await test.read(ada, photo.id)).status).toBe(410);
    expect(namesOf(await test.list(ada))).toEqual(['kept.txt']);
    // Only the kept file's content is left.
    expect(test.storage.files.size).toBe(1);
    expect(test.reports.at(-1)).toMatchObject({
      action: 'drive:item-deleted',
      details: { itemId: folder.id, count: 2 },
    });
  });
});

describe('copies', () => {
  it('copies a file with its own content and thumbnail, under a free name', async () => {
    const test = createDriveTest();
    const photo = await test.uploadFile(ada, pngFile('photo.png'));
    const filesBefore = test.storage.files.size;

    const copyId = await test.copyId(ada, photo.id, null);

    const copy = await test.json<DriveEntity>(test.read(ada, copyId));
    expect(copy.data).toMatchObject({
      name: 'photo (2).png',
      hasThumbnail: true,
      size: photo.data.size,
    });
    expect(test.storage.files.size).toBe(filesBefore + 2);
    // Deleting the original leaves the copy whole.
    await test.remove(ada, photo.id);
    expect((await test.content(ada, copyId)).status).toBe(200);
  });

  it('copies a folder with everything live below it, keeping their names', async () => {
    const test = createDriveTest();
    const projects = await test.createFolder(ada, 'Projects');
    const plans = await test.createFolder(ada, 'Plans', projects.id);
    await test.uploadFile(ada, textFile('plan.txt'), plans.id);
    const old = await test.uploadFile(ada, textFile('old.txt'), projects.id);
    await test.trash(ada, old.id);
    const archive = await test.createFolder(ada, 'Archive');

    const copyId = await test.copyId(ada, projects.id, archive.id);

    const [copiedPlans, ...others] = await test.list(ada, { folder: copyId });
    expect(others).toEqual([]);
    expect(copiedPlans).toMatchObject({ data: { name: 'Plans', kind: 'folder' } });
    expect(copiedPlans?.id).not.toBe(plans.id);
    expect(namesOf(await test.list(ada, { folder: copiedPlans?.id ?? '' }))).toEqual(['plan.txt']);
    expect(test.reports.at(-1)).toMatchObject({
      action: 'drive:item-copied',
      details: { itemId: projects.id, copyId, count: 3 },
    });
  });

  it('never copies a folder inside itself', async () => {
    const test = createDriveTest();
    const projects = await test.createFolder(ada, 'Projects');
    const inside = await test.createFolder(ada, 'Inside', projects.id);

    expect((await test.copy(ada, projects.id, inside.id)).status).toBe(409);
    expect((await test.copy(ada, projects.id, projects.id)).status).toBe(409);
  });

  it('leaves no stored file behind when a copy fails', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    await test.uploadFile(ada, textFile('a.txt'), folder.id);
    await test.uploadFile(ada, textFile('b.txt'), folder.id);
    // The second file's content is gone from the storage: its copy fails.
    for (const [id, { content }] of test.storage.files) {
      if (content instanceof File && content.name === 'b.txt') test.storage.files.delete(id);
    }
    const filesBefore = test.storage.files.size;

    const response = await test.copy(ada, folder.id, null);

    expect(response.status).toBe(502);
    expect(test.storage.files.size).toBe(filesBefore);
    expect(namesOf(await test.list(ada))).toEqual(['Folder']);
  });
});
