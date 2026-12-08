import { entityKey } from '@ismou-workspace/app-react';
import {
  cn,
  EntityMenu,
  EntityMenuButton,
  ErrorAlert,
  PageHeader,
  Panel,
  RowListSkeleton,
  SegmentedControl,
  SelectionBar,
  Stack,
  TileGridSkeleton,
  useAreaSelection,
} from '@ismou-workspace/ui';
import { ListBulletsIcon, SquaresFourIcon } from '@phosphor-icons/react';
import type * as React from 'react';
import { useEffect, useMemo, useRef } from 'react';
import { useMessages } from '../../translations';
import { useDriveAssistant } from '../assistant/use-drive-assistant';
import { DriveItemDetails } from '../details/drive-item-details';
import { SelectionDetails } from '../details/selection-details';
import { type DriveDestination, type DriveEntity, foldersFirst } from '../items/drive-entity';
import { useDriveClipboard } from '../items/use-drive-clipboard';
import { isTrashed, useDriveItemActions } from '../items/use-drive-item-actions';
import { type DriveLayoutMode, useDriveLocation } from '../items/use-drive-location';
import { useDriveWorkspace } from '../workspace/drive-workspace';
import { ENTRY_SELECTOR, ITEM_SELECTOR } from './drive-item-focus';
import { DriveItemGrid } from './drive-item-grid';
import { DriveItemList } from './drive-item-list';
import { useNewItemActions } from './use-new-item-actions';

/**
 * The picked items, floating at the bottom of the list: how many, and their menu (the same as a
 * right-click on them), which keeps the bar narrow whatever they allow.
 */
function ItemsSelectionBar() {
  const t = useMessages();
  const { selectedItems, setSelection } = useDriveWorkspace();
  const actions = useDriveItemActions();
  return (
    <SelectionBar
      count={selectedItems.length}
      label={t.browser.selected(selectedItems.length)}
      onClear={() => setSelection([])}
    >
      <EntityMenu
        label={t.browser.selectionActions}
        actions={actions.actionsForItems(selectedItems)}
      >
        <EntityMenuButton />
      </EntityMenu>
    </SelectionBar>
  );
}

export interface DriveBrowserProps {
  title: string;
  /** Above the title: where the listed folder sits. */
  breadcrumbs?: React.ReactNode;
  /** Under the title; the count of items when omitted. */
  description?: string;
  /** Next to the layout switch, e.g. sharing the open folder. */
  actions?: React.ReactNode;
  /** The listed items; `undefined` while loading. */
  items: readonly DriveEntity[] | undefined;
  error: Error | null;
  /** Shown when there is no item. */
  empty: React.ReactNode;
  /** Where new folders and uploads go from here; none when nothing can be added. */
  destination?: DriveDestination;
  /** The items not owned by the account are shared with it: they get a shared mark. */
  markShortcuts?: boolean;
}

/**
 * A list of items in one panel, full width; once an item's details are open, a second panel
 * shows them on the right and the list narrows. Items are picked like in a file manager, and
 * Ctrl/⌘ + A, X, C, V, Escape and Delete act on the selection.
 */
