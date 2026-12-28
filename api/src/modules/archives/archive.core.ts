import type { AppSession, Platform } from '@ismou-workspace/app-server';
import {
  CORE_API_PATHS,
  ENTITY_PARAMS,
  type Entity,
  type EntityGrantTarget,
  EntityListSchema,
  type EntityPointer,
  EntityResultSchema,
  fillPath,
  formatPointer,
} from '@ismou-workspace/contracts';
import {
  DRIVE_ITEM_OPERATIONS,
  DRIVE_ITEM_TYPE_ID,
  type DriveItem,
  DriveItemSchema,
} from '@ismou-workspace/drive-contracts';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';

/** A file or folder of any source, as the core answers it. */
export type CoreItem = Omit<Entity, 'data'> & { data: DriveItem };

/** What the core's refusals mean to whoever asked for the archive. */
const RELAYED = [403, 404, 410] as const;

function refusal(response: Response): HTTPException {
  const status = RELAYED.find((relayed) => relayed === response.status);
  return new HTTPException(status ?? 502, { message: 'A file could not be read.' });
}

const withVia = (path: string, via: EntityPointer | null) =>
  via ? `${path}?${new URLSearchParams({ [ENTITY_PARAMS.via]: formatPointer(via) })}` : path;

const itemOf = ({ data, ...entity }: Entity): CoreItem => ({
  ...entity,
  data: DriveItemSchema.parse(data),
});

/** The drive's items of every source, read through the core as the session's account. */
export function createArchiveCore(core: Pick<Platform['core'], 'forAccount'>) {
  async function json<Schema extends z.ZodType>(
    session: AppSession,
    path: string,
    schema: Schema,
  ): Promise<z.output<Schema>> {
    const response = await core.forAccount(session, path);
    if (!response.ok) throw refusal(response);
    return schema.parse(await response.json());
  }

  return {
    async read(session: AppSession, { providerId, ownerId, id, via }: EntityGrantTarget) {
      const path = fillPath(CORE_API_PATHS.entity, {
        type: DRIVE_ITEM_TYPE_ID,
        providerId,
        ownerId,
        entityId: id,
      });
      const { entity } = await json(session, withVia(path, via), EntityResultSchema);
      return itemOf(entity);
    },

    async children(session: AppSession, folder: CoreItem): Promise<CoreItem[]> {
      const path = fillPath(CORE_API_PATHS.entities, { type: DRIVE_ITEM_TYPE_ID });
      const query = new URLSearchParams({
        [ENTITY_PARAMS.only]: folder.providerId,
        folder: folder.id,
      });
      const { entities, providers } = await json(session, `${path}?${query}`, EntityListSchema);
      // A source that can't answer would leave a folder that only looks whole.
      if (providers.some(({ id, available }) => id === folder.providerId && !available)) {
        throw new HTTPException(502, { message: 'A folder could not be read.' });
      }
      return entities.filter(({ ownerId }) => ownerId === folder.ownerId).map(itemOf);
    },

    /** The file's bytes; the provider's answer as it is, refusals included. */
    content(session: AppSession, item: CoreItem, signal?: AbortSignal): Promise<Response> {
      const path = fillPath(CORE_API_PATHS.entityOperation, {
        type: DRIVE_ITEM_TYPE_ID,
        providerId: item.providerId,
        ownerId: item.ownerId,
        entityId: item.id,
        operation: DRIVE_ITEM_OPERATIONS.content,
      });
      return core.forAccount(session, withVia(path, item.access.via), {
        signal: signal ?? null,
        headers: { accept: '*/*' },
      });
    },
  };
}

export type ArchiveCore = ReturnType<typeof createArchiveCore>;
