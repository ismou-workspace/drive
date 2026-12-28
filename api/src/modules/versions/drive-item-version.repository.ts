import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { DriveDatabase } from '../../database/drive-database';
import { driveItemVersions } from './drive-item-version.entity';

export type DriveItemVersionRecord = typeof driveItemVersions.$inferSelect;

/** Reads and expires the earlier versions of files; the item repository writes them. */
export function createDriveItemVersionRepository(database: DriveDatabase) {
  return {
    /** The earlier versions of a file, the latest first. */
    list(itemId: string): DriveItemVersionRecord[] {
      return database
        .select()
        .from(driveItemVersions)
        .where(eq(driveItemVersions.itemId, itemId))
        .orderBy(desc(driveItemVersions.version))
        .all();
    },

    find(itemId: string, version: number): DriveItemVersionRecord | undefined {
      return database
        .select()
        .from(driveItemVersions)
        .where(and(eq(driveItemVersions.itemId, itemId), eq(driveItemVersions.version, version)))
        .get();
    },

    /** Drops those replaced before `date`; returns their stored files. */
    removeReplacedBefore(date: Date): string[] {
      return database
        .delete(driveItemVersions)
        .where(lt(driveItemVersions.replacedAt, date))
        .returning({ fileId: driveItemVersions.fileId })
        .all()
        .map(({ fileId }) => fileId);
    },

    /** The stored bytes of the earlier versions of these items. */
    totalSize(itemIds: readonly string[]): number {
      const row = database
        .select({ size: sql<number>`coalesce(sum(${driveItemVersions.size}), 0)` })
        .from(driveItemVersions)
        .where(inArray(driveItemVersions.itemId, [...itemIds]))
        .get();
      return row?.size ?? 0;
    },
  };
}

export type DriveItemVersionRepository = ReturnType<typeof createDriveItemVersionRepository>;
