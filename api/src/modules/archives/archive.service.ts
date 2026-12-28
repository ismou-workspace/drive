import { randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { AppSession } from '@ismou-workspace/app-server';
import type { EntityGrantTarget } from '@ismou-workspace/contracts';
import {
  ARCHIVE_LIMITS,
  type ArchiveEntries,
  type ArchiveTicket,
  driveItemFamily,
} from '@ismou-workspace/drive-contracts';
import type { Logger } from '@ismou-workspace/server-kit';
import { HTTPException } from 'hono/http-exception';
import { ZipFile } from 'yazl';
import { fileSystemName, freeName, nameKey } from '../drive-items/drive-item-name';
import { eachZipEntry, openZip } from '../indexing/zip-reader';
import type { ArchiveCore, CoreItem } from './archive.core';

/** How long a ticket waits for its download. */
const TICKET_MS = 5 * 60 * 1000;
/** The largest `.zip` whose entries are listed. */
const MAX_LISTED_BYTES = 50 * 1024 * 1024;
const MAX_LISTED_ENTRIES = 500;
/** Where the names of what had no file to give are written. */
const MISSING = '_missing.txt';
/** A provider answering this to `content` has no file for it (a document of its own kind). */
const NO_FILE_STATUS = 415;

/** Whether compressing a file again would only cost time. */
const isCompressed = (file: CoreItem) =>
  ['photo', 'video', 'audio', 'archive', 'pdf'].includes(driveItemFamily(file.data)) ||
  /\.(docx|xlsx|pptx|odt|ods|odp)$/i.test(file.data.name);

interface Planned {
  path: string;
  /** `null`: a folder holding nothing. */
  file: CoreItem | null;
}

interface Ticket {
  accountId: string;
  name: string;
  entries: Planned[];
  expiresAt: number;
}

export interface ArchiveServiceOptions {
  core: ArchiveCore;
  logger: Logger;
}

const tooLarge = () =>
  new HTTPException(413, {
    message: `An archive holds ${ARCHIVE_LIMITS.files} files and ${ARCHIVE_LIMITS.bytes / 1024 ** 3} GB at most.`,
  });

/**
 * Folders downloaded as one `.zip`: what goes in is read first, through the core, so that any
 * source and any share will do; the download then streams it, one file at a time.
 */
export function createArchiveService({ core, logger }: ArchiveServiceOptions) {
  const tickets = new Map<string, Ticket>();

  /** A name free among those taken, as a file system takes it. */
  function claim(taken: Set<string>, wanted: string): string {
    const name = freeName(fileSystemName(wanted), taken);
    taken.add(nameKey(name));
    return name;
  }

  async function plan(session: AppSession, items: readonly CoreItem[]) {
    const entries: Planned[] = [];
    let files = 0;
    let bytes = 0;
    async function walk(item: CoreItem, folder: string, taken: Set<string>): Promise<void> {
      const path = `${folder}${claim(taken, item.data.name)}`;
      if (item.data.kind === 'file') {
        files += 1;
        bytes += item.data.size ?? 0;
        if (files > ARCHIVE_LIMITS.files || bytes > ARCHIVE_LIMITS.bytes) throw tooLarge();
        entries.push({ path, file: item });
        return;
      }
      const children = await core.children(session, item);
      if (children.length === 0) entries.push({ path: `${path}/`, file: null });
      const inside = new Set<string>();
      for (const child of children) await walk(child, `${path}/`, inside);
      // Folders are read one by one: a tree of empty ones ends too.
      if (entries.length > 2 * ARCHIVE_LIMITS.files) throw tooLarge();
    }
    const top = new Set<string>();
    for (const item of items) await walk(item, '', top);
    return { entries, files, bytes };
  }

  function prune(now: number): void {
    for (const [id, ticket] of tickets) if (ticket.expiresAt <= now) tickets.delete(id);
  }

  /** Writes the entries one after the other, each read only once the one before it is out. */
  async function write(
    zip: ZipFile,
    session: AppSession,
    entries: readonly Planned[],
    signal: AbortSignal,
  ) {
    const missing: string[] = [];
    let bytes = 0;
    // Sizes a provider didn't say are counted as they come.
    const counted = () =>
      new Transform({
        transform(chunk: Buffer, _encoding, done) {
          bytes += chunk.length;
          done(bytes > ARCHIVE_LIMITS.bytes ? tooLarge() : null, chunk);
        },
      });
    for (const { path, file } of entries) {
      if (!file) {
        zip.addEmptyDirectory(path);
        continue;
      }
      const response = await core.content(session, file, signal);
      if (response.status === NO_FILE_STATUS) {
        await response.body?.cancel();
        missing.push(path);
        continue;
      }
      if (!response.ok || !response.body) throw new Error(`${path}: ${response.status}`);
      const content = counted();
      zip.addReadStream(content, path, {
        mtime: new Date(file.updatedAt ?? Date.now()),
        compress: !isCompressed(file),
      });
      await pipeline(Readable.fromWeb(response.body), content, { signal });
    }
    if (missing.length > 0) zip.addBuffer(Buffer.from(`${missing.join('\n')}\n`), MISSING);
    zip.end();
  }

  return {
    async create(
      session: AppSession,
      targets: readonly EntityGrantTarget[],
    ): Promise<ArchiveTicket> {
      const items: CoreItem[] = [];
      for (const target of targets) items.push(await core.read(session, target));
      const { entries, files, bytes } = await plan(session, items);
      const [only] = items.length === 1 ? items : [];
      const name =
        only?.data.kind === 'folder'
          ? `${fileSystemName(only.data.name)}.zip`
          : `Drive-${new Date().toISOString().slice(0, 10)}.zip`;
      const now = Date.now();
      prune(now);
      const id = randomUUID();
      tickets.set(id, {
        accountId: session.account.id,
        name,
        entries,
        expiresAt: now + TICKET_MS,
      });
      return { id, name, files, bytes };
    },

    /** The `.zip` of a ticket, once, for the account that asked for it. */
    open(session: AppSession, id: string): { name: string; body: Readable } {
      prune(Date.now());
      const ticket = tickets.get(id);
      if (!ticket || ticket.accountId !== session.account.id) {
        throw new HTTPException(404, { message: 'This download expired: ask for it again.' });
      }
      tickets.delete(id);
      const zip = new ZipFile();
      const body = zip.outputStream as Readable;
      // A file failing breaks the download: a short archive looking whole would be worse.
      const fail = (error: unknown) => {
        logger.warn({ err: error }, 'An archive stopped half-way.');
        body.destroy(error instanceof Error ? error : new Error('The archive failed.'));
      };
      zip.on('error', fail);
      // Nobody reading any more: stop reading the files.
      const abandoned = new AbortController();
      body.on('close', () => abandoned.abort());
      write(zip, session, ticket.entries, abandoned.signal).catch((error) => {
        if (!abandoned.signal.aborted) fail(error);
      });
      return { name: ticket.name, body };
    },

    /** What a `.zip` holds, whoever provides it. */
    async entries(session: AppSession, target: EntityGrantTarget): Promise<ArchiveEntries> {
      const item = await core.read(session, target);
      if (item.data.kind !== 'file' || !/\.zip$/i.test(item.data.name)) {
        throw new HTTPException(415, { message: 'Only a .zip file says what it holds.' });
      }
      if ((item.data.size ?? 0) > MAX_LISTED_BYTES) {
        throw new HTTPException(413, { message: 'This file is too large to look into.' });
      }
      const response = await core.content(session, item);
      if (!response.ok) throw new HTTPException(502, { message: 'The file could not be read.' });
      const entries: ArchiveEntries['entries'] = [];
      let total = 0;
      try {
        const zip = await openZip(Buffer.from(await response.arrayBuffer()));
        await eachZipEntry(zip, (entry) => {
          if (entry.fileName.endsWith('/')) return;
          total += 1;
          if (entries.length < MAX_LISTED_ENTRIES) {
            entries.push({ path: entry.fileName, size: entry.uncompressedSize });
          }
        });
      } catch {
        throw new HTTPException(415, { message: 'This file is not a .zip that can be read.' });
      }
      return { entries, total };
    },
  };
}

export type ArchiveService = ReturnType<typeof createArchiveService>;
