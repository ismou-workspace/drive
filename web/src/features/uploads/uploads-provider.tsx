import { invalidateEntities, useUndoable } from '@ismou-workspace/app-react';
import { MAX_STORED_FILE_BYTES } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useLocale } from '@ismou-workspace/translations/react';
import { Button, ImportTracker, type PickedFile } from '@ismou-workspace/ui';
import { kindOf } from '@ismou-workspace/ui/brand/kind-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createFolder, trashItem, uploadFile } from '../../api/drive-items.api';
import { useMessages } from '../../translations';
import { type Destination, type DriveEntity, refOf } from '../items/drive-entity';
import { formatBytes } from '../items/drive-labels';

/** How many files go up at once: enough to fill the pipe, few enough to keep it fair. */
const PARALLEL_UPLOADS = 3;

export interface Upload {
  id: string;
  name: string;
  contentType: string;
  size: number;
  /** Where it goes, for display: the folder's name. */
  folder: string;
  status: 'queued' | 'uploading' | 'done' | 'failed';
  /** From 0 to 1. */
  progress: number;
  error?: string;
}

interface Queued {
  id: string;
  drop: string;
  file: File;
  /** The folders to make (or reuse) under the destination, from a dropped folder. */
  folders: string[];
  destination: Destination;
}

interface UploadsValue {
  uploads: readonly Upload[];
  /** Uploads files, making again the folders they were dropped or picked in. */
  upload: (files: readonly PickedFile[], destination: Destination) => void;
  clearFinished: () => void;
}

const UploadsContext = createContext<UploadsValue | undefined>(undefined);

export function useUploads(): UploadsValue {
  const uploads = use(UploadsContext);
  if (!uploads) throw new Error('useUploads must be used inside UploadsProvider.');
  return uploads;
}

/** The uploads of the session: they keep going while the account browses elsewhere. */
export function UploadsProvider({ children }: { children: ReactNode }) {
  const t = useMessages();
  const client = useQueryClient();
  const { done } = useUndoable();
  const [uploads, setUploads] = useState<readonly Upload[]>([]);
  const queue = useRef<Queued[]>([]);
  const running = useRef(0);
  /** The folders made for each drop, by path, so siblings share them. */
  const folders = useRef(new Map<string, Promise<Destination>>());
  /** What went up since the queue was last empty: what the toast's Undo takes back. */
  const arrived = useRef<DriveEntity[]>([]);

  const refresh = useCallback(() => invalidateEntities(client, DRIVE_ITEM_TYPE_ID), [client]);
  const update = useCallback((id: string, change: Partial<Upload>) => {
    setUploads((current) => current.map((one) => (one.id === id ? { ...one, ...change } : one)));
  }, []);

  /** The folder at `path` below the destination, made once per drop. */
  const folderFor = useCallback(
    (drop: string, destination: Destination, path: string[]): Promise<Destination> => {
      const name = path.at(-1);
      if (name === undefined) return Promise.resolve(destination);
      const key = `${drop}/${path.join('/')}`;
      let folder = folders.current.get(key);
      if (!folder) {
        folder = folderFor(drop, destination, path.slice(0, -1)).then(async (holder) => {
          // A folder of that name already there takes the dropped one's content.
          const made = await createFolder(holder, { name, ifExists: 'reuse' });
          return { providerId: made.providerId, folder: refOf(made), name: made.data.name };
        });
        folders.current.set(key, folder);
      }
      return folder;
    },
    [],
  );

  const settle = useCallback(() => {
    if (running.current > 0 || queue.current.length > 0 || arrived.current.length === 0) return;
    const sent = arrived.current;
    arrived.current = [];
    done({
      message: t.toasts.uploaded(sent.length),
      undo: async () => {
        await Promise.all(sent.map(trashItem));
        await refresh();
      },
    });
  }, [done, refresh, t]);

  const pump = useCallback(() => {
    while (running.current < PARALLEL_UPLOADS) {
      const next = queue.current.shift();
      if (!next) return;
      running.current += 1;
      update(next.id, { status: 'uploading' });
      folderFor(next.drop, next.destination, next.folders)
        .then((destination) =>
          uploadFile(next.file, destination, {
            onProgress: (progress) => update(next.id, { progress }),
          }),
        )
        .then(
          (made) => {
            arrived.current.push(made);
            update(next.id, { status: 'done', progress: 1 });
          },
          (error: unknown) =>
            update(next.id, {
              status: 'failed',
              error: error instanceof Error ? error.message : t.uploads.failed,
            }),
        )
        .finally(() => {
          running.current -= 1;
          void refresh();
          pump();
          settle();
        });
    }
  }, [folderFor, refresh, update, settle, t]);

  const upload = useCallback(
    (files: readonly PickedFile[], destination: Destination) => {
      const drop = crypto.randomUUID();
      const added = files.map(({ file, folders: path }, index): Upload => {
        const id = `${drop}:${index}`;
        const tooLarge = file.size > MAX_STORED_FILE_BYTES;
        if (!tooLarge) queue.current.push({ id, drop, file, folders: path, destination });
        return {
          id,
          name: file.name,
          contentType: file.type,
          size: file.size,
          folder: path.at(-1) ?? destination.name,
          status: tooLarge ? 'failed' : 'queued',
          progress: 0,
          ...(tooLarge && { error: t.uploads.tooLarge(MAX_STORED_FILE_BYTES / (1024 * 1024)) }),
        };
      });
      setUploads((current) => [...current, ...added]);
      pump();
    },
    [pump, t],
  );

  const clearFinished = useCallback(() => {
    setUploads((current) =>
      current.filter((one) => one.status === 'queued' || one.status === 'uploading'),
    );
  }, []);

  const going = uploads.some((one) => one.status === 'queued' || one.status === 'uploading');
  useEffect(() => {
    if (!going) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [going]);

  return <UploadsContext value={{ uploads, upload, clearFinished }}>{children}</UploadsContext>;
}

/** The pill above the bar while files go up, and how it ended. */
export function UploadsTracker() {
  const t = useMessages();
  const locale = useLocale();
  const { uploads, clearFinished } = useUploads();
  const failed = uploads.some((one) => one.status === 'failed');

  const detail = (one: Upload) => {
    const size = formatBytes(one.size, t, locale);
    if (one.status === 'queued') return t.uploads.waiting(one.folder);
    if (one.status === 'uploading') {
      const percent = new Intl.NumberFormat(locale, { style: 'percent' }).format(one.progress);
      return t.uploads.progress(percent, size, one.folder);
    }
    return t.uploads.uploaded(size, one.folder);
  };

  return (
    <ImportTracker
      files={uploads.map((one) => ({
        id: one.id,
        name: one.name,
        kind: kindOf(one.contentType, one.name),
        progress: one.status === 'done' ? 100 : Math.min(99, one.progress * 100),
        detail: detail(one),
        ...(one.error !== undefined && { error: one.error }),
      }))}
      footer={
        <>
          {failed && <p className="mr-auto text-grey text-small">{t.uploads.retryHint}</p>}
          <Button size="small" variant="white" onClick={clearFinished}>
            {t.uploads.clear}
          </Button>
        </>
      }
    />
  );
}
