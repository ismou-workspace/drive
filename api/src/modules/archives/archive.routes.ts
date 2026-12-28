import { Readable } from 'node:stream';
import type { RequirePermissions } from '@ismou-workspace/app-server';
import { EntityGrantTargetSchema, typePermission } from '@ismou-workspace/contracts';
import {
  type ArchiveEntries,
  ArchiveRequestSchema,
  type ArchiveTicket,
  DRIVE_API_PATHS,
  DRIVE_ITEM_TYPE_ID,
} from '@ismou-workspace/drive-contracts';
import { validate } from '@ismou-workspace/server-kit';
import { Hono } from 'hono';
import type { ArchiveService } from './archive.service';

export interface ArchiveRoutesOptions {
  archives: ArchiveService;
  requirePermissions: RequirePermissions;
}

export function createArchiveRoutes({ archives, requirePermissions }: ArchiveRoutesOptions) {
  const readItems = requirePermissions(typePermission(DRIVE_ITEM_TYPE_ID, 'read'));

  return new Hono()
    .post(
      DRIVE_API_PATHS.archives,
      readItems,
      validate('json', ArchiveRequestSchema),
      async (context) => {
        const { items } = context.req.valid('json');
        const ticket = await archives.create(context.get('appSession'), items);
        return context.json(ticket satisfies ArchiveTicket);
      },
    )
    .get(DRIVE_API_PATHS.archive, readItems, (context) => {
      const { name, body } = archives.open(context.get('appSession'), context.req.param('id'));
      return new Response(Readable.toWeb(body) as ReadableStream, {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
          'Cache-Control': 'private, no-store',
        },
      });
    })
    .post(
      DRIVE_API_PATHS.archiveEntries,
      readItems,
      validate('json', EntityGrantTargetSchema),
      async (context) => {
        const target = context.req.valid('json');
        const entries = await archives.entries(context.get('appSession'), target);
        return context.json(entries satisfies ArchiveEntries);
      },
    );
}
