import {
  type AssistantRegistry,
  PlatformProvider,
  relayed,
  useAssistantRegistry,
} from '@ismou-workspace/app-react';
import {
  APP_PROTOCOL_PATHS,
  type AppSessionState,
  CORE_API_PATHS,
  type DelegablePermission,
  type EntityHandler,
  type EntityHandlerList,
  type EntityKind,
  type EntityKindList,
  type EntityList,
  type EntityPointer,
  type EntityResult,
  fillPath,
  type ProviderSummary,
  parseOwnedId,
} from '@ismou-workspace/contracts';
import {
  DRIVE_FILE_PART,
  DRIVE_ITEM_TYPE_ID,
  type DriveItem,
  type DriveItemAncestors,
  driveItemType,
} from '@ismou-workspace/drive-contracts';
import { createQueryClient } from '@ismou-workspace/web-kit';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { appRoutes } from '../../src/app.router';
import type { DriveEntity } from '../../src/features/items/drive-entity';

/** The signed-in account. */
export const ME = '0a7d3c52-6f1e-4b8a-9c2d-1e4f5a6b7c8d';
/** Someone sharing with it. */
export const GRACE = '5b9e1f37-2c4d-4e6f-8a1b-3c5d7e9f0a2b';

export const EVERYTHING: DelegablePermission[] = [
  'account:read',
  'drive.item:read',
  'drive.item:write',
  'drive.item:share',
];

export const DRIVE_PROVIDER: ProviderSummary = {
  id: 'drive',
  name: 'Drive',
  url: 'http://drive.test/',
  iconUrl: `http://drive.test${APP_PROTOCOL_PATHS.icon}`,
  operations: driveItemType.operations ? Object.keys(driveItemType.operations) : [],
  available: true,
  consented: true,
};

export interface DriveEntityOptions {
  kind?: DriveItem['kind'];
  parentId?: string;
  ownerId?: string;
  permissions?: string[];
  /** The id of the shared item it is reached through. */
  via?: string;
  contentType?: string;
  trashedAt?: string;
  /** When it last changed; when it was created unless told. */
  updatedAt?: string;
}

/** An item as the core answers it, the account's own unless told. */
export function driveEntity(name: string, options: DriveEntityOptions = {}): DriveEntity {
  const kind = options.kind ?? (name.includes('.') ? 'file' : 'folder');
  const ownerId = options.ownerId ?? ME;
  return {
    type: DRIVE_ITEM_TYPE_ID,
    providerId: DRIVE_PROVIDER.id,
    ownerId,
    id: crypto.randomUUID(),
    parent: options.parentId ? { type: DRIVE_ITEM_TYPE_ID, id: options.parentId } : null,
    url: null,
    createdAt: '2026-01-02T10:00:00.000Z',
    updatedAt: options.updatedAt ?? '2026-01-02T10:00:00.000Z',
    data: {
      kind,
      name,
      contentType: kind === 'file' ? (options.contentType ?? 'text/plain') : null,
      size: kind === 'file' ? 5 : null,
      hasThumbnail: false,
      hasFolders: false,
      trashedAt: options.trashedAt ?? null,
      createdBy: { accountId: ownerId, appId: 'drive' },
    },
    access: {
      permissions: options.permissions ?? ['read', 'write', 'share'],
      via: options.via ? { type: DRIVE_ITEM_TYPE_ID, id: options.via } : null,
    },
  };
}

function session(permissions: DelegablePermission[]): AppSessionState {
  return {
    status: 'authenticated',
    appId: 'drive',
    account: {
      id: ME,
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      avatar: { kind: 'generated', seed: '7b6e2d1c-3f4a-4b5c-8d9e-0a1b2c3d4e5f' },
    },
    permissions,
    preferences: { locale: 'en' },
    administrator: false,
    coreUrl: 'http://core.test/',
  };
}

/** One request the client made: what the fake platform saw. */
export interface SentRequest {
  method: string;
  path: string;
  search: URLSearchParams;
  body: unknown;
}

const ENTITIES = relayed(fillPath(CORE_API_PATHS.entities, { type: DRIVE_ITEM_TYPE_ID }));
const HANDLERS = relayed(fillPath(CORE_API_PATHS.entityHandlers, { type: DRIVE_ITEM_TYPE_ID }));
const KINDS = relayed(fillPath(CORE_API_PATHS.entityKinds, { type: DRIVE_ITEM_TYPE_ID }));

/** A kind of drive item an app supports, with a template unless told. */
export function driveKind(
  kind: string,
  app: { id: string; name: string } = { id: 'office', name: 'Office' },
  { hasTemplate = true }: { hasTemplate?: boolean } = {},
): EntityKind {
  return {
    appId: app.id,
    appName: app.name,
    kind,
    iconUrl: `http://${app.id}.test/icons/${kind}.svg`,
    hasTemplate,
  };
}

