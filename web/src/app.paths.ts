/** Pages of the drive's web client. */
export const DRIVE_WEB_PATHS = {
  recent: '/',
  myDrive: '/my-drive',
  shared: '/shared',
  trash: '/trash',
  /** One folder, of any provider and owner: the account's own, or one shared with it. */
  folder: '/folders/:providerId/:ownerId/:folderId',
  search: '/search',
} as const;

/** Query parameters, so a refresh restores the screen. */
export const DRIVE_WEB_PARAMS = {
  /** `/search`: the words. */
  search: 'q',
  /** `/search`: `folders`, `documents`, `media` or `other`. */
  family: 'family',
  /** `/search`: the place it was searched from, whose words stay. */
  from: 'from',
  /** The `entityKey` of the thing in the viewer. */
  open: 'open',
  /** The shared item a folder or a file is reached through. */
  via: 'via',
  /** `wall` or `list`. */
  view: 'view',
  /** `updated`, `name` or `size`. */
  sort: 'sort',
  /** `photos`, `documents`, `spreadsheets`, `media`, `shared-by-you`. */
  only: 'only',
  /** `folder`, `upload`, `document` or `spreadsheet`: what the bar's commands ask. */
  new: 'new',
} as const;
