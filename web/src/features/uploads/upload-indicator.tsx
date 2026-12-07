import {
  Button,
  FileTypeIcon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ProgressList,
  ProgressListItem,
  ProgressRing,
} from '@ismou-workspace/ui';
import { CheckIcon, UploadSimpleIcon, WarningIcon } from '@phosphor-icons/react';
import { useMessages } from '../../translations';
import { useItemLabels } from '../items/drive-item-labels';
import { failureOf, type Upload, useUploads } from './uploads-provider';

/** What an upload is at: waiting, going up, done, or why it failed. */
function useStatusLine() {
  const t = useMessages().uploads;
  const { formatBytes, formatPercent } = useItemLabels();
  return (upload: Upload): string => {
    switch (upload.status) {
      case 'queued':
        return t.queued(upload.destination);
      case 'uploading':
        return t.progress(
          formatPercent(upload.progress),
          formatBytes(upload.size),
          upload.destination,
        );
      case 'done':
        return t.uploaded(formatBytes(upload.size), upload.destination);
      case 'failed':
        return failureOf(upload, t);
    }
  };
}

const isPending = (upload: Upload) => upload.status === 'queued' || upload.status === 'uploading';

/**
 * The upload status at the foot of the sidebar, once something was uploaded: a ring filling as
 * the files go up, and what they are at, opening the list of uploads with each one's progress.
 */
export function UploadIndicator() {
  const t = useMessages().uploads;
  const statusLine = useStatusLine();
  const { uploads, clearFinished, detailsOpen, setDetailsOpen } = useUploads();
  if (uploads.length === 0) return null;

  const pending = uploads.filter(isPending).length;
  const failed = uploads.filter((upload) => upload.status === 'failed').length;
  const totalBytes = uploads.reduce((total, upload) => total + upload.size, 0);
  const sentBytes = uploads.reduce(
    (total, upload) =>
      total + (upload.status === 'failed' ? upload.size : upload.size * upload.progress),
    0,
  );
  const overall = totalBytes === 0 ? 100 : (sentBytes / totalBytes) * 100;
  const label = pending > 0 ? t.uploading(pending) : failed > 0 ? t.failedCount(failed) : t.done;
  const tone = pending > 0 ? 'primary' : failed > 0 ? 'danger' : 'success';

  return (
    <Popover open={detailsOpen} onOpenChange={setDetailsOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" aria-label={label} className="w-full justify-start">
          <ProgressRing value={overall} label={label} tone={tone}>
            {pending > 0 ? <UploadSimpleIcon /> : failed > 0 ? <WarningIcon /> : <CheckIcon />}
          </ProgressRing>
          <span className="truncate">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent side="right" align="end" className="w-96">
        <ProgressList
          title={label}
          action={
            pending < uploads.length && (
              <Button variant="ghost" size="sm" onClick={clearFinished}>
                {t.clearFinished}
              </Button>
            )
          }
          footer={failed > 0 && t.retryHint}
        >
          {uploads.toReversed().map((upload) => (
            <ProgressListItem
              key={upload.id}
              media={
                <FileTypeIcon
                  kind="file"
                  contentType={upload.contentType}
                  name={upload.name}
                  size="sm"
                />
              }
              title={upload.name}
              description={statusLine(upload)}
              value={
                upload.status === 'done'
                  ? undefined
                  : upload.status === 'failed'
                    ? 100
                    : upload.progress * 100
              }
              tone={upload.status === 'failed' ? 'danger' : 'primary'}
              progressLabel={t.progressOf(upload.name)}
            />
          ))}
        </ProgressList>
      </PopoverContent>
    </Popover>
  );
}
