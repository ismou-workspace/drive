import { useAppSession, useDirectoryAccounts, usePageContext } from '@ismou-workspace/app-react';
import { useLocale } from '@ismou-workspace/translations/react';
import { Avatar, Display } from '@ismou-workspace/ui';
import { useDisplay } from '../features/display/use-display';
import { DrivePage } from '../features/frame/drive-page';
import {
  DriveSkeleton,
  EmptyState,
  LoadFailed,
  SilentSources,
} from '../features/frame/page-states';
import { sortItems } from '../features/items/drive-labels';
import { useTopItems } from '../features/items/use-drive-lists';
import { Browser } from '../features/views/browser';
import { ItemsView } from '../features/views/items-view';
import { useMessages } from '../translations';

export function SharedPage() {
  const t = useMessages();
  const locale = useLocale();
  const { account } = useAppSession();
  const display = useDisplay({});
  const top = useTopItems();
  usePageContext({ title: t.places.shared, description: 'What others shared with the account.' });

  const items = (top.data?.entities ?? []).filter(
    (item) => item.ownerId !== account.id && !item.data.inTrash,
  );
  const owners = useDirectoryAccounts(items.map((item) => item.ownerId));
  const latest = (group: typeof items) =>
    group
      .map((item) => item.updatedAt ?? item.createdAt ?? '')
      .toSorted()
      .at(-1) ?? '';
  const people = [...Map.groupBy(items, (item) => item.ownerId)].toSorted((a, b) =>
    latest(b[1]).localeCompare(latest(a[1])),
  );
  const ordered = people.flatMap(([, group]) => sortItems(group, display.sort, locale));

  return (
    <Browser items={ordered} destination={null}>
      <DrivePage place="shared" tools={<Display items={display.items} />}>
        <SilentSources />
        {top.isError ? (
          <LoadFailed onRetry={() => void top.refetch()} />
        ) : top.isPending ? (
          <DriveSkeleton list={display.view === 'list'} />
        ) : people.length === 0 ? (
          <EmptyState title={t.states.emptySharedTitle} text={t.states.emptySharedText} />
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-7">
            {people.map(([ownerId, group]) => {
              const person = owners.get(ownerId);
              const name = person?.name ?? t.frame.someone;
              return (
                <section key={ownerId} className="grid grid-cols-[minmax(0,1fr)] gap-4">
                  <div className="flex items-center gap-3">
                    <Avatar
                      name={name}
                      size={44}
                      {...(person?.avatar.kind === 'file'
                        ? { photo: person.avatar.url }
                        : { seed: person?.avatar.seed ?? ownerId })}
                    />
                    <div>
                      <h2 className="text-subtitle">{name}</h2>
                      <small className="text-grey text-small">{t.shared.count(group.length)}</small>
                    </div>
                  </div>
                  <ItemsView
                    view={display.view}
                    label={name}
                    groups={[{ id: ownerId, items: sortItems(group, display.sort, locale) }]}
                  />
                </section>
              );
            })}
          </div>
        )}
      </DrivePage>
    </Browser>
  );
}
