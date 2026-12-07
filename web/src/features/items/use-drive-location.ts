import { fillPath } from '@ismou-workspace/contracts';
import { useCallback, useMemo } from 'react';
import { type To, useMatch, useNavigate, useSearchParams } from 'react-router';
import { DRIVE_WEB_PARAMS, DRIVE_WEB_PATHS } from '../../app.paths';
import { type DriveFolderRef, viaPointer } from './drive-entity';

/** How items are laid out. */
export type DriveLayoutMode = 'list' | 'cards';

/**
 * Where the account is browsing: what was shared with it, a page of a provider's space, or a
 * folder.
 */
export type DriveScope =
  | { kind: 'home' }
  | { kind: 'my-drive'; providerId: string }
  | { kind: 'folder'; folder: DriveFolderRef }
  | { kind: 'shared' }
  | { kind: 'trash'; providerId: string };

/** The provider whose space the scope is in; none on the home page and in "Shared with me". */
export function spaceOf(scope: DriveScope): string | undefined {
  if (scope.kind === 'home' || scope.kind === 'shared') return undefined;
  return scope.kind === 'folder' ? scope.folder.providerId : scope.providerId;
}

/**
 * The screen state carried by the URL: the place (the page, and how a folder is reached), the
 * search, the item open in the details panel and the layout. Links built here keep the layout,
 * never the open item.
 */
export function useDriveLocation() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const folderMatch = useMatch(DRIVE_WEB_PATHS.folder);
  const myDriveMatch = useMatch(DRIVE_WEB_PATHS.myDrive);
  const sharedMatch = useMatch(DRIVE_WEB_PATHS.shared);
  const trashMatch = useMatch(DRIVE_WEB_PATHS.trash);

  const { providerId, ownerId, folderId } = folderMatch?.params ?? {};
  const via = params.get(DRIVE_WEB_PARAMS.via);
  const myDriveOf = myDriveMatch?.params.providerId;
  const shared = sharedMatch !== null;
  const trashOf = trashMatch?.params.providerId;
  const scope = useMemo<DriveScope>(() => {
    if (providerId && ownerId && folderId) {
      return {
        kind: 'folder',
        folder: { providerId, ownerId, id: folderId, via: viaPointer(via) },
      };
    }
    if (myDriveOf) return { kind: 'my-drive', providerId: myDriveOf };
    if (shared) return { kind: 'shared' };
    if (trashOf) return { kind: 'trash', providerId: trashOf };
    return { kind: 'home' };
  }, [providerId, ownerId, folderId, via, myDriveOf, shared, trashOf]);
  const search = params.get(DRIVE_WEB_PARAMS.search) ?? '';
  const openItemKey = params.get(DRIVE_WEB_PARAMS.item) ?? undefined;
  const layout: DriveLayoutMode = params.get(DRIVE_WEB_PARAMS.layout) === 'list' ? 'list' : 'cards';

  const queryOf = useCallback(
    (extra: Record<string, string> = {}) =>
      new URLSearchParams({
        ...(layout === 'list' ? { [DRIVE_WEB_PARAMS.layout]: 'list' } : {}),
        ...extra,
      }).toString(),
    [layout],
  );

  /** A folder's page. */
  const folderTo = useCallback(
    (folder: DriveFolderRef): To => ({
      pathname: fillPath(DRIVE_WEB_PATHS.folder, {
        providerId: folder.providerId,
        ownerId: folder.ownerId,
        folderId: folder.id,
      }),
      search: queryOf(folder.via ? { [DRIVE_WEB_PARAMS.via]: folder.via.id } : {}),
    }),
    [queryOf],
  );
  /** A page of a provider's space. */
  const spaceTo = useCallback(
    (page: typeof DRIVE_WEB_PATHS.myDrive | typeof DRIVE_WEB_PATHS.trash, space: string): To => ({
      pathname: fillPath(page, { providerId: space }),
      search: queryOf(),
    }),
    [queryOf],
  );

  /** Changes some parameters of the current page, in place. */
  const updateParams = useCallback(
    (changes: Record<string, string | undefined>) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [name, value] of Object.entries(changes)) {
            if (value) next.set(name, value);
            else next.delete(name);
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return {
    scope,
    search,
    openItemKey,
    layout,
    folderTo,
    /** The top of the account's own drive at a provider. */
    myDriveTo: useCallback((space: string) => spaceTo(DRIVE_WEB_PATHS.myDrive, space), [spaceTo]),
    /** What others shared with the account, at every provider. */
    sharedTo: useMemo<To>(
      () => ({ pathname: DRIVE_WEB_PATHS.shared, search: queryOf() }),
      [queryOf],
    ),
    /** A provider's trash. */
    trashTo: useCallback((space: string) => spaceTo(DRIVE_WEB_PATHS.trash, space), [spaceTo]),
    openFolder: useCallback(
      (folder: DriveFolderRef) => navigate(folderTo(folder)),
      [navigate, folderTo],
    ),
    setSearch: useCallback(
      (value: string) => updateParams({ [DRIVE_WEB_PARAMS.search]: value }),
      [updateParams],
    ),
    /** Goes to a place (a link built here) with an item's details open: `key` is its `entityKey`. */
    showItemAt: useCallback(
      (place: To, key: string) => {
        const target = typeof place === 'string' ? { pathname: place } : place;
        const search = new URLSearchParams(target.search);
        search.set(DRIVE_WEB_PARAMS.item, key);
        navigate({ ...target, search: search.toString() });
      },
      [navigate],
    ),
    /** Opens an item's details: `key` is its `entityKey`. */
    openDetails: useCallback(
      (key: string) => updateParams({ [DRIVE_WEB_PARAMS.item]: key }),
      [updateParams],
    ),
    closeDetails: useCallback(
      () => updateParams({ [DRIVE_WEB_PARAMS.item]: undefined }),
      [updateParams],
    ),
    setLayout: useCallback(
      (value: DriveLayoutMode) =>
        updateParams({ [DRIVE_WEB_PARAMS.layout]: value === 'list' ? 'list' : undefined }),
      [updateParams],
    ),
  };
}
