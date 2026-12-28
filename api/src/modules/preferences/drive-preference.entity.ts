import type { DrivePreferences } from '@ismou-workspace/drive-contracts';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** An account's Drive settings: without a row, the defaults. */
export const drivePreferences = sqliteTable('drive_preferences', {
  accountId: text().primaryKey(),
  /** A source key: `drive`, `google`, `dav:<place>`. */
  newFilesIn: text().notNull().default('drive'),
  trashDays: integer().$type<DrivePreferences['trashDays']>().notNull().default(30),
  openWith: text({ mode: 'json' }).$type<DrivePreferences['openWith']>().notNull().default({}),
});
