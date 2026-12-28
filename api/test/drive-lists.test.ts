import { describe, expect, it, vi } from 'vitest';
import {
  ada,
  createDriveTest,
  type DriveTest,
  grace,
  graceIn,
  namesOf,
  pngFile,
  textFile,
} from './support/drive-test-app';

const typed = (name: string, type: string, content = 'x') => new File([content], name, { type });

/** One change a minute, only the clock faked. */
async function atMinutes(run: (tick: () => void) => Promise<void>) {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    let minute = 0;
    await run(() => vi.setSystemTime(new Date(Date.UTC(2026, 0, 1, 10, minute++))));
  } finally {
    vi.useRealTimers();
  }
}

const listStatus = async (test: DriveTest, query: string) =>
  (await test.call(ada, 'GET', `/api/platform/entities/drive.item?${query}`)).status;

describe('a list of files', () => {
  it('holds every live file, latest first, whatever its folder', () =>
    atMinutes(async (tick) => {
      const test = createDriveTest();
      tick();
      const folder = await test.createFolder(ada, 'Folder');
      tick();
      const old = await test.uploadFile(ada, textFile('old.txt'), folder.id);
      tick();
      await test.uploadFile(ada, textFile('new.txt'));
      tick();
      const trashed = await test.uploadFile(ada, textFile('trashed.txt'));
      await test.trash(ada, trashed.id);
      tick();
      await test.rename(ada, old.id, 'renamed.txt');

      expect(namesOf(await test.list(ada, { files: 'true' }))).toEqual(['renamed.txt', 'new.txt']);
      expect(await test.list(grace, { files: 'true' })).toEqual([]);
    }));

  it('pages by the instant of the last one, without a hole or a double', () =>
    atMinutes(async (tick) => {
      const test = createDriveTest();
      tick();
      const folder = await test.createFolder(ada, 'Folder');
      await test.uploadFile(ada, textFile('a.txt'), folder.id);
      await test.uploadFile(ada, textFile('b.txt'), folder.id);
      tick();
      // The files of a copy all land at one instant.
      await test.copyId(ada, folder.id, null);
      tick();
      await test.uploadFile(ada, textFile('c.txt'));

      const seen: string[] = [];
      let before: string | undefined;
      for (let pages = 0; pages < 5; pages++) {
        const page = await test.list(ada, {
          files: 'true',
          limit: 2,
          ...(before && { before }),
        });
        if (page.length === 0) break;
        seen.push(...page.map(({ id }) => id));
        before = page.at(-1)?.updatedAt ?? undefined;
      }

      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
    }));

  it('keeps the families asked, and sorts by name or size', async () => {
    const test = createDriveTest();
    await test.uploadFile(ada, pngFile('b.png'));
    await test.uploadFile(ada, textFile('a.txt', 'a long text'));
    await test.uploadFile(ada, typed('c.zip', 'application/zip', 'zz'));

    expect(namesOf(await test.list(ada, { files: 'true', sort: 'name' }))).toEqual([
      'a.txt',
      'b.png',
      'c.zip',
    ]);
    expect(
      namesOf(await test.list(ada, { files: 'true', families: 'archive,photo', sort: 'name' })),
    ).toEqual(['b.png', 'c.zip']);
    expect(namesOf(await test.list(ada, { files: 'true', sort: 'size', limit: 2 }))).toEqual([
      'b.png',
      'a.txt',
    ]);
    expect(await listStatus(test, 'files=true&families=music')).toBe(400);
    expect(await listStatus(test, 'files=true&limit=501')).toBe(400);
  });

  it('follows a rename that changes what a file is', async () => {
    const test = createDriveTest();
    const file = await test.uploadFile(ada, typed('a.bin', 'application/octet-stream'));
    await test.rename(ada, file.id, 'a.zip');

    expect(namesOf(await test.list(ada, { files: 'true', families: 'archive' }))).toEqual([
      'a.zip',
    ]);
  });

  it('stays within a shared folder', async () => {
    const test = createDriveTest();
    const shared = await test.createFolder(ada, 'Shared');
    await test.uploadFile(ada, textFile('in.txt'), shared.id);
    await test.uploadFile(ada, textFile('out.txt'));

    expect(namesOf(await test.list(graceIn(shared.id), { files: 'true' }))).toEqual(['in.txt']);
  });
});

describe('a search', () => {
  it('answers the names starting with the words before those holding them', async () => {
    const test = createDriveTest();
    await test.uploadFile(ada, textFile('annual report.txt'));
    await test.uploadFile(ada, textFile('report.txt'));
    await test.createFolder(ada, 'Old reports');
    await test.uploadFile(ada, pngFile('report.png'));

    expect(namesOf(await test.list(ada, { search: 'report' }))).toEqual([
      'report.png',
      'report.txt',
      'Old reports',
      'annual report.txt',
    ]);
    expect(namesOf(await test.list(ada, { search: 'report', families: 'photo' }))).toEqual([
      'report.png',
    ]);
    expect(await test.list(ada, { search: 'report', limit: 1 })).toHaveLength(1);
  });
});

describe('a folder', () => {
  it('tells its size, what lies in it and the files to show on it', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    const child = await test.createFolder(ada, 'Child', folder.id);
    await test.uploadFile(ada, textFile('deep.txt', 'deeper'), child.id);
    await test.uploadFile(ada, textFile('a.txt'), folder.id);
    await test.uploadFile(ada, textFile('b.txt'), folder.id);
    await test.uploadFile(ada, textFile('c.txt'), folder.id);
    const photo = await test.uploadFile(ada, pngFile('photo.png'), folder.id);
    const gone = await test.uploadFile(ada, textFile('gone.txt'), folder.id);
    await test.trash(ada, gone.id);

    const [listed] = await test.list(ada);

    expect(listed?.data).toMatchObject({
      size: 6 + 5 * 3 + (photo.data.size ?? 0),
      contents: { folders: 1, photos: 1, videos: 0, audio: 0, documents: 3, other: 0 },
      version: null,
    });
    expect(listed?.data.covers).toHaveLength(3);
    expect(listed?.data.covers[0]).toMatchObject({ name: 'photo.png', hasThumbnail: true });
  });

  it('counts, once in the trash, what went there with it', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    await test.uploadFile(ada, textFile('a.txt'), folder.id);
    await test.trash(ada, folder.id);

    const [entry] = await test.list(ada, { trashed: 'true' });

    expect(entry?.data).toMatchObject({ size: 5, inTrash: true, contents: { documents: 1 } });
  });

  it('is told among a thousand in one list', async () => {
    const test = createDriveTest();
    for (let index = 0; index < 1000; index++) await test.createFolder(ada, `Folder ${index}`);

    const listed = await test.list(ada);

    expect(listed).toHaveLength(1000);
    expect(listed[999]?.data).toMatchObject({ size: 0, covers: [] });
  }, 30_000);
});
