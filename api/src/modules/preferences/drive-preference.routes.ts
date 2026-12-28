import type { RequirePermissions } from '@ismou-workspace/app-server';
import { typePermission } from '@ismou-workspace/contracts';
import {
  DRIVE_API_PATHS,
  DRIVE_ITEM_TYPE_ID,
  type DrivePreferences,
} from '@ismou-workspace/drive-contracts';
import { Hono } from 'hono';
import type { DrivePreferenceService } from './drive-preference.service';

export interface DrivePreferenceRoutesOptions {
  preferences: Pick<DrivePreferenceService, 'get'>;
  requirePermissions: RequirePermissions;
}

/** The session's account's preferences: read here, changed in Settings only. */
export function createDrivePreferenceRoutes({
  preferences,
  requirePermissions,
}: DrivePreferenceRoutesOptions) {
  const readItems = requirePermissions(typePermission(DRIVE_ITEM_TYPE_ID, 'read'));

  return new Hono().get(DRIVE_API_PATHS.preferences, readItems, (context) =>
    context.json(preferences.get(context.get('current').account.id) satisfies DrivePreferences),
  );
}
