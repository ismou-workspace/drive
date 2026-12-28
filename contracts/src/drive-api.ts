import { AppIdSchema, EntityGrantTargetSchema, type LiveTopic } from '@ismou-workspace/contracts';
import { z } from 'zod';

/* Between Drive's web client and its own server. Items go through the core. */

export const DRIVE_API_PATHS = {
  /** GET → `DrivePreferences`. Written by Settings only. */
  preferences: '/api/drive/preferences',
  /** POST `ArchiveRequest` → `ArchiveTicket`. */
  archives: '/api/drive/archives',
  /** GET → the `.zip`, once, within five minutes, for the account that asked. */
  archive: '/api/drive/archives/:id',
  /** POST `EntityGrantTarget` → `ArchiveEntries`: what a `.zip` holds, whoever provides it. */
  archiveEntries: '/api/drive/archive-entries',
} as const;

export const DRIVE_TOPICS = { preferences: 'preferences' } as const satisfies Record<
  string,
  LiveTopic
>;

/** What opens a kind: Drive's own viewer, a download, or the app of that id. */
export const OpenWithSchema = z.union([
  z.literal('viewer'),
  z.literal('download'),
  z.object({ app: AppIdSchema }),
]);
export type OpenWith = z.infer<typeof OpenWithSchema>;

export const DrivePreferencesSchema = z.object({
  /** A source key: `drive`, `google`, `dav:<place>`. */
  newFilesIn: z.string(),
  trashDays: z.union([z.literal(7), z.literal(30)]),
  openWith: z
    .object({ documents: OpenWithSchema, spreadsheets: OpenWithSchema, pdfs: OpenWithSchema })
    .partial(),
});
export type DrivePreferences = z.infer<typeof DrivePreferencesSchema>;

export const ArchiveRequestSchema = z.object({
  items: z.array(EntityGrantTargetSchema).min(1).max(200),
});
export type ArchiveRequest = z.infer<typeof ArchiveRequestSchema>;

export const ArchiveTicketSchema = z.object({
  id: z.string(),
  name: z.string(),
  files: z.int(),
  bytes: z.int(),
});
export type ArchiveTicket = z.infer<typeof ArchiveTicketSchema>;

/** The most one archive holds. */
export const ARCHIVE_LIMITS = { files: 1000, bytes: 2 * 1024 ** 3 } as const;

export const ArchiveEntriesSchema = z.object({
  entries: z.array(z.object({ path: z.string(), size: z.int().nonnegative() })).max(500),
  /** How many the file holds, those left out counted. */
  total: z.int(),
});
export type ArchiveEntries = z.infer<typeof ArchiveEntriesSchema>;
