import { APP_PROTOCOL_PATHS, type AppManifest } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_OPERATIONS, DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  ADA,
  ada,
  createDriveTest,
  type DriveEntity,
  GRACE,
  grace,
  ITEMS_PATH,
  namesOf,
  operationPath,
  pngFile,
  textFile,
} from './support/drive-test-app';

describe('the drive as a provider', () => {
  it('provides drive.item with its own operations', async () => {
    const test = createDriveTest();

    const manifest = (await (
      await test.app.request(APP_PROTOCOL_PATHS.manifest)
    ).json()) as AppManifest;

    expect(manifest.types.map((type) => type.id)).toEqual([DRIVE_ITEM_TYPE_ID]);
    expect(manifest.provides[DRIVE_ITEM_TYPE_ID]?.operations).toEqual([
      'list',
      'read',
      'create',
      'update',
      'delete',
      ...Object.values(DRIVE_ITEM_OPERATIONS),
    ]);
  });

  it("answers for the token's owner only", async () => {
    const test = createDriveTest();
    const report = await test.uploadFile(ada, textFile('report.txt'));
    await test.createFolder(grace, 'Grace');

    expect(namesOf(await test.list(ada))).toEqual(['report.txt']);
    expect((await test.read(grace, report.id)).status).toBe(410);
    expect((await test.content(grace, report.id)).status).toBe(410);
    expect((await test.remove(grace, report.id)).status).toBe(410);
  });

  it('refuses a token without the permission an operation needs', async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Folder');

    const rename = await test.call(ada, 'PATCH', `${ITEMS_PATH}/${folder.id}`, {
      body: { name: 'Renamed' },
      permission: 'read',
    });
    const anonymous = await test.app.request(ITEMS_PATH);

    expect(rename.status).toBe(403);
    expect(anonymous.status).toBe(401);
  });

  it('lists the top of the drive, or the items of a folder, folders first', async () => {
    const test = createDriveTest();
    const projects = await test.createFolder(ada, 'Projects');
    await test.uploadFile(ada, textFile('notes.txt'));
    const plans = await test.createFolder(ada, 'Plans', projects.id);
    await test.uploadFile(ada, textFile('plan.txt'), plans.id);
    await test.uploadFile(ada, textFile('brief.txt'), projects.id);

    expect(namesOf(await test.list(ada))).toEqual(['Projects', 'notes.txt']);
    const children = await test.list(ada, { folder: projects.id });
    expect(namesOf(children)).toEqual(['Plans', 'brief.txt']);
    expect(children.map((child) => child.parentId)).toEqual([projects.id, projects.id]);
    // Another owner's folder lists nothing: a list goes to every share of the account.
    expect(await test.list(grace, { folder: projects.id })).toEqual([]);
  });

  it('records who created an item, and through which app', async () => {
    const test = createDriveTest();

    const folder = await test.createFolder(ada, 'Folder');

    expect(folder.data).toMatchObject({
      kind: 'folder',
      name: 'Folder',
      createdBy: { accountId: ADA, appId: 'drive' },
      trashedAt: null,
    });
  });

  it('tells which folders hold folders, the trash left out', async () => {
    const test = createDriveTest();
    const parent = await test.createFolder(ada, 'Parent');
    await test.createFolder(ada, 'Empty');
    const child = await test.createFolder(ada, 'Child', parent.id);
    const holdsFolders = async () =>
      Object.fromEntries(
        (await test.list(ada)).map((item) => [item.data.name, item.data.hasFolders]),
      );

    expect(await holdsFolders()).toEqual({ Empty: false, Parent: true });
    await test.trash(ada, child.id);
    expect(await holdsFolders()).toEqual({ Empty: false, Parent: false });
  });

  it('searches names in the whole drive, whatever the case and the accents', async () => {
    const test = createDriveTest();
    const school = await test.createFolder(ada, 'École');
    await test.uploadFile(ada, textFile('ecole-2026.pdf'), school.id);
    await test.createFolder(ada, 'Other');

    expect(namesOf(await test.list(ada, { search: 'ECOL' }))).toEqual(['École', 'ecole-2026.pdf']);
    expect(await test.list(grace, { search: 'ecol' })).toEqual([]);
  });

  it('lists the live files changed last, the latest first, folders left out', async () => {
    const test = createDriveTest();
    // Only the clock is faked: one change a minute.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      let minute = 0;
      const tick = () => vi.setSystemTime(new Date(Date.UTC(2026, 0, 1, 10, minute++)));
      tick();
      const folder = await test.createFolder(ada, 'Folder');
      tick();
      const old = await test.uploadFile(ada, textFile('old.txt'), folder.id);
      tick();
      await test.uploadFile(ada, textFile('new.txt'));
      tick();
      const trashed = await test.uploadFile(ada, textFile('trashed.txt'));
      tick();
      await test.trash(ada, trashed.id);
      tick();
      await test.rename(ada, old.id, 'renamed.txt');

      expect(namesOf(await test.list(ada, { recent: 'true' }))).toEqual(['renamed.txt', 'new.txt']);
      expect(await test.list(grace, { recent: 'true' })).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('files', () => {
  it('stores an upload privately, with a thumbnail of a picture', async () => {
    const test = createDriveTest();

    const photo = await test.uploadFile(ada, pngFile('photo.png'));
    const text = await test.uploadFile(ada, textFile('a.txt'));

    expect(photo.data).toMatchObject({
      kind: 'file',
      contentType: 'image/png',
      hasThumbnail: true,
    });
    expect(text.data).toMatchObject({ size: 5, hasThumbnail: false });
    expect([...test.storage.files.values()].map(({ stored }) => stored.visibility)).toEqual([
      'private',
      'private',
      'private',
    ]);
    expect(test.reports).toContainEqual(
      expect.objectContaining({ action: 'drive:file-uploaded', accountId: ADA }),
    );
  });

  it('answers the content, pictures and PDFs inline, anything else as an attachment', async () => {
    const test = createDriveTest();
    const photo = await test.uploadFile(ada, pngFile('photo.png'));
    const page = await test.uploadFile(
      ada,
      new File(['<b>hi</b>'], 'page.html', { type: 'text/html' }),
    );

    const picture = await test.content(ada, photo.id);
    const html = await test.content(ada, page.id);

    expect(picture.headers.get('content-type')).toBe('image/png');
    expect(picture.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(html.headers.get('content-type')).toBe('application/octet-stream');
    expect(html.headers.get('content-disposition')).toMatch(/^attachment; filename="page.html"/);
    expect(await html.text()).toBe('<b>hi</b>');
  });

  it('answers the thumbnail, and refuses another method', async () => {
    const test = createDriveTest();
    const photo = await test.uploadFile(ada, pngFile('photo.png'));
    const text = await test.uploadFile(ada, textFile('a.txt'));

    const thumbnail = await test.thumbnail(ada, photo.id);

    expect(thumbnail.status).toBe(200);
    expect(thumbnail.headers.get('content-type')).toBe('image/webp');
    expect((await test.thumbnail(ada, text.id)).status).toBe(404);
    const posted = await test.call(
      ada,
      'POST',
      operationPath(photo.id, DRIVE_ITEM_OPERATIONS.content),
      {
        permission: 'read',
      },
    );
    expect(posted.status).toBe(405);
  });

  it('names a file by its own name, numbered when taken', async () => {
    const test = createDriveTest();
    await test.uploadFile(ada, textFile('report.pdf'));

    const second = await test.uploadFile(ada, textFile('Report.pdf'));
    const fromFolder = await test.uploadFile(ada, textFile('Scans\\scan.pdf'));

    expect([second.data.name, fromFolder.data.name]).toEqual(['Report (2).pdf', 'scan.pdf']);
  });

  it('names a downloaded file by its exact name, even beyond ASCII', async () => {
    const test = createDriveTest();
    const report = await test.uploadFile(ada, textFile('Rapport "été".txt'));

    const disposition = (await test.content(ada, report.id)).headers.get('content-disposition');

    expect(disposition).toBe(
      `attachment; filename="Rapport __t__.txt"; filename*=UTF-8''${encodeURIComponent('Rapport "été".txt')}`,
    );
  });

  it('refuses the operations of another method, a malformed copy and a version not multipart', async () => {
    const test = createDriveTest();
    const file = await test.uploadFile(ada, textFile('a.txt'));
    const operation = (method: string, name: string, body?: unknown) =>
      test.call(ada, method, operationPath(file.id, name), { body, permission: 'write' });

    expect((await operation('GET', DRIVE_ITEM_OPERATIONS.trash)).status).toBe(405);
    expect((await operation('POST', DRIVE_ITEM_OPERATIONS.copy, { parentId: 12 })).status).toBe(
      400,
    );
    expect((await operation('PUT', DRIVE_ITEM_OPERATIONS.replaceContent, {})).status).toBe(415);
    expect(namesOf(await test.list(ada))).toEqual(['a.txt']);
  });

  it('refuses a multipart creation without a file', async () => {
    const test = createDriveTest();
    const form = new FormData();
    form.set('name', 'nothing');

    const response = await test.call(ada, 'POST', ITEMS_PATH, { body: form });

    expect(response.status).toBe(400);
  });
});

describe('folders and names', () => {
  it('keeps one name per folder, whatever the case and the accents', async () => {
    const test = createDriveTest();
    await test.createFolder(ada, 'École');
    const again = (name: string) => test.call(ada, 'POST', ITEMS_PATH, { body: { name } });

    expect((await again('ecole')).status).toBe(409);
    expect((await again('Écoles')).status).toBe(201);
    expect((await again('a/b')).status).toBe(400);
  });

  it('reuses the folder of that name when asked to, for merged uploads', async () => {
    const test = createDriveTest();
    const photos = await test.createFolder(ada, 'Photos');

    const reused = await test.json<DriveEntity>(
      test.call(ada, 'POST', ITEMS_PATH, { body: { name: 'photos', ifExists: 'reuse' } }),
      201,
    );

    expect(reused.id).toBe(photos.id);
  });

  it('renames, refusing a taken name but not a change of case', async () => {
    const test = createDriveTest();
    await test.uploadFile(ada, textFile('a.txt'));
    const other = await test.uploadFile(ada, textFile('b.txt'));

    expect((await test.rename(ada, other.id, 'A.TXT')).status).toBe(409);
    const renamed = await test.json<DriveEntity>(test.rename(ada, other.id, 'B.txt'));
    expect(renamed.data.name).toBe('B.txt');
  });

  it('moves an item with what it holds, into a folder of its owner or to the top', async () => {
    const test = createDriveTest();
    const archive = await test.createFolder(ada, 'Archive');
    const projects = await test.createFolder(ada, 'Projects');
    const plan = await test.uploadFile(ada, textFile('plan.txt'), projects.id);

    const moved = await test.json<DriveEntity>(test.move(ada, projects.id, archive.id));

    expect(moved.parentId).toBe(archive.id);
    expect(await test.ancestors(ada, plan.id)).toEqual(['Archive', 'Projects']);
    expect((await test.move(ada, projects.id, null)).status).toBe(200);
    expect(await test.ancestors(ada, plan.id)).toEqual(['Projects']);
  });

  it('never moves a folder inside itself, onto a taken name, or to another owner', async () => {
    const test = createDriveTest();
    const projects = await test.createFolder(ada, 'Projects');
    const inside = await test.createFolder(ada, 'Inside', projects.id);
    await test.uploadFile(ada, textFile('a.txt'), inside.id);
    const loose = await test.uploadFile(ada, textFile('a.txt'));
    const graceFolder = await test.createFolder(grace, 'Grace');

    expect((await test.move(ada, projects.id, inside.id)).status).toBe(409);
    expect((await test.move(ada, loose.id, inside.id)).status).toBe(409);
    expect((await test.move(ada, loose.id, graceFolder.id)).status).toBe(404);
  });
});

describe('ownership', () => {
  it('keeps the accounts apart even with the same names', async () => {
    const test = createDriveTest();
    await test.createFolder(ada, 'Same');

    const graceSame = await test.createFolder(grace, 'Same');

    expect(graceSame.data.createdBy.accountId).toBe(GRACE);
    expect(namesOf(await test.list(grace))).toEqual(['Same']);
  });
});
