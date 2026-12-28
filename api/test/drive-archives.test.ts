import type { EntityGrantTarget } from '@ismou-workspace/contracts';
import {
  type ArchiveEntries,
  type ArchiveTicket,
  DRIVE_API_PATHS,
} from '@ismou-workspace/drive-contracts';
import { describe, expect, it } from 'vitest';
import { eachZipEntry, openZip, readZipEntries } from '../src/modules/indexing/zip-reader';
import {
  ADA,
  createDriveTest,
  type DriveTest,
  GRACE,
  PUBLIC_URL,
  signIn,
} from './support/drive-test-app';
import { zipOf } from './support/drive-test-files';
import { type FakeItem, fakeCoreDrive } from './support/fake-core-drive';

const target = (id: string, providerId = 'drive'): EntityGrantTarget => ({
  type: 'drive.item',
  providerId,
  ownerId: ADA,
  id,
  via: null,
});

const request = (test: DriveTest, path: string, account: string, body?: unknown) =>
  test.app.request(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      cookie: signIn(test, account),
      origin: PUBLIC_URL,
      'content-type': 'application/json',
    },
    body: body === undefined ? null : JSON.stringify(body),
  });

const withCore = (items: FakeItem[]) => createDriveTest({ routes: fakeCoreDrive(items) });

const ask = (test: DriveTest, items: EntityGrantTarget[], account = ADA) =>
  request(test, DRIVE_API_PATHS.archives, account, { items });

const download = (test: DriveTest, id: string, account = ADA) =>
  request(test, DRIVE_API_PATHS.archive.replace(':id', id), account);

async function namesIn(response: Response) {
  const bytes = Buffer.from(await response.arrayBuffer());
  const names: string[] = [];
  await eachZipEntry(await openZip(bytes), (entry) => {
    names.push(entry.fileName);
  });
  return { bytes, names };
}

const TREE: FakeItem[] = [
  { id: 'f', name: 'Team' },
  { id: 'a', parent: 'f', name: 'a.txt', content: 'alpha' },
  { id: 'e', parent: 'f', name: 'Empty' },
  { id: 'g', parent: 'f', name: 'doc', content: 415 },
  { id: 'x', name: 'a.txt', content: 'other', providerId: 'google' },
  { id: 'y', name: 'a.txt', content: 'again' },
];

describe('an archive', () => {
  it('holds a folder with its paths, and names what had no file', async () => {
    const test = withCore(TREE);
    const ticket = await test.json<ArchiveTicket>(await ask(test, [target('f')]));
    expect(ticket).toMatchObject({ name: 'Team.zip', files: 2 });

    const response = await download(test, ticket.id);

    expect(response.headers.get('content-type')).toBe('application/zip');
    const { bytes, names } = await namesIn(response);
    expect(names).toEqual(['Team/a.txt', 'Team/Empty/', '_missing.txt']);
    const contents = await readZipEntries(bytes, (path) => path !== 'Team/Empty/', 1000);
    expect(contents.map(String)).toEqual(['alpha', 'Team/doc\n']);
  });

  it('takes several sources, numbering two same names', async () => {
    const test = withCore(TREE);
    const ticket = await test.json<ArchiveTicket>(
      await ask(test, [target('x', 'google'), target('y')]),
    );

    expect(ticket.name).toMatch(/^Drive-\d{4}-\d{2}-\d{2}\.zip$/);
    expect((await namesIn(await download(test, ticket.id))).names).toEqual(['a.txt', 'a (2).txt']);
  });

  it('is downloaded once, by the account that asked', async () => {
    const test = withCore(TREE);
    const { id } = await test.json<ArchiveTicket>(await ask(test, [target('f')]));

    expect((await download(test, id, GRACE)).status).toBe(404);
    expect((await download(test, id)).status).toBe(200);
    expect((await download(test, id)).status).toBe(404);
  });

  it('refuses more than it holds', async () => {
    const many = Array.from({ length: 1001 }, (_, index) => ({
      id: `n${index}`,
      parent: 'big',
      name: `n${index}`,
      content: '',
    }));
    const test = withCore([
      { id: 'big', name: 'Big' },
      ...many,
      { id: 'heavy', name: 'heavy', content: '', size: 3 * 1024 ** 3 },
    ]);

    expect((await ask(test, [target('big')])).status).toBe(413);
    expect((await ask(test, [target('heavy')])).status).toBe(413);
  });

  it('breaks the download when a file fails half-way', async () => {
    const test = withCore([{ id: 'b', name: 'b.bin', content: 'breaks' }]);
    const { id } = await test.json<ArchiveTicket>(await ask(test, [target('b')]));

    const response = await download(test, id);

    await expect(response.arrayBuffer()).rejects.toThrow();
  });
});

describe('what a .zip holds', () => {
  it('lists its files, and refuses what is none', async () => {
    const zip = await zipOf({ 'a/b.txt': 'hello', 'c.txt': 'x' });
    const test = withCore([
      { id: 'z', name: 'z.zip', content: new Uint8Array(zip) },
      { id: 'r', name: 'r.rar', content: 'x' },
      { id: 'bad', name: 'bad.zip', content: 'x' },
    ]);
    const entries = (id: string) => request(test, DRIVE_API_PATHS.archiveEntries, ADA, target(id));

    expect(await test.json<ArchiveEntries>(await entries('z'))).toEqual({
      entries: [
        { path: 'a/b.txt', size: 5 },
        { path: 'c.txt', size: 1 },
      ],
      total: 2,
    });
    expect((await entries('r')).status).toBe(415);
    expect((await entries('bad')).status).toBe(415);
  });
});
