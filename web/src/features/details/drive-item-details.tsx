import { useAppSession, useDirectoryAccounts, useEntityTypes } from '@ismou-workspace/app-react';
import { shareLevelOf } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import {
  Button,
  Caption,
  DescriptionItem,
  DescriptionList,
  EmptyState,
  EntityHeader,
  FileTypeIcon,
  Inline,
  Skeleton,
  Stack,
  TextLink,
  TileMedia,
} from '@ismou-workspace/ui';
import { useTranslator } from '@ismou-workspace/web-kit';
import {
  ArrowCounterClockwiseIcon,
  ArrowLeftIcon,
  DownloadSimpleIcon,
  FolderOpenIcon,
  PencilSimpleIcon,
  TrashIcon,
  UsersThreeIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useId } from 'react';
import { Link } from 'react-router';
import { thumbnailUrl } from '../../api/drive-items.api';
import { useMessages } from '../../translations';
import { type DriveEntity, folderRefOf } from '../items/drive-entity';
import { thumbnailFitOf, useItemLabels } from '../items/drive-item-labels';
import { isTrashed, useDriveItemActions } from '../items/use-drive-item-actions';
import { useAncestors } from '../items/use-drive-items';
import { useKindIcon } from '../items/use-drive-kinds';
import { useDriveLocation } from '../items/use-drive-location';
import { useDriveWorkspace } from '../workspace/drive-workspace';

/** Close on the left (a back arrow on small screens, where the list is hidden), actions right. */
export function PanelBar({ children }: { children?: React.ReactNode }) {
  const t = useMessages();
  const { closeDetails } = useDriveLocation();
  return (
    <div className="flex h-14 shrink-0 items-center justify-between gap-2 px-4">
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        aria-label={t.details.close}
        title={t.common.close}
        onClick={closeDetails}
      >
        <ArrowLeftIcon className="md:hidden" />
        <XIcon className="hidden md:block" />
      </Button>
      <Inline gap="xs">{children}</Inline>
    </div>
  );
}

interface BarActionProps {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  destructive?: boolean;
}

function BarAction({ label, icon, onClick, destructive = false }: BarActionProps) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={
        destructive ? 'text-muted-foreground hover:text-danger-foreground' : 'text-muted-foreground'
      }
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {icon}
    </Button>
  );
}

/** Where the item sits, as a link to the folder holding it. */
function ItemPlace({ item }: { item: DriveEntity }) {
  const t = useMessages();
  const { account } = useAppSession();
  const { folderTo, myDriveTo, sharedTo } = useDriveLocation();
  const ancestors = useAncestors(folderRefOf(item));
  const parent = ancestors.data?.ancestors.at(-1);
  if (parent) {
    return (
      <TextLink asChild>
        <Link to={folderTo({ ...folderRefOf(item), id: parent.id })}>{parent.name}</Link>
      </TextLink>
    );
  }
  // At the top of a drive in its space: the account's own, or the top of what was shared with it.
  if (item.ownerId === account.id) {
    return (
      <TextLink asChild>
        <Link to={myDriveTo(item.providerId)}>{t.drive.myDrive}</Link>
      </TextLink>
    );
  }
  return (
    <TextLink asChild>
      <Link to={sharedTo}>{t.drive.shared}</Link>
    </TextLink>
  );
}

function DetailsBody({ item, titleId }: { item: DriveEntity; titleId: string }) {
  const t = useMessages();
  const { formatBytes, formatDateTime, itemTypeLabel } = useItemLabels();
  const { account } = useAppSession();
  const translator = useTranslator();
  const definition = useEntityTypes()?.get(DRIVE_ITEM_TYPE_ID);
  const kindIcon = useKindIcon();
  const { data } = item;
  const accounts = useDirectoryAccounts([item.ownerId, data.createdBy.accountId]);
  const nameOf = (accountId: string) =>
    accountId === account.id
      ? t.common.you
      : (accounts.get(accountId)?.name ?? t.details.anotherAccount);
  const level = definition ? shareLevelOf(definition, item.access.permissions) : 'custom';

  return (
    <Stack gap="xl" className="mx-auto w-full max-w-xl px-(--frame-gutter) pt-2 pb-16">
      <EntityHeader
        titleId={titleId}
        media={
          <FileTypeIcon
            kind={data.kind}
            contentType={data.contentType}
            name={data.name}
            iconUrl={kindIcon(data)}
            size="lg"
          />
        }
        title={data.name}
      >
        <Caption>
          {item.access.via === null
            ? itemTypeLabel(item)
            : t.details.sharedWithYou(itemTypeLabel(item), translator.shareLevelLabel(level))}
        </Caption>
      </EntityHeader>
      {data.hasThumbnail && (
        <TileMedia src={thumbnailUrl(item)} natural fit={thumbnailFitOf(item)}>
          <FileTypeIcon
            kind="file"
            contentType={data.contentType}
            name={data.name}
            iconUrl={kindIcon(data)}
            size="xl"
          />
        </TileMedia>
      )}
      <DescriptionList>
        <DescriptionItem label={t.details.type}>
          {data.contentType ?? itemTypeLabel(item)}
        </DescriptionItem>
        {data.size !== null && (
          <DescriptionItem label={t.details.size}>{formatBytes(data.size)}</DescriptionItem>
        )}
        <DescriptionItem label={t.details.location}>
          <ItemPlace item={item} />
        </DescriptionItem>
        <DescriptionItem label={t.details.owner}>{nameOf(item.ownerId)}</DescriptionItem>
        {data.createdBy.accountId !== item.ownerId && (
          <DescriptionItem label={t.details.addedBy}>
            {nameOf(data.createdBy.accountId)}
          </DescriptionItem>
        )}
        {item.createdAt && (
          <DescriptionItem label={t.details.created}>
            {formatDateTime(item.createdAt)}
          </DescriptionItem>
        )}
        {item.updatedAt && (
          <DescriptionItem label={t.details.modified}>
            {formatDateTime(item.updatedAt)}
          </DescriptionItem>
        )}
      </DescriptionList>
    </Stack>
  );
}

