import { DRIVE_ITEM_OPERATIONS, type DriveVersionList } from '@ismou-workspace/drive-contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  ada,
  createDriveTest,
  type DriveTest,
  graceIn,
  operationPath,
  textFile,
} from './support/drive-test-app';

const versionsOf = async (test: DriveTest, id: string) =>
  (
    await test.json<DriveVersionList>(
      test.operation(ada, 'GET', id, DRIVE_ITEM_OPERATIONS.versions),
    )
  ).versions;

const textOf = async (test: DriveTest, id: string, version?: number) => {
  const path = operationPath(id, DRIVE_ITEM_OPERATIONS.content);
  const response = await test.call(ada, 'GET', version ? `${path}?version=${version}` : path);
  return response.status === 200 ? response.text() : response.status;
};

const restore = (test: DriveTest, id: string, version: number) =>
  test.operation(ada, 'POST', id, DRIVE_ITEM_OPERATIONS.restoreVersion, { version });

/** A save through another app than the drive: an editor. */
const saveAsEditor = async (test: DriveTest, id: string, content: string) => {
  const form = new FormData();
  form.set('file', textFile('a.txt', content), 'a.txt');
  const token = await test.core.providerToken({
    ownerId: ada.ownerId,
    appId: 'office',
    permission: 'drive.item:write',
  });
  const response = await test.app.request(operationPath(id, DRIVE_ITEM_OPERATIONS.replaceContent), {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  return test.json<{ version: number }>(response);
};

async function atClock(run: (hours: (hour: number) => void) => Promise<void>) {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    await run((hour) => vi.setSystemTime(new Date(Date.UTC(2026, 0, 1, 0, hour * 60))));
  } finally {
    vi.useRealTimers();
  }
}

describe('versions', () => {
  it('keeps the bytes before a replacement, and gives them back byte for byte', async () => {
    const test = createDriveTest();
    const file = await test.uploadFile(ada, textFile('a.txt', 'first'));

    const saved = await test.json(test.replaceContent(ada, file.id, textFile('a.txt', 'second')));

    expect(saved).toEqual({ version: 2 });
    expect((await versionsOf(test, file.id)).map(({ version, size }) => [version, size])).toEqual([
      [2, 6],
      [1, 5],
    ]);
    expect(await textOf(test, file.id, 1)).toBe('first');
    expect(await test.json(restore(test, file.id, 1))).toEqual({ version: 3 });
    expect(await textOf(test, file.id)).toBe('first');
    expect(await textOf(test, file.id, 2)).toBe('second');
    expect(await textOf(test, file.id, 9)).toBe(404);
    expect((await restore(test, file.id, 9)).status).toBe(404);
  });

  it('keeps one version an hour of an editor saving often', () =>
    atClock(async (hours) => {
      const test = createDriveTest();
      hours(0);
      const file = await test.uploadFile(ada, textFile('a.txt', 'v1'));
      hours(0.1);
      expect(await saveAsEditor(test, file.id, 'v2')).toEqual({ version: 2 });
      hours(0.5);
      expect(await saveAsEditor(test, file.id, 'v3')).toEqual({ version: 2 });
      expect(await textOf(test, file.id)).toBe('v3');
      expect(await textOf(test, file.id, 1)).toBe('v1');
      hours(1.2);
      expect(await saveAsEditor(test, file.id, 'v4')).toEqual({ version: 3 });
      expect(await textOf(test, file.id, 2)).toBe('v3');
      // The dropped save left nothing behind.
      expect(test.storage.files.size).toBe(3);
    }));

  it('keeps the last ten, and drops them all with the file', async () => {
    const test = createDriveTest();
    const file = await test.uploadFile(ada, textFile('a.txt', 'v1'));
    for (let version = 2; version <= 13; version++) {
      await test.replaceContent(ada, file.id, textFile('a.txt', `v${version}`));
    }

    expect((await versionsOf(test, file.id)).map(({ version }) => version)).toEqual([
      13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3,
    ]);
    expect(test.storage.files.size).toBe(11);
    await test.remove(ada, file.id);
    expect(test.storage.files.size).toBe(0);
  });

  it('copies the file as it is only', async () => {
    const test = createDriveTest();
    const file = await test.uploadFile(ada, textFile('a.txt', 'first'));
    await test.replaceContent(ada, file.id, textFile('a.txt', 'second'));

    const copy = await test.copyId(ada, file.id, null);

    expect(await versionsOf(test, copy)).toMatchObject([{ version: 1, size: 6 }]);
  });

  it('are read within a share, and a folder has none', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Shared');
    const file = await test.uploadFile(ada, textFile('a.txt'), folder.id);

    const response = await test.operation(
      graceIn(folder.id),
      'GET',
      file.id,
      DRIVE_ITEM_OPERATIONS.versions,
    );

    expect(response.status).toBe(200);
    expect(
      (await test.operation(ada, 'GET', folder.id, DRIVE_ITEM_OPERATIONS.versions)).status,
    ).toBe(409);
  });
});
