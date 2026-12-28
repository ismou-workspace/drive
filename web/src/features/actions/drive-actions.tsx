import {
  deleteEntityShare,
  describeSourceMove,
  EntityShareDialog,
  entityKey,
  entityTarget,
  invalidateEntities,
  useAppSession,
  useEntityTypes,
  useGivenShares,
  useUndoable,
} from '@ismou-workspace/app-react';
import type { EntityKind } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useLocale } from '@ismou-workspace/translations/react';
import { Button, Dialog, type PickedFile, useFilePicker } from '@ismou-workspace/ui';
import { ApiError, navigateToUrl } from '@ismou-workspace/web-kit';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, lazy, type ReactNode, Suspense, use, useState } from 'react';
import { useNavigate } from 'react-router';
import { archiveUrl, createArchive } from '../../api/drive.api';
import {
  contentUrl,
  createFile,
  createFolder,
  deleteItem,
  moveItem,
  readItem,
  renameItem,
  replaceContent,
  restoreItem,
  restoreVersion,
  trashItem,
} from '../../api/drive-items.api';
import { useMessages } from '../../translations';
import {
  type Destination,
  type DriveEntity,
  folderPath,
  isFolder,
  refOf,
} from '../items/drive-entity';
import { useNames, usePreferences, useProviders } from '../items/use-drive-lists';
import { useUploads } from '../uploads/uploads-provider';
import { useOpener } from '../views/use-opener';
import { type Confirm, ConfirmDialog } from './confirm-dialog';
import { CreateDialog } from './create-dialog';
import { DetailsDialog } from './details-dialog';
import { EmptyTrashDialog } from './empty-trash-dialog';
import { FileZone } from './file-zone';
import { MoveDialog } from './move-dialog';
import { isTaken, withFreeName } from './names';
import { RenameDialog } from './rename-dialog';
import { ReplaceDialog } from './replace-dialog';
import { copyAcross, copyWithin, moveAcross, moveWithin, parentOf, sameSpace } from './transfer';

const VersionsDialog = lazy(() => import('./versions-dialog'));

type Open =
  | { kind: 'rename' | 'replace' | 'versions'; item: DriveEntity }
  | { kind: 'move'; items: DriveEntity[]; initial?: Destination }
  | { kind: 'details' | 'share'; items: DriveEntity[] }
  | { kind: 'create'; of: EntityKind | null; destination: Destination | null }
  | { kind: 'upload'; destination: Destination }
  | { kind: 'empty'; items: DriveEntity[]; sources: string[] }
  | { kind: 'confirm'; ask: Confirm };

export interface Clipboard {
  items: DriveEntity[];
  cut: boolean;
}

export interface DriveActions {
  clipboard: Clipboard | null;
  cut: (items: DriveEntity[]) => void;
  copy: (items: DriveEntity[]) => void;
  paste: (to: Destination) => void;
  trash: (items: DriveEntity[]) => Promise<void>;
  restore: (items: DriveEntity[]) => Promise<void>;
  /** Asks first. */
  destroy: (items: DriveEntity[]) => void;
  leave: (item: DriveEntity) => void;
  emptyTrash: (items: DriveEntity[]) => void;
  rename: (item: DriveEntity) => void;
  replace: (item: DriveEntity) => void;
  versions: (item: DriveEntity) => void;
  details: (items: DriveEntity[]) => void;
  share: (items: DriveEntity[]) => void;
  /** The dialog of where to. */
  move: (items: DriveEntity[]) => void;
  /** Dropped there: moved at once, unless it leaves its space. */
  moveTo: (items: DriveEntity[], to: Destination) => void;
  duplicate: (items: DriveEntity[]) => void;
  copyToDrive: (items: DriveEntity[]) => void;
  download: (items: DriveEntity[]) => Promise<void>;
  /** A thing of another app, or a folder (`null`). */
  create: (kind: EntityKind | null, destination: Destination | null) => void;
  upload: (files: readonly PickedFile[], destination: Destination) => void;
  uploadDialog: (destination: Destination) => void;
  /** Where new things go without an open folder. */
  home: () => Destination;
}

const ActionsContext = createContext<DriveActions | undefined>(undefined);

export function useDriveActions(): DriveActions {
  const actions = use(ActionsContext);
  if (!actions) throw new Error('useDriveActions must be used inside DriveActionsProvider.');
  return actions;
}

