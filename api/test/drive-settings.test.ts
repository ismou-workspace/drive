import { checkSettings } from '@ismou-workspace/app-server/testing';
import {
  APP_PROTOCOL_PATHS,
  fillPath,
  SETTINGS_PARAMS,
  SETTINGS_VOCABULARY,
  type SettingsPage,
} from '@ismou-workspace/contracts';
import { DRIVE_API_PATHS, DRIVE_TOPICS } from '@ismou-workspace/drive-contracts';
import { describe, expect, it, vi } from 'vitest';
import { createDriveSettings } from '../src/modules/preferences/drive.settings';
import { DEFAULT_DRIVE_PREFERENCES } from '../src/modules/preferences/drive-preference.repository';
import type { DrivePreferenceService } from '../src/modules/preferences/drive-preference.service';
import {
  ADA,
  ada,
  createDriveTest,
  type DriveTest,
  signIn,
  textFile,
} from './support/drive-test-app';

const path = (route: string, params: Record<string, string> = {}) =>
  `${fillPath(route, { scope: 'account', ...params })}?${SETTINGS_PARAMS.locale}=en&${SETTINGS_PARAMS.vocabulary}=${SETTINGS_VOCABULARY}`;

const settings = async (test: DriveTest, route: string, init: RequestInit = {}) =>
  test.app.request(route, {
    ...init,
    headers: {
      authorization: `Bearer ${await test.core.settingsToken({ accountId: ADA, scope: 'account' })}`,
      'content-type': 'application/json',
    },
  });

const change = (test: DriveTest, values: Record<string, unknown>) =>
  settings(test, path(APP_PROTOCOL_PATHS.settingsPage, { page: 'main' }), {
    method: 'PATCH',
    body: JSON.stringify({ values }),
  });

const preferences = async (test: DriveTest) => {
  const headers = { cookie: signIn(test) };
  return (await test.app.request(DRIVE_API_PATHS.preferences, { headers })).json();
};

describe('drive settings', () => {
  it('is a well-formed page, every piece answered', async () => {
    const service: DrivePreferenceService = {
      get: () => DEFAULT_DRIVE_PREFERENCES,
      set: () => {},
      olderThan: () => 0,
      setTrashDays: () => {},
      delete: () => {},
    };
    const [page] = await checkSettings(createDriveSettings({ preferences: service }), {
      accountId: ADA,
      locale: 'fr',
      of: undefined,
      vocabulary: SETTINGS_VOCABULARY,
    });

    expect((page as SettingsPage).title).toBe('Drive');
  });

  it('saves where new files go and what opens them, and tells the pages', async () => {
    const test = createDriveTest();
    expect((await change(test, { 'new-files': 'google' })).status).toBe(200);
    expect((await change(test, { 'open-documents': 'download' })).status).toBe(200);
    expect((await change(test, { 'open-pdfs': 'office' })).status).toBe(200);
    expect((await change(test, { 'open-spreadsheets': 'drive' })).status).toBe(200);

    expect(await preferences(test)).toEqual({
      newFilesIn: 'google',
      trashDays: 30,
      openWith: { documents: 'download', pdfs: { app: 'office' }, spreadsheets: 'viewer' },
    });
    await vi.waitFor(async () =>
      expect(await test.core.changes()).toContainEqual({
        kind: 'topic',
        accountId: ADA,
        topic: DRIVE_TOPICS.preferences,
      }),
    );
  });

  it('shortens the trash only once nothing in it would go at once', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const test = createDriveTest();
      const file = await test.uploadFile(ada, textFile('a.txt'));
      await test.trash(ada, file.id);
      vi.setSystemTime(new Date('2026-01-10T00:00:00Z'));

      expect((await change(test, { 'trash-days': '7' })).status).toBe(422);
      await test.remove(ada, file.id);
      const other = await test.uploadFile(ada, textFile('b.txt'));
      await test.trash(ada, other.id);
      expect((await change(test, { 'trash-days': '7' })).status).toBe(200);

      const [entry] = await test.list(ada, { trashed: 'true' });
      expect(entry?.data.deletesAt).toBe('2026-01-17T00:00:00.000Z');
    } finally {
      vi.useRealTimers();
    }
  });
});
