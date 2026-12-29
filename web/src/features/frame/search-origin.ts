import { matchPath } from 'react-router';
import { DRIVE_WEB_PARAMS, DRIVE_WEB_PATHS } from '../../app.paths';
import type { Place } from './drive-page';

const PLACES: readonly Place[] = ['recent', 'myDrive', 'shared', 'trash'];

/** A place as the address names it, else Recent. */
export function placeParam(value: string | null): Place {
  return PLACES.find((place) => place === value) ?? 'recent';
}

/**
 * The place a search is made from, for its words: the place the page shows, a folder's place (My
 * Drive or Shared, by its owner), or the place a search came from.
 */
export function searchOrigin(pathname: string, search: string, accountId: string): Place {
  if (matchPath(DRIVE_WEB_PATHS.search, pathname)) {
    return placeParam(new URLSearchParams(search).get(DRIVE_WEB_PARAMS.from));
  }
  const folder = matchPath(DRIVE_WEB_PATHS.folder, pathname);
  if (folder) return folder.params.ownerId === accountId ? 'myDrive' : 'shared';
  return PLACES.find((place) => DRIVE_WEB_PATHS[place] === pathname) ?? 'recent';
}
