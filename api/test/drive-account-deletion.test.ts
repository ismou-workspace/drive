import {
  APP_PROTOCOL_PATHS,
  SECURITY_EVENT_CONTENT_TYPE,
  SECURITY_EVENTS,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ADA,
  ada,
  createDriveTest,
  grace,
  graceIn,
  namesOf,
  textFile,
} from './support/drive-test-app';

describe('account deletion', () => {
  it("drops the deleted account's drive with its stored files, whoever added to it", async () => {
    const test = createDriveTest();
    const folder = await test.createFolder(ada, 'Shared');
    // Added by Grace, but in Ada's drive: it goes with Ada's drive.
    await test.uploadFile(graceIn(folder.id), textFile('from-grace.txt'), folder.id);
    await test.uploadFile(grace, textFile('grace.txt'));

    const notice = async () =>
      test.app.request(APP_PROTOCOL_PATHS.events, {
        method: 'POST',
        headers: { 'content-type': SECURITY_EVENT_CONTENT_TYPE },
        body: await test.core.securityEvent(SECURITY_EVENTS.accountDeleted, ADA),
      });

    expect((await notice()).status).toBe(202);
    expect((await notice()).status).toBe(202);

    expect(await test.list(ada)).toEqual([]);
    expect(await test.list(graceIn(folder.id))).toEqual([]);
    expect(namesOf(await test.list(grace))).toEqual(['grace.txt']);
    expect(test.storage.files.size).toBe(1);
  });

  it('only listens to the core', async () => {
    const test = createDriveTest();
    await test.createFolder(ada, 'Kept');

    const response = await test.app.request(APP_PROTOCOL_PATHS.events, {
      method: 'POST',
      headers: { 'content-type': SECURITY_EVENT_CONTENT_TYPE },
      body: await test.core.forgedSecurityEvent(SECURITY_EVENTS.accountDeleted, ADA),
    });

    expect(response.status).toBe(401);
    expect(await test.list(ada)).toHaveLength(1);
  });
});
