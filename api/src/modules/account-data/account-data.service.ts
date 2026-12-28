import type { AccountData, CoreStorageClient } from '@ismou-workspace/app-server';
import type { ExportFile } from '@ismou-workspace/server-kit';
import type { DriveItemRepository } from '../drive-items/drive-item.repository';
import { fileSystemName, freeName, nameKey } from '../drive-items/drive-item-name';

export interface DriveAccountDataOptions {
  items: Pick<DriveItemRepository, 'usage' | 'listExport'>;
  storage: Pick<CoreStorageClient, 'read'>;
}

/** What the drive answers the core of an account's data: what it weighs, and its files. */
export function createDriveAccountData({ items, storage }: DriveAccountDataOptions) {
  async function* contentOf(fileId: string): AsyncIterable<Uint8Array> {
    const response = await storage.read(fileId);
    if (response.body) yield* response.body;
  }

  /** The files of the account's tree, at their paths: current versions, the trash left out. */
  async function* exportFiles(accountId: string): AsyncIterable<ExportFile> {
    // Parents come before what they hold: each folder's path is known when needed.
    const folders = new Map<string | null, string>([[null, '']]);
    const taken = new Map<string, Set<string>>();
    for (const item of items.listExport(accountId)) {
      const folder = folders.get(item.parentId) ?? '';
      const names = taken.get(folder) ?? new Set<string>();
      taken.set(folder, names);
      // Two names may become one once what is refused is replaced.
      const name = freeName(fileSystemName(item.name), names);
      names.add(nameKey(name));
      if (item.kind === 'folder') folders.set(item.id, `${folder}${name}/`);
      else if (item.fileId) {
        yield {
          path: `${folder}${name}`,
          modifiedAt: item.updatedAt,
          size: item.size ?? 0,
          content: contentOf(item.fileId),
        };
      }
    }
  }

  return {
    usage: async (accountId: string) => items.usage(accountId),
    export: exportFiles,
  } satisfies AccountData;
}
