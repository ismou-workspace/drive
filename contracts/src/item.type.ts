import { defineEntityType } from '@ismou-workspace/contracts';
import { z } from 'zod';

/*
 * `drive.item`: a file or a folder, whoever provides it. A folder is the parent of its items (the
 * same type): sharing a folder shares everything below it, the permissions inheriting by name.
 * An item always belongs to the owner of the folder holding it.
 */

export const DRIVE_ITEM_TYPE_ID = 'drive.item';

export const DRIVE_ITEM_KINDS = ['folder', 'file'] as const;
export const DriveItemKindSchema = z.enum(DRIVE_ITEM_KINDS);
export type DriveItemKind = z.infer<typeof DriveItemKindSchema>;

/** Characters a name never holds: path separators and control characters. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it rejects.
const FORBIDDEN_NAME_CHARACTERS = /[/\\\u0000-\u001f\u007f]/;

/** The name of a file or a folder, as shown and as downloaded. */
export const DriveItemNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((name) => !FORBIDDEN_NAME_CHARACTERS.test(name), {
    message: 'A name cannot contain slashes or control characters.',
  })
  .refine((name) => name !== '.' && name !== '..', { message: 'This name is reserved.' });

/** Who created an item (uploaded the file, made the folder), and through which app. */
export const DriveItemProvenanceSchema = z.object({
  accountId: z.string(),
  appId: z.string().min(1),
});

export type DriveItemProvenance = z.infer<typeof DriveItemProvenanceSchema>;

/** An item's data (its id, folder, owner and dates are the envelope's). */
export const DriveItemSchema = z.object({
  kind: DriveItemKindSchema,
  name: z.string(),
  /** Files only: the type the file was stored with. */
  contentType: z.string().nullable(),
  /** Files only, in bytes. */
  size: z.int().nonnegative().nullable(),
  /** A small picture of the file answers its `thumbnail` operation. */
  hasThumbnail: z.boolean(),
  /**
   * Changes with the picture (a new version's, a preview drawn later): a client adds it to the
   * thumbnail's address (`?v=`), so that no cache shows an older one. Left out by providers whose
   * pictures never change, and when there is none.
   */
  thumbnailVersion: z.string().min(1).optional(),
  /** Folders only: it holds at least one folder outside the trash (a tree can unfold it). */
  hasFolders: z.boolean(),
  /**
   * When it was moved to the trash by itself, everything below it with it; `null` otherwise
   * (what lies in a trashed folder is in the trash without being an entry of it).
   */
  trashedAt: z.iso.datetime({ offset: true }).nullable(),
  createdBy: DriveItemProvenanceSchema,
});

export type DriveItem = z.infer<typeof DriveItemSchema>;

/** Whether the item is an entry of the trash (moved there by itself). */
export const isTrashed = (item: Pick<DriveItem, 'trashedAt'>) => item.trashedAt !== null;

/**
 * Creating a folder (a JSON `create`), in a folder (`?parent=`, the folder's owner owning it) or
 * at the top of the owner's drive.
 */
export const FolderCreationSchema = z.object({
  name: DriveItemNameSchema,
  /**
   * When an item of that name is already there: `fail` (409, the default), or `reuse` the folder
   * of that name, answered instead (uploading a dropped folder merges it into the one there).
   */
  ifExists: z.enum(['fail', 'reuse']).default('fail'),
});

export type FolderCreation = z.input<typeof FolderCreationSchema>;

/**
 * Creating a file is a multipart `create`: the file in this part, named by its file name (only
 * its last segment: browsers name the files of a dropped folder by their path in it). A name
 * already taken in the folder gets a number: "report (2).pdf". At most the core storage's size.
 */
export const DRIVE_FILE_PART = 'file';

/**
 * Changing an item (the body of `update`): renaming it, or moving it to the top of its owner's
 * drive (`root`, the owner only). Moving it into another folder of its owner is `?parent=`.
 * Names are unique in a folder, whatever the case and the accents.
 */
export const DriveItemUpdateSchema = z
  .object({
    name: DriveItemNameSchema.optional(),
    root: z.literal(true).optional(),
  })
  .refine(({ name, root }) => name !== undefined || root !== undefined, {
    message: 'Rename it, or move it.',
  });

export type DriveItemUpdate = z.input<typeof DriveItemUpdateSchema>;

/**
 * What a list takes (none: the top of what the call reaches, the owner's top items, or the
 * shared item itself within a share). Every list leaves the trash out, but `trashed`.
 */
