import { describe, expect, it, vi } from 'vitest';
import {
  ADA,
  ada,
  createDriveTest,
  type DriveEntity,
  type DriveTest,
  pngFile,
  textFile,
} from './support/drive-test-app';

const folderOf = (id: string) => ({ type: 'drive.item', id });

/** An entity change, as the drive reports it to the core. */
const change = (
  id: string | null,
  kind: 'created' | 'updated' | 'deleted',
  ancestors: string[] = [],
) => ({
  kind: 'entity',
  type: 'drive.item',
  ownerId: ADA,
  id,
  change: kind,
  ancestors: ancestors.map(folderOf),
});

/** What the drive reported while `action` ran, beyond what it had reported before. */
async function reportedBy(test: DriveTest, action: () => Promise<unknown>) {
  const before = (await test.core.changes()).length;
  await action();
  return (await test.core.changes()).slice(before);
}

/** Ada's folders Top › Middle › Bottom, a file in Bottom, another in Middle. */
async function tree(test: DriveTest) {
  const top = await test.createFolder(ada, 'Top');
  const middle = await test.createFolder(ada, 'Middle', top.id);
  const bottom = await test.createFolder(ada, 'Bottom', middle.id);
  const deep = await test.uploadFile(ada, textFile('deep.txt'), bottom.id);
  const side = await test.uploadFile(ada, textFile('side.txt'), middle.id);
  return { top, middle, bottom, deep, side };
}

describe('live updates', () => {
  it('names the folders above an item, nearest first, from its path', async () => {
    const test = createDriveTest();
    const { top, middle, bottom, deep } = await tree(test);

    const reported = await reportedBy(test, () => test.rename(ada, deep.id, 'renamed.txt'));

    expect(reported).toEqual([change(deep.id, 'updated', [bottom.id, middle.id, top.id])]);
  });

  it('reports a thumbnail drawn after the upload, as the file changing', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    test.previews.answerWith(() => new Response(pngFile('preview.png')));

    const notes = await test.uploadFile(ada, textFile('notes.txt'), folder.id);

    await vi.waitFor(async () => {
      expect(await test.core.changes()).toContainEqual(change(notes.id, 'updated', [folder.id]));
    });
  });

  it('gives a new thumbnail a new version', async () => {
    const test = createDriveTest();
    const photo = await test.uploadFile(ada, pngFile('photo.png'));
    const folder = await test.createFolder(ada, 'Folder');

    await test.replaceContent(ada, photo.id, pngFile('photo.png'));
    const replaced = await test.json<DriveEntity>(test.read(ada, photo.id));

    expect(photo.data.thumbnailVersion).toEqual(expect.any(String));
    expect(replaced.data.thumbnailVersion).toEqual(expect.any(String));
    expect(replaced.data.thumbnailVersion).not.toBe(photo.data.thumbnailVersion);
    expect(folder.data).not.toHaveProperty('thumbnailVersion');
  });

  it('reports a copy as created where it lands', async () => {
    const test = createDriveTest();
    const { top, middle } = await tree(test);
    const target = await test.createFolder(ada, 'Target', top.id);

    let copyId = '';
    const reported = await reportedBy(test, async () => {
      copyId = await test.copyId(ada, middle.id, target.id);
    });

    expect(reported).toEqual(
      expect.arrayContaining([
        change(middle.id, 'updated', [top.id]),
        change(copyId, 'created', [target.id, top.id]),
      ]),
    );
    expect(reported).toHaveLength(2);
  });

  it('reports what a deleted folder held, each where it was', async () => {
    const test = createDriveTest();
    const { top, middle, bottom, deep, side } = await tree(test);

    const reported = await reportedBy(test, () => test.remove(ada, middle.id));

    // Gone: what lay above them can't be read anymore, but their own folder.
    expect(reported).toEqual(
      expect.arrayContaining([
        change(middle.id, 'deleted', [top.id]),
        change(bottom.id, 'deleted', [middle.id]),
        change(deep.id, 'deleted', [bottom.id]),
        change(side.id, 'deleted', [middle.id]),
      ]),
    );
    expect(reported).toHaveLength(4);
  });

  it('reports what a folder held when it goes to the trash and comes back', async () => {
    const test = createDriveTest();
    const { top, middle, bottom, deep, side } = await tree(test);
    await test.trash(ada, side.id);

    const trashed = await reportedBy(test, () => test.trash(ada, middle.id));
    const restored = await reportedBy(test, () => test.restore(ada, middle.id));

    // What was in the trash already stays there, and is left out.
    const below = [
      change(middle.id, 'updated', [top.id]),
      change(bottom.id, 'updated', [middle.id, top.id]),
      change(deep.id, 'updated', [bottom.id, middle.id, top.id]),
    ];
    expect(trashed).toEqual(expect.arrayContaining(below));
    expect(trashed).toHaveLength(3);
    expect(restored).toEqual(expect.arrayContaining(below));
    expect(restored).toHaveLength(3);
  });
});
