import type { ToolResult } from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ada,
  type Caller,
  createDriveTest,
  type DriveTest,
  graceIn,
  namesOf,
  textFile,
} from './support/drive-test-app';

/** Calls a tool that works. */
async function run(
  test: DriveTest,
  name: string,
  call: { entity?: string; parent?: string; input?: object },
  files?: File[],
  caller: Caller = ada,
) {
  return test.json<ToolResult>(test.tool(caller, name, call, files));
}

const undo = async (test: DriveTest, result: ToolResult) => {
  if (!result.undo) throw new Error('No undo.');
  const { tool, ...call } = result.undo;
  return run(test, tool, call);
};

/** The whole drive: what each folder holds, and the trash. */
async function state(test: DriveTest, folder?: string): Promise<unknown> {
  const listed = await test.list(ada, folder ? { folder } : {});
  return Promise.all(
    listed.map(async (item) =>
      item.data.kind === 'folder'
        ? { [item.data.name]: await state(test, item.id) }
        : item.data.name,
    ),
  );
}

async function drive() {
  const test = createDriveTest();
  const photos = await test.createFolder(ada, 'Photos');
  const a = await test.uploadFile(ada, textFile('a.txt'));
  const b = await test.uploadFile(ada, textFile('b.txt'), photos.id);
  return { test, photos, a, b, before: await state(test) };
}

describe('the tools of drive.item', () => {
  it('make a folder, and take it back', async () => {
    const { test, before } = await drive();

    const made = await run(test, 'create_folder', { input: { name: 'New' } });
    expect(made.entity?.data).toMatchObject({ name: 'New', kind: 'folder' });
    await undo(test, made);

    expect(await state(test)).toEqual(before);
  });

  it('gather files in a new folder, and put them back where they were', async () => {
    const { test, a, b, before } = await drive();

    const gathered = await run(test, 'gather', { input: { name: 'Both', items: [a.id, b.id] } });
    expect(await state(test)).toEqual([{ Both: ['a.txt', 'b.txt'] }, { Photos: [] }]);
    await undo(test, gathered);

    expect(await state(test)).toEqual(before);
  });

  it('change nothing when one move is refused', async () => {
    const { test, photos, a, before } = await drive();

    const refused = await test.tool(ada, 'gather', {
      input: { name: 'Both', items: [a.id, photos.id, 'no-such-item'] },
    });

    expect(refused.status).toBe(404);
    expect(await state(test)).toEqual(before);
  });

  it('move files into folders and back, keeping a folder that holds something', async () => {
    const { test, photos, a, b, before } = await drive();

    const placed = await run(test, 'place', {
      input: {
        placements: [
          { item: a.id, folder: photos.id },
          { item: b.id, folder: null },
        ],
        drop_folder: photos.id,
      },
    });
    expect(await state(test)).toEqual([{ Photos: ['a.txt'] }, 'b.txt']);
    await undo(test, placed);

    expect(await state(test)).toEqual(before);
  });

  it('rename and copy, and take both back', async () => {
    const { test, photos, a, before } = await drive();

    await undo(test, await run(test, 'rename', { entity: a.id, input: { name: 'z.txt' } }));
    const copied = await run(test, 'copy', { entity: photos.id, input: { folder: null } });
    expect(copied.entity?.data).toMatchObject({ name: 'Photos (2)' });
    await undo(test, copied);

    expect(await state(test)).toEqual(before);
  });

  it('save files, one taken back, several not', async () => {
    const { test, photos } = await drive();

    const one = await run(test, 'upload', { parent: photos.id }, [textFile('c.txt')]);
    const two = await run(test, 'upload', { parent: photos.id }, [
      textFile('d.txt'),
      textFile('e.txt'),
    ]);

    expect(one.undo).toMatchObject({ tool: 'trash' });
    expect(two.undo).toBeUndefined();
    expect(namesOf(await test.list(ada, { folder: photos.id }))).toEqual([
      'b.txt',
      'c.txt',
      'd.txt',
      'e.txt',
    ]);
  });

  it('trash, restore and delete for good, from the trash only', async () => {
    const { test, a, before } = await drive();

    expect((await test.tool(ada, 'delete', { entity: a.id })).status).toBe(409);
    const trashed = await run(test, 'trash', { entity: a.id });
    const restored = await undo(test, trashed);
    expect(await state(test)).toEqual(before);
    await undo(test, restored);
    await run(test, 'delete', { entity: a.id });

    expect(await test.list(ada, { trashed: 'true' })).toEqual([]);
  });

  it('stay within a shared folder', async () => {
    const { test, photos, a, b, before } = await drive();
    const grace = graceIn(photos.id);

    expect((await test.tool(grace, 'rename', { entity: a.id, input: { name: 'x' } })).status).toBe(
      404,
    );
    expect((await test.tool(grace, 'create_folder', { input: { name: 'x' } })).status).toBe(404);
    const outside = await test.tool(grace, 'place', {
      input: { placements: [{ item: b.id, folder: null }] },
    });
    // A tool without a target of its own never runs through a share.
    expect(outside.status).toBe(404);
    expect(await state(test)).toEqual(before);
    await run(test, 'create_folder', { parent: photos.id, input: { name: 'In' } }, [], grace);
  });
});