/** Where the relay reaches an app's template of a kind. */
export function templatePath(appId: string, kind: string) {
  return relayed(
    fillPath(CORE_API_PATHS.entityKindTemplate, { type: DRIVE_ITEM_TYPE_ID, appId, kind }),
  );
}

/** An app handling an action on drive items of a kind. */
export function driveHandler(
  action: string,
  kind: string,
  app: { id: string; name: string } = { id: 'office', name: 'Office' },
): EntityHandler {
  const origin = `http://${app.id}.test`;
  return {
    appId: app.id,
    appName: app.name,
    action,
    kind,
    iconUrl: `${origin}/icons/${kind}.svg`,
    url: `${origin}${fillPath(APP_PROTOCOL_PATHS.handle, { type: DRIVE_ITEM_TYPE_ID, action })}`,
  };
}

/** Keeps the page's assistant registry for the test to read. */
function AssistantProbe({ holder }: { holder: { registry: AssistantRegistry | null } }) {
  holder.registry = useAssistantRegistry();
  return null;
}

const notFound = () => Response.json({ error: { message: 'Not found.' } }, { status: 404 });

export interface RenderDriveAppOptions {
  permissions?: DelegablePermission[];
  items?: DriveEntity[];
  /** Where the app opens. */
  path?: string;
  /** The apps handling actions on drive items; none unless told. */
  handlers?: EntityHandler[];
  /** The kinds of drive items apps support; none unless told. */
  kinds?: EntityKind[];
  /**
   * The templates the apps answer, by `templatePath`: their file name (by language, from the
   * `locale` asked), or a status refusing them. None unless told.
   */
  templates?: Record<string, string | number>;
  /** The providers of drive items lists name: the spaces. The drive alone unless told. */
  providers?: ProviderSummary[];
}

/**
 * Renders the drive web client over a small in-memory core: its entity API (through the relay,
 * by `fetch` and, for uploads, `XMLHttpRequest`), the entity types, the session and the
 * launcher. Changes change it, so refetches see them; every request is recorded.
 */
