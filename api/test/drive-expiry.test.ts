import { APP_PROTOCOL_PATHS } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_OPERATIONS } from '@ismou-workspace/drive-contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADA,
  ada,
  createDriveTest,
  type DriveTest,
  namesOf,
  textFile,
} from './support/drive-test-app';

const day = (number: number) => vi.setSystemTime(new Date(Date.UTC(2026, 0, 1 + number)));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  day(0);
});
afterEach(() => {
  vi.useRealTimers();
});

const trashNames = async (test: DriveTest) =>
  namesOf(await test.list(ada, { trashed: 'true' })).toSorted();

describe('the trash over time', () => {
  it('deletes an entry after thirty days, with what it holds, and tells the account', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    await test.uploadFile(ada, textFile('a.txt'), folder.id);
    const kept = await test.uploadFile(ada, textFile('kept.txt'));
    await test.trash(ada, folder.id);
    const [entry] = await test.list(ada, { trashed: 'true' });
    expect(entry?.data.deletesAt).toBe('2026-01-31T00:00:00.000Z');

    day(29);
    await test.expire();
    expect(await trashNames(test)).toEqual(['Folder']);
    day(30);
    await test.expire();

    expect(await trashNames(test)).toEqual([]);
    expect(test.storage.files.size).toBe(1);
    expect((await test.content(ada, kept.id)).status).toBe(200);
    expect(test.reports).toContainEqual(
      expect.objectContaining({
        action: 'drive:trash-expired',
        accountId: ADA,
        details: { count: 2 },
      }),
    );
  });

  it('keeps the date of what was trashed before its folder, and forgets it on restore', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    const early = await test.uploadFile(ada, textFile('early.txt'), folder.id);
    await test.trash(ada, early.id);
    day(10);
    await test.trash(ada, folder.id);

    day(30);
    await test.expire();
    expect(await trashNames(test)).toEqual(['Folder']);
    await test.restore(ada, folder.id);
    day(100);
    await test.expire();

    expect(namesOf(await test.list(ada))).toEqual(['Folder']);
  });

  it('drops the versions replaced over thirty days ago', async () => {
    const test = createDriveTest();
    const file = await test.uploadFile(ada, textFile('a.txt', 'first'));
    await test.replaceContent(ada, file.id, textFile('a.txt', 'second'));
    day(31);
    await test.expire();

    expect(test.storage.files.size).toBe(1);
    expect((await test.operation(ada, 'GET', file.id, DRIVE_ITEM_OPERATIONS.versions)).status).toBe(
      200,
    );
  });

  it('empties the whole trash for the core, saying what went', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');
    const inside = await test.uploadFile(ada, textFile('a.txt', 'abc'), folder.id);
    await test.uploadFile(ada, textFile('kept.txt'));
    await test.trash(ada, inside.id);
    await test.trash(ada, folder.id);
    const token = await test.core.accountDataToken({ accountId: ADA, kind: 'trash' });

    const response = await test.app.request(APP_PROTOCOL_PATHS.emptyTrash, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(await response.json()).toEqual({ items: 2, bytes: 3 });
    expect(await trashNames(test)).toEqual([]);
    expect(namesOf(await test.list(ada))).toEqual(['kept.txt']);
  });
});
