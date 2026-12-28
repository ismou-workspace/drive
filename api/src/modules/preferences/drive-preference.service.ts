import type { CoreChangesClient } from '@ismou-workspace/app-server';
import { DRIVE_TOPICS, type DrivePreferences } from '@ismou-workspace/drive-contracts';
import type { DriveItemRepository } from '../drive-items/drive-item.repository';
import { DAY_MS } from '../drive-items/drive-item.service';
import type { DrivePreferenceRepository } from './drive-preference.repository';

export interface DrivePreferenceServiceOptions {
  preferences: DrivePreferenceRepository;
  items: Pick<DriveItemRepository, 'setTrashDuration' | 'countTrashedBefore'>;
  changes: Pick<CoreChangesClient, 'topic'>;
}

/** An account's Drive settings, its pages told of each change. */
export function createDrivePreferenceService({
  preferences,
  items,
  changes,
}: DrivePreferenceServiceOptions) {
  return {
    get: preferences.get,

    set(accountId: string, patch: Partial<DrivePreferences>): void {
      preferences.set(accountId, patch);
      void changes.topic(accountId, DRIVE_TOPICS.preferences);
    },

    /** How many entries of the trash are older than `days`: they would go the same day. */
    olderThan(accountId: string, days: number): number {
      return items.countTrashedBefore(accountId, new Date(Date.now() - days * DAY_MS));
    },

    /** The trash keeps its entries `days` from when each got there, those in it included. */
    setTrashDays(accountId: string, days: DrivePreferences['trashDays']): void {
      this.set(accountId, { trashDays: days });
      items.setTrashDuration(accountId, days * DAY_MS);
    },

    delete: preferences.delete,
  };
}

export type DrivePreferenceService = ReturnType<typeof createDrivePreferenceService>;
