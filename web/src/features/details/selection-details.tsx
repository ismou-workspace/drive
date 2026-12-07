import { EmptyState } from '@ismou-workspace/ui';
import { StackSimpleIcon } from '@phosphor-icons/react';
import { useId } from 'react';
import { useMessages } from '../../translations';
import type { DriveEntity } from '../items/drive-entity';
import { useItemLabels } from '../items/drive-item-labels';
import { PanelBar } from './drive-item-details';

/** "2 folders, 3 files · 4.2 MB": what the picked items are, and the size of their files. */
function useSelectionSummary(items: readonly DriveEntity[]): string {
  const t = useMessages();
  const { formatBytes } = useItemLabels();
  const folders = items.filter((item) => item.data.kind === 'folder').length;
  const files = items.length - folders;
  const contents = t.selection.contents(folders, files);
  const bytes = items.reduce((total, item) => total + (item.data.size ?? 0), 0);
  return files > 0 ? `${contents} · ${formatBytes(bytes)}` : contents;
}

/** The details panel while several items are picked: how many, what they are. */
export function SelectionDetails({ items }: { items: readonly DriveEntity[] }) {
  const t = useMessages();
  const summary = useSelectionSummary(items);
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex h-full min-h-0 flex-col">
      <PanelBar />
      <div className="min-h-0 flex-1 overflow-y-auto pb-(--frame-clearance)">
        <EmptyState
          variant="plain"
          icon={<StackSimpleIcon />}
          title={<span id={titleId}>{t.browser.selected(items.length)}</span>}
          description={t.selection.description(summary)}
        />
      </div>
    </section>
  );
}
