import { resolve } from 'node:path';
import { IN_MEMORY_DATABASE } from '@ismou-workspace/server-kit';
import { openDriveDatabase } from '../../src/database/drive-database';

/** In-memory database migrated with the app's real `drizzle/` folder. */
export function createDriveTestDatabase() {
  return openDriveDatabase({
    databasePath: IN_MEMORY_DATABASE,
    migrationsFolder: resolve(import.meta.dirname, '../../drizzle'),
  }).database;
}
