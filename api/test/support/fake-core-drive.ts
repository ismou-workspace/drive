import type { Entity, ProviderSummary } from '@ismou-workspace/contracts';
import type { DriveItem } from '@ismou-workspace/drive-contracts';
import { Hono } from 'hono';
import { ADA } from './drive-test-app';

export interface FakeItem {
  providerId?: string;
  id: string;
  parent?: string;
  name: string;
  /** A file's bytes; a folder has none. A status: what its content answers. */
  content?: string | Uint8Array | number | 'breaks';
  size?: number | null;
}

const summary = (id: string): ProviderSummary => ({
  id,
  name: id,
  url: `http://${id}.localhost`,
  iconUrl: `http://${id}.localhost/icon`,
  operations: ['list', 'read'],
  available: true,
  consented: true,
  external: id !== 'drive',
  active: true,
  writable: true,
});

/** The core's entity routes over a tree held in memory, as an app's server calls them. */
export function fakeCoreDrive(items: readonly FakeItem[]) {
  const sizeOf = ({ content, size }: FakeItem) => {
    if (size !== undefined) return size;
    return typeof content === 'string' ? content.length : (content as Uint8Array)?.length;
  };
  const entityOf = (item: FakeItem): Entity => ({
    type: 'drive.item',
    providerId: item.providerId ?? 'drive',
    ownerId: ADA,
    id: item.id,
    parent: item.parent ? { type: 'drive.item', id: item.parent } : null,
    url: null,
    createdAt: null,
    updatedAt: '2026-01-02T03:04:05.000Z',
    place: null,
    access: { permissions: ['read'], via: null },
    data: {
      kind: item.content === undefined ? 'folder' : 'file',
      name: item.name,
      contentType: item.content === undefined ? null : 'application/octet-stream',
      size: item.content === undefined ? 0 : (sizeOf(item) ?? null),
      width: null,
      height: null,
      durationMs: null,
      hasThumbnail: false,
      contents: null,
      covers: [],
      version: null,
      contentChangedAt: null,
      trashedAt: null,
      inTrash: false,
      deletesAt: null,
      createdBy: { accountId: ADA, appId: 'drive' },
    } satisfies DriveItem,
  });
  const find = (id: string) => items.find((item) => item.id === id);

  return new Hono()
    .get('/api/entities/:type', (context) => {
      const folder = context.req.query('folder');
      const only = context.req.query('only') ?? 'drive';
      return context.json({
        providers: [summary(only)],
        entities: items
          .filter((item) => item.parent === folder && (item.providerId ?? 'drive') === only)
          .map(entityOf),
      });
    })
    .get('/api/entities/:type/:providerId/:ownerId/:id', (context) => {
      const item = find(context.req.param('id'));
      if (!item) return context.json({ error: { message: 'No.' } }, 404);
      return context.json({
        provider: summary(item.providerId ?? 'drive'),
        entity: entityOf(item),
      });
    })
    .get('/api/entities/:type/:providerId/:ownerId/:id/operations/content', (context) => {
      const content = find(context.req.param('id'))?.content;
      if (typeof content === 'number') return new Response(null, { status: content });
      if (content === 'breaks') {
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('half'));
              controller.error(new Error('Lost.'));
            },
          }),
        );
      }
      return new Response(content as string);
    });
}
