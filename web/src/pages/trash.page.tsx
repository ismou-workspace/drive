import { usePageContext, useUndoable } from '@ismou-workspace/app-react';
import { Button, Display, FilterTags } from '@ismou-workspace/ui';
import { useDriveActions } from '../features/actions/drive-actions';
import { useDisplay } from '../features/display/use-display';
import { DrivePage } from '../features/frame/drive-page';
import {
  DriveSkeleton,
  EmptyState,
  LoadFailed,
  SilentSources,
} from '../features/frame/page-states';
import { usePreferences, useTrashList } from '../features/items/use-drive-lists';
import { Browser } from '../features/views/browser';
import { ItemsView } from '../features/views/items-view';
import { useMessages } from '../translations';

export function TrashPage() {
  const t = useMessages();
  const display = useDisplay({ sources: true, sorting: false });
  const trash = useTrashList();
  const { trashDays } = usePreferences();
  const actions = useDriveActions();
  const { done } = useUndoable();
  usePageContext({ title: t.places.trash, description: 'What was moved to the trash.' });

  const items = (trash.data?.entities ?? [])
    .filter(display.shows)
    .toSorted((a, b) => (b.data.trashedAt ?? '').localeCompare(a.data.trashedAt ?? ''));

  return (
    <Browser
      items={items}
      destination={null}
      trash
      onFolder={() => done({ message: t.trash.openFolder })}
    >
      <DrivePage place="trash" tools={<Display items={display.items} active={display.filtered} />}>
        <SilentSources />
        <FilterTags tags={display.tags} className="mb-4" />
        {trash.isError ? (
          <LoadFailed onRetry={() => void trash.refetch()} />
        ) : trash.isPending ? (
          <DriveSkeleton list={display.view === 'list'} />
        ) : items.length === 0 ? (
          <EmptyState title={t.states.emptyTrashTitle} text={t.states.emptyTrashText(trashDays)} />
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>{t.trash.kept(String(trashDays))}</p>
              <Button
                variant="danger"
                onClick={() => actions.emptyTrash(trash.data?.entities ?? [])}
              >
                {t.trash.empty}
              </Button>
            </div>
            <ItemsView
              view={display.view}
              label={t.places.trash}
              groups={[{ id: 'all', items }]}
              places
            />
          </div>
        )}
      </DrivePage>
    </Browser>
  );
}
