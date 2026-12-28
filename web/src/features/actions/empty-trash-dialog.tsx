import { Button, Dialog, Progress } from '@ismou-workspace/ui';
import { useState } from 'react';
import { deleteItem } from '../../api/drive-items.api';
import { useMessages } from '../../translations';
import type { DriveEntity } from '../items/drive-entity';

/** How many are deleted at once. */
const PARALLEL = 4;

export interface EmptyTrashDialogProps {
  items: readonly DriveEntity[];
  /** The other sources holding some of them. */
  sources: readonly string[];
  onClose: () => void;
  /** Once everything asked has been tried. */
  onDone: (failed: number) => void;
}

export function EmptyTrashDialog({ items, sources, onClose, onDone }: EmptyTrashDialogProps) {
  const t = useMessages();
  const [done, setDone] = useState<number>();
  const [failed, setFailed] = useState(0);

  async function empty() {
    setDone(0);
    let missed = 0;
    const left = [...items];
    const work = async () => {
      for (let item = left.shift(); item; item = left.shift()) {
        try {
          await deleteItem(item);
        } catch {
          missed += 1;
        }
        setDone((count) => (count ?? 0) + 1);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
    onDone(missed);
    if (missed === 0) onClose();
    else setFailed(missed);
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t.trash.emptyTitle}
      actions={
        failed > 0 || done !== undefined ? (
          <Button onClick={onClose}>{t.common.close}</Button>
        ) : (
          <>
            <Button onClick={onClose}>{t.remove.keep}</Button>
            <Button variant="danger" onClick={() => void empty()}>
              {t.trash.empty}
            </Button>
          </>
        )
      }
    >
      <p>{t.trash.emptyText(items.length)}</p>
      {sources.length > 0 && <p>{t.trash.emptySources(sources.join(', '))}</p>}
      {done !== undefined && (
        <Progress value={(done / Math.max(1, items.length)) * 100} label={t.trash.emptying} />
      )}
      {failed > 0 && <p role="alert">{t.trash.notDeleted(failed)}</p>}
    </Dialog>
  );
}
