import { APP_PROTOCOL_PATHS } from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ADA,
  ada,
  createDriveTest,
  type DriveTest,
  grace,
  textFile,
} from './support/drive-test-app';

const ask = async (test: DriveTest, route: string, kind: 'usage' | 'export') =>
  test.app.request(route, {
    headers: {
      authorization: `Bearer ${await test.core.accountDataToken({ accountId: ADA, kind })}`,
    },
  });

/** The files of a pax tar, by path. */
function filesOf(tar: Buffer): Record<string, string> {
  const files: Record<string, string> = {};
  let longPath: string | undefined;
  for (let at = 0; at + 512 <= tar.length; ) {
    const header = tar.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const text = (from: number, length: number) =>
      header
        .subarray(from, from + length)
        .toString()
        .replace(/\0.*$/s, '');
    const size = Number.parseInt(text(124, 12), 8);
    const content = tar.subarray(at + 512, at + 512 + size).toString();
    if (text(156, 1) === 'x') longPath = /\d+ path=(.*)\n/.exec(content)?.[1];
    else {
      files[longPath ?? text(0, 100)] = content;
      longPath = undefined;
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

describe('the data of an account', () => {
  it('is weighed, live and trashed apart, versions counted', async () => {
    const test = createDriveTest();
    const kept = await test.uploadFile(ada, textFile('a.txt', 'abcd'));
    await test.replaceContent(ada, kept.id, textFile('a.txt', 'ab'));
    const gone = await test.uploadFile(ada, textFile('b.txt', 'abcdefg'));
    await test.trash(ada, gone.id);
    await test.uploadFile(grace, textFile('other.txt', 'xxxxxxxxxxxx'));

    const usage = await ask(test, APP_PROTOCOL_PATHS.usage, 'usage');

    expect(await usage.json()).toEqual({ bytes: 6, trashBytes: 7 });
  });

  it('is exported as its tree, names a file system takes', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Trip: 2026');
    await test.uploadFile(ada, textFile('a?.txt', 'one'), folder.id);
    await test.uploadFile(ada, textFile('a_.txt', 'two'), folder.id);
    const gone = await test.uploadFile(ada, textFile('gone.txt'));
    await test.trash(ada, gone.id);

    const response = await ask(test, APP_PROTOCOL_PATHS.export, 'export');

    expect(filesOf(Buffer.from(await response.arrayBuffer()))).toEqual({
      'Trip_ 2026/a_.txt': 'one',
      'Trip_ 2026/a_ (2).txt': 'two',
    });
  });
});
