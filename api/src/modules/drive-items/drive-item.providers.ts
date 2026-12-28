import type {
  CoreChangesClient,
  ProviderCall,
  ProviderInput,
  Providers,
} from '@ismou-workspace/app-server';
import { MAX_STORED_FILE_BYTES } from '@ismou-workspace/contracts';
import {
  DRIVE_FILE_PART,
  DRIVE_ITEM_OPERATIONS,
  DRIVE_ITEM_TYPE_ID,
  type DriveItemAncestors,
  type DriveItemCopyResult,
  DriveItemCopySchema,
  DriveItemUpdateSchema,
  type DriveReplaceResult,
  type DriveVersionList,
  DriveVersionRestoreSchema,
  FolderCreationSchema,
} from '@ismou-workspace/drive-contracts';
import { uploadTooLarge } from '@ismou-workspace/server-kit';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { DriveItemEnvelope } from './drive-item.envelope';
import type { DriveItemService } from './drive-item.service';
import { createDriveItemTools } from './drive-item-tools';

/** What browsers may render by themselves: anything else is downloaded, as bytes of no type. */
const INLINE_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/flac',
  'application/pdf',
];

const MULTIPART = 'multipart/form-data';
const VersionParamSchema = z.coerce.number().int().positive();

function parseOrRefuse<Schema extends z.ZodType>(schema: Schema, value: unknown): z.output<Schema> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new HTTPException(400, { message: parsed.error.issues[0]?.message ?? 'Invalid input.' });
  }
  return parsed.data;
}

/** Operations read with GET, change with POST (PUT replaces): anything else is refused. */
function expectMethod(request: Request, method: 'GET' | 'POST' | 'PUT') {
  if (request.method !== method) {
    throw new HTTPException(405, { message: `This operation takes a ${method}.` });
  }
}

