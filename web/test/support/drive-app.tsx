import { PlatformProvider, relayed } from '@ismou-workspace/app-react';
import {
  APP_PROTOCOL_PATHS,
  type AppSessionState,
  CORE_API_PATHS,
  DEFAULT_PREFERENCES,
  type DelegablePermission,
  type EntityHandler,
  type EntityKind,
  fillPath,
  type ProviderSummary,
  parseOwnedId,
} from '@ismou-workspace/contracts';
import {
  DRIVE_API_PATHS,
  DRIVE_FILE_PART,
  DRIVE_ITEM_TYPE_ID,
  type DriveItem,
  type DrivePreferences,
  type DriveVersion,
  driveItemFamily,
  driveItemType,
} from '@ismou-workspace/drive-contracts';
import { createQueryClient } from '@ismou-workspace/web-kit';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { appRoutes } from '../../src/app.router';
import type { DriveEntity } from '../../src/features/items/drive-entity';

/** The signed-in account of the tests, and another. */
export const ME = '0a7d3c52-6f1e-4b8a-9c2d-1e4f5a6b7c8d';
export const GRACE = '5b9e1f37-2c4d-4e6f-8a1b-3c5d7e9f0a2b';

export const EVERYTHING: DelegablePermission[] = [
  'account:read',
  'directory:read',
  'drive.item:read',
  'drive.item:write',
  'drive.item:share',
];

export function provider(
  id: string,
  name: string,
  overrides: Partial<ProviderSummary> = {},
): ProviderSummary {
  return {
    id,
    name,
    url: `http://${id}.test/`,
    iconUrl: `http://${id}.test/icon.svg`,
    operations: Object.keys(driveItemType.operations ?? {}),
    available: true,
    consented: true,
    external: id !== 'drive',
    active: true,
    writable: true,
    ...overrides,
  };
}

export interface ItemOptions extends Partial<DriveItem> {
  parentId?: string;
  ownerId?: string;
  providerId?: string;
  permissions?: string[];
  via?: string;
  updatedAt?: string;
  id?: string;
}

/** An item as the core answers it, the account's own unless told. */
export function item(name: string, options: ItemOptions = {}): DriveEntity {
  const {
    parentId,
    ownerId = ME,
    providerId = 'drive',
    permissions = ['read', 'write', 'share'],
    via,
    updatedAt = '2026-08-20T10:00:00.000Z',
    id = crypto.randomUUID(),
    ...data
  } = options;
  const kind = data.kind ?? (name.includes('.') ? 'file' : 'folder');
  return {
    type: DRIVE_ITEM_TYPE_ID,
    providerId,
    ownerId,
    id,
    parent: parentId ? { type: DRIVE_ITEM_TYPE_ID, id: parentId } : null,
    url: null,
    createdAt: updatedAt,
    updatedAt,
    place: null,
    data: {
      kind,
      name,
      contentType: kind === 'file' ? 'text/plain' : null,
      size: 5,
      width: null,
      height: null,
      durationMs: null,
      hasThumbnail: false,
      contents:
        kind === 'folder'
          ? { folders: 0, photos: 0, videos: 0, audio: 0, documents: 0, other: 0 }
          : null,
      covers: [],
      version: kind === 'file' ? 1 : null,
      contentChangedAt: null,
      trashedAt: null,
      inTrash: data.trashedAt != null,
      deletesAt: null,
      createdBy: { accountId: ownerId, appId: 'drive' },
      ...data,
    },
    access: { permissions, via: via ? { type: DRIVE_ITEM_TYPE_ID, id: via } : null },
  };
}

export interface SentRequest {
  method: string;
  path: string;
  search: URLSearchParams;
  body: unknown;
}

export const ENTITIES = relayed(fillPath(CORE_API_PATHS.entities, { type: DRIVE_ITEM_TYPE_ID }));
const HANDLERS = relayed(fillPath(CORE_API_PATHS.entityHandlers, { type: DRIVE_ITEM_TYPE_ID }));
const KINDS = relayed(fillPath(CORE_API_PATHS.entityKinds, { type: DRIVE_ITEM_TYPE_ID }));

export function handler(kind: string, app = { id: 'office', name: 'Office' }): EntityHandler {
  return {
    appId: app.id,
    appName: app.name,
    action: 'open',
    kind,
    iconUrl: `http://${app.id}.test/icons/${kind}.svg`,
    url: `http://${app.id}.test${fillPath(APP_PROTOCOL_PATHS.handle, { type: DRIVE_ITEM_TYPE_ID, action: 'open' })}`,
  };
}

export function appKind(kind: string, app = { id: 'office', name: 'Office' }): EntityKind {
  return {
    appId: app.id,
    appName: app.name,
    kind,
    iconUrl: `http://${app.id}.test/icons/${kind}.svg`,
    hasTemplate: true,
  };
}

