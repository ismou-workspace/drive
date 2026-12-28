import {
  entityKey,
  useAppSession,
  useGivenShares,
  usePageContext,
} from '@ismou-workspace/app-react';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useLocale } from '@ismou-workspace/translations/react';
import { Display, FilterTags } from '@ismou-workspace/ui';
import { useCommands } from '../features/actions/use-commands';
import { type Only, useDisplay } from '../features/display/use-display';
import { usePhone } from '../features/display/use-phone';
import { DrivePage } from '../features/frame/drive-page';
import {
  DriveSkeleton,
  EmptyState,
  LoadFailed,
  SilentSources,
} from '../features/frame/page-states';
import type { DriveEntity } from '../features/items/drive-entity';
import { familyOf, sortItems } from '../features/items/drive-labels';
import { useProviders, useTopItems } from '../features/items/use-drive-lists';
import { Browser } from '../features/views/browser';
import { ItemsView } from '../features/views/items-view';
import { useMessages } from '../translations';

const FAMILIES: Record<Exclude<Only, 'shared-by-you'>, readonly string[]> = {
  photos: ['photo'],
  documents: ['document', 'pdf'],
  spreadsheets: ['spreadsheet'],
  media: ['video', 'audio'],
};

export function MyDrivePage() {
  const t = useMessages();
  const locale = useLocale();
  const phone = usePhone();
  const { account } = useAppSession();
  const display = useDisplay({ only: true, sources: true });
  const top = useTopItems();
  const { sources, known } = useProviders();
  const given = useGivenShares(DRIVE_ITEM_TYPE_ID);
  useCommands();
  usePageContext({ title: t.places.myDrive, description: 'The top of the account’s own drive.' });

  const only = display.only;
  const matches = (item: DriveEntity) =>
    !only ||
    (only === 'shared-by-you'
      ? given.has(entityKey(item))
      : FAMILIES[only].includes(familyOf(item)));
  const own = (top.data?.entities ?? []).filter(
    (item) => item.ownerId === account.id && !item.data.inTrash,
  );
  const items = sortItems(
    own.filter((item) => display.shows(item) && matches(item)),
    display.sort,
    locale,
  );

  return (
    <Browser items={items}>
      <DrivePage
        place="myDrive"
        tools={<Display items={display.items} active={display.filtered} />}
      >
        <SilentSources />
        <FilterTags tags={display.tags} className="mb-4" />
        {top.isError ? (
          <LoadFailed onRetry={() => void top.refetch()} />
        ) : top.isPending ? (
          <DriveSkeleton list={display.view === 'list'} />
        ) : known && sources.length === 0 ? (
          <EmptyState title={t.states.noDriveTitle} text={t.states.noDriveText} />
        ) : items.length === 0 ? (
          display.filtered ? (
            <EmptyState
              title={t.states.filteredTitle}
              text={t.states.filteredText}
              action={{ label: t.states.clearFilter, onAct: display.clear }}
            />
          ) : (
            <EmptyState
              title={t.states.emptyDriveTitle}
              text={phone ? t.states.emptyDrivePhone : t.states.emptyDriveText}
            />
          )
        ) : (
          <ItemsView
            view={display.view}
            label={t.places.myDrive}
            groups={[{ id: 'all', items }]}
            filesTitle
          />
        )}
      </DrivePage>
    </Browser>
  );
}
