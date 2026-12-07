import { MAX_STORED_FILE_BYTES } from '@ismou-workspace/contracts';
import { type PickedFile, toast } from '@ismou-workspace/ui';
import * as React from 'react';
import { createFolder, uploadFile } from '../../api/drive-items.api';
import { useMessages } from '../../translations';
import type { DriveMessages } from '../../translations/en';
import { type DriveDestination, folderRefOf } from '../items/drive-entity';
import { useRefreshDrive } from '../items/use-drive-items';

/** How many files go up at once: enough to fill the pipe, few enough to keep it fair. */
const PARALLEL_UPLOADS = 3;

export type UploadStatus = 'queued' | 'uploading' | 'done' | 'failed';

export interface Upload {
  id: string;
  name: string;
  contentType: string;
  size: number;
  /** Where it goes, for display: the folder's name. */
  destination: string;
  status: UploadStatus;
  /** From 0 to 1. */
  progress: number;
  /** Refused before going up: larger than the drive takes. */
  tooLarge?: boolean;
  /** Why the server refused it. */
  error?: string;
}

interface QueuedUpload {
  id: string;
  file: File;
  /** The folders to create (or reuse) under the destination, from a dropped folder. */
  folders: string[];
  destination: DriveDestination;
}

interface UploadsValue {
  uploads: readonly Upload[];
  /** Uploads files, recreating the folders they were dropped or picked in. */
  upload: (files: readonly PickedFile[], destination: DriveDestination) => void;
  /** Forgets the finished uploads (done or failed). */
  clearFinished: () => void;
  /** The list of uploads is open (the popover at the sidebar's foot); a failure opens it. */
  detailsOpen: boolean;
  setDetailsOpen: (open: boolean) => void;
}

/** Why an upload failed: too large for the drive, the server's reason, or that it failed. */
export function failureOf(
  upload: Pick<Upload, 'tooLarge' | 'error'>,
  t: DriveMessages['uploads'],
): string {
  if (upload.tooLarge) return t.tooLarge(MAX_STORED_FILE_BYTES / (1024 * 1024));
  return upload.error ?? t.failed;
}

const UploadsContext = React.createContext<UploadsValue | undefined>(undefined);

export function useUploads(): UploadsValue {
  const uploads = React.useContext(UploadsContext);
  if (!uploads) throw new Error('useUploads must be used inside UploadsProvider.');
  return uploads;
}

/**
 * The uploads of the session, whatever page they started from: they keep going while the
 * account browses elsewhere. Files go up a few at a time; a dropped folder is recreated first,
 * its subfolders once each.
 */
export function UploadsProvider({ children }: { children: React.ReactNode }) {
  const t = useMessages().uploads;
  const refresh = useRefreshDrive();
  const [uploads, setUploads] = React.useState<readonly Upload[]>([]);
  const queue = React.useRef<QueuedUpload[]>([]);
  const running = React.useRef(0);
  /** The folders made for each drop, by path, so siblings share them. */
  const createdFolders = React.useRef(new Map<string, Promise<DriveDestination>>());
  const [detailsOpen, setDetailsOpen] = React.useState(false);

  const update = React.useCallback((id: string, change: Partial<Upload>) => {
    setUploads((current) =>
      current.map((upload) => (upload.id === id ? { ...upload, ...change } : upload)),
    );
  }, []);

  /** A failure has no place of its own on screen: a toast says so, and the list opens. */
  const fail = React.useCallback(
    (failed: Pick<Upload, 'id' | 'name' | 'tooLarge' | 'error'>) => {
      update(failed.id, { status: 'failed', tooLarge: failed.tooLarge, error: failed.error });
      setDetailsOpen(true);
      // One toast for every failure: a dropped folder may fail many files at once.
      toast.error(t.uploadFailed(failed.name), {
        id: 'upload-failed',
        description: failureOf(failed, t),
        action: { label: t.details, onClick: () => setDetailsOpen(true) },
      });
    },
    [update, t],
  );

  /** The folder at `folders` below the destination, created once per drop. */
  const folderFor = React.useCallback(
    (
      dropId: string,
      destination: DriveDestination,
      folders: string[],
    ): Promise<DriveDestination> => {
      if (folders.length === 0) return Promise.resolve(destination);
      const key = `${dropId}/${folders.join('/')}`;
      let folder = createdFolders.current.get(key);
      if (!folder) {
        folder = folderFor(dropId, destination, folders.slice(0, -1)).then(async (holder) => {
          // A folder of that name already there takes the dropped one's content.
          const { entity } = await createFolder(holder, {
            name: folders.at(-1) ?? '',
            ifExists: 'reuse',
          });
          return {
            providerId: entity.providerId,
            folder: folderRefOf(entity),
            name: entity.data.name,
          };
        });
        createdFolders.current.set(key, folder);
      }
      return folder;
    },
    [],
  );

  const pump = React.useCallback(() => {
    while (running.current < PARALLEL_UPLOADS) {
      const next = queue.current.shift();
      if (!next) return;
      running.current += 1;
      update(next.id, { status: 'uploading' });
      const dropId = next.id.slice(0, next.id.indexOf(':'));
      folderFor(dropId, next.destination, next.folders)
        .then((destination) =>
          uploadFile(next.file, destination, {
            onProgress: (progress) => update(next.id, { progress }),
          }),
        )
        .then(
          () => update(next.id, { status: 'done', progress: 1 }),
          (error: unknown) =>
            fail({
              id: next.id,
              name: next.file.name,
              error: error instanceof Error ? error.message : undefined,
            }),
        )
        .finally(() => {
          running.current -= 1;
          void refresh();
          pump();
        });
    }
  }, [folderFor, refresh, update, fail]);

  const upload = React.useCallback(
    (files: readonly PickedFile[], destination: DriveDestination) => {
      const dropId = crypto.randomUUID();
      const added = files.map(({ file, folders }, index): Upload & { queued?: QueuedUpload } => {
        const id = `${dropId}:${index}`;
        const tooLarge = file.size > MAX_STORED_FILE_BYTES;
        const upload: Upload = {
          id,
          name: file.name,
          contentType: file.type,
          size: file.size,
          destination: folders.at(-1) ?? destination.name,
          status: tooLarge ? 'failed' : 'queued',
          progress: 0,
          tooLarge,
        };
        return tooLarge ? upload : { ...upload, queued: { id, file, folders, destination } };
      });
      for (const { queued } of added) if (queued) queue.current.push(queued);
      setUploads((current) => [...current, ...added.map(({ queued: _, ...upload }) => upload)]);
      for (const refused of added) {
        if (refused.status === 'failed') fail(refused);
      }
      pump();
    },
    [pump, fail],
  );

  const clearFinished = React.useCallback(() => {
    setUploads((current) =>
      current.filter((upload) => upload.status === 'queued' || upload.status === 'uploading'),
    );
  }, []);

  const value = React.useMemo(
    () => ({ uploads, upload, clearFinished, detailsOpen, setDetailsOpen }),
    [uploads, upload, clearFinished, detailsOpen],
  );
  return <UploadsContext.Provider value={value}>{children}</UploadsContext.Provider>;
}
