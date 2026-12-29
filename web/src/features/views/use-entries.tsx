import { entityKey, sourceOf, useAppSession, useGivenShares } from '@ismou-workspace/app-react';
import { DRIVE_ITEM_TYPE_ID, type DriveCover } from '@ismou-workspace/drive-contracts';
import { useFormatLocale, useLocale } from '@ismou-workspace/translations/react';
import {
  type FileEntry,
  type FolderPreview,
  type FolderProps,
  type MediaProps,
  type MenuItem,
  Paper,
  type RowPick,
  type TileExtras,
  type WallItem,
  Waveform,
} from '@ismou-workspace/ui';
import { KIND_TINTS } from '@ismou-workspace/ui/brand/kind-icons';
import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { readItem, thumbnailUrl } from '../../api/drive-items.api';
import { useMessages } from '../../translations';
import type { DriveEntity } from '../items/drive-entity';
import {
  describeContents,
  familyOf,
  formatBytes,
  formatDay,
  formatDuration,
  kindIconOf,
} from '../items/drive-labels';
import { useNames, useProviders } from '../items/use-drive-lists';
import { useOpener } from './use-opener';
import { waveLevels } from './wave-levels';

/** What a page's things take beside what they show: selection, menus, dragging. */
export interface Extras {
  selectionOf?: (item: DriveEntity) => RowPick | undefined;
  actionsOf?: (item: DriveEntity) => MenuItem[] | undefined;
  tileOf?: (item: DriveEntity) => Pick<TileExtras, 'tile' | 'drag' | 'drop'>;
  /** In the trash a folder says to restore it, rather than open. */
  onFolder?: ((item: DriveEntity) => void) | undefined;
}

const DEFAULT_RATIO = { photo: 4 / 3, video: 16 / 9 } as const;
const DOCUMENT_RATIO = 0.86;

