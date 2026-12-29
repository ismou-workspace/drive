import { Button, Empty, Notice, PartialFailure, Skeleton } from '@ismou-workspace/ui';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { DRIVE_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import { useProviders, useTopItems } from '../items/use-drive-lists';

const BLOCKS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const WIDTHS = ['w-45', 'w-60', 'w-35', 'w-50'];

/** The shape of a wall, or of rows, while it comes. */
export function DriveSkeleton({ list = false }: { list?: boolean }) {
  const t = useMessages();
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t.common.loading}
      className={list ? 'grid gap-2' : 'flex flex-wrap gap-2'}
    >
      {BLOCKS.map((block, index) => (
        <Skeleton
          key={block}
          className={
            list ? 'h-14 w-full rounded-inner' : `h-57 flex-1 rounded-inner ${WIDTHS[index % 4]}`
          }
        />
      ))}
    </div>
  );
}

/** The files couldn't be loaded: a coral notice under the words, which it leaves when solved. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const t = useMessages();
  return (
    <Notice
      tone="danger"
      title={t.states.failedTitle}
      action={{ label: t.common.retry, onAct: onRetry }}
      className="mb-4"
    >
      {t.states.failedText}
    </Notice>
  );
}

/** One notice for the sources that didn't answer. */
export function SilentSources() {
  const t = useMessages();
  const { silent } = useProviders();
  const top = useTopItems();
  if (silent.length === 0) return null;
  const names = silent.map((provider) => provider.name);
  return (
    <PartialFailure sources={names} onRetry={() => void top.refetch()} className="mb-4">
      {t.states.partial(names.join(', '))}
    </PartialFailure>
  );
}

export function EmptyState({
  title,
  text,
  action,
}: {
  title: string;
  text?: ReactNode;
  action?: { label: string; onAct: () => void };
}) {
  return (
    <Empty
      title={title}
      {...(action && {
        action: (
          <Button variant="white" onClick={action.onAct}>
            {action.label}
          </Button>
        ),
      })}
    >
      {text}
    </Empty>
  );
}

/** A folder that is gone, or no longer reached. */
export function FolderGone() {
  const t = useMessages();
  const navigate = useNavigate();
  return (
    <EmptyState
      title={t.states.goneTitle}
      text={t.states.goneText}
      action={{ label: t.frame.home, onAct: () => navigate(DRIVE_WEB_PATHS.myDrive) }}
    />
  );
}

export function NotFound() {
  const t = useMessages();
  const navigate = useNavigate();
  return (
    <EmptyState
      title={t.frame.notFound}
      action={{ label: t.frame.home, onAct: () => navigate(DRIVE_WEB_PATHS.myDrive) }}
    />
  );
}
