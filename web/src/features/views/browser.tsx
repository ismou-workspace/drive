import {
  entityKey,
  useEntityKinds,
  useOpenBar,
  usePageAction,
  usePageContext,
  usePlatformShortcuts,
} from '@ismou-workspace/app-react';
import type { PageEntity } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useLocale } from '@ismou-workspace/translations/react';
import {
  type Action,
  ContextMenu,
  createItems,
  DragArea,
  DropBar,
  type DropPlace,
  type MenuItem,
  SELECTABLE_ATTRIBUTE,
  SelectionBar,
  useFilePicker,
  useHeld,
  useMarquee,
  useRowSelection,
  WindowDrop,
} from '@ismou-workspace/ui';
import {
  ArrowCounterClockwiseIcon,
  ClipboardIcon,
  CopyIcon,
  DownloadSimpleIcon,
  FolderPlusIcon,
  FolderSimpleIcon,
  HardDrivesIcon,
  InfoIcon,
  ScissorsIcon,
  SelectionAllIcon,
  TrashIcon,
  UploadSimpleIcon,
  UserPlusIcon,
} from '@phosphor-icons/react';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { z } from 'zod';
import { useMessages } from '../../translations';
import { useDriveActions } from '../actions/drive-actions';
import { usePhone } from '../display/use-phone';
import { type Destination, type DriveEntity, isFolder, refOf } from '../items/drive-entity';
import { formatBytes } from '../items/drive-labels';
import { useAbilities } from '../items/use-abilities';
import { DriveViewer } from '../viewer/drive-viewer';
import { BrowserContext } from './browser-context';
import { type RecentFolder, recentFolders } from './recent-folders';
import type { Extras } from './use-entries';
import { useItemMenu } from './use-item-menu';

export interface BrowserProps {
  items: readonly DriveEntity[];
  /** Where new things go. Left out: the top of the account's own drive; `null`: nowhere. */
  destination?: Destination | null;
  /** The folders above the page's, and itself: where dragged things may be dropped. */
  above?: readonly { id: string; destination: Destination }[];
  /** The page shows the trash. */
  trash?: boolean;
  onFolder?: (item: DriveEntity) => void;
  children: ReactNode;
}

const PLACES = 6;

const SelectItems = z.object({
  items: z
    .array(z.object({ providerId: z.string(), ownerId: z.string(), id: z.string() }))
    .min(1)
    .max(100),
});

/** A page's things: chosen, carried, acted on; the file of the address opens over them. */
export function Browser(props: BrowserProps) {
  const actions = useDriveActions();
  const byKey = new Map(props.items.map((item) => [entityKey(item), item]));
  const selection = useRowSelection([...byKey.keys()]);
  const chosen = props.items.filter((item) => selection.selected.has(entityKey(item)));
  const targets = useRef(new Map<string, Destination | 'trash'>());

  /** What is carried: the choice when the thing is part of it, else the thing. */
  const carried = (key: string) => {
    if (selection.selected.has(key)) return chosen;
    const item = byKey.get(key);
    return item ? [item] : [];
  };

  return (
    <DragArea
      onDrop={(thing, place) => {
        const to = targets.current.get(place);
        const items = carried(thing.id);
        if (!to || items.length === 0) return;
        if (to === 'trash') void actions.trash(items);
        else actions.moveTo(items, to);
        selection.clear();
      }}
    >
      <Things {...props} selection={selection} chosen={chosen} targets={targets.current} />
    </DragArea>
  );
}

