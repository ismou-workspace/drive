import {
  AppAccount,
  entityKey,
  useAppSession,
  useGivenShares,
  usePageContext,
} from '@ismou-workspace/app-react';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useLocale } from '@ismou-workspace/translations/react';
import { Button, Display, PageHead } from '@ismou-workspace/ui';
import { ApiError } from '@ismou-workspace/web-kit';
import { useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { DRIVE_WEB_PARAMS, DRIVE_WEB_PATHS } from '../app.paths';
import { useDriveActions } from '../features/actions/drive-actions';
import { useDisplay } from '../features/display/use-display';
import { DrivePage } from '../features/frame/drive-page';
import { DriveSkeleton, EmptyState, FolderGone, LoadFailed } from '../features/frame/page-states';
import { folderPath, refOf, viaPointer } from '../features/items/drive-entity';
import { describeContents, sortItems } from '../features/items/drive-labels';
import { useAbilities } from '../features/items/use-abilities';
import {
  useAncestors,
  useFolder,
  useFolderItems,
  useNames,
  useProviders,
} from '../features/items/use-drive-lists';
import { Browser } from '../features/views/browser';
import { ItemsView } from '../features/views/items-view';
import { rememberFolder } from '../features/views/recent-folders';
import { useMessages } from '../translations';

const GONE = [403, 404, 410];

export function FolderPage() {
  const t = useMessages();
  const locale = useLocale();
  const navigate = useNavigate();
  const { account } = useAppSession();
  const { providerId = '', ownerId = '', folderId = '' } = useParams();
  const [params] = useSearchParams();
  const ref = {
    providerId,
    ownerId,
    id: folderId,
    via: viaPointer(params.get(DRIVE_WEB_PARAMS.via)),
  };
  const display = useDisplay({});
  const folder = useFolder(ref);
  const children = useFolderItems(ref);
  const ancestors = useAncestors(ref);
  const given = useGivenShares(DRIVE_ITEM_TYPE_ID);
  const { sources } = useProviders();
  const names = useNames([ownerId]);
  const entity = folder.data?.entity;
  const own = ownerId === account.id;
  usePageContext({
    ...(entity && { title: entity.data.name }),
    description: 'A folder of the drive.',
  });

  const items = sortItems(children.data?.entities ?? [], display.sort, locale);
  const gone = folder.error instanceof ApiError && GONE.includes(folder.error.status);
  const trail = ancestors.data?.ancestors ?? [];
  const source = sources.find((one) => one.providerId === providerId);
  const givenTo = entity ? (given.get(entityKey(entity)) ?? []).map((one) => one.name) : [];
  const readOnly = entity && !entity.access.permissions.includes('write');

  const able = useAbilities();
  const actions = useDriveActions();
  const destination =
    entity && able.addTo(entity)
      ? { providerId, folder: refOf(entity), name: entity.data.name }
      : null;
  const steps = trail.map((step) => ({
    id: step.id,
    destination: { providerId, folder: { ...ref, id: step.id }, name: step.name },
  }));
  const name = entity?.data.name;
  useEffect(() => {
    if (name) rememberFolder({ providerId, ownerId, id: folderId, name });
  }, [providerId, ownerId, folderId, name]);

  const sentence = () => {
    if (!entity) return undefined;
    const parts: string[] = [];
    if (entity.data.contents) parts.push(describeContents(entity.data.contents, t));
    if (!own) {
      const level = entity.access.permissions.includes('share')
        ? t.head.levels.manage
        : entity.access.permissions.includes('write')
          ? t.head.levels.edit
          : t.head.levels.view;
      parts.push(t.head.sharedBy(names(ownerId) ?? t.frame.someone, level));
    } else if (givenTo.length > 0) {
      parts.push(t.head.sharedWith(new Intl.ListFormat(locale).format(givenTo)));
    }
    if (source && providerId !== 'drive') parts.push(t.head.inSource(source.name));
    return parts.join('. ');
  };

  const head = (
    <PageHead
      title={entity?.data.name ?? t.places.myDrive}
      onBack={() => {
        const parent = entity?.parent?.id;
        if (parent && trail.some((step) => step.id === parent)) {
          void navigate(folderPath({ ...ref, id: parent }));
        } else void navigate(own ? DRIVE_WEB_PATHS.myDrive : DRIVE_WEB_PATHS.shared);
      }}
      path={[
        {
          label: own ? t.places.myDrive : t.places.shared,
          onSelect: () => void navigate(own ? DRIVE_WEB_PATHS.myDrive : DRIVE_WEB_PATHS.shared),
        },
        ...trail.map((step) => ({
          label: step.name,
          drop: `path:${step.id}`,
          onSelect: () => void navigate(folderPath({ ...ref, id: step.id })),
        })),
      ]}
      sentence={sentence()}
      tools={
        <>
          {entity && (
            <Button variant="white" onClick={() => actions.share([entity])}>
              {able.share(entity) ? t.menu.share : t.menu.whoHasAccess}
            </Button>
          )}
          <Display items={display.items} active={display.filtered} />
        </>
      }
      account={<AppAccount />}
    />
  );

  return (
    <Browser items={items} destination={destination} above={steps}>
      <DrivePage head={head}>
        {gone ? (
          <FolderGone />
        ) : folder.isError || children.isError ? (
          <LoadFailed
            onRetry={() => {
              void folder.refetch();
              void children.refetch();
            }}
          />
        ) : folder.isPending || children.isPending ? (
          <DriveSkeleton list={display.view === 'list'} />
        ) : items.length === 0 ? (
          <EmptyState
            title={t.states.emptyFolderTitle}
            text={
              readOnly
                ? t.states.emptyReadOnlyText(names(ownerId) ?? t.frame.someone)
                : t.states.emptyFolderText
            }
          />
        ) : (
          <ItemsView
            view={display.view}
            label={entity?.data.name ?? t.places.myDrive}
            groups={[{ id: 'all', items }]}
            filesTitle
          />
        )}
      </DrivePage>
    </Browser>
  );
}
