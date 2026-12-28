import { Button, Dialog } from '@ismou-workspace/ui';
import { type ReactNode, useState } from 'react';

export interface Confirm {
  title: string;
  text?: ReactNode;
  cancel: string;
  confirm: string;
  danger?: boolean;
  run: () => unknown;
}

/** One question, two answers. */
export function ConfirmDialog({ ask, onClose }: { ask: Confirm; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open
      onClose={onClose}
      title={ask.title}
      actions={
        <>
          <Button onClick={onClose}>{ask.cancel}</Button>
          <Button
            variant={ask.danger ? 'danger' : 'ink'}
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await ask.run();
              } finally {
                onClose();
              }
            }}
          >
            {ask.confirm}
          </Button>
        </>
      }
    >
      {typeof ask.text === 'string' ? <p>{ask.text}</p> : ask.text}
    </Dialog>
  );
}
