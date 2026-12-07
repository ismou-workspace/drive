import { describe, expect, it } from 'vitest';
import {
  ADA,
  ada,
  createDriveTest,
  type DriveEntity,
  type DriveTest,
  GRACE,
  graceIn,
  ITEMS_PATH,
  namesOf,
  textFile,
} from './support/drive-test-app';

/** Ada's drive: Team › Plans › Deep › deep.txt, Team › brief.txt, and Private › secret.txt. */
async function adaDrive(test: DriveTest) {
  const team = await test.createFolder(ada, 'Team');
  const plans = await test.createFolder(ada, 'Plans', team.id);
  const deep = await test.createFolder(ada, 'Deep', plans.id);
  const deepFile = await test.uploadFile(ada, textFile('deep.txt'), deep.id);
  const brief = await test.uploadFile(ada, textFile('brief.txt'), team.id);
  const secretFolder = await test.createFolder(ada, 'Private');
  const secret = await test.uploadFile(ada, textFile('secret.txt'), secretFolder.id);
  return { team, plans, deep, deepFile, brief, secretFolder, secret };
}

describe('within a share', () => {
  it('lists the shared item itself at the top, then what lies in it', async () => {
    const test = createDriveTest();
    const { team, plans } = await adaDrive(test);
    const grace = graceIn(team.id);

    expect(namesOf(await test.list(grace))).toEqual(['Team']);
    expect(namesOf(await test.list(grace, { folder: team.id }))).toEqual(['Plans', 'brief.txt']);
    expect(namesOf(await test.list(grace, { folder: plans.id }))).toEqual(['Deep']);
  });

  it('reaches any depth below the shared folder, and nothing beside it', async () => {
    const test = createDriveTest();
    const { team, deepFile, secret, secretFolder } = await adaDrive(test);
    const grace = graceIn(team.id);

    expect((await test.read(grace, deepFile.id)).status).toBe(200);
    expect((await test.content(grace, deepFile.id)).status).toBe(200);
    expect((await test.read(grace, secret.id)).status).toBe(404);
    expect((await test.content(grace, secret.id)).status).toBe(404);
    expect(await test.list(grace, { folder: secretFolder.id })).toEqual([]);
    expect(namesOf(await test.list(grace, { search: 'txt' }))).toEqual(['brief.txt', 'deep.txt']);
    expect(namesOf(await test.list(grace, { recent: 'true' })).toSorted()).toEqual([
      'brief.txt',
      'deep.txt',
    ]);
  });

  it('shows where an item sits, from the shared folder down', async () => {
    const test = createDriveTest();
    const { team, plans, deepFile } = await adaDrive(test);

    expect(await test.ancestors(ada, deepFile.id)).toEqual(['Team', 'Plans', 'Deep']);
    expect(await test.ancestors(graceIn(plans.id), deepFile.id)).toEqual(['Plans', 'Deep']);
    expect(await test.ancestors(graceIn(team.id), team.id)).toEqual([]);
  });

  it("adds to the owner's drive, keeping who added", async () => {
    const test = createDriveTest();
    const { team, plans } = await adaDrive(test);
    const grace = graceIn(team.id);

    const uploaded = await test.uploadFile(grace, textFile('from-grace.txt'), plans.id);
    const folder = await test.createFolder(grace, 'Grace’s', plans.id);

    expect(uploaded.data.createdBy).toEqual({ accountId: GRACE, appId: 'drive' });
    expect(folder.data.createdBy.accountId).toBe(GRACE);
    // Ada's, in her drive.
    expect(namesOf(await test.list(ada, { folder: plans.id }))).toEqual([
      'Deep',
      'Grace’s',
      'from-grace.txt',
    ]);
    expect(test.reports).toContainEqual(
      expect.objectContaining({
        action: 'drive:file-uploaded',
        accountId: GRACE,
        details: expect.objectContaining({ ownerId: ADA }),
      }),
    );
  });

  it('never adds outside the share, nor at the top of the drive', async () => {
    const test = createDriveTest();
    const { team, secretFolder } = await adaDrive(test);
    const grace = graceIn(team.id);

    const outside = await test.upload(grace, textFile('x.txt'), secretFolder.id);
    const top = await test.call(grace, 'POST', ITEMS_PATH, { body: { name: 'Top' } });

    expect(outside.status).toBe(404);
    expect(top.status).toBe(404);
  });

  it('moves within the share only, never to the top', async () => {
    const test = createDriveTest();
    const { team, plans, brief, secretFolder } = await adaDrive(test);
    const grace = graceIn(team.id);

    const moved = await test.json<DriveEntity>(test.move(grace, brief.id, plans.id));

    expect(moved.parentId).toBe(plans.id);
    expect((await test.move(grace, brief.id, secretFolder.id)).status).toBe(404);
    expect((await test.move(grace, brief.id, null)).status).toBe(403);
    // The shared folder itself can't go anywhere inside the share: it is the share.
    expect((await test.move(grace, team.id, plans.id)).status).toBe(409);
  });

  it('copies within the share, the copy in the owner’s drive', async () => {
    const test = createDriveTest();
    const { team, plans, brief } = await adaDrive(test);
    const grace = graceIn(team.id);

    const copyId = await test.copyId(grace, brief.id, plans.id);

    expect((await test.read(ada, copyId)).status).toBe(200);
    expect((await test.copy(grace, brief.id, null)).status).toBe(403);
  });

  it('answers nothing for an item that is gone', async () => {
    const test = createDriveTest();
    const { team } = await adaDrive(test);
    await test.remove(ada, team.id);

    expect(await test.list(graceIn(team.id))).toEqual([]);
    expect((await test.read(graceIn(team.id), team.id)).status).toBe(410);
  });
});
