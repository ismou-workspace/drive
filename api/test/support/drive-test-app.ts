import { randomUUID } from 'node:crypto';
import type { CoreActivityClient, CoreStorageClient } from '@ismou-workspace/app-server';
import { createTestAppSession, createTestCore } from '@ismou-workspace/app-server/testing';
import {
  type ActivityReport,
  APP_PROTOCOL_PATHS,
  ENTITY_PARAMS,
  fillPath,
  type ProviderEntity,
  type StoredFile,
  TOOL_CALL_PART,
  TOOL_FILE_PART,
} from '@ismou-workspace/contracts';
import {
  DRIVE_FILE_PART,
  DRIVE_ITEM_OPERATIONS,
  DRIVE_ITEM_TYPE_ID,
  type DriveItem,
  type DriveItemAncestors,
  type DriveItemCopyResult,
  type DriveItemListParams,
} from '@ismou-workspace/drive-contracts';
import type { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { expect } from 'vitest';
import type { DriveDatabase } from '../../src/database/drive-database';
import { createDriveApp, drivePlatformConfig } from '../../src/drive.app';
import { type DriveConfig, loadDriveConfig } from '../../src/drive.config';
import { createDriveTestDatabase } from './drive-test-database';

export const PUBLIC_URL = 'http://localhost:4200';
const CORE_URL = 'http://localhost:4000';

/** Account ids (the core's UUIDs) of the test accounts. */
export const ADA = '0a7d3c52-6f1e-4b8a-9c2d-1e4f5a6b7c8d';
export const GRACE = '5b9e1f37-2c4d-4e6f-8a1b-3c5d7e9f0a2b';

/** A drive item as the drive answers it to the core. */
export interface DriveEntity extends ProviderEntity {
  data: DriveItem;
}

/**
 * Who the core calls the drive for: the owner, and, through a share, the account acting and
 * the shared item the call stays within.
 */
export interface Caller {
  ownerId: string;
  actorId?: string;
  /** The id of the shared item. */
  within?: string;
}

/** Ada, in her own drive. */
export const ada: Caller = { ownerId: ADA };
/** Grace, in her own drive. */
export const grace: Caller = { ownerId: GRACE };
/** Grace, in Ada's drive, through Ada's share of `itemId`. */
export const graceIn = (itemId: string): Caller => ({
  ownerId: ADA,
  actorId: GRACE,
  within: itemId,
});

export const ITEMS_PATH = fillPath(APP_PROTOCOL_PATHS.providedEntities, {
  type: DRIVE_ITEM_TYPE_ID,
});

export const itemPath = (entityId: string) =>
  fillPath(APP_PROTOCOL_PATHS.providedEntity, { type: DRIVE_ITEM_TYPE_ID, entityId });

export const operationPath = (entityId: string, operation: string) =>
  fillPath(APP_PROTOCOL_PATHS.providedOperation, {
    type: DRIVE_ITEM_TYPE_ID,
    entityId,
    operation,
  });

const toolPath = (tool: string) => `${ITEMS_PATH}/tools/${tool}`;

const withParent = (path: string, parentId: string | undefined) =>
  parentId ? `${path}?${new URLSearchParams({ [ENTITY_PARAMS.parent]: parentId })}` : path;

/** The core storage, in memory: what the drive stored, kept as the core would. */
export function createStorageStub() {
  const files = new Map<string, { content: Blob; stored: StoredFile }>();
  const storage: CoreStorageClient = {
    upload: async ({ file, visibility }) => {
      const stored: StoredFile = {
        id: randomUUID(),
        visibility,
        contentType: file.type || 'application/octet-stream',
        size: file.size,
        createdAt: new Date().toISOString(),
        publicUrl: null,
      };
      files.set(stored.id, { content: file, stored });
      return stored;
    },
    read: async (fileId, { range } = {}) => {
      const found = files.get(fileId);
      if (!found) throw new Error(`Unknown file ${fileId}.`);
      const headers = new Headers({ 'content-type': found.stored.contentType });
      const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(range ?? '') ?? [];
      const { size } = found.content;
      if (from === undefined) {
        headers.set('content-length', String(size));
        return new Response(found.content, { headers });
      }
      // As the core's storage answers a range.
      if (Number(from) >= size) throw new HTTPException(416, { message: 'Range not satisfiable.' });
      const end = to ? Math.min(Number(to), size - 1) : size - 1;
      const part = found.content.slice(Number(from), end + 1);
      headers.set('content-length', String(part.size));
      headers.set('content-range', `bytes ${from}-${end}/${size}`);
      return new Response(part, { status: 206, headers });
    },
    delete: async (fileId) => {
      files.delete(fileId);
    },
    publicUrl: (fileId) => `${CORE_URL}/files/${fileId}`,
  };
  return { storage, files };
}

/**
 * The core running `preview` for the drive: every path it was asked, answered by `answer`
 * (no app previewing anything, a 404, unless told).
 */
export function createPreviewStub() {
  const paths: string[] = [];
  let answer: (path: string) => Response | Promise<Response> = () =>
    Response.json({ error: { message: 'No handler.' } }, { status: 404 });
  return {
    paths,
    run: async (path: string) => {
      paths.push(path);
      return answer(path);
    },
    answerWith(next: (path: string) => Response | Promise<Response>) {
      answer = next;
    },
  };
}

/** The session cookie of an account signed in to the drive's web client. */
export function signIn(test: { database: DriveDatabase; config: DriveConfig }, accountId = ADA) {
  return createTestAppSession({
    database: test.database,
    config: drivePlatformConfig(test.config),
    account: {
      id: accountId,
      email: `${accountId}@example.com`,
      name: 'Test',
      avatar: { kind: 'generated', seed: accountId },
    },
    permissions: ['drive.item:read'],
  });
}

/** The drive API, called as the core calls a provider, with an in-memory storage. */
export function createDriveTest({ routes }: { routes?: Hono } = {}) {
  const database = createDriveTestDatabase();
  const config = loadDriveConfig({ PUBLIC_URL, CORE_URL, WEB_ROOT: 'missing-web-build' });
  const storage = createStorageStub();
  const reports: ActivityReport[] = [];
  const activity: CoreActivityClient = {
    record: async (report) => {
      reports.push(report);
    },
  };
  const core = createTestCore({ coreUrl: CORE_URL, appId: 'drive', routes });
  const previews = createPreviewStub();
  const app = createDriveApp({
    database,
    config,
    storage: storage.storage,
    activity,
    runPreview: previews.run,
    fetch: core.fetch,
  });

  /**
   * A call of the core, with a token it minted for that one call: the permission `method` needs
   * (`read` to read, `write` otherwise) unless told.
   */
  async function call(
    caller: Caller,
    method: string,
    path: string,
    { body, permission }: { body?: unknown; permission?: 'read' | 'write' | 'share' } = {},
  ) {
    const token = await core.providerToken({
      ownerId: caller.ownerId,
      actorId: caller.actorId,
      appId: 'drive',
      permission: `${DRIVE_ITEM_TYPE_ID}:${permission ?? (method === 'GET' ? 'read' : 'write')}`,
      within: caller.within ? { type: DRIVE_ITEM_TYPE_ID, id: caller.within } : undefined,
    });
    const headers = new Headers({ authorization: `Bearer ${token}` });
    let payload: FormData | string | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers.set('content-type', 'application/json');
      payload = JSON.stringify(body);
    }
    return app.request(path, { method, headers, body: payload });
  }

  async function json<T>(response: Response | Promise<Response>, status = 200): Promise<T> {
    const settled = await response;
    expect(settled.status).toBe(status);
    return (await settled.json()) as T;
  }

  const upload = (caller: Caller, file: File, parentId?: string) => {
    const form = new FormData();
    form.set(DRIVE_FILE_PART, file, file.name);
    return call(caller, 'POST', withParent(ITEMS_PATH, parentId), { body: form });
  };

  const operation = (
    caller: Caller,
    method: string,
    itemId: string,
    name: string,
    body?: unknown,
  ) => call(caller, method, operationPath(itemId, name), { body });

  return {
    app,
    database,
    config,
    core,
    storage,
    previews,
    reports,
    /** Once every upload has been read for search. */
    indexed: () => app.indexing.idle(),
    /** The daily job, as of now. */
    expire: () => app.expire(),
    call,
    json,
    upload,
    uploadFile: (caller: Caller, file: File, parentId?: string) =>
      json<DriveEntity>(upload(caller, file, parentId), 201),
    createFolder: (caller: Caller, name: string, parentId?: string) =>
      json<DriveEntity>(
        call(caller, 'POST', withParent(ITEMS_PATH, parentId), { body: { name } }),
        201,
      ),
    list: async (caller: Caller, params: DriveItemListParams = {}) => {
      const query = new URLSearchParams(params as Record<string, string>).toString();
      const path = query ? `${ITEMS_PATH}?${query}` : ITEMS_PATH;
      return (await json<{ entities: DriveEntity[] }>(call(caller, 'GET', path))).entities;
    },
    read: (caller: Caller, itemId: string) => call(caller, 'GET', itemPath(itemId)),
    rename: (caller: Caller, itemId: string, name: string) =>
      call(caller, 'PATCH', itemPath(itemId), { body: { name } }),
    move: (caller: Caller, itemId: string, parentId: string | null) =>
      parentId === null
        ? call(caller, 'PATCH', itemPath(itemId), { body: { root: true } })
        : call(caller, 'PATCH', withParent(itemPath(itemId), parentId)),
    remove: (caller: Caller, itemId: string) => call(caller, 'DELETE', itemPath(itemId)),
    operation,
    /** A tool of `drive.item`, as the core calls it; `files` make it multipart. */
    tool: async (
      caller: Caller,
      name: string,
      call: { entity?: string; parent?: string; input?: object },
      files: File[] = [],
    ) => {
      const body = { input: {}, ...call };
      let sent: unknown = body;
      if (files.length > 0) {
        const form = new FormData();
        form.set(TOOL_CALL_PART, JSON.stringify(body));
        for (const file of files) form.append(TOOL_FILE_PART, file, file.name);
        sent = form;
      }
      return app.request(toolPath(name), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await core.providerToken({
            ownerId: caller.ownerId,
            actorId: caller.actorId,
            appId: 'drive',
            permission: `${DRIVE_ITEM_TYPE_ID}:write`,
            within: caller.within ? { type: DRIVE_ITEM_TYPE_ID, id: caller.within } : undefined,
          })}`,
          ...(!(sent instanceof FormData) && { 'content-type': 'application/json' }),
        },
        body: sent instanceof FormData ? sent : JSON.stringify(sent),
      });
    },
    content: (caller: Caller, itemId: string) =>
      operation(caller, 'GET', itemId, DRIVE_ITEM_OPERATIONS.content),
    thumbnail: (caller: Caller, itemId: string) =>
      operation(caller, 'GET', itemId, DRIVE_ITEM_OPERATIONS.thumbnail),
    ancestors: async (caller: Caller, itemId: string) =>
      (
        await json<DriveItemAncestors>(
          operation(caller, 'GET', itemId, DRIVE_ITEM_OPERATIONS.ancestors),
        )
      ).ancestors.map((ancestor) => ancestor.name),
    trash: (caller: Caller, itemId: string) =>
      operation(caller, 'POST', itemId, DRIVE_ITEM_OPERATIONS.trash),
    restore: (caller: Caller, itemId: string) =>
      operation(caller, 'POST', itemId, DRIVE_ITEM_OPERATIONS.restore),
    replaceContent: (caller: Caller, itemId: string, file: File) => {
      const form = new FormData();
      form.set(DRIVE_FILE_PART, file, file.name);
      return call(caller, 'PUT', operationPath(itemId, DRIVE_ITEM_OPERATIONS.replaceContent), {
        body: form,
      });
    },
    copy: (caller: Caller, itemId: string, parentId: string | null) =>
      operation(caller, 'POST', itemId, DRIVE_ITEM_OPERATIONS.copy, { parentId }),
    copyId: async (caller: Caller, itemId: string, parentId: string | null) =>
      (
        await json<DriveItemCopyResult>(
          operation(caller, 'POST', itemId, DRIVE_ITEM_OPERATIONS.copy, { parentId }),
          201,
        )
      ).id,
  };
}

export type DriveTest = ReturnType<typeof createDriveTest>;

/** The names of listed items, in their order. */
export const namesOf = (entities: readonly DriveEntity[]) =>
  entities.map((entity) => entity.data.name);

export const textFile = (name: string, content = 'hello') =>
  new File([content], name, { type: 'text/plain' });

/** A real one-pixel PNG, which the drive makes a thumbnail of. */
const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

export const pngFile = (name: string) =>
  new File([new Uint8Array(ONE_PIXEL_PNG)], name, { type: 'image/png' });
