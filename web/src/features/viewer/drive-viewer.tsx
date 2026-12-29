import { entityKey, useAppSession } from '@ismou-workspace/app-react';
import { useFormatLocale } from '@ismou-workspace/translations/react';
import { Button, IconButton, type MenuItem, Viewer, type ViewerItem } from '@ismou-workspace/ui';
import { navigateToUrl } from '@ismou-workspace/web-kit';
import { ArrowCounterClockwiseIcon, UserPlusIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { contentUrl, thumbnailUrl } from '../../api/drive-items.api';
import { DRIVE_WEB_PARAMS } from '../../app.paths';
import { useMessages } from '../../translations';
import { type DriveEntity, parseKey, viaPointer } from '../items/drive-entity';
import { familyOf, formatDay } from '../items/drive-labels';
import { useFolder, useNames, usePreferences } from '../items/use-drive-lists';
import { useOpener } from '../views/use-opener';
import {
  ArchiveBody,
  DocumentBody,
  FailedBody,
  GoneBody,
  PdfBody,
  TextBody,
  UnknownBody,
} from './viewer-bodies';

export interface ViewerActions {
  menu?: (item: DriveEntity) => MenuItem[] | undefined;
  share?: (item: DriveEntity) => (() => void) | undefined;
  restore?: (item: DriveEntity) => (() => void) | undefined;
}

/** The file of the address, over the page: previous and next go round the page's files. */
export function DriveViewer({
  items,
  actions = {},
}: {
  items: readonly DriveEntity[];
  actions?: ViewerActions;
}) {
  const t = useMessages();
  const dates = useFormatLocale();
  const { account } = useAppSession();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const opener = useOpener();
  const { trashDays } = usePreferences();
  const [failed, setFailed] = useState<string>();
  const openKey = params.get(DRIVE_WEB_PARAMS.open);

  const files = items.filter((item) => item.data.kind === 'file');
  const listed = files.findIndex((item) => entityKey(item) === openKey);
  // A link to a file the page doesn't list: read on its own.
  const ref = openKey && listed < 0 ? parseKey(openKey) : null;
  const read = useFolder(
    ref ? { ...ref, via: viaPointer(params.get(DRIVE_WEB_PARAMS.via)) } : undefined,
  );
  const alone = read.data?.entity;
  const shown = listed >= 0 ? files : alone ? [alone] : [];
  const index = listed >= 0 ? listed : openKey && (alone || read.isError) ? 0 : null;
  const owners = useNames(shown.map((item) => item.ownerId));

  // The two neighbours' pictures, never their contents.
  const current = index === null ? undefined : shown[index];
  const currentKey = current && entityKey(current);
  useEffect(() => {
    if (index === null || shown.length < 2) return;
    for (const step of [1, -1]) {
      const near = shown[(index + step + shown.length) % shown.length];
      if (near?.data.hasThumbnail) new Image().src = thumbnailUrl(near);
    }
  }, [currentKey]);

  if (index === null) return null;

  const close = () => {
    if ((location.state as { viewer?: boolean } | null)?.viewer) void navigate(-1);
    else {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete(DRIVE_WEB_PARAMS.open);
          return next;
        },
        { replace: true },
      );
    }
  };
  const go = (next: number) => {
    const item = shown[next];
    if (!item) return;
    setParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        params.set(DRIVE_WEB_PARAMS.open, entityKey(item));
        return params;
      },
      { replace: true, state: location.state },
    );
  };

  const line = (item: DriveEntity) => {
    if (item.data.inTrash) {
      const days = item.data.deletesAt
        ? Math.max(0, Math.ceil((Date.parse(item.data.deletesAt) - Date.now()) / 86_400_000))
        : trashDays;
      return t.trash.inTrash(days);
    }
    if (item.ownerId !== account.id) {
      const level = item.access.permissions.includes('share')
        ? t.head.levels.manage
        : item.access.permissions.includes('write')
          ? t.head.levels.edit
          : t.head.levels.view;
      return t.viewer.sharedBy(owners(item.ownerId) ?? t.frame.someone, level);
    }
    const day = formatDay(item.updatedAt ?? item.createdAt, t, dates);
    return item.access.permissions.includes('write') ? day : `${day}, ${t.viewer.readOnly}`;
  };

  const viewerItem = (item: DriveEntity): ViewerItem => {
    const family = familyOf(item);
    const key = entityKey(item);
    const type = item.data.contentType ?? '';
    const picture = item.data.hasThumbnail ? thumbnailUrl(item) : undefined;
    const app = opener.handlersOf(item)[0];
    const restore = actions.restore?.(item);
    const share = actions.share?.(item);
    const menu = actions.menu?.(item);
    const body = () => {
      if (failed === key) return <FailedBody onRetry={() => setFailed(undefined)} />;
      if (family === 'photo' || family === 'video' || family === 'audio') return undefined;
      if (family === 'pdf') return <PdfBody item={item} />;
      if (family === 'code') return <TextBody item={item} format="code" />;
      if (family === 'archive') return <ArchiveBody item={item} />;
      if (/\.(md|markdown)$/i.test(item.data.name))
        return <TextBody item={item} format="markdown" />;
      if (family === 'document' && type === 'text/plain') {
        return <TextBody item={item} format="text" />;
      }
      if (family === 'document' || family === 'spreadsheet' || family === 'presentation') {
        return (
          <DocumentBody
            item={item}
            picture={picture}
            openIn={
              app && {
                label: t.viewer.openIn(app.handler.appName),
                onAct: () => navigateToUrl(app.url),
              }
            }
          />
        );
      }
      return <UnknownBody item={item} />;
    };
    const drawn = body();
    return {
      id: key,
      name: item.data.name,
      detail: line(item),
      // The viewer's own drawing goes by the type: a file of a family it draws says so.
      contentType:
        family === 'photo' && !type.startsWith('image/')
          ? 'image/*'
          : family === 'video' && !type.startsWith('video/')
            ? 'video/mp4'
            : family === 'audio' && !type.startsWith('audio/')
              ? 'audio/mpeg'
              : type,
      source: contentUrl(item),
      ...(drawn !== undefined && { body: drawn }),
      ...(family === 'photo' && picture && { placeholder: picture }),
      onError: () => setFailed(key),
      ...(menu && { actions: menu }),
      tools: (
        <>
          {restore && (
            <Button variant="white" icon={ArrowCounterClockwiseIcon} onClick={restore}>
              {t.viewer.restore}
            </Button>
          )}
          {share && (
            <IconButton
              icon={UserPlusIcon}
              label={t.viewer.share}
              variant={family === 'photo' ? 'mist' : 'white'}
              onClick={share}
            />
          )}
        </>
      ),
    };
  };

  const drawnItems: ViewerItem[] =
    shown.length > 0
      ? shown.map(viewerItem)
      : [
          {
            id: openKey ?? 'gone',
            name: t.viewer.goneTitle,
            contentType: '',
            source: '',
            body: <GoneBody />,
          },
        ];

  return <Viewer items={drawnItems} index={index} onIndexChange={go} onClose={close} />;
}
