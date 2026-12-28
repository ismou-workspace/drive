/*
 * What a file is: its kind, as the apps handling files name it, and its family, as the drive
 * sorts and filters it. One sorting, for the server, the bridges and the web client.
 */

/** The kinds of files apps handle apart, and the content types each covers. */
export const DRIVE_FILE_KINDS = {
  document: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'application/vnd.oasis.opendocument.text',
    'application/rtf',
    'text/plain',
  ],
  spreadsheet: [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/vnd.oasis.opendocument.spreadsheet',
    'text/csv',
  ],
  presentation: [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-powerpoint',
    'application/vnd.oasis.opendocument.presentation',
  ],
  /** A fillable PDF: only ever created (a file of it is a `pdf`). */
  form: ['application/pdf'],
  pdf: ['application/pdf'],
  markdown: ['text/markdown'],
  diagram: [
    'application/vnd.ms-visio.drawing.main+xml',
    'application/vnd.visio',
    'application/vnd.oasis.opendocument.graphics',
  ],
} as const satisfies Record<string, readonly string[]>;

export type DriveFileKind = keyof typeof DRIVE_FILE_KINDS;

export const DRIVE_FILE_KIND_NAMES = Object.keys(DRIVE_FILE_KINDS) as DriveFileKind[];

/**
 * The extensions of each kind's files: browsers often declare none of their types (a `.md` comes
 * as `application/octet-stream`, or as plain text).
 */
const DRIVE_FILE_EXTENSIONS: Readonly<Partial<Record<DriveFileKind, readonly string[]>>> = {
  document: ['docx', 'doc', 'odt', 'rtf', 'txt'],
  spreadsheet: ['xlsx', 'xls', 'ods', 'csv'],
  presentation: ['pptx', 'ppt', 'odp'],
  pdf: ['pdf'],
  markdown: ['md', 'markdown'],
  diagram: ['vsdx', 'vsd', 'odg'],
};

/** What a file's kind and family are read from. */
export interface DriveItemLook {
  kind: 'folder' | 'file';
  name: string;
  contentType: string | null;
}

const extensionOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

const mediaTypeOf = (contentType: string | null) =>
  contentType?.split(';')[0]?.trim().toLowerCase() ?? '';

/**
 * A file's kind, as handlers name it: from its name's extension, the one people see, else its
 * content type; `form` aside (forms are PDFs once made). `undefined` for a folder or a file of no
 * known kind.
 */
export function driveItemKind(item: DriveItemLook): DriveFileKind | undefined {
  if (item.kind !== 'file') return undefined;
  const extension = extensionOf(item.name);
  const byExtension = DRIVE_FILE_KIND_NAMES.find((kind) =>
    DRIVE_FILE_EXTENSIONS[kind]?.includes(extension),
  );
  if (byExtension) return byExtension;
  const type = mediaTypeOf(item.contentType);
  return DRIVE_FILE_KIND_NAMES.find(
    (kind) => kind !== 'form' && (DRIVE_FILE_KINDS[kind] as readonly string[]).includes(type),
  );
}

export const DRIVE_FAMILIES = [
  'folder',
  'photo',
  'video',
  'audio',
  'document',
  'spreadsheet',
  'presentation',
  'pdf',
  'archive',
  'code',
  'other',
] as const;
export type DriveFamily = (typeof DRIVE_FAMILIES)[number];

const KIND_FAMILIES: Record<DriveFileKind, DriveFamily> = {
  document: 'document',
  markdown: 'document',
  diagram: 'document',
  spreadsheet: 'spreadsheet',
  presentation: 'presentation',
  form: 'pdf',
  pdf: 'pdf',
};

const ARCHIVE_EXTENSIONS = ['zip', 'tar', 'gz', '7z', 'rar'];

// biome-ignore format: a list
const CODE_EXTENSIONS = [
  'bat', 'c', 'cc', 'conf', 'cpp', 'cs', 'css', 'go', 'gradle', 'h', 'hpp', 'html', 'ini',
  'java', 'js', 'json', 'jsx', 'kt', 'less', 'lua', 'mjs', 'php', 'pl', 'ps1', 'py', 'r', 'rb',
  'rs', 'scss', 'sh', 'sql', 'svelte', 'swift', 'toml', 'ts', 'tsx', 'vue', 'xml', 'yaml', 'yml',
];

const isCodeType = (type: string) =>
  type.startsWith('text/') ||
  type === 'application/json' ||
  type === 'application/xml' ||
  type.endsWith('+json') ||
  type.endsWith('+xml');

/** The family of a file or a folder. */
export function driveItemFamily(item: DriveItemLook): DriveFamily {
  if (item.kind === 'folder') return 'folder';
  const type = mediaTypeOf(item.contentType);
  if (type.startsWith('image/')) return 'photo';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  const kind = driveItemKind(item);
  if (kind) return KIND_FAMILIES[kind];
  const extension = extensionOf(item.name);
  if (ARCHIVE_EXTENSIONS.includes(extension)) return 'archive';
  return isCodeType(type) || CODE_EXTENSIONS.includes(extension) ? 'code' : 'other';
}