/** RFC 6266: a plain ASCII fallback, then the exact UTF-8 name for the browsers reading it. */
function contentDisposition(disposition: 'inline' | 'attachment', name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * The headers of a file's content. Whatever it holds, the core relays it under `nosniff` and a
 * sandboxing policy; only what browsers render harmlessly keeps its type, inline.
 */
function contentHeaders(name: string, contentType: string | null, stored: Response): Headers {
  const storedType = (contentType ?? '').split(';')[0]?.trim() ?? '';
  const inline = INLINE_TYPES.includes(storedType);
  const headers = new Headers({
    'Content-Type': inline ? storedType : 'application/octet-stream',
    'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', name),
    'Cache-Control': 'private, no-cache',
    'Accept-Ranges': 'bytes',
  });
  // What says which part this is, when a part was asked (`206`).
  for (const name of ['Content-Length', 'Content-Range']) {
    const value = stored.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

/** The file of a multipart body (a creation, a new version), within the core storage's size. */
function fileOf(form: FormData): File {
  const file = form.get(DRIVE_FILE_PART);
  if (!(file instanceof File)) {
    throw new HTTPException(400, { message: `Send the file in a "${DRIVE_FILE_PART}" part.` });
  }
  if (file.size > MAX_STORED_FILE_BYTES) throw uploadTooLarge(MAX_STORED_FILE_BYTES);
  return file;
}

export interface DriveItemProvidersOptions {
  /** The service, once the app is composed: the providers only reach it on requests. */
  driveItemService: () => DriveItemService;
  envelope: () => DriveItemEnvelope;
  changes: () => Pick<CoreChangesClient, 'entity'>;
}

/**
 * The drive as a provider of `drive.item`: a JSON creation makes a folder, a multipart one
 * uploads a file; its own operations read the content, the thumbnail and where an item sits,
 * trash, restore and copy it, and save, list and restore the versions of a file.
 */
export function createDriveItemProviders({
  driveItemService: service,
  envelope,
  changes,
}: DriveItemProvidersOptions): Providers {
  const tools = createDriveItemTools({ service, envelope, changes });

  async function create(call: ProviderCall, parentId: string | null, input: ProviderInput) {
    if (input.contentType?.startsWith(MULTIPART)) {
      const file = fileOf(await input.formData());
      return envelope().one(await service().uploadFile(call, parentId, file));
    }
    const { name, ifExists } = parseOrRefuse(FolderCreationSchema, await input.json());
    return envelope().one(service().createFolder(call, parentId, name, ifExists));
  }

  return {
    [DRIVE_ITEM_TYPE_ID]: {
      list: async (call, params) => envelope().many(service().list(call, params)),
      read: async (call, itemId) => envelope().one(service().getItem(call, itemId)),
      contains: async (call, ancestor, itemId) =>
        ancestor.type === DRIVE_ITEM_TYPE_ID &&
        service().contains(call.ownerId, ancestor.id, itemId),
      // The folders above it are in its path: one query, nearest first.
      ancestors: async (call, itemId) =>
        service()
          .ancestors(call, itemId)
          .map(({ id }) => ({ type: DRIVE_ITEM_TYPE_ID, id }))
          .reverse(),
      create,
      tools,
      update: async (call, itemId, { parentId, input }) => {
        const change = input ? parseOrRefuse(DriveItemUpdateSchema, await input.json()) : {};
        return envelope().one(
          service().update(call, itemId, {
            name: change.name,
            parentId: change.root ? null : parentId,
          }),
        );
      },
      delete: (call, itemId) => service().delete(call, itemId),
      operations: {
        [DRIVE_ITEM_OPERATIONS.content]: async (call, itemId, request) => {
          expectMethod(request, 'GET');
          const asked = new URL(request.url).searchParams.get('version');
          const version = asked === null ? undefined : parseOrRefuse(VersionParamSchema, asked);
          const { name, contentType, response } = await service().readContent(call, itemId, {
            version,
            range: request.headers.get('range') ?? undefined,
          });
          return new Response(response.body, {
            status: response.status,
            headers: contentHeaders(name, contentType, response),
          });
        },
        [DRIVE_ITEM_OPERATIONS.thumbnail]: async (call, itemId, request) => {
          expectMethod(request, 'GET');
          const response = await service().readThumbnail(call, itemId);
          return new Response(response.body, {
            // Remade by every save (a preview from another app): never shown stale, whether or
            // not the address names its version (`thumbnailVersion`).
            headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-cache' },
          });
        },
        [DRIVE_ITEM_OPERATIONS.ancestors]: async (call, itemId, request) => {
          expectMethod(request, 'GET');
          const ancestors = service().ancestors(call, itemId);
          return Response.json({
            ancestors: ancestors.map(({ id, name }) => ({ id, name })),
          } satisfies DriveItemAncestors);
        },
        [DRIVE_ITEM_OPERATIONS.trash]: async (call, itemId, request) => {
          expectMethod(request, 'POST');
          service().trash(call, itemId);
          return new Response(null, { status: 204 });
        },
        [DRIVE_ITEM_OPERATIONS.restore]: async (call, itemId, request) => {
          expectMethod(request, 'POST');
          service().restore(call, itemId);
          return new Response(null, { status: 204 });
        },
        [DRIVE_ITEM_OPERATIONS.replaceContent]: async (call, itemId, request) => {
          expectMethod(request, 'PUT');
          if (!request.headers.get('content-type')?.startsWith(MULTIPART)) {
            throw new HTTPException(415, { message: 'Send the new version as multipart.' });
          }
          const file = fileOf(await request.formData());
          const version = await service().replaceContent(call, itemId, file);
          return Response.json({ version } satisfies DriveReplaceResult);
        },
        [DRIVE_ITEM_OPERATIONS.versions]: async (call, itemId, request) => {
          expectMethod(request, 'GET');
          return Response.json({
            versions: service().versions(call, itemId),
          } satisfies DriveVersionList);
        },
        [DRIVE_ITEM_OPERATIONS.restoreVersion]: async (call, itemId, request) => {
          expectMethod(request, 'POST');
          const body: unknown = await request.json().catch(() => undefined);
          const { version } = parseOrRefuse(DriveVersionRestoreSchema, body);
          const restored = await service().restoreVersion(call, itemId, version);
          return Response.json({ version: restored } satisfies DriveReplaceResult);
        },
        [DRIVE_ITEM_OPERATIONS.copy]: async (call, itemId, request) => {
          expectMethod(request, 'POST');
          const body: unknown = await request.json().catch(() => undefined);
          const { parentId } = parseOrRefuse(DriveItemCopySchema, body);
          const id = await service().copy(call, itemId, parentId);
          return Response.json({ id } satisfies DriveItemCopyResult, { status: 201 });
        },
      },
    },
  };
}
