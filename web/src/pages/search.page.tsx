import { AppAccount, usePageContext } from '@ismou-workspace/app-react';
import { DRIVE_SEARCH_DEFAULT_LIMIT } from '@ismou-workspace/drive-contracts';
import { Display, PageHead, SearchFacets } from '@ismou-workspace/ui';
import { useNavigate, useSearchParams } from 'react-router';
import { DRIVE_WEB_PARAMS, DRIVE_WEB_PATHS } from '../app.paths';
import { useDisplay } from '../features/display/use-display';
import { DrivePage } from '../features/frame/drive-page';
import {
  DriveSkeleton,
  EmptyState,
  LoadFailed,
  SilentSources,
} from '../features/frame/page-states';
import type { DriveEntity } from '../features/items/drive-entity';
import { familyOf } from '../features/items/drive-labels';
import { useSearchList } from '../features/items/use-drive-lists';
import { Browser } from '../features/views/browser';
import { ItemsView } from '../features/views/items-view';
import { useMessages } from '../translations';

const FACETS = ['all', 'folders', 'documents', 'media', 'other'] as const;
type Facet = (typeof FACETS)[number];

export function facetOf(item: DriveEntity): Exclude<Facet, 'all'> {
  const family = familyOf(item);
  if (family === 'folder') return 'folders';
  if (family === 'photo' || family === 'video') return 'media';
  if (['document', 'spreadsheet', 'presentation', 'pdf'].includes(family)) return 'documents';
  return 'other';
}

export function SearchPage() {
  const t = useMessages();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = params.get(DRIVE_WEB_PARAMS.search)?.trim() ?? '';
  const chosen = FACETS.find((one) => one === params.get(DRIVE_WEB_PARAMS.family)) ?? 'all';
  const display = useDisplay({ sorting: false });
  const search = useSearchList(query);
  usePageContext({ title: query, description: `Files and folders matching "${query}".` });

  const found = search.data?.entities ?? [];
  const items = chosen === 'all' ? found : found.filter((item) => facetOf(item) === chosen);
  const clear = () => void navigate(DRIVE_WEB_PATHS.recent);

  return (
    <Browser items={items}>
      <DrivePage
        head={
          <PageHead
            title={t.search.title(query)}
            onBack={() => void navigate(-1)}
            tools={<Display items={display.items} />}
            account={<AppAccount />}
          />
        }
      >
        <SilentSources />
        <SearchFacets
          query={query}
          onClear={clear}
          selected={chosen}
          onSelect={(id) =>
            setParams(
              (current) => {
                const next = new URLSearchParams(current);
                if (id === 'all') next.delete(DRIVE_WEB_PARAMS.family);
                else next.set(DRIVE_WEB_PARAMS.family, id);
                return next;
              },
              { replace: true },
            )
          }
          families={FACETS.map((id) => ({
            id,
            label: t.search.families[id],
            count:
              id === 'all' ? found.length : found.filter((item) => facetOf(item) === id).length,
          }))}
          className="mb-4"
        />
        {search.isError ? (
          <LoadFailed onRetry={() => void search.refetch()} />
        ) : query && search.isPending ? (
          <DriveSkeleton list={display.view === 'list'} />
        ) : found.length === 0 ? (
          <EmptyState
            title={t.states.noMatchTitle(query)}
            text={t.states.noMatchText}
            action={{ label: t.states.clearSearch, onAct: clear }}
          />
        ) : (
          <>
            <ItemsView
              view={display.view}
              label={t.search.title(query)}
              groups={[{ id: 'found', items }]}
              places
              filesTitle
            />
            {found.length === DRIVE_SEARCH_DEFAULT_LIMIT && (
              <p className="pt-7 text-center text-grey text-small">{t.states.firstOfSearch}</p>
            )}
          </>
        )}
      </DrivePage>
    </Browser>
  );
}