export const DRIVE_LIST_PARAMS = {
  /**
   * The items of this folder. Not `parent`: the core keeps that name for creations and moves.
   * A folder out of the call's reach lists nothing.
   */
  folder: 'folder',
  /** Every reachable item whose name holds it, whatever the case and the accents. */
  search: 'search',
  /** `true`: the entries of the trash (within a share, those the acting account trashed). */
  trashed: 'trashed',
  /**
   * `true`: the live files changed last, the latest first, at most `DRIVE_RECENT_LIMIT` (what a
   * search with nothing typed yet shows).
   */
  recent: 'recent',
} as const;

const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

export const DriveItemListParamsSchema = z.object({
  [DRIVE_LIST_PARAMS.folder]: z.string().min(1).optional(),
  [DRIVE_LIST_PARAMS.search]: z.string().trim().min(1).max(100).optional(),
  [DRIVE_LIST_PARAMS.trashed]: flag,
  [DRIVE_LIST_PARAMS.recent]: flag,
});

export type DriveItemListParams = z.input<typeof DriveItemListParamsSchema>;

/** Most results a search answers. */
export const DRIVE_SEARCH_LIMIT = 100;

/** Most files a list of the recent ones answers. */
export const DRIVE_RECENT_LIMIT = 20;

/** The item's own operations, and what they take and answer. */
export const DRIVE_ITEM_OPERATIONS = {
  /**
   * GET → the file's bytes: images and PDFs inline with their type, anything else as an
   * attachment of no particular type. From the trash too.
   */
  content: 'content',
  /** GET → a small WebP picture of an image file (`hasThumbnail`); 404 without one. */
  thumbnail: 'thumbnail',
  /** GET → `DriveItemAncestors`: where it sits, as far as the call reaches. */
  ancestors: 'ancestors',
  /** POST → 204: moves it to the trash, with everything below it. */
  trash: 'trash',
  /**
   * POST → 204: takes an entry of the trash back where it was (its folder must be out of the
   * trash; a name taken there since gets a number).
   */
  restore: 'restore',
  /**
   * PUT multipart (`file`: the new bytes; its type kept) → 204: a new version of a file (an
   * editor saving it). Its picture is made again when an app previews its kind.
   */
  replaceContent: 'replace-content',
  /**
   * POST `DriveItemCopy` → 201 `DriveItemCopyResult`: copies it, with everything live below it,
   * into a folder of the same owner (or the top of the owner's drive), at most
   * `MAX_COPIED_ITEMS` items; the copy takes a free name there. Copying to another owner, or
   * another provider, is a `create` there.
   */
  copy: 'copy',
} as const;

/**
 * The folders above an item the call reaches, from the topmost down to its parent. Within a
 * share, they stop at the shared folder; when the topmost one has a parent, it is out of reach.
 */
export const DriveItemAncestorsSchema = z.object({
  ancestors: z.array(z.object({ id: z.string(), name: z.string() })),
});

export type DriveItemAncestors = z.infer<typeof DriveItemAncestorsSchema>;

/** Where a copy goes: a folder of the item's owner, or the top of the owner's drive (`null`). */
export const DriveItemCopySchema = z.object({
  parentId: z.string().min(1).nullable(),
});

export type DriveItemCopy = z.infer<typeof DriveItemCopySchema>;

export const DriveItemCopyResultSchema = z.object({
  /** The copy's id, at the same provider and owner. */
  id: z.string(),
});

export type DriveItemCopyResult = z.infer<typeof DriveItemCopyResultSchema>;

/** The most items one copy makes (a folder and everything below it). */
export const MAX_COPIED_ITEMS = 1000;

/*
 * Kinds and actions: what other apps do with files, whoever provides them. An app supports kinds
 * (`kinds` of its manifest): their icons, and the blank templates new files of a kind start from
 * (the drive's "New" menu). An editor handles `open` (its page shows the file); a previewer
 * handles `preview` (its server answers a picture of the file, the drive's thumbnail of it).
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

/** The actions of `drive.item` other apps handle. */
export const DRIVE_ITEM_ACTIONS = {
  /** A page showing the file (`read` on it); editing too when the account may write it. */
  open: 'open',
  /** A server answering a picture of the file (`read` on it): PNG, JPEG or WebP. */
  preview: 'preview',
} as const;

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

/**
 * A file's kind, as handlers name it: from its name's extension, the one people see, else its
 * content type; `form` aside (forms are PDFs once made). `undefined` for a folder or a file of no
 * known kind.
 */
export function driveItemKind(
  item: Pick<DriveItem, 'kind' | 'name' | 'contentType'>,
): DriveFileKind | undefined {
  if (item.kind !== 'file') return undefined;
  const dot = item.name.lastIndexOf('.');
  const extension = dot > 0 ? item.name.slice(dot + 1).toLowerCase() : '';
  const byExtension = DRIVE_FILE_KIND_NAMES.find((kind) =>
    DRIVE_FILE_EXTENSIONS[kind]?.includes(extension),
  );
  if (byExtension) return byExtension;
  const type = item.contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
  return DRIVE_FILE_KIND_NAMES.find(
    (kind) => kind !== 'form' && (DRIVE_FILE_KINDS[kind] as readonly string[]).includes(type),
  );
}

