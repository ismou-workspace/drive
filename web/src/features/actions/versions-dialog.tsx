import { useAppSession } from '@ismou-workspace/app-react';
import { useFormatLocale, useLocale } from '@ismou-workspace/translations/react';
import { Button, Dialog, Empty } from '@ismou-workspace/ui';
import { Versions } from '@ismou-workspace/ui/editor';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { contentUrl, fetchVersions } from '../../api/drive-items.api';
import { useMessages } from '../../translations';
import type { DriveEntity } from '../items/drive-entity';
import { familyOf, formatBytes, formatDateTime } from '../items/drive-labels';
import { useNames } from '../items/use-drive-lists';

export interface VersionsDialogProps {
  item: DriveEntity;
  onClose: () => void;
  /** Absent: the account may not change the file. */
  onRestore?: (version: number) => void;
}

export default function VersionsDialog({ item, onClose, onRestore }: VersionsDialogProps) {
  const t = useMessages();
  const locale = useLocale();
  const dates = useFormatLocale();
  const { account } = useAppSession();
  const list = useQuery({
    queryKey: ['entities', 'drive.item', 'versions', item.providerId, item.ownerId, item.id],
    queryFn: ({ signal }) => fetchVersions(item, signal),
  });
  const versions = list.data?.versions ?? [];
  const names = useNames(versions.flatMap((one) => one.createdBy.accountId ?? []));
  const [selected, setSelected] = useState<string>();
  const current = String(versions[0]?.version ?? '');
  const shown = selected ?? String(versions[1]?.version ?? current);
  const version = Number(shown);
  const family = familyOf(item);
  const url = version ? contentUrl(item, version) : '';

  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={t.versions.title}
      actions={
        <>
          <Button onClick={onClose}>{t.common.close}</Button>
          {onRestore && versions.length > 1 && shown !== current && (
            <Button
              variant="ink"
              onClick={() => {
                onClose();
                onRestore(version);
              }}
            >
              {t.versions.restore}
            </Button>
          )}
        </>
      }
    >
      {list.isSuccess && versions.length < 2 ? (
        <Empty title={t.versions.none}>{t.versions.noneText}</Empty>
      ) : (
        <Versions
          versions={versions.map((one) => ({
            id: String(one.version),
            when: formatDateTime(one.createdAt, dates),
            detail: t.versions.detail(
              one.createdBy.accountId === account.id
                ? t.labels.you
                : (names(one.createdBy.accountId ?? '') ?? t.details.another),
              formatBytes(one.size, t, locale),
            ),
          }))}
          selected={shown}
          onSelect={setSelected}
          status={list.isPending ? 'loading' : list.isError ? 'failed' : undefined}
          onRetry={() => void list.refetch()}
        >
          {!url ? null : family === 'photo' ? (
            <img src={url} alt="" className="max-w-full rounded-inner" />
          ) : family === 'video' ? (
            // biome-ignore lint/a11y/useMediaCaption: the person's own file.
            <video src={url} controls className="max-w-full" />
          ) : family === 'audio' ? (
            // biome-ignore lint/a11y/useMediaCaption: the person's own file.
            <audio src={url} controls className="w-full" />
          ) : family === 'pdf' || family === 'code' ? (
            <iframe src={url} title={item.data.name} className="h-90 w-full rounded-inner" />
          ) : (
            <Button onClick={() => window.location.assign(url)}>{t.versions.download}</Button>
          )}
        </Versions>
      )}
    </Dialog>
  );
}
