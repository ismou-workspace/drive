import { useGivenShares, usePageContext } from '@ismou-workspace/app-react';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useFormatLocale, useLocale } from '@ismou-workspace/translations/react';
import { Button, Display, FilterTags, Spinner } from '@ismou-workspace/ui';
import { useEffect, useRef } from 'react';
import { ONLY_FAMILIES, useDisplay } from '../features/display/use-display';
import { DrivePage } from '../features/frame/drive-page';
import {
  DriveSkeleton,
  EmptyState,
  LoadFailed,
  SilentSources,
} from '../features/frame/page-states';
import { groupByPeriod, sortItems } from '../features/items/drive-labels';
import { useFiles, useItemsByKey } from '../features/items/use-drive-lists';
import { Browser } from '../features/views/browser';
import { ItemsView } from '../features/views/items-view';
import { useMessages } from '../translations';

/** Asks for the next files once its end comes into view. */
function Sentinel({ onSeen }: { onSeen: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef(onSeen);
  seen.current = onSeen;
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && seen.current(),
      {
        rootMargin: '50%',
      },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="grid place-items-center py-4">
      <Spinner />
    </div>
  );
}

export function RecentPage() {
  const t = useMessages();
  const locale = useLocale();
  const dates = useFormatLocale();
  const display = useDisplay({ only: true, sources: true });
  const sharedByYou = display.only === 'shared-by-you';
  const files = useFiles({
    sort: display.sort,
    families: display.only ? ONLY_FAMILIES[display.only] : '',
    enabled: !sharedByYou,
  });
  const given = useGivenShares(DRIVE_ITEM_TYPE_ID);
  const byKey = useItemsByKey(sharedByYou ? [...given.keys()] : []);
  usePageContext({ title: t.places.recent, description: 'The files changed last.' });

  const all = sharedByYou
    ? sortItems(
        byKey.items.filter((item) => item.data.kind === 'file' && !item.data.inTrash),
        display.sort,
        locale,
      )
    : display.sort === 'updated'
      ? files.files
      : sortItems(files.files, display.sort, locale);
  const items = all.filter(display.shows);
  const groups =
    display.sort === 'updated' && !sharedByYou
      ? groupByPeriod(items, t, dates)
      : [{ id: 'all', items }];
  const pending = sharedByYou ? byKey.pending : files.query.isPending;
  const failed = !sharedByYou && files.query.isError;

  return (
    <Browser items={items}>
      <DrivePage place="recent" tools={<Display items={display.items} active={display.filtered} />}>
        <SilentSources />
        <FilterTags tags={display.tags} className="mb-4" />
        {failed ? (
          <LoadFailed onRetry={() => void files.query.refetch()} />
        ) : pending ? (
          <DriveSkeleton list={display.view === 'list'} />
        ) : items.length === 0 ? (
          display.filtered ? (
            <EmptyState
              title={t.states.filteredTitle}
              text={t.states.filteredText}
              action={{ label: t.states.clearFilter, onAct: display.clear }}
            />
          ) : (
            <EmptyState title={t.states.emptyRecentTitle} text={t.states.emptyRecentText} />
          )
        ) : (
          <>
            <ItemsView view={display.view} label={t.places.recent} groups={groups} places />
            {files.query.hasNextPage && (
              <Sentinel onSeen={() => void files.query.fetchNextPage()} />
            )}
            {files.truncated && (
              <p className="pt-7 text-center text-grey text-small">{t.states.firstOfFiles}</p>
            )}
            {files.query.isFetchNextPageError && (
              <Button variant="white" onClick={() => void files.query.fetchNextPage()}>
                {t.common.retry}
              </Button>
            )}
          </>
        )}
      </DrivePage>
    </Browser>
  );
}
