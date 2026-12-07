import { entityKey, useAppSession } from '@ismou-workspace/app-react';
import { SearchPalette, type SearchPaletteGroup } from '@ismou-workspace/ui';
import { FileIcon, FileTextIcon, FolderSimpleIcon, ImageIcon } from '@phosphor-icons/react';
import { type ReactNode, useMemo, useState } from 'react';
import { useMessages } from '../../translations';
import { DriveItemIcon } from '../browser/use-item-interactions';
import type { DriveEntity } from '../items/drive-entity';
import { isPreviewable, opensInTab, useItemLabels } from '../items/drive-item-labels';
import { useDriveHandlers } from '../items/use-drive-handlers';
import { useDriveItemActions } from '../items/use-drive-item-actions';
import { useDriveLocation } from '../items/use-drive-location';
import {
  DRIVE_SEARCH_KINDS,
  type DriveSearchKind,
  placeOf,
  RESULTS_OF_ONE_KIND,
  RESULTS_PER_KIND,
  searchKindOf,
  useDriveSearch,
  usePlaceNames,
} from './use-drive-search';

const KIND_ICONS: Readonly<Record<DriveSearchKind, ReactNode>> = {
  folders: <FolderSimpleIcon />,
  documents: <FileTextIcon />,
  media: <ImageIcon />,
  other: <FileIcon />,
};

const isSearchKind = (id: string | undefined): id is DriveSearchKind =>
  DRIVE_SEARCH_KINDS.some((kind) => kind === id);

/**
 * The search across the drive, in the sidebar: every item the account reaches whose name holds
 * the query, grouped by kind (folders, then files by what they hold); the files changed last
 * with nothing typed. A result opens as a double click in the list opens it, a file nothing
 * shows (it would download) in its folder, its details open; "See all" lists every result.
 */
export function DriveSearch() {
  const t = useMessages();
  const { account } = useAppSession();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<DriveSearchKind>();
  const [open, setOpen] = useState(false);
  const { searching, results, recent, loading, failed } = useDriveSearch(query, { open });
  const { formatBytes, formatDate } = useItemLabels();
  const location = useDriveLocation();
  const actions = useDriveItemActions();
  const handlers = useDriveHandlers();

  const byKind = useMemo(() => {
    const groups: Record<DriveSearchKind, DriveEntity[]> = {
      folders: [],
      documents: [],
      media: [],
      other: [],
    };
    for (const item of results ?? []) groups[searchKindOf(item)].push(item);
    return groups;
  }, [results]);

  const shown: { id: string; label: string; items: readonly DriveEntity[] }[] = searching
    ? DRIVE_SEARCH_KINDS.filter((kind) => filter === undefined || kind === filter).map((kind) => ({
        id: kind,
        label: t.search.kinds[kind],
        items: byKind[kind].slice(0, filter ? RESULTS_OF_ONE_KIND : RESULTS_PER_KIND),
      }))
    : [{ id: 'recent', label: t.search.recent, items: recent ?? [] }];
  const placeName = usePlaceNames(shown.flatMap((group) => group.items));

  /** Whether the drive shows the file without downloading it: an app, its viewer, a tab. */
  const showable = (item: DriveEntity) =>
    handlers.openersOf(item).length > 0 || isPreviewable(item) || opensInTab(item);

  function openResult(item: DriveEntity) {
    if (item.data.kind === 'folder' || showable(item)) {
      actions.open(item);
      return;
    }
    const place = placeOf(item, account.id);
    location.showItemAt(
      place.kind === 'folder'
        ? location.folderTo(place.folder)
        : place.kind === 'my-drive'
          ? location.myDriveTo(place.providerId)
          : location.sharedTo,
      entityKey(item),
    );
  }

  const groups: SearchPaletteGroup[] = shown.map((group) => ({
    id: group.id,
    label: group.label,
    items: group.items.map((item) => ({
      id: entityKey(item),
      title: item.data.name,
      media: <DriveItemIcon item={item} size="md" shortcut={item.ownerId !== account.id} />,
      details: [
        placeName(item),
        item.updatedAt ? formatDate(item.updatedAt) : undefined,
        item.data.size === null ? undefined : formatBytes(item.data.size),
      ].filter((detail) => detail !== undefined),
      onSelect: () => openResult(item),
    })),
  }));

  return (
    <SearchPalette
      query={query}
      onQueryChange={setQuery}
      placeholder={t.search.placeholder}
      groups={groups}
      filters={DRIVE_SEARCH_KINDS.map((kind) => ({
        id: kind,
        label: t.search.kinds[kind],
        icon: KIND_ICONS[kind],
        count: byKind[kind].length,
      }))}
      filter={filter}
      onFilterChange={(next) => setFilter(isSearchKind(next) ? next : undefined)}
      loading={loading}
      failed={failed}
      onSeeAll={location.setSearch}
      onOpenChange={setOpen}
    />
  );
}
