import type { CoreChangesClient, ToolContext, TypeProvider } from '@ismou-workspace/app-server';
import type { ReportedEntityChange, ToolResult } from '@ismou-workspace/contracts';
import {
  DRIVE_ITEM_TYPE_ID,
  DriveCopyToolSchema,
  DriveCreateFolderToolSchema,
  DriveGatherToolSchema,
  DrivePlaceToolSchema,
  DriveRenameToolSchema,
} from '@ismou-workspace/drive-contracts';
import { HTTPException } from 'hono/http-exception';
import type { DriveItemEnvelope } from './drive-item.envelope';
import type { DriveItemRecord } from './drive-item.repository';
import type { DriveItemService } from './drive-item.service';

export interface DriveItemToolsOptions {
  service: () => DriveItemService;
  envelope: () => DriveItemEnvelope;
  /** What a tool changes beyond the entity it answers. */
  changes: () => Pick<CoreChangesClient, 'entity'>;
}

/** The target of a tool of `target: "entity"`: the platform checked there is one. */
const targetOf = ({ entityId }: ToolContext) => entityId as string;

const notInTrash = () =>
  new HTTPException(409, { message: 'This item is not in the trash: move it there first.' });

/** The tools of `drive.item`: each answers what takes it back. */
export function createDriveItemTools({
  service,
  envelope,
  changes,
}: DriveItemToolsOptions): NonNullable<TypeProvider['tools']> {
  const report = (
    ownerId: string,
    id: string,
    change: ReportedEntityChange,
    parentId?: string | null,
  ) => void changes().entity({ type: DRIVE_ITEM_TYPE_ID, ownerId, id, change, parentId });

  /** Who shares the place an item left hears of it, and who shares where it now is. */
  const reportMoved = (ownerId: string, moved: readonly Move[]) => {
    for (const { item, from, to } of moved) {
      report(ownerId, item, 'updated', to);
      if (from !== to) report(ownerId, item, 'updated', from);
    }
  };

  const made = (record: DriveItemRecord, undoTool: 'trash'): ToolResult => ({
    entity: envelope().one(record),
    undo: { tool: undoTool, entity: record.id, input: {} },
  });

  return {
    async create_folder(call, { parentId, input }) {
      const { name } = DriveCreateFolderToolSchema.parse(input);
      return made(service().createFolder(call, parentId ?? null, name, 'fail'), 'trash');
    },

    async gather(call, { parentId, input }) {
      const { name, items } = DriveGatherToolSchema.parse(input);
      const { folder, moved } = service().atomically(() => {
        const folder = service().createFolder(call, parentId ?? null, name, 'fail');
        return { folder, moved: items.map((item) => service().move(call, item, folder.id)) };
      });
      reportMoved(call.ownerId, moved);
      return {
        entity: envelope().one(service().getItem(call, folder.id)),
        undo: {
          tool: 'place',
          input: {
            placements: moved.toReversed().map(({ item, from }) => ({ item, folder: from })),
            drop_folder: folder.id,
          },
        },
      };
    },

    async place(call, { input }) {
      const { placements, drop_folder: drop } = DrivePlaceToolSchema.parse(input);
      const { moved, dropped } = service().atomically(() => {
        const moved = placements.map(({ item, folder }) => service().move(call, item, folder));
        return {
          moved,
          dropped: drop === undefined ? undefined : service().dropIfEmpty(call, drop),
        };
      });
      reportMoved(call.ownerId, moved);
      if (dropped) report(call.ownerId, dropped.id, 'deleted', dropped.parentId);
      // Taking back a move out of a folder gone since would have nowhere to go.
      if (dropped && moved.some(({ from }) => from === dropped.id)) return {};
      return {
        undo: {
          tool: 'place',
          input: {
            placements: moved.toReversed().map(({ item, from }) => ({ item, folder: from })),
          },
        },
      };
    },

    async rename(call, tool) {
      const id = targetOf(tool);
      const { name } = DriveRenameToolSchema.parse(tool.input);
      const before = service().getItem(call, id).name;
      const record = service().update(call, id, { name });
      return {
        entity: envelope().one(record),
        undo: { tool: 'rename', entity: id, input: { name: before } },
      };
    },

    async copy(call, tool) {
      const { folder } = DriveCopyToolSchema.parse(tool.input);
      const copy = await service().copy(call, targetOf(tool), folder);
      return made(service().getItem(call, copy), 'trash');
    },

    async upload(call, { parentId, files }) {
      const saved: DriveItemRecord[] = [];
      try {
        for (const file of files) {
          saved.push(await service().uploadFile(call, parentId ?? null, file));
        }
      } catch (error) {
        // All or nothing.
        for (const record of saved) await service().delete(call, record.id);
        throw error;
      }
      const [first, ...others] = saved as [DriveItemRecord, ...DriveItemRecord[]];
      if (others.length === 0) return made(first, 'trash');
      for (const record of others) report(call.ownerId, record.id, 'created', record.parentId);
      return { entity: envelope().one(first) };
    },

    async trash(call, tool) {
      const id = targetOf(tool);
      service().trash(call, id);
      return { undo: { tool: 'restore', entity: id, input: {} } };
    },

    async restore(call, tool) {
      const id = targetOf(tool);
      service().restore(call, id);
      return made(service().getItem(call, id), 'trash');
    },

    async delete(call, tool) {
      const id = targetOf(tool);
      // "Of the trash": a live file is trashed first.
      if (!service().getItem(call, id).inTrash) throw notInTrash();
      await service().delete(call, id);
      return {};
    },
  };
}

interface Move {
  item: string;
  from: string | null;
  to: string | null;
}