export function DriveBrowser({
  title,
  breadcrumbs,
  description,
  actions,
  items: given,
  error,
  empty,
  destination,
  markShortcuts = false,
}: DriveBrowserProps) {
  const t = useMessages();
  const { layout, setLayout, openItemKey, openDetails, closeDetails } = useDriveLocation();
  // Folders first, as the cards group them: the selection and the viewer follow this order.
  const items = useMemo(() => given && foldersFirst(given), [given]);
  const workspace = useDriveWorkspace();
  const { selectedKeys, setSelection, setListing, selectedItems, openDialog } = workspace;
  const itemActions = useDriveItemActions();
  const newItems = useNewItemActions(destination);
  const clipboard = useDriveClipboard();
  const anchor = useRef<string>(undefined);
  const split = openItemKey !== undefined;
  const selecting = selectedKeys.size > 0;

  useEffect(() => {
    if (items) setListing(items);
  }, [items, setListing]);
  useDriveAssistant({ title, items });

  // A new place starts with nothing picked.
  useEffect(() => () => setSelection([]), [setSelection]);

  // The open details follow the selection: the one item picked (a right-click, a Ctrl/⌘ click).
  const [onlySelectedKey] = selectedKeys.size === 1 ? selectedKeys : [];
  useEffect(() => {
    if (split && onlySelectedKey && onlySelectedKey !== openItemKey) openDetails(onlySelectedKey);
  }, [split, onlySelectedKey, openItemKey, openDetails]);

  // A band drawn from beside the items picks those it touches; with Ctrl/⌘ or Shift, in addition.
  const pickedBefore = useRef<ReadonlySet<string>>(new Set());
  const areaRef = useAreaSelection({
    disabled: !items?.length,
    onStart: (additive) => {
      pickedBefore.current = additive ? selectedKeys : new Set();
    },
    onChange: (keys) => setSelection(new Set([...pickedBefore.current, ...keys])),
  });

  /** A click or a right-click beside the items picks nothing: the details close with it. */
  function clearSelection() {
    setSelection([]);
    if (split) closeDetails();
  }

  const isBesideItems = (event: React.MouseEvent) =>
    !(event.target as HTMLElement).closest(ENTRY_SELECTOR);

  function handleClickBeside(event: React.MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (isBesideItems(event)) clearSelection();
  }

  function onSelect(item: DriveEntity, event: React.MouseEvent | React.KeyboardEvent) {
    const listed = items ?? [];
    if (event.metaKey || event.ctrlKey) {
      const next = new Set(selectedKeys);
      if (next.has(entityKey(item))) next.delete(entityKey(item));
      else next.add(entityKey(item));
      setSelection(next);
      anchor.current = entityKey(item);
      return;
    }
    const from = listed.findIndex((candidate) => entityKey(candidate) === anchor.current);
    if (event.shiftKey && from >= 0) {
      const to = listed.findIndex((candidate) => entityKey(candidate) === entityKey(item));
      const [start, end] = from < to ? [from, to] : [to, from];
      setSelection(listed.slice(start, end + 1).map(entityKey));
      return;
    }
    setSelection([entityKey(item)]);
    anchor.current = entityKey(item);
    openDetails(entityKey(item));
  }

  function onToggle(item: DriveEntity) {
    const next = new Set(selectedKeys);
    if (next.has(entityKey(item))) next.delete(entityKey(item));
    else next.add(entityKey(item));
    setSelection(next);
    anchor.current = entityKey(item);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const listed = items ?? [];
    if (event.key === 'Escape') {
      if (selecting) setSelection([]);
      else closeDetails();
      return;
    }
    const command = event.metaKey || event.ctrlKey;
    if (event.key === 'a' && command) {
      event.preventDefault();
      setSelection(listed.map(entityKey));
      return;
    }
    // Cut, copy and paste, on live items; pasting where items can be added.
    const live = selectedItems.length > 0 && !selectedItems.some(isTrashed);
    if (command && event.key === 'x' && live && selectedItems.every(itemActions.canMove)) {
      event.preventDefault();
      clipboard.cut(selectedItems);
      return;
    }
    if (command && event.key === 'c' && live) {
      event.preventDefault();
      clipboard.copy(selectedItems);
      return;
    }
    if (command && event.key === 'v' && destination && clipboard.canPasteInto(destination)) {
      event.preventDefault();
      clipboard.paste(destination);
      return;
    }
    if (event.key === 'Delete' && selectedItems.length > 0) {
      // Out of the trash, Delete moves to the trash; in it, it asks to delete for good.
      if (selectedItems.every(itemActions.canDelete)) {
        openDialog({ kind: 'delete', items: selectedItems });
      } else if (!selectedItems.some(isTrashed) && selectedItems.every(itemActions.canTrash)) {
        itemActions.moveToTrash(selectedItems);
      }
      return;
    }
    const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const elements = [...event.currentTarget.querySelectorAll<HTMLElement>(ITEM_SELECTOR)];
    if (elements.length === 0) return;
    event.preventDefault();
    const current = elements.indexOf(document.activeElement as HTMLElement);
    const last = elements.length - 1;
    const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? last
          : forward
            ? Math.min(current + 1, last)
            : Math.max(current - 1, 0);
    elements[next]?.focus();
    elements[next]?.scrollIntoView?.({ block: 'nearest' });
  }

  function renderBody() {
    if (error && !items) return <ErrorAlert title={t.browser.loadFailed} error={error} />;
    if (!items) {
      return layout === 'cards' ? (
        <TileGridSkeleton label={t.browser.loading} />
      ) : (
        <RowListSkeleton label={t.browser.loading} rows={6} media="square" />
      );
    }
    if (items.length === 0) return empty;
    const handlers = { onSelect, onToggle, markShortcuts };
    return layout === 'cards' ? (
      <DriveItemGrid items={items} {...handlers} />
    ) : (
      <DriveItemList items={items} compact={split} selecting={selecting} {...handlers} />
    );
  }

  return (
    <>
      <Panel className={cn('flex-1', split && 'hidden md:block')}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: keys of the items it holds. */}
        <div className="flex h-full min-h-0 flex-col" onKeyDown={handleKeyDown}>
          <div className="shrink-0 px-(--frame-gutter) pt-8 pb-6">
            <Stack gap="sm">
              {breadcrumbs}
              <PageHeader
                title={title}
                description={description ?? (items ? t.labels.itemCount(items.length) : ' ')}
                actions={
                  <>
                    {actions}
                    <SegmentedControl<DriveLayoutMode>
                      label={t.browser.layout}
                      value={layout}
                      onValueChange={setLayout}
                      options={[
                        // The default first.
                        { value: 'cards', label: t.browser.cards, icon: <SquaresFourIcon /> },
                        { value: 'list', label: t.browser.list, icon: <ListBulletsIcon /> },
                      ]}
                      iconOnly
                    />
                  </>
                }
              />
            </Stack>
          </div>
          {/* A right-click beside the items adds one here, like the "New" button. */}
          <EntityMenu label={t.browser.addTo(title)} actions={newItems.actions}>
            {/* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: a click beside the items; Escape does the same from the keyboard. */}
            <div
              ref={areaRef}
              // Its items end past the assistant's composer, when one floats over the panels.
              className="min-h-0 flex-1 overflow-y-auto pb-(--frame-clearance)"
              onClick={handleClickBeside}
              // Even where nothing can be added (no menu): a right-click beside picks nothing.
              onContextMenu={(event) => isBesideItems(event) && clearSelection()}
            >
              <div className="px-(--frame-gutter) pb-28">{renderBody()}</div>
            </div>
          </EntityMenu>
        </div>
        <ItemsSelectionBar />
        {newItems.pickers}
      </Panel>
      {openItemKey && (
        <Panel appear className="flex-1">
          {selectedItems.length > 1 ? (
            <SelectionDetails items={selectedItems} />
          ) : (
            <DriveItemDetails
              key={openItemKey}
              item={items?.find((item) => entityKey(item) === openItemKey)}
              loading={items === undefined}
            />
          )}
        </Panel>
      )}
    </>
  );
}
