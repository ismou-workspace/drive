import { MAX_STORED_FILE_BYTES } from '@ismou-workspace/contracts';
import { useFormatLocale, useLocale } from '@ismou-workspace/translations/react';
import { Button, Dialog, useFilePicker } from '@ismou-workspace/ui';
import { useState } from 'react';
import { useMessages } from '../../translations';
import type { DriveEntity } from '../items/drive-entity';
import { formatBytes, formatDay } from '../items/drive-labels';
import { FileZone } from './file-zone';

const extension = (name: string) => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

export function ReplaceDialog({
  item,
  onClose,
  replace,
}: {
  item: DriveEntity;
  onClose: () => void;
  replace: (item: DriveEntity, file: File) => Promise<unknown>;
}) {
  const t = useMessages();
  const locale = useLocale();
  const dates = useFormatLocale();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const picker = useFilePicker({ multiple: false, onPick: ([picked]) => setFile(picked?.file) });
  const tooLarge = !!file && file.size > MAX_STORED_FILE_BYTES;
  const next = file ? extension(file.name) : '';
  const current = extension(item.data.name);

  return (
    <Dialog
      open
      onClose={onClose}
      title={t.replace.title(item.data.name)}
      actions={
        <>
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button
            variant="ink"
            busy={busy}
            disabled={!file || tooLarge}
            onClick={async () => {
              if (!file) return;
              setBusy(true);
              try {
                await replace(item, file);
                onClose();
              } catch {
                setBusy(false);
                setFailed(true);
              }
            }}
          >
            {t.replace.action}
          </Button>
        </>
      }
    >
      <p>{t.replace.text}</p>
      {picker.input}
      {file ? (
        <div className="grid justify-items-start gap-1">
          <b className="wrap-anywhere">{file.name}</b>
          <span className="text-grey text-small">
            {formatBytes(file.size, t, locale)},{' '}
            {t.replace.replaces(
              formatBytes(item.data.size ?? 0, t, locale),
              formatDay(item.updatedAt ?? item.createdAt, t, dates),
            )}
          </span>
          <Button size="small" onClick={picker.open}>
            {t.replace.change}
          </Button>
        </div>
      ) : (
        <FileZone where={t.replace.zone} onFiles={([picked]) => setFile(picked?.file)}>
          <Button onClick={picker.open}>{t.replace.choose}</Button>
        </FileZone>
      )}
      {tooLarge && <p role="alert">{t.replace.tooLarge(MAX_STORED_FILE_BYTES / (1024 * 1024))}</p>}
      {next !== current && file && !tooLarge && <p>{t.replace.otherType(next, current)}</p>}
      {failed && <p role="alert">{t.toasts.failed}</p>}
    </Dialog>
  );
}