function DetailsSkeleton() {
  return (
    <Stack aria-busy className="mx-auto w-full max-w-xl px-(--frame-gutter) pt-2">
      <Inline gap="md">
        <Skeleton className="size-14 rounded-xl" />
        <Stack gap="sm" className="flex-1">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-4 w-24" />
        </Stack>
      </Inline>
    </Stack>
  );
}

function ItemBarActions({ item }: { item: DriveEntity }) {
  const t = useMessages();
  const actions = useDriveItemActions();
  const { openDialog } = useDriveWorkspace();
  const view = actions.viewAction(item);
  if (isTrashed(item)) {
    return (
      <>
        {view && <BarAction label={view.label} icon={view.icon} onClick={view.onSelect} />}
        {actions.canRestore(item) && (
          <BarAction
            label={t.actions.restore}
            icon={<ArrowCounterClockwiseIcon />}
            onClick={() => actions.restore([item], { notify: true })}
          />
        )}
        {actions.canDelete(item) && (
          <BarAction
            label={t.actions.deleteForever}
            icon={<TrashIcon />}
            destructive
            onClick={() => openDialog({ kind: 'delete', items: [item] })}
          />
        )}
      </>
    );
  }
  return (
    <>
      {item.data.kind === 'folder' ? (
        <BarAction
          label={t.actions.openFolder}
          icon={<FolderOpenIcon />}
          onClick={() => actions.open(item)}
        />
      ) : (
        view && <BarAction label={view.label} icon={view.icon} onClick={view.onSelect} />
      )}
      {item.data.kind === 'file' && (
        <BarAction
          label={t.common.download}
          icon={<DownloadSimpleIcon />}
          onClick={() => actions.download([item])}
        />
      )}
      {actions.canSeeShares && (
        <BarAction
          label={actions.canShare(item) ? t.common.share : t.actions.whoHasAccess}
          icon={<UsersThreeIcon />}
          onClick={() => openDialog({ kind: 'share', item })}
        />
      )}
      {actions.canRename(item) && (
        <BarAction
          label={t.common.rename}
          icon={<PencilSimpleIcon />}
          onClick={() => openDialog({ kind: 'rename', item })}
        />
      )}
      {actions.canTrash(item) && (
        <BarAction
          label={t.actions.moveToTrash}
          icon={<TrashIcon />}
          destructive
          onClick={() => actions.moveToTrash([item])}
        />
      )}
    </>
  );
}

export interface DriveItemDetailsProps {
  /** The open item, among those listed; `undefined` when it isn't (any more). */
  item: DriveEntity | undefined;
  /** The list is still loading: the item may yet come. */
  loading: boolean;
}

/** The right-hand panel: what the open item is, where it sits, who owns it. */
export function DriveItemDetails({ item, loading }: DriveItemDetailsProps) {
  const t = useMessages();
  const { closeDetails } = useDriveLocation();
  const titleId = useId();

  function renderBody() {
    if (item) return <DetailsBody item={item} titleId={titleId} />;
    if (loading) return <DetailsSkeleton />;
    return (
      <EmptyState
        variant="plain"
        title={<span id={titleId}>{t.details.goneTitle}</span>}
        description={t.details.goneDescription}
        action={
          <Button variant="outline" size="sm" onClick={closeDetails}>
            {t.common.close}
          </Button>
        }
      />
    );
  }

  return (
    <section aria-labelledby={titleId} className="flex h-full min-h-0 flex-col">
      <PanelBar>{item && <ItemBarActions item={item} />}</PanelBar>
      <div className="min-h-0 flex-1 overflow-y-auto pb-(--frame-clearance)">{renderBody()}</div>
    </section>
  );
}
