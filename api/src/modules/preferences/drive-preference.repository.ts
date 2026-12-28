import type { DrivePreferences } from '@ismou-workspace/drive-contracts';
import { eq } from 'drizzle-orm';
import type { DriveDatabase } from '../../database/drive-database';
import { drivePreferences } from './drive-preference.entity';

export const DEFAULT_DRIVE_PREFERENCES: DrivePreferences = {
  newFilesIn: 'drive',
  trashDays: 30,
  openWith: {},
};

export function createDrivePreferenceRepository(database: DriveDatabase) {
  function get(accountId: string): DrivePreferences {
    const row = database
      .select()
      .from(drivePreferences)
      .where(eq(drivePreferences.accountId, accountId))
      .get();
    if (!row) return DEFAULT_DRIVE_PREFERENCES;
    const { newFilesIn, trashDays, openWith } = row;
    return { newFilesIn, trashDays, openWith };
  }

  return {
    get,

    set(accountId: string, patch: Partial<DrivePreferences>): void {
      const values = { ...get(accountId), ...patch };
      database
        .insert(drivePreferences)
        .values({ accountId, ...values })
        .onConflictDoUpdate({ target: drivePreferences.accountId, set: values })
        .run();
    },

    delete(accountId: string): void {
      database.delete(drivePreferences).where(eq(drivePreferences.accountId, accountId)).run();
    },
  };
}

export type DrivePreferenceRepository = ReturnType<typeof createDrivePreferenceRepository>;
