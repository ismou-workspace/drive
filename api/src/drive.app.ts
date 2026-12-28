import {
  type CoreActivityClient,
  type CoreStorageClient,
  createPlatform,
  type PlatformConfig,
} from '@ismou-workspace/app-server';
import { createApiApp, createSilentLogger, type Logger } from '@ismou-workspace/server-kit';
import { appIconSvg } from '@ismou-workspace/ui/brand';
import type { DriveDatabase } from './database/drive-database';
import type { DriveConfig } from './drive.config';
import { driveManifest } from './drive.manifest';
import { createDriveAccountData } from './modules/account-data/account-data.service';
import { createArchiveCore } from './modules/archives/archive.core';
import { createArchiveRoutes } from './modules/archives/archive.routes';
import { createArchiveService } from './modules/archives/archive.service';
import { readFolderFacts } from './modules/drive-items/drive-folder-facts';
import { createDriveItemEnvelope } from './modules/drive-items/drive-item.envelope';
import { createDriveItemProviders } from './modules/drive-items/drive-item.providers';
import { createDriveItemRepository } from './modules/drive-items/drive-item.repository';
import { createDriveItemService } from './modules/drive-items/drive-item.service';
import {
  createDrivePreviewService,
  type PreviewRunner,
} from './modules/drive-items/drive-preview.service';
import { createDriveThumbnailService } from './modules/drive-items/drive-thumbnail.service';
import { createDriveIndexing } from './modules/indexing/drive-indexing.service';
import { createDriveSettings } from './modules/preferences/drive.settings';
import { createDrivePreferenceRepository } from './modules/preferences/drive-preference.repository';
import { createDrivePreferenceRoutes } from './modules/preferences/drive-preference.routes';
import { createDrivePreferenceService } from './modules/preferences/drive-preference.service';
import { startTrashExpiry } from './modules/trash/trash-expiry.job';
import { createDriveItemVersionRepository } from './modules/versions/drive-item-version.repository';

/**
 * The ffmpeg binary taking videos' frames, when there is one and this server may run it. The
 * Ismou core gives the apps it runs no ffmpeg, and its sandbox runs no process: videos then get
 * no thumbnail.
 */
const ffmpegPath =
  process.permission?.has('child') === false
    ? null
    : await import('ffmpeg-static').then(
        (module) => module.default,
        () => null,
      );

export interface DriveAppOptions {
  database: DriveDatabase;
  config: DriveConfig;
  /** Logs every request and platform failures. Without one (tests), nothing is logged. */
  logger?: Logger;
  /** Replaces the activity reporting to the core (tests). Defaults to the platform's. */
  activity?: CoreActivityClient;
  /** Replaces the core storage (tests). Defaults to the platform's. */
  storage?: CoreStorageClient;
  /** Replaces the previews run through the core (tests). Defaults to the platform's core client. */
  runPreview?: PreviewRunner;
  /** Outbound HTTP to the core (tests). Defaults to the global `fetch`. */
  fetch?: typeof globalThis.fetch;
  /**
   * Reads at start what was left unread, and empties the trash, then every day. Without
   * (tests), reading waits for the next upload, and `expire` is called by hand.
   */
  runBackgroundJobs?: boolean;
}

/** What `@ismou-workspace/app-server` needs to know about the drive app. */
export function drivePlatformConfig(
  config: DriveConfig,
  fetch?: typeof globalThis.fetch,
): PlatformConfig {
  return {
    appUrl: config.publicUrl,
    coreUrl: config.coreUrl,
    coreInternalUrl: config.coreInternalUrl,
    manifest: driveManifest,
    icon: appIconSvg('drive'),
    fetch,
  };
}

/**
 * Composition root of the drive API: it serves `drive.item` as a provider, and its web client,
 * which reaches every item (its own included) through the relay to the core.
 */
export function createDriveApp({
  database,
  config,
  logger,
  activity,
  storage,
  runPreview,
  fetch,
  runBackgroundJobs = false,
}: DriveAppOptions) {
  // The platform takes the providers, while the drive takes the platform's storage and
  // activity: the providers reach the service once requests come in.
  const platform = createPlatform({
    database,
    config: drivePlatformConfig(config, fetch),
    logger,
    settings: {
      // Read when a request comes in: the service doesn't exist yet.
      account: createDriveSettings({
        get preferences() {
          return preferenceService;
        },
      }),
    },
    accountData: {
      usage: (accountId) => accountData.usage(accountId),
      export: (accountId) => accountData.export(accountId),
      emptyTrash: (accountId) => driveItemService.emptyTrash(accountId),
    },
    providers: createDriveItemProviders({
      driveItemService: () => driveItemService,
      envelope: () => envelope,
      changes: () => platform.changes,
    }),
    // The core announced a deleted account: its whole drive goes, with its stored files.
    onAccountDeleted: async (accountId) => {
      await driveItemService.deleteDriveOf(accountId);
      preferenceService.delete(accountId);
    },
  });
  const items = createDriveItemRepository(database);
  const preferences = createDrivePreferenceRepository(database);
  const envelope = createDriveItemEnvelope((ids) => readFolderFacts(database, ids));
  const fileStorage = storage ?? platform.storage;
  const indexing = createDriveIndexing({
    items,
    storage: fileStorage,
    changes: platform.changes,
    logger: logger ?? createSilentLogger(),
  });
  const preferenceService = createDrivePreferenceService({
    preferences,
    items,
    changes: platform.changes,
  });
  const accountData = createDriveAccountData({ items, storage: fileStorage });
  const driveItemService = createDriveItemService({
    appId: driveManifest.id,
    versions: createDriveItemVersionRepository(database),
    preferences,
    indexing,
    items,
    storage: fileStorage,
    activity: activity ?? platform.activity,
    changes: platform.changes,
    thumbnails: createDriveThumbnailService({ ffmpegPath, logger: logger ?? createSilentLogger() }),
    previews: createDrivePreviewService({
      appId: driveManifest.id,
      items,
      storage: fileStorage,
      changes: platform.changes,
      runPreview: runPreview ?? ((path, init) => platform.core.asApp(path, init)),
      logger: logger ?? createSilentLogger(),
    }),
  });

  if (runBackgroundJobs) {
    indexing.wake();
    startTrashExpiry(() => driveItemService.expire(), logger ?? createSilentLogger());
  }

  const app = createApiApp({
    publicUrl: config.publicUrl,
    routes: [
      platform.routes,
      createDrivePreferenceRoutes({
        preferences: preferenceService,
        requirePermissions: platform.requirePermissions,
      }),
      createArchiveRoutes({
        archives: createArchiveService({
          core: createArchiveCore(platform.core),
          logger: logger ?? createSilentLogger(),
        }),
        requirePermissions: platform.requirePermissions,
      }),
    ],
    webClient: config.webRoot
      ? { root: config.webRoot, serverPrefixes: ['/api/', '/.well-known/'] }
      : undefined,
    logger,
  });
  return Object.assign(app, { indexing, expire: driveItemService.expire });
}