/** The things of a page, as the wall, the folder cards and the list draw them. */
export function useEntries(items: readonly DriveEntity[], extras: Extras = {}) {
  const t = useMessages();
  const locale = useLocale();
  const dates = useFormatLocale();
  const { account } = useAppSession();
  const { sources } = useProviders();
  const shares = useGivenShares(DRIVE_ITEM_TYPE_ID);
  const opener = useOpener();
  const names = useNames(items.map((item) => item.ownerId));
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const parentNames = useParentNames(items);

  /** The source mark: nothing at home, nor with one source. The provider's own logo. */
  const sourceMarkOf = (item: DriveEntity) => {
    const source = sourceOf(item, sources);
    if (!source || sources.length < 2 || source.providerId === 'drive') return undefined;
    return {
      name: source.name,
      mark: (
        <img
          src={source.iconUrl}
          alt={t.labels.inSource(source.name)}
          title={t.labels.inSource(source.name)}
          className="inline-block size-5 shrink-0 rounded-[4px]"
        />
      ),
    };
  };

  const picture = (item: DriveEntity) =>
    item.data.hasThumbnail && !broken.has(entityKey(item)) ? thumbnailUrl(item) : undefined;
  const forget = (item: DriveEntity) => () =>
    setBroken((current) => new Set(current).add(entityKey(item)));

  const shared = (item: DriveEntity) => (shares.get(entityKey(item)) ?? []).map((one) => one.name);

  /** What a row shows at its start: a picture, the top of a document's page, or its kind. */
  const mediaOf = (item: DriveEntity): MediaProps => {
    const family = familyOf(item);
    const image = picture(item);
    if (image) return family === 'video' ? { image, film: true } : { image };
    const kind = kindIconOf(item);
    if (family === 'folder' || family === 'audio') return { kind };
    return {
      kind,
      page: <span className="block font-medium text-ink">{item.data.name}</span>,
    };
  };

  const base = (item: DriveEntity) => {
    const opening = opener.openingOf(item);
    return {
      id: entityKey(item),
      name: item.data.name,
      href: opening.href,
      onOpen: () => {
        if (item.data.kind === 'folder' && extras.onFolder) extras.onFolder(item);
        else opener.open(item);
      },
      ...(extras.selectionOf?.(item) && { selection: extras.selectionOf(item) }),
      ...(extras.actionsOf?.(item) && { actions: extras.actionsOf(item) }),
      ...extras.tileOf?.(item),
    };
  };

  function wallItem(item: DriveEntity): WallItem {
    const family = familyOf(item);
    const kind = kindIconOf(item);
    const source = sourceMarkOf(item);
    const image = picture(item);
    const { width, height, durationMs, size } = item.data;
    const still = image && (family === 'photo' || family === 'video');
    const ratio =
      width && height
        ? width / height
        : (DEFAULT_RATIO[family as keyof typeof DEFAULT_RATIO] ?? DOCUMENT_RATIO);
    const entry: WallItem = {
      ...base(item),
      ratio,
      ...(source && { caption: `${item.data.name}, ${t.labels.inSource(source.name)}` }),
      ...(source && { mark: source.mark }),
      ...(durationMs !== null &&
        (family === 'video' || family === 'audio') && { duration: formatDuration(durationMs) }),
      onImageError: forget(item),
    };
    if (still) return { ...entry, image };
    const tint = KIND_TINTS[kind];
    return {
      ...entry,
      kind,
      ...(tint !== 'none' && { tint }),
      paper:
        family === 'audio' ? (
          <span className="grid flex-1 place-items-center px-4">
            <Waveform levels={waveLevels(item.id)} className="h-16 w-full" />
          </span>
        ) : image ? (
          <Paper className="p-0">
            <img
              src={image}
              alt=""
              loading="lazy"
              onError={forget(item)}
              className="size-full object-cover object-top"
            />
          </Paper>
        ) : (
          <Paper>
            <span className="block font-medium text-ink">{item.data.name}</span>
            {family === 'archive' && size !== null && (
              <span className="block">{formatBytes(size, t, locale)}</span>
            )}
          </Paper>
        ),
    };
  }

  /** The three files of a folder, as its picture. */
  const coverPreview = (folder: DriveEntity, cover: DriveCover): FolderPreview => {
    const file: DriveEntity = {
      ...folder,
      id: cover.id,
      data: {
        ...folder.data,
        kind: 'file',
        name: cover.name,
        contentType: cover.contentType,
        thumbnailVersion: cover.thumbnailVersion,
        hasThumbnail: cover.hasThumbnail,
      },
    };
    if (cover.hasThumbnail) return { id: cover.id, image: thumbnailUrl(file) };
    const kind = kindIconOf(file);
    const tint = KIND_TINTS[kind];
    return {
      id: cover.id,
      tint: tint === 'none' ? 'butter' : tint,
      paper: (
        <Paper>
          <span className="block font-medium text-ink">{cover.name}</span>
        </Paper>
      ),
    };
  };

  function folderEntry(item: DriveEntity): FolderProps & { id: string } {
    const { contents, covers } = item.data;
    const people = (shares.get(entityKey(item)) ?? []).map((one) => ({
      name: one.name,
      ...(one.avatar.kind === 'file' ? { photo: one.avatar.url } : { seed: one.avatar.seed }),
    }));
    const source = sourceMarkOf(item);
    return {
      ...base(item),
      detail: contents
        ? describeContents(contents, t)
        : formatDay(item.updatedAt ?? item.createdAt, t, dates),
      previews: covers.map((cover) => coverPreview(item, cover)),
      people,
      ...(source && { mark: source.mark }),
    };
  }

  /** "Trips", or who has it: what a row says after the name. */
  function placeOf(item: DriveEntity, showParent: boolean): string {
    if (showParent) {
      if (item.ownerId !== account.id && !item.parent)
        return t.head.sharedBy(names(item.ownerId) ?? t.frame.someone, t.head.levels.view);
      return (item.parent && parentNames.get(item.parent.id)) || t.labels.myDrive;
    }
    if (item.ownerId !== account.id) return names(item.ownerId) ?? t.frame.someone;
    const people = shared(item);
    return people.length > 0 ? t.labels.sharedWith(people.join(', ')) : t.labels.onlyYou;
  }

  function fileEntry(item: DriveEntity, showParent: boolean): FileEntry {
    const source = sourceMarkOf(item);
    const { size, contents } = item.data;
    return {
      ...base(item),
      place: placeOf(item, showParent),
      day: formatDay(item.updatedAt ?? item.createdAt, t, dates),
      size:
        item.data.kind === 'folder' && !size && contents
          ? t.labels.emptyFolder
          : size === null
            ? ''
            : formatBytes(size, t, locale),
      media: mediaOf(item),
      ...(source && { mark: source.mark }),
    };
  }

  return { wallItem, folderEntry, fileEntry };
}

/** The names of the folders holding things: a list says where each one is. */
function useParentNames(items: readonly DriveEntity[]): ReadonlyMap<string, string> {
  const parents = new Map<string, DriveEntity>();
  for (const item of items) if (item.parent) parents.set(item.parent.id, item);
  return useQueries({
    queries: [...parents.values()].map((child) => {
      const ref = {
        providerId: child.providerId,
        ownerId: child.ownerId,
        id: child.parent?.id as string,
        via: child.access.via,
      };
      return {
        queryKey: ['entities', DRIVE_ITEM_TYPE_ID, 'one', ref],
        queryFn: ({ signal }: { signal: AbortSignal }) => readItem(ref, signal),
        retry: false,
      };
    }),
    combine: (results) =>
      new Map(
        results.flatMap((result) =>
          result.data ? [[result.data.entity.id, result.data.entity.data.name] as const] : [],
        ),
      ),
  });
}
