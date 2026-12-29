import { useLocale } from '@ismou-workspace/translations/react';
import { Button, buttonStyles, KindIcon, Sheet, Skeleton, Spinner } from '@ismou-workspace/ui';
import { ApiError } from '@ismou-workspace/web-kit';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { fetchArchiveEntries } from '../../api/drive.api';
import { contentUrl, fetchContent } from '../../api/drive-items.api';
import { useMessages } from '../../translations';
import { type DriveEntity, folderTarget, refOf } from '../items/drive-entity';
import { formatBytes, kindIconOf } from '../items/drive-labels';

const PdfPages = lazy(async () => ({
  default: (await import('@ismou-workspace/ui/pdf')).PdfPages,
}));
const RichText = lazy(async () => ({
  default: (await import('@ismou-workspace/ui/rich')).RichText,
}));

/** What is read of a text: its first megabyte. */
export const TEXT_LIMIT = 1024 * 1024;

const sheet = 'w-full max-w-170 self-start';
const loading = (
  <div className="grid place-items-center">
    <Spinner />
  </div>
);

export function PdfBody({ item }: { item: DriveEntity }) {
  return (
    <Suspense fallback={loading}>
      <PdfPages source={contentUrl(item)} className={sheet} />
    </Suspense>
  );
}

function useText(item: DriveEntity) {
  return useQuery({
    queryKey: ['drive-text', contentUrl(item), item.data.contentChangedAt],
    queryFn: async ({ signal }) => {
      const response = await fetchContent(item, {
        signal,
        headers: { range: `bytes=0-${TEXT_LIMIT - 1}` },
      });
      return response.text();
    },
    retry: false,
  });
}

/** A text on its sheet: prose as it is written, code in monospace, markdown rendered. */
export function TextBody({
  item,
  format,
}: {
  item: DriveEntity;
  format: 'text' | 'code' | 'markdown';
}) {
  const t = useMessages();
  const text = useText(item);
  if (text.isError) return <FailedBody onRetry={() => void text.refetch()} />;
  if (text.data === undefined) return loading;
  return (
    <div className="grid w-full max-w-170 gap-3 self-start">
      {(item.data.size ?? 0) > TEXT_LIMIT && (
        <p className="text-grey text-small">{t.viewer.firstMegabyte}</p>
      )}
      {format === 'markdown' ? (
        <Suspense fallback={loading}>
          <Sheet>
            <RichText>{text.data}</RichText>
          </Sheet>
        </Suspense>
      ) : format === 'code' ? (
        <Sheet>
          <pre>{text.data}</pre>
        </Sheet>
      ) : (
        <Sheet className="whitespace-pre-wrap">{text.data}</Sheet>
      )}
    </div>
  );
}

export function ArchiveBody({ item }: { item: DriveEntity }) {
  const t = useMessages();
  const locale = useLocale();
  const entries = useQuery({
    queryKey: ['drive-archive', contentUrl(item), item.data.contentChangedAt],
    queryFn: ({ signal }) => fetchArchiveEntries(folderTarget(refOf(item)), signal),
    retry: false,
  });
  if (entries.isError) {
    // Another kind of archive, or one that can't be read: as a file of no known type.
    return entries.error instanceof ApiError && entries.error.status === 415 ? (
      <UnknownBody item={item} />
    ) : (
      <FailedBody onRetry={() => void entries.refetch()} />
    );
  }
  if (!entries.data) return <Skeleton className={`${sheet} h-64 rounded-box`} />;
  const rest = entries.data.total - entries.data.entries.length;
  return (
    <Sheet className="grid gap-1">
      <ul className="grid gap-1">
        {entries.data.entries.map((entry) => (
          <li key={entry.path} className="flex items-center gap-3">
            <span className="wrap-anywhere min-w-0 flex-1">{entry.path}</span>
            <span className="text-grey text-small">{formatBytes(entry.size, t, locale)}</span>
          </li>
        ))}
      </ul>
      {rest > 0 && <p className="text-grey text-small">{t.viewer.more(rest)}</p>}
    </Sheet>
  );
}

/** A document: a picture of its first page, and the app that opens it. */
export function DocumentBody({
  item,
  picture,
  openIn,
}: {
  item: DriveEntity;
  picture: string | undefined;
  openIn: { label: string; onAct: () => void } | undefined;
}) {
  if (!picture && !openIn) return <UnknownBody item={item} />;
  return (
    <div className="grid justify-items-center gap-4">
      {picture ? (
        <img
          src={picture}
          alt={item.data.name}
          className="max-h-[70vh] max-w-full rounded-box bg-white shadow-paper"
        />
      ) : (
        <KindIcon kind={kindIconOf(item)} size={44} />
      )}
      {openIn && (
        <Button variant="ink" onClick={openIn.onAct}>
          {openIn.label}
        </Button>
      )}
    </div>
  );
}

export function UnknownBody({ item }: { item: DriveEntity }) {
  const t = useMessages();
  return (
    <div className="grid max-w-120 justify-items-center gap-4 text-center">
      <KindIcon kind={kindIconOf(item)} size={44} />
      <p>{t.viewer.noPreview}</p>
      <a
        href={contentUrl(item)}
        download={item.data.name}
        data-ink
        className={buttonStyles({ variant: 'ink' })}
      >
        {t.common.download}
      </a>
    </div>
  );
}

export function FailedBody({ onRetry }: { onRetry: () => void }) {
  const t = useMessages();
  return (
    <div className="grid justify-items-center gap-3 text-center">
      <p>{t.viewer.failed}</p>
      <Button variant="white" onClick={onRetry}>
        {t.common.retry}
      </Button>
    </div>
  );
}

export function GoneBody() {
  const t = useMessages();
  return (
    <div className="grid justify-items-center gap-2 text-center">
      <b className="font-medium text-title">{t.viewer.goneTitle}</b>
      <p>{t.viewer.goneText}</p>
    </div>
  );
}
