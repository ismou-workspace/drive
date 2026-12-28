import type { ProviderEntity } from '@ismou-workspace/contracts';
import type { DriveItem } from '@ismou-workspace/drive-contracts';
import type { FolderFacts } from './drive-folder-facts';
import type { DriveItemRecord } from './drive-item.repository';
import { thumbnailVersionOf } from './drive-thumbnail-version';

function dataOf(record: DriveItemRecord, folder: FolderFacts | undefined): DriveItem {
  return {
    kind: record.kind,
    name: record.name,
    contentType: record.contentType,
    size: folder ? folder.size : record.size,
    width: record.width,
    height: record.height,
    durationMs: record.durationMs,
    hasThumbnail: record.thumbnailFileId !== null,
    ...(record.thumbnailFileId !== null && {
      thumbnailVersion: thumbnailVersionOf(record.thumbnailFileId),
    }),
    contents: folder?.contents ?? null,
    covers: folder?.covers ?? [],
    version: record.version,
    contentChangedAt: record.contentChangedAt?.toISOString() ?? null,
    trashedAt: record.trashedAt?.toISOString() ?? null,
    inTrash: record.inTrash,
    deletesAt: record.expiresAt?.toISOString() ?? null,
    createdBy: record.createdBy,
  };
}

/** Records as the core takes them, the facts of their folders read once for them all. */
export function createDriveItemEnvelope(
  folderFacts: (folderIds: string[]) => Map<string, FolderFacts>,
) {
  function many(records: readonly DriveItemRecord[]): ProviderEntity[] {
    const facts = folderFacts(records.filter(({ kind }) => kind === 'folder').map(({ id }) => id));
    return records.map((record) => ({
      id: record.id,
      parentId: record.parentId,
      url: null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      data: dataOf(record, facts.get(record.id)),
    }));
  }

  return { many, one: (record: DriveItemRecord) => many([record])[0] as ProviderEntity };
}

export type DriveItemEnvelope = ReturnType<typeof createDriveItemEnvelope>;
