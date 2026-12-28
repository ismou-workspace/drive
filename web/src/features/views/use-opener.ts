import {
  entityKey,
  entityTarget,
  handleUrl,
  useAppSession,
  useEntityHandlers,
  useEntityTypes,
} from '@ismou-workspace/app-react';
import { type EntityHandler, entityAction, typePermission } from '@ismou-workspace/contracts';
import {
  DRIVE_ITEM_ACTIONS,
  DRIVE_ITEM_TYPE_ID,
  driveItemKind,
  type OpenWith,
} from '@ismou-workspace/drive-contracts';
import { navigateToUrl } from '@ismou-workspace/web-kit';
import { useLocation, useNavigate } from 'react-router';
import { contentUrl } from '../../api/drive-items.api';
import { DRIVE_WEB_PARAMS } from '../../app.paths';
import { type DriveEntity, folderPath, isFolder, refOf } from '../items/drive-entity';
import { familyOf } from '../items/drive-labels';
import { usePreferences } from '../items/use-drive-lists';

export type Opening =
  | { kind: 'folder'; href: string }
  | { kind: 'app'; href: string; app: string }
  | { kind: 'viewer'; href: string }
  | { kind: 'download'; href: string };

export interface Handled {
  handler: EntityHandler;
  url: string;
}

/**
 * What a click does with a thing (the app a setting chooses, the first that opens its kind, the
 * viewer), and where its link leads.
 */
export function useOpener() {
  const session = useAppSession();
  const handlers = useEntityHandlers(DRIVE_ITEM_TYPE_ID);
  const definition = useEntityTypes()?.get(DRIVE_ITEM_TYPE_ID);
  const { openWith } = usePreferences();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  /** The apps opening the file, in the platform's order. */
  function handlersOf(item: DriveEntity, action: string = DRIVE_ITEM_ACTIONS.open): Handled[] {
    const kind = driveItemKind(item.data);
    const declared = definition && entityAction(definition, action);
    if (
      !kind ||
      !declared ||
      item.data.inTrash ||
      !item.access.permissions.includes(declared.permission) ||
      !session.permissions.includes(typePermission(DRIVE_ITEM_TYPE_ID, declared.permission))
    ) {
      return [];
    }
    return handlers
      .filter((handler) => handler.action === action && handler.kind === kind)
      .map((handler) => ({ handler, url: handleUrl(handler, entityTarget(item)) }));
  }

  function viewerHref(item: DriveEntity): string {
    const params = new URLSearchParams(search);
    params.set(DRIVE_WEB_PARAMS.open, entityKey(item));
    if (item.access.via) params.set(DRIVE_WEB_PARAMS.via, item.access.via.id);
    return `${pathname}?${params}`;
  }

  function openingOf(item: DriveEntity): Opening {
    if (isFolder(item)) return { kind: 'folder', href: folderPath(refOf(item)) };
    const viewer: Opening = { kind: 'viewer', href: viewerHref(item) };
    if (item.data.inTrash) return viewer;
    const family = familyOf(item);
    const kind = driveItemKind(item.data);
    if (family === 'photo' || family === 'video' || family === 'audio' || !kind) return viewer;
    const chosen: OpenWith | undefined =
      kind === 'document'
        ? openWith.documents
        : kind === 'spreadsheet'
          ? openWith.spreadsheets
          : kind === 'pdf'
            ? openWith.pdfs
            : undefined;
    if (chosen === 'viewer') return viewer;
    if (chosen === 'download') return { kind: 'download', href: contentUrl(item) };
    const apps = handlersOf(item);
    // A chosen app that is gone shows the default, and stays chosen.
    const app =
      (chosen && apps.find(({ handler }) => handler.appId === chosen.app)) ??
      (kind === 'pdf' ? undefined : apps[0]);
    return app ? { kind: 'app', href: app.url, app: app.handler.appName } : viewer;
  }

  function open(item: DriveEntity) {
    const opening = openingOf(item);
    if (opening.kind === 'app') return navigateToUrl(opening.href);
    if (opening.kind === 'download') return window.location.assign(opening.href);
    // Back closes the viewer.
    void navigate(opening.href, { state: { viewer: opening.kind === 'viewer' } });
  }

  return { openingOf, open, handlersOf };
}
