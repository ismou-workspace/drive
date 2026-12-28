import type { EntityGrantTarget } from '@ismou-workspace/contracts';
import { fillPath } from '@ismou-workspace/contracts';
import {
  type ArchiveEntries,
  ArchiveEntriesSchema,
  ArchiveTicketSchema,
  DRIVE_API_PATHS,
  DrivePreferencesSchema,
} from '@ismou-workspace/drive-contracts';
import { fetchJson } from '@ismou-workspace/web-kit';

/* The routes of Drive's own server. */

export const fetchPreferences = (signal?: AbortSignal) =>
  fetchJson(DRIVE_API_PATHS.preferences, DrivePreferencesSchema, { signal });

export const createArchive = (items: EntityGrantTarget[]) =>
  fetchJson(DRIVE_API_PATHS.archives, ArchiveTicketSchema, { method: 'POST', body: { items } });

export const archiveUrl = (id: string) => fillPath(DRIVE_API_PATHS.archive, { id });

export const fetchArchiveEntries = (
  target: EntityGrantTarget,
  signal?: AbortSignal,
): Promise<ArchiveEntries> =>
  fetchJson(DRIVE_API_PATHS.archiveEntries, ArchiveEntriesSchema, {
    method: 'POST',
    body: target,
    signal,
  });
