import {
  type DriveCover,
  type DriveFolderContents,
  driveItemFamily,
} from '@ismou-workspace/drive-contracts';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { DriveDatabase } from '../../database/drive-database';
import { driveItems } from './drive-item.entity';
import { thumbnailVersionOf } from './drive-thumbnail-version';

/** What a folder holds: its size, what lies directly in it, and the files shown on it. */
export interface FolderFacts {
  size: number;
  contents: DriveFolderContents;
  covers: DriveCover[];
}

const COVERS = 3;

/** The families counted together, and where each lands. */
const COUNTED_AS = {
  folder: 'folders',
  photo: 'photos',
  video: 'videos',
  audio: 'audio',
  document: 'documents',
  spreadsheet: 'documents',
  presentation: 'documents',
  pdf: 'documents',
  archive: 'other',
  code: 'other',
  other: 'other',
} as const satisfies Record<ReturnType<typeof driveItemFamily>, keyof DriveFolderContents>;

const emptyFacts = (): FolderFacts => ({
  size: 0,
  contents: { folders: 0, photos: 0, videos: 0, audio: 0, documents: 0, other: 0 },
  covers: [],
});

/**
 * The facts of folders, one query for all their sizes and one for what lies in them. A live
 * folder counts what is live; one in the trash, what is in the trash with it.
 */
export function readFolderFacts(
  database: DriveDatabase,
  folderIds: readonly string[],
): Map<string, FolderFacts> {
  const facts = new Map(folderIds.map((id) => [id, emptyFacts()]));
  if (folderIds.length === 0) return facts;
  const folder = alias(driveItems, 'folder');
  const below = alias(driveItems, 'below');

  // Every path below starts with the folder's: a range on the index (`0` follows `/`).
  const sizes = database
    .select({ id: folder.id, size: sql<number>`coalesce(sum(${below.size}), 0)` })
    .from(folder)
    .innerJoin(
      below,
      sql`${below.path} >= ${folder.path} and ${below.path} < substr(${folder.path}, 1, length(${folder.path}) - 1) || '0' and ${below.inTrash} = ${folder.inTrash}`,
    )
    .where(inArray(folder.id, [...folderIds]))
    .groupBy(folder.id)
    .all();
  for (const { id, size } of sizes) {
    const found = facts.get(id);
    if (found) found.size = size;
  }

  const children = database
    .select({
      parentId: below.parentId,
      id: below.id,
      kind: below.kind,
      name: below.name,
      contentType: below.contentType,
      thumbnailFileId: below.thumbnailFileId,
    })
    .from(below)
    .innerJoin(folder, and(eq(below.parentId, folder.id), eq(below.inTrash, folder.inTrash)))
    .where(inArray(folder.id, [...folderIds]))
    // Those with a picture first, then the last changed.
    .orderBy(sql`${below.thumbnailFileId} is null`, desc(below.updatedAt), desc(below.createdAt))
    .all();
  for (const child of children) {
    const found = child.parentId === null ? undefined : facts.get(child.parentId);
    if (!found) continue;
    found.contents[COUNTED_AS[driveItemFamily(child)]] += 1;
    if (child.kind === 'file' && found.covers.length < COVERS) {
      found.covers.push({
        id: child.id,
        name: child.name,
        contentType: child.contentType,
        hasThumbnail: child.thumbnailFileId !== null,
        ...(child.thumbnailFileId !== null && {
          thumbnailVersion: thumbnailVersionOf(child.thumbnailFileId),
        }),
      });
    }
  }
  return facts;
}