export function renderDriveApp({
  permissions = EVERYTHING,
  items: initialItems = [],
  path = '/',
  handlers = [],
  kinds = [],
  templates = {},
  providers = [DRIVE_PROVIDER],
}: RenderDriveAppOptions = {}) {
  const state = { items: [...initialItems] };
  const sent: SentRequest[] = [];
  const byId = (id: string | undefined) => state.items.find((item) => item.id === id);
  const result = (entity: DriveEntity): EntityResult<DriveItem> => ({
    provider: DRIVE_PROVIDER,
    entity,
  });
  /** In the trash by itself or with a folder above it. */
  const inTrash = (item: DriveEntity | undefined): boolean =>
    item !== undefined && (item.data.trashedAt !== null || inTrash(byId(item.parent?.id)));
  const ancestorsOf = (item: DriveEntity) => {
    const ancestors: DriveEntity[] = [];
    for (let parent = byId(item.parent?.id); parent; parent = byId(parent.parent?.id)) {
      ancestors.unshift(parent);
      if (parent.id === item.access.via?.id) break;
    }
    return ancestors;
  };

  function list(search: URLSearchParams): DriveEntity[] {
    const folder = search.get('folder');
    const text = search.get('search');
    if (text) {
      return state.items.filter((item) => !inTrash(item) && item.data.name.includes(text));
    }
    if (search.get('recent') === 'true') {
      return state.items
        .filter((item) => !inTrash(item) && item.data.kind === 'file')
        .toSorted((left, right) => (right.updatedAt ?? '').localeCompare(left.updatedAt ?? ''));
    }
    if (search.get('trashed') === 'true') {
      return state.items.filter((item) => item.data.trashedAt !== null);
    }
    if (folder) return state.items.filter((item) => item.parent?.id === folder && !inTrash(item));
    return state.items.filter(
      (item) =>
        !inTrash(item) &&
        (item.ownerId === ME ? item.parent === null : item.access.via?.id === item.id),
    );
  }

  function create(providerId: string, search: URLSearchParams, body: unknown) {
    const parent = parseOwnedId(search.get('parent') ?? undefined);
    const via = search.get('via');
    const holder = byId(parent?.id);
    const name =
      body instanceof FormData
        ? (body.get(DRIVE_FILE_PART) as File).name
        : (body as { name: string }).name;
    const file = body instanceof FormData ? (body.get(DRIVE_FILE_PART) as File) : undefined;
    const created = driveEntity(name, {
      kind: file ? 'file' : 'folder',
      contentType: file?.type || undefined,
      parentId: parent?.id,
      ownerId: parent?.ownerId ?? ME,
      permissions: holder?.access.permissions,
      via: via ? via.slice(via.indexOf(':') + 1) : undefined,
    });
    state.items.push({ ...created, providerId });
    return Response.json(result(created), { status: 201 });
  }

  function operate(item: DriveEntity, operation: string, body: unknown) {
    const index = state.items.indexOf(item);
    const change = (data: Partial<DriveItem>) => {
      state.items[index] = { ...item, data: { ...item.data, ...data } };
    };
    switch (operation) {
      case 'ancestors':
        return Response.json({
          ancestors: ancestorsOf(item).map(({ id, data }) => ({ id, name: data.name })),
        } satisfies DriveItemAncestors);
      case 'trash':
        change({ trashedAt: '2026-02-01T10:00:00.000Z' });
        return new Response(null, { status: 204 });
      case 'restore':
        change({ trashedAt: null });
        return new Response(null, { status: 204 });
      case 'copy': {
        const { parentId } = body as { parentId: string | null };
        const copy = {
          ...item,
          id: crypto.randomUUID(),
          parent: parentId ? { type: DRIVE_ITEM_TYPE_ID, id: parentId } : null,
        };
        state.items.push(copy);
        return Response.json({ id: copy.id }, { status: 201 });
      }
      case 'content':
        return new Response('hello', { headers: { 'content-type': 'text/plain' } });
      default:
        return notFound();
    }
  }

  function handleEntities(
    method: string,
    segments: string[],
    search: URLSearchParams,
    body: unknown,
  ) {
    const [providerId = '', , entityId, operations, operation] = segments;
    if (segments.length === 0 && method === 'GET') {
      return Response.json({
        providers,
        entities: list(search),
      } satisfies EntityList<DriveItem>);
    }
    if (segments.length === 1 && method === 'POST') return create(providerId, search, body);
    const item = byId(entityId);
    if (!item) return notFound();
    if (operations === 'operations' && operation) return operate(item, operation, body);
    const index = state.items.indexOf(item);
    if (method === 'PATCH') {
      const { name, root } = (body ?? {}) as { name?: string; root?: true };
      const parentId = search.get('parent');
      const parent: EntityPointer | null = root
        ? null
        : parentId
          ? { type: DRIVE_ITEM_TYPE_ID, id: parentId }
          : item.parent;
      const updated = { ...item, parent, data: { ...item.data, name: name ?? item.data.name } };
      state.items[index] = updated;
      return Response.json(result(updated));
    }
    if (method === 'DELETE') {
      state.items.splice(index, 1);
      return new Response(null, { status: 204 });
    }
    return Response.json(result(item));
  }

  async function handle(method: string, input: string, rawBody: unknown): Promise<Response> {
    const url = new URL(input, 'http://web.test');
    const body = typeof rawBody === 'string' ? (JSON.parse(rawBody) as unknown) : rawBody;
    sent.push({ method, path: url.pathname, search: url.searchParams, body });
    if (url.pathname === APP_PROTOCOL_PATHS.session) return Response.json(session(permissions));
    if (url.pathname === relayed(CORE_API_PATHS.launcher)) return Response.json({ entries: [] });
    if (url.pathname === relayed(CORE_API_PATHS.entityTypes)) {
      return Response.json({ types: [driveItemType] });
    }
    if (url.pathname === HANDLERS) return Response.json({ handlers } satisfies EntityHandlerList);
    if (url.pathname === KINDS) return Response.json({ kinds } satisfies EntityKindList);
    const template = templates[url.pathname];
    if (typeof template === 'number') {
      return Response.json({ error: { message: 'The app is unreachable.' } }, { status: template });
    }
    if (template !== undefined) {
      return new Response(`blank (${url.searchParams.get('locale')})`, {
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(template)}`,
        },
      });
    }
    if (url.pathname === ENTITIES || url.pathname.startsWith(`${ENTITIES}/`)) {
      const segments = url.pathname
        .slice(ENTITIES.length)
        .split('/')
        .filter(Boolean)
        .map(decodeURIComponent);
      return handleEntities(method, segments, url.searchParams, body);
    }
    return notFound();
  }

  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => handle(init?.method ?? 'GET', String(input), init?.body)),
  );

  /** What `uploadForm` posts with: the same fake core, answering at once. */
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
  const holder: { registry: AssistantRegistry | null } = { registry: null };
  render(
    <QueryClientProvider client={createQueryClient()}>
      <PlatformProvider>
        <AssistantProbe holder={holder} />
        <RouterProvider router={router} />
      </PlatformProvider>
    </QueryClientProvider>,
  );

  /** The requests made with `method`, to paths starting with `prefix`. */
  const requests = (method: string, prefix = '') =>
    sent.filter((request) => request.method === method && request.path.startsWith(prefix));

  /** What the page tells the platform's assistant, and runs when it asks. */
  const assistant = () => {
    if (!holder.registry) throw new Error('No assistant registry.');
    return holder.registry;
  };

  return { router, state, requests, assistant };
}

/** Where the relay reaches one item, or one of its operations. */
export function relayedItemPath(item: DriveEntity, operation?: string) {
  const ref = {
    type: DRIVE_ITEM_TYPE_ID,
    providerId: item.providerId,
    ownerId: item.ownerId,
    entityId: item.id,
  };
  return relayed(
    operation
      ? fillPath(CORE_API_PATHS.entityOperation, { ...ref, operation })
      : fillPath(CORE_API_PATHS.entity, ref),
  );
}