function LeaveText({ owner }: { owner: string }) {
  const t = useMessages();
  const names = useNames([owner]);
  return <p>{t.leave.text(names(owner) ?? t.frame.someone)}</p>;
}

export function DriveActionsProvider({ children }: { children: ReactNode }) {
  const t = useMessages();
  const locale = useLocale();
  const { account } = useAppSession();
  const client = useQueryClient();
  const navigate = useNavigate();
  const { done } = useUndoable();
  const { sources, providers } = useProviders();
  const { newFilesIn } = usePreferences();
  const uploads = useUploads();
  const opener = useOpener();
  const given = useGivenShares(DRIVE_ITEM_TYPE_ID);
  const definition = useEntityTypes()?.get(DRIVE_ITEM_TYPE_ID);
  const [open, setOpen] = useState<Open>();
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  const [downloading, setDownloading] = useState(false);

  const close = () => setOpen(undefined);
  const refresh = () => invalidateEntities(client, DRIVE_ITEM_TYPE_ID);
  const say = (message: string, undo?: () => Promise<unknown>) =>
    done({
      message,
      ...(undo && {
        undo: async () => {
          await undo();
          await refresh();
        },
      }),
    });
  const named = (items: DriveEntity[]) => [items.length, items[0]?.data.name ?? ''] as const;

  /** Each in turn: what worked is said and can be taken back, the first failure is said too. */
  async function each<T>(
    items: DriveEntity[],
    act: (item: DriveEntity) => Promise<T>,
  ): Promise<{ done: DriveEntity[]; results: T[]; error?: unknown }> {
    const worked: DriveEntity[] = [];
    const results: T[] = [];
    let error: unknown;
    for (const item of items) {
      try {
        results.push(await act(item));
        worked.push(item);
      } catch (failure) {
        error ??= failure;
      }
    }
    await refresh();
    return { done: worked, results, ...(error !== undefined && { error }) };
  }

  const failed = () => say(t.toasts.failed);

  async function trash(items: DriveEntity[]) {
    const result = await each(items, trashItem);
    if (result.done.length > 0) {
      say(t.toasts.trashed(...named(result.done)), () => Promise.all(result.done.map(restoreItem)));
    }
    if (result.error !== undefined) failed();
  }

  /** A folder still in the trash holds it: that one is offered first. */
  async function offerFolder(item: DriveEntity) {
    const parent = item.parent;
    if (!parent) return failed();
    try {
      const { entity } = await readItem({ ...refOf(item), id: parent.id });
      setOpen({
        kind: 'confirm',
        ask: {
          title: t.trash.folderAlsoTitle(entity.data.name),
          cancel: t.common.cancel,
          confirm: t.trash.restoreFolder,
          run: () => restore([entity, item]),
        },
      });
    } catch {
      failed();
    }
  }

  async function restore(items: DriveEntity[]) {
    const result = await each(items, restoreItem);
    if (result.done.length > 0) {
      say(t.toasts.restored(...named(result.done)), () => Promise.all(result.done.map(trashItem)));
    }
    if (result.error === undefined) return;
    const held = items.find((item) => !result.done.includes(item));
    if (result.error instanceof ApiError && result.error.status === 409 && held) {
      await offerFolder(held);
    } else failed();
  }

  function destroy(items: DriveEntity[]) {
    setOpen({
      kind: 'confirm',
      ask: {
        title: t.remove.title(...named(items)),
        text: t.remove.text,
        cancel: t.remove.keep,
        confirm: t.remove.delete,
        danger: true,
        run: async () => {
          const result = await each(items, deleteItem);
          if (result.done.length > 0) say(t.toasts.deleted);
          if (result.error !== undefined) failed();
        },
      },
    });
  }

  function leave(item: DriveEntity) {
    setOpen({
      kind: 'confirm',
      ask: {
        title: t.leave.title(item.data.name),
        text: <LeaveText owner={item.ownerId} />,
        cancel: t.leave.keep,
        confirm: t.leave.leave,
        danger: true,
        run: async () => {
          try {
            await deleteEntityShare(entityTarget(item), account.id);
            say(t.toasts.left(item.data.name));
          } catch {
            failed();
          }
          await refresh();
        },
      },
    });
  }

  /** "View": the folder that holds it now. */
  const show = (item: DriveEntity) =>
    void navigate(
      isFolder(item)
        ? folderPath(refOf(item))
        : item.parent
          ? folderPath({ ...refOf(item), id: item.parent.id })
          : '/my-drive',
    );

  async function moveWithinSpace(items: DriveEntity[], to: Destination) {
    const before = new Map(items.map((item) => [item, parentOf(item)]));
    const result = await each(items, (item) => moveWithin(item, to));
    if (result.done.length > 0) {
      say(t.toasts.moved(...named(result.done), to.name), () =>
        Promise.all(result.done.map((item) => moveItem(item, before.get(item) ?? null))),
      );
    }
    if (result.error !== undefined) {
      if (isTaken(result.error)) say(t.names.taken);
      else failed();
    }
  }

  /** Copies to another source or owner. A short copy is said, and nothing is deleted. */
  async function copyTo(items: DriveEntity[], to: Destination) {
    if (items.every((item) => sameSpace(item, to, account.id))) {
      const result = await each(items, async (item) => {
        const { id } = await copyWithin(item, to.folder?.id ?? null);
        return (await readItem({ ...refOf(item), id })).entity;
      });
      if (result.done.length > 0) {
        say(t.toasts.copied, () => Promise.all(result.results.map(trashItem)));
      }
      if (result.error !== undefined) failed();
      return;
    }
    try {
      const copied = await copyAcross(items, to);
      await refresh();
      if (copied.error !== undefined) return failed();
      say(t.toasts.copied, () => Promise.all(copied.copies.map(trashItem)));
    } catch (error) {
      say(
        error instanceof Error && error.name === 'CopyTooLargeError'
          ? t.move.tooLarge(1000)
          : t.toasts.failed,
      );
    }
  }

  async function moveAway(items: DriveEntity[], to: Destination) {
    const undos: (() => Promise<void>)[] = [];
    const moved: DriveEntity[] = [];
    for (const item of items) {
      const result = await moveAcross(item, to);
      if (result.status === 'moved') {
        moved.push(item);
        if (result.undo) undos.push(result.undo);
        continue;
      }
      await refresh();
      if (result.status === 'partial') {
        const { copy } = result;
        setOpen({
          kind: 'confirm',
          ask: {
            title: t.toasts.notMoved(item.data.name, result.copied, result.total),
            cancel: t.common.close,
            confirm: t.toasts.view,
            run: () => {
              if (copy) show(copy);
            },
          },
        });
      } else failed();
      break;
    }
    await refresh();
    if (moved.length > 0) {
      say(t.toasts.moved(...named(moved), to.name), () => Promise.all(undos.map((undo) => undo())));
    }
  }

  /** What a move to another source loses, said before. */
  function askMoveAway(items: DriveEntity[], to: Destination) {
    const [first] = items;
    if (!first) return;
    const names = [
      ...new Set(
        items.flatMap((item) => (given.get(entityKey(item)) ?? []).map((one) => one.name)),
      ),
    ];
    const lost = definition
      ? describeSourceMove(definition, first, {
          locale,
          kept: definition.lostInMove.map(({ field }) => field),
          shares: names.length > 0 ? t.move.losesShares(names.join(', ')) : null,
        })
      : [];
    const versions = items.reduce(
      (sum, item) => sum + Math.max(0, (item.data.version ?? 1) - 1),
      0,
    );
    if (versions > 0) lost.push(t.move.losesVersions(versions));
    if (items.some((item) => item.data.contentType?.startsWith('application/vnd.google-apps'))) {
      lost.push(t.move.losesGoogle);
    }
    setOpen({
      kind: 'confirm',
      ask: {
        title: t.move.confirmTitle(...named(items), to.name),
        text: (
          <>
            <p>{t.move.confirmText}</p>
            {lost.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </>
        ),
        cancel: t.move.keepHere,
        confirm: t.move.move,
        run: () => void moveAway(items, to),
      },
    });
  }

  function moveTo(items: DriveEntity[], to: Destination) {
    const moving = items.filter(
      (item) =>
        !(item.providerId === to.providerId && parentOf(item) === (to.folder?.id ?? null)) &&
        item.id !== to.folder?.id,
    );
    if (moving.length === 0) return;
    if (moving.every((item) => sameSpace(item, to, account.id))) {
      void moveWithinSpace(moving, to);
    } else setOpen({ kind: 'move', items: moving, initial: to });
  }

  function paste(to: Destination) {
    if (!clipboard) return;
    const { items, cut } = clipboard;
    if (!cut) return void copyTo(items, to);
    setClipboard(null);
    if (items.every((item) => sameSpace(item, to, account.id))) void moveWithinSpace(items, to);
    else askMoveAway(items, to);
  }

  async function duplicate(items: DriveEntity[]) {
    const result = await each(items, async (item) => {
      const { id } = await copyWithin(item, parentOf(item));
      return (await readItem({ ...refOf(item), id })).entity;
    });
    if (result.done.length > 0) {
      say(t.toasts.copied, () => Promise.all(result.results.map(trashItem)));
    }
    if (result.error !== undefined) failed();
  }

  /** The top of the account's own drive, where new files go by default. */
  function home(): Destination {
    const chosen = providers.get(newFilesIn) ? newFilesIn : 'drive';
    return { providerId: chosen, folder: null, name: t.labels.myDrive };
  }

  async function download(items: DriveEntity[]) {
    const [first, ...rest] = items;
    if (!first) return;
    if (rest.length === 0 && !isFolder(first)) {
      const link = document.createElement('a');
      link.href = contentUrl(first);
      link.download = first.data.name;
      link.click();
      return;
    }
    setDownloading(true);
    try {
      const ticket = await createArchive(items.map(entityTarget));
      navigateToUrl(archiveUrl(ticket.id));
    } catch (error) {
      say(
        error instanceof ApiError && error.status === 413 ? t.download.tooLarge : t.toasts.failed,
      );
    }
    setDownloading(false);
  }

  const picker = useFilePicker({
    onPick: (files) => {
      if (open?.kind === 'upload') uploads.upload(files, open.destination);
      close();
    },
  });

  const actions: DriveActions = {
    clipboard,
    cut: (items) => {
      setClipboard({ items, cut: true });
      say(t.toasts.cut(...named(items)));
    },
    copy: (items) => {
      setClipboard({ items, cut: false });
      say(t.toasts.copiedToClipboard(...named(items)));
    },
    paste,
    trash,
    restore,
    destroy,
    leave,
    emptyTrash: (items) =>
      setOpen({
        kind: 'empty',
        items,
        sources: sources
          .filter(
            (source) =>
              source.providerId !== 'drive' &&
              items.some((item) => item.providerId === source.providerId),
          )
          .map((source) => source.name),
      }),
    rename: (item) => setOpen({ kind: 'rename', item }),
    replace: (item) => setOpen({ kind: 'replace', item }),
    versions: (item) => setOpen({ kind: 'versions', item }),
    details: (items) => setOpen({ kind: 'details', items }),
    share: (items) => setOpen({ kind: 'share', items }),
    move: (items) => setOpen({ kind: 'move', items }),
    moveTo,
    duplicate: (items) => void duplicate(items),
    copyToDrive: (items) => void copyTo(items, { ...home(), providerId: 'drive' }),
    download,
    create: (of, destination) => setOpen({ kind: 'create', of, destination }),
    upload: (files, destination) => uploads.upload(files, destination),
    uploadDialog: (destination) => setOpen({ kind: 'upload', destination }),
    home,
  };

  function destinations(chosen: Destination | null): Destination[] {
    if (chosen) return [chosen];
    const writable = sources.filter((source) => {
      const provider = providers.get(source.providerId);
      return provider?.available && provider.writable;
    });
    const first = home().providerId;
    return writable
      .map((source) => ({
        providerId: source.providerId,
        ...(source.placeId && { placeId: source.placeId }),
        folder: null,
        name: source.providerId === 'drive' ? t.labels.myDrive : source.name,
      }))
      .toSorted((a, b) => Number(b.providerId === first) - Number(a.providerId === first));
  }

  async function createThing(name: string, to: Destination, template: File | null) {
    let made: DriveEntity;
    if (!template) {
      made = await withFreeName(name, (free) => createFolder(to, { name: free }));
    } else {
      const extension = /\.[^.]+$/.exec(template.name)?.[0] ?? '';
      made = await createFile(
        to,
        new File([template], `${name}${extension}`, { type: template.type }),
      );
    }
    await refresh();
    say(t.toasts.created(made.data.name), () => trashItem(made));
    opener.open(made);
  }

  const shareText = (items: DriveEntity[]) => {
    const [first] = items;
    if (items.length > 1) return t.share.many;
    if (!first) return '';
    if (isFolder(first)) return t.share.folder;
    return first.parent && given.has(entityKey({ ...first, id: first.parent.id }))
      ? t.share.file
      : t.share.plain;
  };

  return (
    <ActionsContext value={actions}>
      {children}
      {open?.kind === 'rename' && (
        <RenameDialog
          item={open.item}
          onClose={close}
          rename={async (item, name) => {
            await renameItem(item, name);
            await refresh();
            say(t.toasts.renamed, () => renameItem(item, item.data.name));
          }}
        />
      )}
      {open?.kind === 'replace' && (
        <ReplaceDialog
          item={open.item}
          onClose={close}
          replace={async (item, file) => {
            const { version } = await replaceContent(item, file);
            await refresh();
            const before = item.data.version;
            say(
              t.toasts.replaced(item.data.name, version),
              before === null ? undefined : () => restoreVersion(item, before),
            );
          }}
        />
      )}
      {open?.kind === 'versions' && (
        <Suspense fallback={null}>
          <VersionsDialog
            item={open.item}
            onClose={close}
            {...(open.item.access.permissions.includes('write') && {
              onRestore: async (version: number) => {
                const before = open.item.data.version;
                try {
                  const result = await restoreVersion(open.item, version);
                  await refresh();
                  say(
                    t.toasts.replaced(open.item.data.name, result.version),
                    before === null ? undefined : () => restoreVersion(open.item, before),
                  );
                } catch {
                  failed();
                }
              },
            })}
          />
        </Suspense>
      )}
      {open?.kind === 'move' && (
        <MoveDialog
          items={open.items}
          {...(open.initial && { initial: open.initial })}
          onClose={close}
          move={(to) => void moveWithinSpace(open.items, to)}
          copy={(to) => void copyTo(open.items, to)}
          moveInstead={(to) => askMoveAway(open.items, to)}
        />
      )}
      {open?.kind === 'details' && (
        <DetailsDialog
          items={open.items}
          onClose={close}
          {...(open.items.every((item) => item.access.permissions.includes('share')) && {
            onShare: () => actions.share(open.items),
          })}
          onDownload={() => void download(open.items)}
          {...(open.items[0]?.access.permissions.includes('write') && {
            onRename: () => open.items[0] && actions.rename(open.items[0]),
            onVersions: () => open.items[0] && actions.versions(open.items[0]),
          })}
          onOpen={() => {
            close();
            if (open.items[0]) opener.open(open.items[0]);
          }}
        />
      )}
      {open?.kind === 'share' && (
        <EntityShareDialog
          open
          onClose={() => {
            close();
            void refresh();
          }}
          title={
            open.items.length > 1
              ? t.share.titleMany(open.items.length)
              : t.share.title(open.items[0]?.data.name ?? '')
          }
          text={shareText(open.items)}
          targets={open.items.map(entityTarget)}
          onLeft={() => void refresh()}
        />
      )}
      {open?.kind === 'create' && (
        <CreateDialog
          kind={open.of}
          destinations={destinations(open.destination)}
          onClose={close}
          create={createThing}
        />
      )}
      {open?.kind === 'upload' && (
        <Dialog
          open
          onClose={close}
          title={t.create.uploadTitle}
          actions={<Button onClick={close}>{t.common.cancel}</Button>}
        >
          <FileZone
            where={
              open.destination.folder
                ? t.uploads.where(open.destination.name)
                : t.uploads.whereDrive
            }
            onFiles={(files) => {
              uploads.upload(files, open.destination);
              close();
            }}
          >
            <Button variant="ink" onClick={picker.open}>
              {t.create.uploadFiles}
            </Button>
          </FileZone>
        </Dialog>
      )}
      {open?.kind === 'empty' && (
        <EmptyTrashDialog
          items={open.items}
          sources={open.sources}
          onClose={close}
          onDone={(missed) => {
            void refresh();
            if (missed === 0) say(t.toasts.deleted);
          }}
        />
      )}
      {open?.kind === 'confirm' && <ConfirmDialog ask={open.ask} onClose={close} />}
      {picker.input}
      {downloading && (
        <span role="status" className="sr-only">
          {t.download.preparing}
        </span>
      )}
    </ActionsContext>
  );
}
