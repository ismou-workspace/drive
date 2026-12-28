import { FileList, Folder, FolderGrid, GroupTitle, Wall } from '@ismou-workspace/ui';
import { useMessages } from '../../translations';
import type { DriveEntity } from '../items/drive-entity';
import type { Group } from '../items/drive-labels';
import { useBrowser } from './browser-context';
import { useEntries } from './use-entries';

export interface ItemsViewProps {
  view: 'wall' | 'list';
  /** A name for the list, for screen readers. */
  label: string;
  groups: readonly Group<DriveEntity>[];
  /** A list says where each thing is kept, rather than who has it. */
  places?: boolean;
  /** A wall of folders and files names its files. */
  filesTitle?: boolean;
}

/**
 * Things as a wall (folder cards first, then the files) or as a list, in groups when a page has
 * several.
 */
export function ItemsView({
  view,
  label,
  groups,
  places = false,
  filesTitle = false,
}: ItemsViewProps) {
  const t = useMessages();
  const { extras } = useBrowser();
  const { wallItem, folderEntry, fileEntry } = useEntries(
    groups.flatMap((group) => group.items),
    extras,
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {groups.map((group) => {
        const folders = group.items.filter((item) => item.data.kind === 'folder');
        const files = group.items.filter((item) => item.data.kind !== 'folder');
        return (
          <section key={group.id} className="grid grid-cols-[minmax(0,1fr)] gap-4">
            {group.title && <GroupTitle>{group.title}</GroupTitle>}
            {view === 'list' ? (
              <FileList label={label} files={group.items.map((item) => fileEntry(item, places))} />
            ) : (
              <>
                {folders.length > 0 && (
                  <FolderGrid aria-label={label}>
                    {folders.map((item) => {
                      const { id, ...props } = folderEntry(item);
                      return <Folder key={id} {...props} />;
                    })}
                  </FolderGrid>
                )}
                {files.length > 0 && (
                  <>
                    {filesTitle && folders.length > 0 && <GroupTitle>{t.groups.files}</GroupTitle>}
                    <Wall label={label} items={files.map(wallItem)} />
                  </>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
