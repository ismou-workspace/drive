import { fetchKindTemplate } from '@ismou-workspace/app-react';
import type { EntityKind } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useLocale } from '@ismou-workspace/translations/react';
import { Button, Dialog, Field, Segments, Select } from '@ismou-workspace/ui';
import { type FormEvent, useId, useState } from 'react';
import { useMessages } from '../../translations';
import type { Destination } from '../items/drive-entity';
import { nameError } from './names';

export interface CreateDialogProps {
  /** The kind of another app; `null`: a folder. */
  kind: EntityKind | null;
  /** The places it can be saved in, the first chosen. */
  destinations: readonly Destination[];
  onClose: () => void;
  create: (name: string, to: Destination, template: File | null) => Promise<void>;
}

export function CreateDialog({ kind, destinations, onClose, create }: CreateDialogProps) {
  const t = useMessages();
  const locale = useLocale();
  const form = useId();
  const [name, setName] = useState(t.names.untitled);
  const [provider, setProvider] = useState(destinations[0]?.providerId ?? 'drive');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const title = kind ? t.create.newOf(kind.kind) : t.create.newFolder;
  const to = destinations.find((one) => one.providerId === provider) ?? destinations[0];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!to) return;
    const chosen = name.trim() || t.names.untitled;
    const invalid = nameError(chosen, t.names);
    if (invalid) return setError(invalid);
    setBusy(true);
    let template: File | null = null;
    try {
      if (kind) {
        template = await fetchKindTemplate(DRIVE_ITEM_TYPE_ID, kind.appId, kind.kind, locale);
      }
    } catch {
      setBusy(false);
      return setError(t.create.templateFailed);
    }
    try {
      await create(chosen, to, template);
      onClose();
    } catch {
      setBusy(false);
      setError(t.toasts.failed);
    }
  }

  const options = destinations.map((one) => ({
    value: one.providerId,
    label: one.providerId === 'drive' ? t.create.onYourServer : one.name,
  }));

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      actions={
        <>
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="ink" type="submit" form={form} busy={busy}>
            {t.create.create}
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit} noValidate>
        <Field
          label={t.rename.name}
          value={name}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setName(event.target.value);
            setError(undefined);
          }}
          error={error}
        />
      </form>
      {kind && <p className="text-grey text-small">{t.create.opensWith(kind.appName)}</p>}
      {options.length === 2 && (
        <Segments
          full
          label={t.create.saveTo}
          options={options}
          value={provider}
          onChange={setProvider}
        />
      )}
      {options.length > 2 && (
        <Select label={t.create.saveTo} options={options} value={provider} onChange={setProvider} />
      )}
    </Dialog>
  );
}
