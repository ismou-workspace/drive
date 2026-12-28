import { entityKey, useGivenShares } from '@ismou-workspace/app-react';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { Button, Dialog, Field } from '@ismou-workspace/ui';
import { type FormEvent, useId, useState } from 'react';
import { useMessages } from '../../translations';
import type { DriveEntity } from '../items/drive-entity';
import { isTaken, nameError, stemLength } from './names';

export function RenameDialog({
  item,
  onClose,
  rename,
}: {
  item: DriveEntity;
  onClose: () => void;
  rename: (item: DriveEntity, name: string) => Promise<unknown>;
}) {
  const t = useMessages();
  const form = useId();
  const [name, setName] = useState(item.data.name);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const shared = useGivenShares(DRIVE_ITEM_TYPE_ID).has(entityKey(item));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const invalid = nameError(name, t.names);
    if (invalid) return setError(invalid);
    if (name.trim() === item.data.name) return onClose();
    setBusy(true);
    try {
      await rename(item, name.trim());
      onClose();
    } catch (failure) {
      setBusy(false);
      setError(isTaken(failure) ? t.names.taken : t.toasts.failed);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t.rename.title}
      actions={
        <>
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="ink" type="submit" form={form} busy={busy}>
            {t.rename.action}
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit} noValidate>
        <Field
          label={t.rename.name}
          value={name}
          autoFocus
          onFocus={(event) => event.target.setSelectionRange(0, stemLength(item.data.name))}
          onChange={(event) => {
            setName(event.target.value);
            setError(undefined);
          }}
          error={error}
        />
      </form>
      {shared && <p className="text-grey text-small">{t.rename.shared}</p>}
    </Dialog>
  );
}
