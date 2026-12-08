import {
  type CoreActivityClient,
  type CoreStorageClient,
  createPlatform,
  type PlatformConfig,
} from '@ismou-workspace/app-server';
import { createApiApp, createSilentLogger, type Logger } from '@ismou-workspace/server-kit';
import { appFaviconSvg } from '@ismou-workspace/ui/brand';
import type { DriveDatabase } from './database/drive-database';
import type { DriveConfig } from './drive.config';
import { driveManifest } from './drive.manifest';
import { createDriveItemProviders } from './modules/drive-items/drive-item.providers';
import { createDriveItemRepository } from './modules/drive-items/drive-item.repository';
import { createDriveItemService } from './modules/drive-items/drive-item.service';
import {
  createDrivePreviewService,
  type PreviewRunner,
} from './modules/drive-items/drive-preview.service';
import { createDriveThumbnailService } from './modules/drive-items/drive-thumbnail.service';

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
    icon: appFaviconSvg('drive'),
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
}: DriveAppOptions) {
  // The platform takes the providers, while the drive takes the platform's storage and
  // activity: the providers reach the service once requests come in.
  const platform = createPlatform({
    database,
    config: drivePlatformConfig(config, fetch),
    logger,
    providers: createDriveItemProviders({ driveItemService: () => driveItemService }),
    // The core announced a deleted account: its whole drive goes, with its stored files.
    onAccountDeleted: async (accountId) => {
      await driveItemService.deleteDriveOf(accountId);
    },
  });
  const items = createDriveItemRepository(database);
  const fileStorage = storage ?? platform.storage;
  const driveItemService = createDriveItemService({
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

  return createApiApp({
    publicUrl: config.publicUrl,
    routes: [platform.routes],
    webClient: config.webRoot
      ? { root: config.webRoot, serverPrefixes: ['/api/', '/.well-known/'] }
      : undefined,
    logger,
  });
}