function Things({
  items,
  destination,
  above = [],
  trash = false,
  onFolder,
  children,
  selection,
  chosen,
  targets,
}: BrowserProps & {
  selection: ReturnType<typeof useRowSelection>;
  chosen: DriveEntity[];
  targets: Map<string, Destination | 'trash'>;
}) {
  const t = useMessages();
  const locale = useLocale();
  const phone = usePhone();
  const held = useHeld();
  const openBar = useOpenBar();
  const { pathname } = useLocation();
  const actions = useDriveActions();
  const able = useAbilities();
  const kinds = useEntityKinds(DRIVE_ITEM_TYPE_ID);
  const to = destination === undefined ? actions.home() : destination;
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const base = useRef<ReadonlySet<string>>(new Set());

  // Another page, another choice.
  useEffect(() => selection.clear(), [pathname, selection.clear]);

  const menuOf = useItemMenu({
    select: (item) => selection.select([...selection.selected, entityKey(item)]),
    onFolder,
  });

  const marquee = useMarquee({
    onStart: (additive) => {
      base.current = additive ? selection.selected : new Set();
      selection.select(base.current);
    },
    onChange: (ids) => selection.select([...base.current, ...ids]),
  });

  const all = (predicate: (item: DriveEntity) => boolean) =>
    chosen.length > 0 && chosen.every(predicate);
  const picked = (act: (items: DriveEntity[]) => unknown) => () => {
    act(chosen);
    selection.clear();
  };

  const attached = (): PageEntity[] =>
    chosen.slice(0, 10).map((item) => ({
      type: DRIVE_ITEM_TYPE_ID,
      providerId: item.providerId,
      ownerId: item.ownerId,
      id: item.id,
      via: item.access.via,
      title: item.data.name,
      selected: true,
    }));

  const bar: Action[] = trash
    ? [
        ...(all(able.restore)
          ? [
              {
                id: 'restore',
                label: t.menu.restore,
                icon: ArrowCounterClockwiseIcon,
                onAct: picked((list) => void actions.restore(list)),
              },
            ]
          : []),
        ...(all(able.destroy)
          ? [
              {
                id: 'delete',
                label: t.menu.deleteForever,
                icon: TrashIcon,
                danger: true,
                onAct: picked(actions.destroy),
              },
            ]
          : []),
      ]
    : [
        {
          id: 'all',
          label: t.menu.selectAll,
          icon: SelectionAllIcon,
          onAct: () => selection.select(items.map(entityKey)),
        },
        ...(all(able.share)
          ? [
              {
                id: 'share',
                label: t.menu.share,
                icon: UserPlusIcon,
                onAct: () => actions.share(chosen),
              },
            ]
          : []),
        ...(all(able.move)
          ? [
              {
                id: 'move',
                label: t.menu.move,
                icon: FolderSimpleIcon,
                onAct: picked(actions.move),
              },
            ]
          : []),
        ...(all(able.trash)
          ? [
              {
                id: 'trash',
                label: t.menu.trash,
                icon: TrashIcon,
                onAct: picked((list) => void actions.trash(list)),
              },
            ]
          : []),
        {
          id: 'download',
          label: t.menu.download,
          icon: DownloadSimpleIcon,
          onAct: () => void actions.download(chosen),
        },
        ...(all(able.copy)
          ? [{ id: 'copy', label: t.menu.copy, icon: CopyIcon, onAct: picked(actions.copy) }]
          : []),
        ...(all(able.move)
          ? [{ id: 'cut', label: t.menu.cut, icon: ScissorsIcon, onAct: picked(actions.cut) }]
          : []),
        {
          id: 'details',
          label: t.menu.details,
          icon: InfoIcon,
          onAct: () => actions.details(chosen),
        },
      ];

  const folderPicker = useFilePicker({
    directory: true,
    onPick: (files) => to && actions.upload(files, to),
  });
  const creations = kinds
    .filter((kind) => kind.hasTemplate)
    .map((kind) => ({
      id: `${kind.appId}:${kind.kind}`,
      label: t.create.newOf(kind.kind),
      app: kind.appName,
      media: { image: kind.iconUrl },
      onSelect: () => actions.create(kind, destination === undefined ? null : destination),
    }));
  const own: MenuItem[] = to
    ? [
        {
          id: 'upload',
          label: t.create.uploadFiles,
          icon: UploadSimpleIcon,
          onSelect: () => actions.uploadDialog(to),
        },
        ...(phone
          ? []
          : [
              {
                id: 'upload-folder',
                label: t.create.uploadFolder,
                icon: FolderSimpleIcon,
                onSelect: folderPicker.open,
              },
            ]),
        {
          id: 'new-folder',
          label: t.create.newFolder,
          icon: FolderPlusIcon,
          onSelect: () => actions.create(null, to),
        },
        ...(actions.clipboard
          ? [
              {
                id: 'paste',
                label: t.menu.paste,
                icon: ClipboardIcon,
                onSelect: () => actions.paste(to),
              },
            ]
          : []),
      ]
    : [];
  const creating = to ? createItems(own, creations, t.create.fromApps) : [];

  // Where a thing held may go.
  targets.clear();
  const places: DropPlace[] = [];
  if (held) {
    const current = to?.folder?.id ?? null;
    const add = (place: DropPlace, target: Destination | 'trash') => {
      targets.set(place.id, target);
      places.push(place);
    };
    const driveTop = { providerId: 'drive', folder: null, name: t.labels.myDrive };
    add(
      {
        id: 'bar:top',
        label: t.labels.myDrive,
        icon: HardDrivesIcon,
        here: pathname === '/my-drive',
      },
      driveTop,
    );
    const seen = new Set<string>();
    const known = [
      ...above.map((step) => step),
      ...recentFolders().map((folder: RecentFolder) => ({
        id: folder.id,
        destination: {
          providerId: folder.providerId,
          folder: { ...folder, via: null },
          name: folder.name,
        },
      })),
    ];
    for (const step of known) {
      if (seen.has(step.id) || places.length >= PLACES - 1) continue;
      seen.add(step.id);
      add(
        {
          id: `bar:${step.id}`,
          label: step.destination.name,
          icon: FolderSimpleIcon,
          here: step.id === current,
        },
        step.destination,
      );
    }
    add({ id: 'bar:trash', label: t.places.trash, icon: TrashIcon }, 'trash');
  }
  for (const step of above) targets.set(`path:${step.id}`, step.destination);

  const extras: Extras = {
    onFolder,
    selectionOf: (item) => selection.rowPick(entityKey(item)),
    actionsOf: menuOf,
    tileOf: (item) => {
      const key = entityKey(item);
      const takes = !trash && isFolder(item) && able.addTo(item);
      if (takes) {
        targets.set(`card:${key}`, {
          providerId: item.providerId,
          folder: refOf(item),
          name: item.data.name,
        });
      }
      return {
        tile: { [SELECTABLE_ATTRIBUTE]: key },
        ...(!phone && !trash && { drag: { id: key, label: item.data.name } }),
        ...(takes && { drop: `card:${key}` }),
      };
    },
  };

  const move = (event: KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowUp: -1,
      ArrowRight: 1,
      ArrowDown: 1,
      Home: Number.NEGATIVE_INFINITY,
      End: Number.POSITIVE_INFINITY,
    };
    const step = steps[event.key];
    if (step === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    const tiles = [...(root?.querySelectorAll<HTMLElement>(`[${SELECTABLE_ATTRIBUTE}]`) ?? [])];
    const at = tiles.findIndex((tile) => tile.contains(document.activeElement));
    if (at < 0) return;
    const index = Math.min(tiles.length - 1, Math.max(0, at + step));
    const next = tiles[index];
    if (!next) return;
    event.preventDefault();
    next.querySelector<HTMLElement>('a, button')?.focus();
    if (event.shiftKey) {
      const range = tiles.slice(Math.min(at, index), Math.max(at, index) + 1);
      selection.select([
        ...selection.selected,
        ...range.map((tile) => tile.getAttribute(SELECTABLE_ATTRIBUTE) as string),
      ]);
    }
  };

  /** The things keys act on: the choice, else the one with the focus. */
  const aimed = () => {
    if (chosen.length > 0) return chosen;
    const tile = document.activeElement?.closest(`[${SELECTABLE_ATTRIBUTE}]`);
    const key = tile?.getAttribute(SELECTABLE_ATTRIBUTE);
    return items.filter((item) => entityKey(item) === key);
  };
  const on =
    (predicate: (item: DriveEntity) => boolean, act: (list: DriveEntity[]) => unknown) => () => {
      const list = aimed();
      if (list.length > 0 && list.every(predicate)) act(list);
    };
  const step = (by: number) => () => {
    const tiles = [...(root?.querySelectorAll<HTMLElement>(`[${SELECTABLE_ATTRIBUTE}]`) ?? [])];
    const at = tiles.findIndex((tile) => tile.contains(document.activeElement));
    tiles[at < 0 ? 0 : Math.min(tiles.length - 1, Math.max(0, at + by))]
      ?.querySelector<HTMLElement>('a, button')
      ?.focus();
  };

  usePlatformShortcuts(
    [
      {
        keys: 'Ctrl A',
        label: t.keys.selectAll,
        run: () => selection.select(items.map(entityKey)),
      },
      { keys: 'J', label: t.keys.next, run: step(1) },
      { keys: 'K', label: t.keys.previous, run: step(-1) },
      {
        keys: 'F2',
        label: t.keys.rename,
        when: !trash,
        run: on(able.rename, ([first]) => first && actions.rename(first)),
      },
      {
        keys: 'Delete',
        label: trash ? t.keys.delete : t.keys.trash,
        run: trash
          ? on(able.destroy, actions.destroy)
          : on(able.trash, (list) => void actions.trash(list)),
      },
      { keys: 'Ctrl X', label: t.keys.cut, when: !trash, run: on(able.move, actions.cut) },
      { keys: 'Ctrl C', label: t.keys.copy, when: !trash, run: on(able.copy, actions.copy) },
      {
        keys: 'Ctrl V',
        label: t.keys.paste,
        when: !!to && !!actions.clipboard,
        run: () => to && actions.paste(to),
      },
      { keys: 'Space', label: t.keys.select },
      { keys: 'Enter', label: t.keys.open },
    ],
    { group: t.keys.group },
  );

  usePageContext({ entities: attached() });
  usePageAction({
    name: 'select_items',
    description: 'Selects files and folders shown on this page.',
    input: SelectItems,
    run: ({ items: refs }) =>
      selection.select(
        refs
          .map((ref) => entityKey(ref))
          .filter((key) => items.some((one) => entityKey(one) === key)),
      ),
  });

  const size = chosen.reduce((sum, item) => sum + (item.data.size ?? 0), 0);
  const instead = held ? (
    <DropBar places={places} />
  ) : chosen.length > 0 ? (
    <SelectionBar
      count={chosen.length}
      {...(size > 0 && { detail: formatBytes(size, t, locale) })}
      actions={bar}
      onAskArtemis={() => openBar({ mode: 'ask', attach: attached() })}
      onDone={selection.clear}
    />
  ) : undefined;

  const value = {
    extras,
    ...(creating.length > 0 && { add: { label: t.frame.add, items: creating } }),
    ...(instead !== undefined && { instead }),
  };

  const content = (
    // biome-ignore lint/a11y/noStaticElementInteractions: the things inside take the focus.
    <div
      ref={(node) => {
        setRoot(node);
        marquee(node);
      }}
      onKeyDown={move}
      className="contents"
    >
      {children}
    </div>
  );

  return (
    <BrowserContext value={value}>
      <WindowDrop
        where={to?.folder ? t.uploads.where(to.name) : t.uploads.whereDrive}
        disabled={!to}
        onDrop={(files) => to && actions.upload(files, to)}
      >
        {creating.length > 0 ? <ContextMenu items={creating}>{content}</ContextMenu> : content}
      </WindowDrop>
      {folderPicker.input}
      <DriveViewer
        items={items}
        actions={{
          menu: menuOf,
          share: (item) => (able.share(item) ? () => actions.share([item]) : undefined),
          restore: (item) => (able.restore(item) ? () => void actions.restore([item]) : undefined),
        }}
      />
    </BrowserContext>
  );
}