export const driveItemType = defineEntityType({
  id: DRIVE_ITEM_TYPE_ID,
  version: 4,
  parent: DRIVE_ITEM_TYPE_ID,
  titleFields: ['name'],
  data: DriveItemSchema,
  // Like most drives: whoever may edit may share, readers may not.
  permissions: { read: null, write: 'read', share: 'write' },
  operations: {
    list: 'read',
    read: 'read',
    create: 'write',
    update: 'write',
    delete: 'write',
    [DRIVE_ITEM_OPERATIONS.content]: 'read',
    [DRIVE_ITEM_OPERATIONS.thumbnail]: 'read',
    [DRIVE_ITEM_OPERATIONS.ancestors]: 'read',
    [DRIVE_ITEM_OPERATIONS.trash]: 'write',
    [DRIVE_ITEM_OPERATIONS.restore]: 'write',
    [DRIVE_ITEM_OPERATIONS.copy]: 'write',
    [DRIVE_ITEM_OPERATIONS.replaceContent]: 'write',
  },
  // A file's bytes are its `content`; a folder, its content type `null`, is no file.
  file: {
    operation: DRIVE_ITEM_OPERATIONS.content,
    nameField: 'name',
    contentTypeField: 'contentType',
    sizeField: 'size',
  },
  kinds: DRIVE_FILE_KIND_NAMES,
  actions: {
    [DRIVE_ITEM_ACTIONS.open]: { permission: 'read', target: 'page' },
    [DRIVE_ITEM_ACTIONS.preview]: { permission: 'read', target: 'server' },
  },
  messages: {
    en: {
      name: 'File or folder',
      plural: 'Files and folders',
      permissions: {
        read: {
          label: 'View files',
          description: 'See files and folders, open and download them.',
        },
        write: {
          label: 'Edit files',
          description: 'Upload, rename, move, copy, trash and delete files and folders.',
        },
        share: { label: 'Share files', description: 'Share files and folders with other people.' },
      },
      operations: {
        list: 'List files and folders',
        read: 'View a file or a folder',
        create: 'Upload files and create folders',
        update: 'Rename and move',
        delete: 'Delete for good',
        content: 'Open or download a file',
        thumbnail: 'Show a picture of a file',
        ancestors: 'Show where an item sits',
        trash: 'Move to the trash',
        restore: 'Restore from the trash',
        copy: 'Make a copy',
        'replace-content': 'Save a new version',
      },
      kinds: {
        document: 'Document',
        spreadsheet: 'Spreadsheet',
        presentation: 'Presentation',
        form: 'Form',
        pdf: 'PDF',
        markdown: 'Markdown',
        diagram: 'Diagram',
      },
      actions: {
        open: 'Open with {app}',
        preview: 'Preview with {app}',
      },
    },
    fr: {
      name: 'Fichier ou dossier',
      plural: 'Fichiers et dossiers',
      permissions: {
        read: {
          label: 'Voir les fichiers',
          description: 'Voir les fichiers et les dossiers, les ouvrir et les télécharger.',
        },
        write: {
          label: 'Modifier les fichiers',
          description:
            'Importer, renommer, déplacer, copier, mettre à la corbeille et supprimer des fichiers et des dossiers.',
        },
        share: {
          label: 'Partager les fichiers',
          description: "Partager des fichiers et des dossiers avec d'autres personnes.",
        },
      },
      operations: {
        list: 'Lister les fichiers et les dossiers',
        read: 'Voir un fichier ou un dossier',
        create: 'Importer des fichiers et créer des dossiers',
        update: 'Renommer et déplacer',
        delete: 'Supprimer définitivement',
        content: 'Ouvrir ou télécharger un fichier',
        thumbnail: "Afficher l'aperçu d'un fichier",
        ancestors: "Afficher l'emplacement d'un élément",
        trash: 'Mettre à la corbeille',
        restore: 'Restaurer depuis la corbeille',
        copy: 'Faire une copie',
        'replace-content': 'Enregistrer une nouvelle version',
      },
      kinds: {
        document: 'Document',
        spreadsheet: 'Classeur',
        presentation: 'Présentation',
        form: 'Formulaire',
        pdf: 'PDF',
        markdown: 'Markdown',
        diagram: 'Diagramme',
      },
      actions: {
        open: 'Ouvrir avec {app}',
        preview: 'Aperçu avec {app}',
      },
    },
  },
});
