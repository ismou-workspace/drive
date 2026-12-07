import type { FileCategory } from '@ismou-workspace/ui';

/** Items a sentence speaks of: one by its name, several by their number. */
export interface ItemsSubject {
  count: number;
  /** The first item's name: what the sentence says when there is only one. */
  name: string;
}

const subject = ({ count, name }: ItemsSubject) => (count === 1 ? `“${name}”` : `${count} items`);

const items = (count: number) => (count === 1 ? '1 item' : `${count} items`);
const files = (count: number) => (count === 1 ? '1 file' : `${count} files`);
const folders = (count: number) => (count === 1 ? '1 folder' : `${count} folders`);

const types: Record<FileCategory, string> = {
  folder: 'Folder',
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  pdf: 'PDF document',
  archive: 'Archive',
  spreadsheet: 'Spreadsheet',
  presentation: 'Presentation',
  document: 'Document',
  code: 'Code',
  text: 'Text',
  other: 'File',
};

/**
 * The drive web client's own texts, in English: the source of every other language. Shared
 * texts (`common`, the design system's) come from `@ismou-workspace/translations`.
 */
export const en = {
  drive: {
    appName: 'Drive',
    myDrive: 'My Drive',
    shared: 'Shared with me',
    trash: 'Trash',
    folderPath: 'Folder path',
    backToMyDrive: 'Back to My Drive',
  },
  navigation: {
    label: 'Drive',
    readOnly: 'Read-only access',
    unavailable: 'Can’t be reached right now',
    showFolders: (folder: string) => `Show the folders of ${folder}`,
    hideFolders: (folder: string) => `Hide the folders of ${folder}`,
    showShared: 'Show the folders shared with you',
    hideShared: 'Hide the folders shared with you',
    dropToUpload: (folder: string) => `Drop to upload to ${folder}`,
  },
  pages: {
    addHint: 'Drop files or folders anywhere on this window, or use New to add some.',
    nothingYet: 'Nothing here yet.',
    home: {
      emptyTitle: 'No drive yet',
      emptyDescription: 'No application stores files for you yet.',
    },
    myDrive: {
      emptyTitle: 'Your drive is empty',
    },
    folder: {
      emptyTitle: 'This folder is empty',
      goneTitle: 'This folder is no longer here',
      goneDescription: 'It may have been deleted, or moved out of your reach.',
    },
    shared: {
      emptyTitle: 'Nothing shared with you yet',
      emptyDescription: 'Files and folders others share with you show up here.',
    },
    trash: {
      emptyTitle: 'The trash is empty',
      emptyDescription:
        'What you move to the trash waits here until you restore it or delete it for good.',
    },
    search: {
      title: 'Search results',
      description: (count: number, search: string) =>
        `${count === 1 ? '1 result' : `${count} results`} for “${search}”`,
      emptyTitle: 'Nothing matches',
      emptyDescription: (search: string) =>
        `No file or folder you can reach is named like “${search}”.`,
      clear: 'Clear search',
    },
  },
  browser: {
    layout: 'Layout',
    list: 'List',
    cards: 'Cards',
    new: 'New',
    addTo: (place: string) => `Add to ${place}`,
    loading: 'Loading items',
    folders: 'Folders',
    files: 'Files',
    loadFailed: 'Unable to load these items',
    selected: (count: number) => `${items(count)} selected`,
    selectionActions: 'Actions for the selected items',
    select: (name: string) => `Select ${name}`,
    actionsFor: (items: ItemsSubject) =>
      items.count === 1 ? `Actions for ${items.name}` : `Actions for ${items.count} items`,
    newFolder: 'New folder',
    /** A choice of "New", before the kinds of files apps have a blank template of. */
    folder: 'Folder',
    /** A kind of file several apps have a template of: "Document (Office)". */
    kindByApp: (kind: string, app: string) => `${kind} (${app})`,
    uploadFiles: 'Upload files',
    uploadFolder: 'Upload a folder',
    paste: 'Paste',
  },
  labels: {
    types,
    itemCount: items,
    /** Sizes: `value` is the number already formatted in the language spoken. */
    sizes: {
      bytes: (count: number, value: string) => `${value} ${count === 1 ? 'byte' : 'bytes'}`,
      kilobytes: (value: string) => `${value} KB`,
      megabytes: (value: string) => `${value} MB`,
      gigabytes: (value: string) => `${value} GB`,
    },
  },
  actions: {
    preview: 'Preview',
    openInTab: 'Open in a new tab',
    openFolder: 'Open folder',
    cut: 'Cut',
    pasteInto: 'Paste into',
    whoHasAccess: 'Who has access',
    moveTo: 'Move to',
    moveToTrash: 'Move to trash',
    restore: 'Restore',
    deleteForever: 'Delete forever',
    emptyTrash: 'Empty trash',
    restoreMany: (count: number) => `Restore ${items(count)}`,
    deleteManyForever: (count: number) => `Delete ${items(count)} forever`,
    downloadFiles: (count: number) => `Download ${files(count)}`,
    moveManyTo: (count: number) => `Move ${items(count)} to`,
    moveManyToTrash: (count: number) => `Move ${items(count)} to trash`,
    restored: (items: ItemsSubject) => `${subject(items)} restored`,
    restoreFailed: (items: ItemsSubject) => `Unable to restore ${subject(items)}`,
    trashed: (items: ItemsSubject) => `${subject(items)} moved to the trash`,
    trashFailed: (items: ItemsSubject) => `Unable to move ${subject(items)} to the trash`,
    moved: (items: ItemsSubject, folder: string) => `${subject(items)} moved to ${folder}`,
    moveFailed: (items: ItemsSubject) => `Unable to move ${subject(items)}`,
    copied: (items: ItemsSubject) => `${subject(items)} copied`,
    copiedHint: 'Paste them in a folder, with Ctrl+V or a right-click.',
    copiedTo: (items: ItemsSubject, folder: string) => `${subject(items)} copied to ${folder}`,
    copyFailed: (items: ItemsSubject) => `Unable to copy ${subject(items)}`,
    copyTooLarge: (count: number) =>
      `A copy to another drive is limited to ${count} items: copy its folders one by one.`,
  },
  folderName: {
    newTitle: 'New folder',
    newDescription: 'Group files in a folder, then share the whole folder at once.',
    renameFileTitle: 'Rename file',
    renameFolderTitle: 'Rename folder',
    renameDescription: 'Everyone it is shared with sees the new name.',
    name: 'Name',
    invalidName: 'Enter a name of at most 255 characters, without slashes.',
    createFailed: 'Unable to create the folder',
    renameFileFailed: 'Unable to rename the file',
    renameFolderFailed: 'Unable to rename the folder',
    create: 'Create folder',
    newFileTitle: 'New file',
    /** A blank file of a kind ("Document"), from an app's template. */
    newFileDescription: (kind: string, app: string) =>
      `${kind}: a blank file from ${app}, created here.`,
    templateFailed: 'Unable to get the blank file',
    createFileFailed: 'Unable to create the file',
    createFile: 'Create file',
  },
  move: {
    title: (items: ItemsSubject) => `Move ${subject(items)}`,
    description: 'Pick a folder of the same drive. Items keep their owner when they move.',
    loadFailed: 'Unable to load this folder',
    loading: 'Loading folders',
    empty: 'No folder here',
    failed: 'Unable to move',
    confirm: 'Move here',
  },
  delete: {
    title: (items: ItemsSubject) => `Delete ${subject(items)} forever?`,
    withFolders:
      'Folders go with everything inside them. Everyone they are shared with loses access. This cannot be undone.',
    withoutFolders: 'Everyone they are shared with loses access. This cannot be undone.',
    failed: 'Unable to delete',
  },
  emptyTrash: {
    title: 'Empty the trash?',
    description:
      'Everything in it is deleted for good, with what the folders hold. This cannot be undone.',
    failed: 'Unable to empty the trash',
  },
  share: {
    title: (name: string) => `Share “${name}”`,
    folderDescription:
      'Everyone you add reaches everything in the folder, at the level you choose.',
    fileDescription: 'Everyone you add reaches the file, at the level you choose.',
    inheritedNote:
      'People with access to a folder above it reach it too: they are listed on that folder.',
  },
  details: {
    close: 'Close details',
    sharedWithYou: (type: string, access: string) => `${type} · Shared with you · ${access}`,
    type: 'Type',
    size: 'Size',
    location: 'Location',
    owner: 'Owner',
    addedBy: 'Added by',
    created: 'Created',
    modified: 'Modified',
    anotherAccount: 'Another account',
    goneTitle: 'This item is no longer here',
    goneDescription: 'It may have been moved out of your reach or deleted.',
  },
  selection: {
    /** "2 folders, 3 files". */
    contents: (folderCount: number, fileCount: number) =>
      [folderCount > 0 && folders(folderCount), fileCount > 0 && files(fileCount)]
        .filter(Boolean)
        .join(', '),
    description: (summary: string) =>
      `${summary}. Right-click them, or use the bar under the list, to act on all of them.`,
  },
  uploads: {
    uploading: (count: number) => `Uploading ${files(count)}`,
    failedCount: (count: number) => `${count === 1 ? '1 upload' : `${count} uploads`} failed`,
    done: 'Uploads done',
    clearFinished: 'Clear finished',
    retryHint: 'Drop failed files again to retry them.',
    queued: (folder: string) => `Waiting · to ${folder}`,
    progress: (percent: string, size: string, folder: string) =>
      `${percent} of ${size} · to ${folder}`,
    uploaded: (size: string, folder: string) => `${size} · in ${folder}`,
    failed: 'The upload failed.',
    tooLarge: (megabytes: number) => `Files are limited to ${megabytes} MB.`,
    uploadFailed: (name: string) => `Unable to upload “${name}”`,
    details: 'Details',
    progressOf: (name: string) => `Upload of ${name}`,
  },
  search: {
    placeholder: 'Search in Drive',
    /** With nothing typed yet: the files changed last. */
    recent: 'Recent files',
    /** The kinds results are grouped by, and narrowed to. */
    kinds: {
      folders: 'Folders',
      documents: 'Documents',
      media: 'Pictures & videos',
      other: 'Other files',
    },
  },
};

export type DriveMessages = typeof en;
