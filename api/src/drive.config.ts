import { resolve } from 'node:path';
import {
  appUrlVariable,
  originVariable,
  parseEnvironment,
  portVariable,
  webRootVariable,
} from '@ismou-workspace/server-kit';
import { z } from 'zod';

// Defaults are relative to this module, which resolves identically from `src/` and bundled `dist/`.
const DriveEnvironmentSchema = z.object({
  PORT: portVariable(4200),
  /** Public URL of the app, as enrolled by the core: an origin, maybe with a base path. */
  PUBLIC_URL: appUrlVariable(),
  /** Origin of the core this app trusts. */
  CORE_URL: originVariable(),
  /** Where this server reaches the core directly (the core runs it, on the loopback interface). */
  CORE_INTERNAL_URL: originVariable().optional(),
  DATABASE_PATH: z.string().min(1).default('./data/drive.db'),
  WEB_ROOT: webRootVariable(resolve(import.meta.dirname, '../../web/dist')),
  MIGRATIONS_FOLDER: z
    .string()
    .min(1)
    .default(resolve(import.meta.dirname, '../drizzle')),
});

export function loadDriveConfig(environment = process.env) {
  const variables = parseEnvironment(DriveEnvironmentSchema, environment);
  return {
    port: variables.PORT,
    publicUrl: variables.PUBLIC_URL,
    coreUrl: variables.CORE_URL,
    coreInternalUrl: variables.CORE_INTERNAL_URL,
    databasePath: variables.DATABASE_PATH,
    webRoot: variables.WEB_ROOT,
    migrationsFolder: variables.MIGRATIONS_FOLDER,
  };
}

export type DriveConfig = ReturnType<typeof loadDriveConfig>;
