import type { MenuItem } from '@ismou-workspace/ui';
import { navigateToUrl } from '@ismou-workspace/web-kit';
import {
  ArrowCounterClockwiseIcon,
  ArrowSquareOutIcon,
  ArrowsOutSimpleIcon,
  CheckCircleIcon,
  ClipboardIcon,
  ClipboardTextIcon,
  CopyIcon,
  DownloadSimpleIcon,
  FolderOpenIcon,
  FolderSimpleIcon,
  InfoIcon,
  PencilSimpleIcon,
  ScissorsIcon,
  SignOutIcon,
  TrashIcon,
  UploadSimpleIcon,
  UserPlusIcon,
  UsersIcon,
} from '@phosphor-icons/react';
import { useMessages } from '../../translations';
import { useDriveActions } from '../actions/drive-actions';
import { type DriveEntity, isFolder, refOf } from '../items/drive-entity';
import { familyOf } from '../items/drive-labels';
import { useAbilities } from '../items/use-abilities';
import { useProviders } from '../items/use-drive-lists';
import { useOpener } from './use-opener';

export interface ItemMenuOptions {
  /** Picks the thing, to choose more. */
  select?: (item: DriveEntity) => void;
  onFolder?: ((item: DriveEntity) => void) | undefined;
}

const tidy = (items: MenuItem[]) =>
  items.filter(
    (item, index) =>
      item !== 'line' || (index > 0 && index < items.length - 1 && items[index - 1] !== 'line'),
  );

/** What may be done to one thing, in the order every menu keeps. */
export function useItemMenu({ select, onFolder }: ItemMenuOptions = {}) {
  const t = useMessages();
  const able = useAbilities();
  const actions = useDriveActions();
  const opener = useOpener();
  const { providers } = useProviders();

  const entry = (
    id: string,
    label: string,
    icon: Extract<MenuItem, { id: string }>['icon'],
    onSelect: () => void,
    extra: { danger?: boolean } = {},
  ): MenuItem => ({ id, label, ...(icon && { icon }), onSelect, ...extra });

  function openItem(item: DriveEntity): MenuItem {
    const open = () => {
      if (isFolder(item) && onFolder) onFolder(item);
      else opener.open(item);
    };
    const others: MenuItem[] = [];
    for (const { handler, url } of opener.handlersOf(item)) {
      others.push({
        id: `app:${handler.appId}`,
        label: t.menu.inApp(handler.appName),
        media: { image: handler.iconUrl },
        onSelect: () => navigateToUrl(url),
      });
    }
    const opening = opener.openingOf(item);
    if (familyOf(item) === 'pdf' && opening.kind !== 'download') {
      others.push({
        id: 'tab',
        label: t.menu.newTab,
        icon: ArrowSquareOutIcon,
        onSelect: () => window.open(opening.href, '_blank', 'noopener'),
      });
    }
    const provider = providers.get(item.providerId);
    if (item.url && provider?.external) {
      others.push({
        id: 'source',
        label: t.menu.inApp(provider.name),
        icon: ArrowSquareOutIcon,
        onSelect: () => window.open(item.url as string, '_blank', 'noopener'),
      });
    }
    const icon = isFolder(item) ? FolderOpenIcon : ArrowsOutSimpleIcon;
    if (others.length === 0) return entry('open', t.menu.open, icon, open);
    return {
      id: 'open',
      label: t.menu.open,
      icon,
      items: [
        { id: 'here', label: t.menu.here, icon: ArrowsOutSimpleIcon, onSelect: open },
        ...others,
      ],
    };
  }

  function menuOf(item: DriveEntity): MenuItem[] {
    if (item.data.inTrash) {
      return tidy([
        entry('open', t.menu.open, FolderOpenIcon, () => {
          if (isFolder(item) && onFolder) onFolder(item);
          else opener.open(item);
        }),
        ...(able.restore(item)
          ? [
              entry(
                'restore',
                t.menu.restore,
                ArrowCounterClockwiseIcon,
                () => void actions.restore([item]),
              ),
            ]
          : []),
        entry('details', t.menu.details, InfoIcon, () => actions.details([item])),
        'line',
        ...(able.destroy(item)
          ? [
              entry('delete', t.menu.deleteForever, TrashIcon, () => actions.destroy([item]), {
                danger: true,
              }),
            ]
          : []),
      ]);
    }
    const shared = item.access.via !== null;
    const copies: MenuItem[] = [];
    if (able.copy(item)) {
      copies.push(
        shared
          ? entry('to-drive', t.menu.copyToDrive, CopyIcon, () => actions.copyToDrive([item]))
          : entry('duplicate', t.menu.duplicate, CopyIcon, () => actions.duplicate([item])),
        entry('copy', t.menu.copy, ClipboardIcon, () => actions.copy([item])),
      );
    }
    if (able.move(item)) {
      copies.push(entry('cut', t.menu.cut, ScissorsIcon, () => actions.cut([item])));
    }
    if (isFolder(item) && actions.clipboard && able.addTo(item)) {
      copies.push(
        entry('paste-into', t.menu.pasteInto, ClipboardTextIcon, () =>
          actions.paste({
            providerId: item.providerId,
            folder: refOf(item),
            name: item.data.name,
          }),
        ),
      );
    }
    return tidy([
      openItem(item),
      entry(
        'share',
        able.share(item) ? t.menu.share : t.menu.whoHasAccess,
        able.share(item) ? UserPlusIcon : UsersIcon,
        () => actions.share([item]),
      ),
      ...(able.rename(item)
        ? [entry('rename', t.menu.rename, PencilSimpleIcon, () => actions.rename(item))]
        : []),
      ...(able.replace(item)
        ? [entry('replace', t.menu.replace, UploadSimpleIcon, () => actions.replace(item))]
        : []),
      ...(able.move(item)
        ? [entry('move', t.menu.move, FolderSimpleIcon, () => actions.move([item]))]
        : []),
      ...(copies.length > 0
        ? [{ id: 'copy-menu', label: t.menu.copyMenu, icon: CopyIcon, items: copies }]
        : []),
      entry('download', t.menu.download, DownloadSimpleIcon, () => void actions.download([item])),
      entry('details', t.menu.details, InfoIcon, () => actions.details([item])),
      ...(select ? [entry('select', t.menu.select, CheckCircleIcon, () => select(item))] : []),
      'line',
      ...(able.trash(item)
        ? [
            entry('trash', t.menu.trash, TrashIcon, () => void actions.trash([item]), {
              danger: true,
            }),
          ]
        : []),
      ...(able.leave(item)
        ? [entry('leave', t.menu.leave, SignOutIcon, () => actions.leave(item), { danger: true })]
        : []),
    ]);
  }

  return menuOf;
}