export interface DriveAppOptions {
  items?: DriveEntity[];
  path?: string;
  locale?: 'en' | 'fr';
  permissions?: DelegablePermission[];
  providers?: ProviderSummary[];
  handlers?: EntityHandler[];
  kinds?: EntityKind[];
  preferences?: Partial<DrivePreferences>;
  /** By an item's id: the people it is shared with. */
  shares?: Record<string, string[]>;
  versions?: DriveVersion[];
  /** Answers in place of the fake platform; `undefined` lets it answer. */
  intercept?: (request: SentRequest) => Response | Promise<Response> | undefined;
}

const notFound = () => Response.json({ error: { message: 'Not found.' } }, { status: 404 });

/** The whole app over a small in-memory core: what changes is read back changed. */
export function renderDriveApp({
  items = [],
  path = '/',
  locale = 'en',
  permissions = EVERYTHING,
  providers = [provider('drive', 'Drive')],
  handlers = [],
  kinds = [],
  preferences = {},
  shares = {},
  versions = [],
  intercept,
}: DriveAppOptions = {}) {
  const state = { items: [...items] };
  const sent: SentRequest[] = [];
  const byId = (id: string | undefined) => state.items.find((one) => one.id === id);
  const inTrash = (one: DriveEntity | undefined): boolean =>
    one !== undefined && (one.data.trashedAt !== null || inTrash(byId(one.parent?.id)));
  const accounts = [
    {
      id: ME,
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      avatar: { kind: 'generated' as const, seed: ME },
    },
    {
      id: GRACE,
      email: 'grace@example.com',
      name: 'Grace Hopper',
      avatar: { kind: 'generated' as const, seed: GRACE },
    },
  ];
  const session: AppSessionState = {
    status: 'authenticated',
    appId: 'drive',
    account: accounts[0] as (typeof accounts)[number],
    permissions,
    preferences: { ...DEFAULT_PREFERENCES, locale },
    administrator: false,
    coreUrl: 'http://core.test/',
  };

  function list(search: URLSearchParams) {
    const live = state.items.filter((one) => !inTrash(one));
    const folder = search.get('folder');
    const text = search.get('search');
    if (text) return live.filter((one) => one.data.name.toLowerCase().includes(text.toLowerCase()));
    if (search.get('files') === 'true') {
      const families = search.get('families')?.split(',');
      const before = search.get('before');
      return live
        .filter(
          (one) =>
            one.ownerId === ME &&
            one.data.kind === 'file' &&
            (!families || families.includes(driveItemFamily(one.data))) &&
            (!before || (one.updatedAt ?? '') < before),
        )
        .toSorted((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    }
    if (search.get('trashed') === 'true') {
      return state.items.filter((one) => one.data.trashedAt !== null);
    }
    if (folder) return live.filter((one) => one.parent?.id === folder);
    return live.filter((one) =>
      one.ownerId === ME ? one.parent === null : one.access.via?.id === one.id,
    );
  }

  function operate(one: DriveEntity, operation: string, method: string, body: unknown) {
    const change = (data: Partial<DriveItem>) => {
      state.items[state.items.indexOf(one)] = { ...one, data: { ...one.data, ...data } };
    };
    switch (operation) {
      case 'ancestors': {
        const ancestors = [];
        for (let up = byId(one.parent?.id); up; up = byId(up.parent?.id)) {
          ancestors.unshift({ id: up.id, name: up.data.name });
        }
        return Response.json({ ancestors });
      }
      case 'trash':
        change({ trashedAt: '2026-08-24T10:00:00.000Z', inTrash: true });
        return new Response(null, { status: 204 });
      case 'restore':
        change({ trashedAt: null, inTrash: false });
        return new Response(null, { status: 204 });
      case 'copy': {
        const { parentId } = body as { parentId: string | null };
        const copy = {
          ...one,
          id: crypto.randomUUID(),
          parent: parentId ? { type: DRIVE_ITEM_TYPE_ID, id: parentId } : null,
        };
        state.items.push(copy);
        return Response.json({ id: copy.id }, { status: 201 });
      }
      case 'versions':
        return Response.json({ versions });
      case 'restore-version':
        return Response.json({ version: (one.data.version ?? 1) + 1 });
      case 'replace-content': {
        const version = (one.data.version ?? 1) + 1;
        change({ version });
        return Response.json({ version });
      }
      case 'content':
        return new Response('hello world', { headers: { 'content-type': 'text/plain' } });
      default:
        return method === 'GET' ? new Response('') : notFound();
    }
  }

  function create(providerId: string, search: URLSearchParams, body: unknown) {
    const parent = parseOwnedId(search.get('parent') ?? undefined);
    const file = body instanceof FormData ? (body.get(DRIVE_FILE_PART) as File) : undefined;
    const created = item(file ? file.name : (body as { name: string }).name, {
      kind: file ? 'file' : 'folder',
      ...(file && { contentType: file.type || 'text/plain', size: file.size }),
      ...(parent && { parentId: parent.id, ownerId: parent.ownerId }),
      providerId,
    });
    state.items.push(created);
    return Response.json({ provider: providers[0], entity: created }, { status: 201 });
  }

  function entities(method: string, segments: string[], search: URLSearchParams, body: unknown) {
    if (segments.length === 0 && method === 'GET') {
      return Response.json({ providers, entities: list(search) });
    }
    const [providerId = '', , id, operations, operation] = segments;
    if (segments.length === 1 && method === 'POST') return create(providerId, search, body);
    const one = byId(id);
    if (!one) return notFound();
    if (operations === 'operations' && operation) return operate(one, operation, method, body);
    const index = state.items.indexOf(one);
    if (method === 'PATCH') {
      const { name, root } = (body ?? {}) as { name?: string; root?: true };
      const parentId = search.get('parent');
      const updated = {
        ...one,
        parent: root ? null : parentId ? { type: DRIVE_ITEM_TYPE_ID, id: parentId } : one.parent,
        data: { ...one.data, name: name ?? one.data.name },
      };
      state.items[index] = updated;
      return Response.json({ provider: providers[0], entity: updated });
    }
    if (method === 'DELETE') {
      state.items.splice(index, 1);
      return new Response(null, { status: 204 });
    }
    return Response.json({
      provider: providers.find((candidate) => candidate.id === one.providerId) ?? providers[0],
      entity: one,
    });
  }

  async function handle(method: string, input: string, rawBody: unknown): Promise<Response> {
    const url = new URL(input, 'http://web.test');
    const body = typeof rawBody === 'string' ? (JSON.parse(rawBody) as unknown) : rawBody;
    const request = { method, path: url.pathname, search: url.searchParams, body };
    sent.push(request);
    const answered = await intercept?.(request);
    if (answered) return answered;
    if (url.pathname === APP_PROTOCOL_PATHS.session) return Response.json(session);
    if (url.pathname === relayed(CORE_API_PATHS.launcher)) {
      return Response.json({
        entries: [],
        bar: { url: 'http://core.test/bar' },
        administers: false,
        opens: [],
      });
    }
    if (url.pathname === '/api/core/changes') {
      return new Response(new ReadableStream(), {
        headers: { 'content-type': 'text/event-stream' },
      });
    }
    if (url.pathname === relayed(CORE_API_PATHS.entityTypes)) {
      return Response.json({ types: [driveItemType] });
    }
    if (url.pathname === HANDLERS) return Response.json({ handlers });
    if (url.pathname === KINDS) return Response.json({ kinds });
    if (url.pathname === DRIVE_API_PATHS.preferences) {
      return Response.json({ newFilesIn: 'drive', trashDays: 30, openWith: {}, ...preferences });
    }
    if (url.pathname === relayed(CORE_API_PATHS.directory)) {
      return Response.json({ accounts });
    }
    if (url.pathname.endsWith('/given-shares')) {
      return Response.json({
        shares: Object.entries(shares).flatMap(([id, names]) => {
          const one = byId(id);
          return one
            ? [
                {
                  entity: {
                    type: DRIVE_ITEM_TYPE_ID,
                    providerId: one.providerId,
                    ownerId: one.ownerId,
                    id: one.id,
                  },
                  accounts: names.map((name) => ({ ...accounts[1], name })),
                },
              ]
            : [];
        }),
      });
    }
    if (url.pathname === ENTITIES || url.pathname.startsWith(`${ENTITIES}/`)) {
      const segments = url.pathname
        .slice(ENTITIES.length)
        .split('/')
        .filter(Boolean)
        .map(decodeURIComponent);
      return entities(method, segments, url.searchParams, body);
    }
    return notFound();
  }

  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => handle(init?.method ?? 'GET', String(input), init?.body)),
  );

  class FakeXmlHttpRequest {
    status = 0;
    responseText = '';
    withCredentials = false;
    readonly upload = { addEventListener: () => undefined };
    private method = 'GET';
    private url = '';
    private readonly listeners = new Map<string, () => void>();
    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader() {}
    addEventListener(type: string, listener: () => void) {
      this.listeners.set(type, listener);
    }
    abort() {}
    send(body: unknown) {
      void handle(this.method, this.url, body).then(async (response) => {
        this.status = response.status;
        this.responseText = await response.text();
        this.listeners.get('load')?.();
      });
    }
  }
  vi.stubGlobal('XMLHttpRequest', FakeXmlHttpRequest);

  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <PlatformProvider>
        <RouterProvider router={router} />
      </PlatformProvider>
    </QueryClientProvider>,
  );

  const requests = (method: string, fragment = '') =>
    sent.filter((request) => request.method === method && request.path.includes(fragment));

  return { router, state, sent, requests };
}
