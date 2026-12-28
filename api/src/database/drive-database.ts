import { type Database, openDatabase } from '@ismou-workspace/server-kit';
import type { DriveConfig } from '../drive.config';
import * as schema from './schema';

export type DriveDatabase = Database<typeof schema>;

/** Opens the drive database and applies pending migrations. */
export function openDriveDatabase(config: Pick<DriveConfig, 'databasePath' | 'migrationsFolder'>) {
  return openDatabase({
    path: config.databasePath,
    schema,
    migrationsFolder: config.migrationsFolder,
  });
}
