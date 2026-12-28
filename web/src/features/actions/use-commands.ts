import { fetchEntityKinds, useUndoable } from '@ismou-workspace/app-react';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { DRIVE_WEB_PARAMS } from '../../app.paths';
import { useMessages } from '../../translations';
import { useDriveActions } from './drive-actions';

/** `?new=`: the bar's commands, done once on My Drive. */
export function useCommands() {
  const t = useMessages();
  const actions = useDriveActions();
  const { done } = useUndoable();
  const [params, setParams] = useSearchParams();
  const asked = params.get(DRIVE_WEB_PARAMS.new);
  const wantsKind = asked === 'document' || asked === 'spreadsheet';
  const kinds = useQuery({
    queryKey: ['entities', DRIVE_ITEM_TYPE_ID, 'commands-kinds'],
    queryFn: ({ signal }) => fetchEntityKinds(DRIVE_ITEM_TYPE_ID, signal),
    enabled: wantsKind,
  });
  const ready = !wantsKind || !kinds.isPending;

  useEffect(() => {
    if (!asked || !ready) return;
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete(DRIVE_WEB_PARAMS.new);
        return next;
      },
      { replace: true },
    );
    if (asked === 'folder') actions.create(null, actions.home());
    else if (asked === 'upload') actions.uploadDialog(actions.home());
    else if (wantsKind) {
      const kind = kinds.data?.kinds.find((one) => one.kind === asked && one.hasTemplate);
      if (kind) actions.create(kind, null);
      else done({ message: t.create.noApp });
    }
  }, [asked, ready]);
}
