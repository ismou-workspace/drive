import { entityKey, sourceOf, useAppSession, useGivenShares } from '@ismou-workspace/app-react';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useFormatLocale, useLocale } from '@ismou-workspace/translations/react';
import { Button, Dialog, Facts } from '@ismou-workspace/ui';
import { DownloadSimpleIcon, PencilSimpleIcon, UsersIcon } from '@phosphor-icons/react';
import { Link } from 'react-router';
import { thumbnailUrl } from '../../api/drive-items.api';
import { DRIVE_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import { type DriveEntity, folderPath, isFolder, refOf } from '../items/drive-entity';
import {
  describeContents,
  familyOf,
  formatBytes,
  formatDateTime,
  formatDay,
} from '../items/drive-labels';
import { useFolder, useNames, useProviders } from '../items/use-drive-lists';

export interface DetailsDialogProps {
  items: readonly DriveEntity[];
  onClose: () => void;
  onShare?: (() => void) | undefined;
  onDownload: () => void;
  onRename?: (() => void) | undefined;
  onOpen: () => void;
  onVersions?: (() => void) | undefined;
}

export function DetailsDialog(props: DetailsDialogProps) {
  const [item, ...rest] = props.items;
  if (!item) return null;
  return rest.length === 0 ? <OneDetails {...props} item={item} /> : <ManyDetails {...props} />;
}

function ManyDetails({ items, onClose, onDownload, onShare }: DetailsDialogProps) {
  const t = useMessages();
  const locale = useLocale();
  const given = useGivenShares(DRIVE_ITEM_TYPE_ID);
  const folders = items.filter(isFolder).length;
  const files = items.length - folders;
  const size = items.reduce((sum, item) => sum + (item.data.size ?? 0), 0);
  const contents = [
    folders > 0 ? t.labels.folders(folders) : '',
    files > 0 ? t.labels.others(files) : '',
  ].filter(Boolean);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t.details.manyTitle(items.length)}
      actions={
        <>
          {onShare && <Button onClick={onShare}>{t.menu.share}</Button>}
          <Button onClick={onDownload}>{t.menu.download}</Button>
          <Button variant="ink" onClick={onClose}>
            {t.common.close}
          </Button>
        </>
      }
    >
      <Facts
        facts={[
          { id: 'contents', name: t.details.contents, value: contents.join(', ') },
          { id: 'size', name: t.details.totalSize, value: formatBytes(size, t, locale) },
          {
            id: 'shared',
            name: t.details.shared,
            value: t.details.sharedCount(items.filter((item) => given.has(entityKey(item))).length),
          },
        ]}
      />
    </Dialog>
  );
}

function OneDetails({
  item,
  onClose,
  onShare,
  onDownload,
  onRename,
  onOpen,
  onVersions,
}: DetailsDialogProps & { item: DriveEntity }) {
  const t = useMessages();
  const locale = useLocale();
  const dates = useFormatLocale();
  const { account } = useAppSession();
  const { sources } = useProviders();
  const given = useGivenShares(DRIVE_ITEM_TYPE_ID).get(entityKey(item)) ?? [];
  const names = useNames([item.ownerId, item.data.createdBy.accountId ?? item.ownerId]);
  const parent = item.parent
    ? {
        providerId: item.providerId,
        ownerId: item.ownerId,
        id: item.parent.id,
        via: item.access.via,
      }
    : undefined;
  const folder = useFolder(parent).data?.entity;
  const source = sourceOf(item, sources);
  const own = item.ownerId === account.id;
  const where = parent ? (folder?.data.name ?? '…') : own ? t.places.myDrive : t.places.shared;
  const level = own
    ? t.head.levels.manage
    : item.access.permissions.includes('share')
      ? t.head.levels.manage
      : item.access.permissions.includes('write')
        ? t.head.levels.edit
        : t.head.levels.view;
  const by = item.data.createdBy.accountId;

  const facts = [
    { id: 'type', name: t.details.type, value: t.labels.types[familyOf(item)] },
    {
      id: 'location',
      name: t.details.location,
      value: (
        <>
          <Link
            className="underline"
            to={
              parent
                ? folderPath(refOf({ ...item, id: parent.id }))
                : own
                  ? DRIVE_WEB_PATHS.myDrive
                  : DRIVE_WEB_PATHS.shared
            }
            onClick={onClose}
          >
            {where}
          </Link>
          {source && item.providerId !== 'drive' && `, ${t.labels.inSource(source.name)}`}
        </>
      ),
    },
    {
      id: 'owner',
      name: t.details.owner,
      value: own ? t.labels.you : (names(item.ownerId) ?? t.details.another),
    },
    ...(by && by !== item.ownerId
      ? [{ id: 'by', name: t.details.addedBy, value: names(by) ?? t.details.another }]
      : []),
    { id: 'created', name: t.details.created, value: formatDateTime(item.createdAt, dates) },
    {
      id: 'modified',
      name: t.details.modified,
      value: formatDateTime(item.updatedAt, dates),
    },
    ...(item.data.version && item.data.version > 1
      ? [
          {
            id: 'version',
            name: t.details.version,
            value: (
              <>
                {t.details.versionValue(
                  item.data.version,
                  formatDay(item.data.contentChangedAt ?? item.updatedAt, t, dates).toLowerCase(),
                )}
                {onVersions && (
                  <Button size="small" onClick={onVersions}>
                    {t.details.earlier}
                  </Button>
                )}
              </>
            ),
          },
        ]
      : []),
    item.data.contents
      ? {
          id: 'contents',
          name: t.details.contents,
          value: describeContents(item.data.contents, t),
        }
      : {
          id: 'size',
          name: t.details.size,
          value: item.data.size === null ? '' : formatBytes(item.data.size, t, locale),
        },
    {
      id: 'access',
      name: t.details.access,
      value:
        own && given.length > 0
          ? t.labels.sharedWith(given.map((one) => one.name).join(', '))
          : own
            ? t.labels.onlyYou
            : level,
    },
  ];

  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={item.data.name}
      actions={
        <>
          <Button onClick={onClose}>{t.common.close}</Button>
          <Button variant="ink" onClick={onOpen}>
            {t.menu.open}
          </Button>
        </>
      }
    >
      {item.data.hasThumbnail && (
        <img
          src={thumbnailUrl(item)}
          alt=""
          className="max-h-45 justify-self-center rounded-inner"
        />
      )}
      <Facts facts={facts} />
      <div className="flex flex-wrap gap-2">
        {onShare && (
          <Button icon={UsersIcon} onClick={onShare}>
            {t.menu.share}
          </Button>
        )}
        <Button icon={DownloadSimpleIcon} onClick={onDownload}>
          {t.menu.download}
        </Button>
        {onRename && (
          <Button icon={PencilSimpleIcon} onClick={onRename}>
            {t.menu.rename}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
