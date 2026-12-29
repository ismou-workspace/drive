import { type EntitySource, useAppSession } from '@ismou-workspace/app-react';
import { Button, Dialog, Row, Skeleton, Tick } from '@ismou-workspace/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { listFolder, listItems } from '../../api/drive-items.api';
import { useMessages } from '../../translations';
import { type Destination, type DriveEntity, isFolder, refOf } from '../items/drive-entity';
import { useProviders } from '../items/use-drive-lists';
import { sameSpace } from './transfer';

const keyOf = (to: Destination) =>
  JSON.stringify([to.providerId, to.placeId ?? null, to.folder?.ownerId, to.folder?.id ?? null]);

interface Node {
  to: Destination;
  /** Why it takes nothing. */
  note?: string;
  /** Neither picked nor opened. */
  shut?: boolean;
}

/** Each level of folders is a step further in: the rows keep their place in one flat list. */
const INDENT = ['pl-2', 'pl-7', 'pl-14', 'pl-21', 'pl-28', 'pl-35', 'pl-42'] as const;

function useChildren(node: Node) {
  const { account } = useAppSession();
  const { to } = node;
  return useQuery({
    queryKey: ['entities', 'drive.item', 'tree', keyOf(to)],
    queryFn: async ({ signal }) => {
      const list = to.folder
        ? await listFolder(to.folder, signal)
        : await listItems({}, to.providerId, signal);
      return list.entities
        .filter((one) => isFolder(one) && (to.folder || one.ownerId === account.id))
        .toSorted((a, b) => a.data.name.localeCompare(b.data.name));
    },
    enabled: !node.shut,
  });
}

/** A folder, then every folder in it, all open: one row each, the chosen one picked. */
function TreeNode({
  node,
  level,
  items,
  chosen,
  onChoose,
}: {
  node: Node;
  level: number;
  items: readonly DriveEntity[];
  chosen: string | undefined;
  onChoose: (to: Destination) => void;
}) {
  const children = useChildren(node);
  const { to } = node;
  const key = keyOf(to);
  // Not where the things are, nor inside one of those moved.
  const moved = items.some(
    (item) => isFolder(item) && item.providerId === to.providerId && item.id === to.folder?.id,
  );
  const here = items.every(
    (item) =>
      item.providerId === to.providerId && (item.parent?.id ?? null) === (to.folder?.id ?? null),
  );
  const taken = node.shut || moved || here;
  const pick = () => onChoose(to);
  return (
    <>
      <Row
        media={{ kind: 'folder' }}
        title={to.name}
        {...(node.note && { detail: node.note })}
        current={chosen === key}
        {...(!taken && { onOpen: pick })}
        end={
          <Tick
            type="radio"
            name="move-destination"
            aria-label={to.name}
            checked={chosen === key}
            disabled={taken}
            onChange={pick}
          />
        }
        className={INDENT[Math.min(level, INDENT.length - 1)]}
      />
      {children.data?.map((folder) => (
        <TreeNode
          key={folder.id}
          node={{
            to: {
              providerId: folder.providerId,
              folder: refOf(folder),
              name: folder.data.name,
            },
          }}
          level={level + 1}
          items={items}
          chosen={chosen}
          onChoose={onChoose}
        />
      ))}
    </>
  );
}

export interface MoveDialogProps {
  items: readonly DriveEntity[];
  /** Chosen from the start: what something was dropped on. */
  initial?: Destination;
  onClose: () => void;
  /** Within the same space. */
  move: (to: Destination) => void;
  copy: (to: Destination) => void;
  /** To another space, the original then thrown away: asks first. */
  moveInstead: (to: Destination) => void;
}

/** The whole tree of folders, under the name of each source when there are several. */
export function MoveDialog({ items, initial, onClose, move, copy, moveInstead }: MoveDialogProps) {
  const t = useMessages();
  const { account } = useAppSession();
  const { sources, providers } = useProviders();
  const [chosen, setChosen] = useState(initial);
  const top = useQuery({
    queryKey: ['entities', 'drive.item', 'tree-top'],
    queryFn: ({ signal }) => listItems({}, undefined, signal),
  });
  const within = chosen && items.every((item) => sameSpace(item, chosen, account.id));

  const nameOf = (source: EntitySource) =>
    source.providerId === 'drive' ? t.move.myDrive : source.name;
  const roots: Node[] = sources.map((source) => {
    const provider = providers.get(source.providerId);
    const shut = !provider?.available || !provider.writable;
    return {
      to: {
        providerId: source.providerId,
        ...(source.placeId && { placeId: source.placeId }),
        folder: null,
        name: nameOf(source),
      },
      shut,
      ...(!provider?.available
        ? { note: t.move.notResponding }
        : !provider.writable && { note: t.move.readOnly }),
    };
  });
  // Someone else's things move within what they shared.
  const shares = new Map<string, DriveEntity>();
  for (const item of top.data?.entities ?? []) {
    if (
      isFolder(item) &&
      item.access.permissions.includes('write') &&
      items.some((one) => one.ownerId === item.ownerId && one.ownerId !== account.id)
    ) {
      shares.set(item.id, item);
    }
  }
  for (const share of shares.values()) {
    roots.push({
      to: { providerId: share.providerId, folder: refOf(share), name: share.data.name },
    });
  }

  const answer = (act: (to: Destination) => void) => () => {
    if (!chosen) return;
    onClose();
    act(chosen);
  };

  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={t.move.title(items.length, items[0]?.data.name ?? '')}
      actions={
        <>
          <Button onClick={onClose}>{t.common.cancel}</Button>
          {chosen && !within && <Button onClick={answer(moveInstead)}>{t.move.moveInstead}</Button>}
          <Button
            variant="ink"
            disabled={!chosen}
            onClick={answer(within || !chosen ? move : copy)}
          >
            {chosen && !within ? t.move.copy : t.move.move}
          </Button>
        </>
      }
    >
      {chosen && !within && <p>{t.move.copyNote(chosen.name)}</p>}
      {top.isError ? (
        <div role="alert" className="grid justify-items-start gap-2">
          <b>{t.move.loadFailedTitle}</b>
          <p>{t.move.loadFailedText}</p>
          <Button onClick={() => void top.refetch()}>{t.common.retry}</Button>
        </div>
      ) : top.isPending ? (
        <div aria-busy="true" className="grid gap-2">
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-11" />
          ))}
        </div>
      ) : (
        <ul aria-label={t.move.title(items.length, items[0]?.data.name ?? '')}>
          {roots.map((root) => (
            <TreeNode
              key={keyOf(root.to)}
              node={root}
              level={0}
              items={items}
              chosen={chosen && keyOf(chosen)}
              onChoose={setChosen}
            />
          ))}
        </ul>
      )}
    </Dialog>
  );
}
