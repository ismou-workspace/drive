import { defineEntityType, EntityIdSchema } from '@ismou-workspace/contracts';
import { z } from 'zod';
import {
  DRIVE_UPLOAD_FILES_MAX,
  DriveCopyToolSchema,
  DriveCreateFolderToolSchema,
  DriveGatherToolSchema,
  DriveNoInputToolSchema,
  DrivePlaceToolSchema,
  DriveRenameToolSchema,
} from './item.tools.ts';
import { DRIVE_FAMILIES, DRIVE_FILE_KIND_NAMES, type DriveFamily } from './item-kinds.ts';
import { DriveItemNameSchema } from './item-name.ts';

/*
 * `drive.item`: a file or a folder, whoever provides it. A folder is the parent of its items (the
 * same type): sharing a folder shares everything below it, the permissions inheriting by name.
 * An item always belongs to the owner of the folder holding it.
 */

export const DRIVE_ITEM_TYPE_ID = 'drive.item';

export const DRIVE_ITEM_KINDS = ['folder', 'file'] as const;
export const DriveItemKindSchema = z.enum(DRIVE_ITEM_KINDS);
export type DriveItemKind = z.infer<typeof DriveItemKindSchema>;

/** Who created an item (uploaded the file, made the folder), and through which app. */
export const DriveItemProvenanceSchema = z.object({
  accountId: z.string(),
  appId: z.string().min(1),
});

export type DriveItemProvenance = z.infer<typeof DriveItemProvenanceSchema>;

/** What lies directly in a folder, by family. */
export const DriveFolderContentsSchema = z.object({
  folders: z.int().nonnegative(),
  photos: z.int().nonnegative(),
  videos: z.int().nonnegative(),
  audio: z.int().nonnegative(),
  /** Documents, spreadsheets, presentations and PDFs. */
  documents: z.int().nonnegative(),
  other: z.int().nonnegative(),
});

export type DriveFolderContents = z.infer<typeof DriveFolderContentsSchema>;

/** A file shown on a folder's picture. */
export const DriveCoverSchema = z.object({
  id: EntityIdSchema,
  name: z.string(),
  contentType: z.string().nullable(),
  hasThumbnail: z.boolean(),
  thumbnailVersion: z.string().min(1).optional(),
});

export type DriveCover = z.infer<typeof DriveCoverSchema>;

/** An item's data (its id, folder, owner and dates are the envelope's). */
export const DriveItemSchema = z.object({
  kind: DriveItemKindSchema,
  name: z.string(),
  /** Files only: the type the file was stored with. A folder has none: it is no file. */
  contentType: z.string().nullable(),
  /** Bytes. A folder's: everything live below it; null when its provider doesn't count. */
  size: z.int().nonnegative().nullable(),
  /** Pixels, once turned upright. Null: not a picture, or not known. */
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
  /** Videos and sounds. */
  durationMs: z.int().nonnegative().nullable(),
  /** A small picture of the file answers its `thumbnail` operation. */
  hasThumbnail: z.boolean(),
  /**
   * Changes with the picture (a new version's, a preview drawn later): a client adds it to the
   * thumbnail's address (`?v=`), so that no cache shows an older one. Left out by providers whose
   * pictures never change, and when there is none.
   */
  thumbnailVersion: z.string().min(1).optional(),
  /** Folders: what lies directly in it. Null when unknown. */
  contents: DriveFolderContentsSchema.nullable(),
  /** Folders: the three files changed last, for the folder's picture. */
  covers: z.array(DriveCoverSchema).max(3),
  /** Files: 1, then one more at each kept version. Null when its provider doesn't count. */
  version: z.int().positive().nullable(),
  /** When its bytes last changed, if they did since it was added. */
  contentChangedAt: z.iso.datetime({ offset: true }).nullable(),
  /**
   * When it was moved to the trash by itself, everything below it with it; `null` otherwise
   * (what lies in a trashed folder is in the trash without being an entry of it).
   */
  trashedAt: z.iso.datetime({ offset: true }).nullable(),
  /** In the trash, by itself or with a folder above it. */
  inTrash: z.boolean(),
  /** When the trash deletes it for good. Null outside the trash. */
  deletesAt: z.iso.datetime({ offset: true }).nullable(),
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

const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

/** Comma-separated families; an unknown one is refused. */
const FamiliesSchema = z
  .string()
  .max(200)
  .transform((value, context): DriveFamily[] => {
    const names = value.split(',');
    const known = DRIVE_FAMILIES.filter((family) => names.includes(family));
    if (names.some((name) => !(DRIVE_FAMILIES as readonly string[]).includes(name))) {
      context.addIssue({ code: 'custom', message: 'Unknown family of files.' });
    }
    return known;
  });

/** The most items a list of files or a search answers. */
export const DRIVE_LIST_LIMIT = 500;
/** What `limit` is left out: a list of files, a search. */
export const DRIVE_FILES_DEFAULT_LIMIT = 200;
export const DRIVE_SEARCH_DEFAULT_LIMIT = 100;

/** How a list of files is ordered: latest first, A to Z, largest first. */
export const DRIVE_FILE_SORTS = ['updated', 'name', 'size'] as const;
export type DriveFileSort = (typeof DRIVE_FILE_SORTS)[number];

/**
 * What a list takes (none: the top of what the call reaches, the owner's top items, or the
 * shared item itself within a share). Every list leaves the trash out, but `trashed`. `limit`
 * applies to `files` and `search` only: a folder, the top and the trash are always whole. A
 * search answers the names starting with the words first, then the names holding them, then the
 * documents whose text holds them.
 */
export const DriveItemListParamsSchema = z.object({
  /** Not `parent`: the core keeps that name for creations and moves. */
  folder: z.string().min(1).optional().describe('The items of this folder.'),
  search: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('Names, and the text of documents.'),
  trashed: flag.describe('`true`: the entries of the trash.'),
  files: flag.describe('`true`: every live file in reach, whatever its folder.'),
  families: FamiliesSchema.optional().describe(
    `With \`files\` or \`search\`: comma-separated, of ${DRIVE_FAMILIES.join(', ')}.`,
  ),
  sort: z
    .enum(DRIVE_FILE_SORTS)
    .default('updated')
    .describe('With `files`: `updated` latest first, `name` A to Z, `size` largest first.'),
  before: z.iso
    .datetime({ offset: true })
    .optional()
    .describe('With `files` sorted by `updated`: strictly older than this instant.'),
  limit: z.coerce.number().int().min(1).max(DRIVE_LIST_LIMIT).optional(),
});

export type DriveItemListParams = z.input<typeof DriveItemListParamsSchema>;

/** The item's own operations, and what they take and answer. */
export const DRIVE_ITEM_OPERATIONS = {
  /**
   * GET → the file's bytes, from the trash too; `?version=<n>` those of a kept version. Images,
   * PDFs and sounds inline with their type, anything else as an attachment of no particular type.
   * `Range` is answered with `206`.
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
   * PUT multipart (`file`: the new bytes; its type kept) → 200 `DriveReplaceResult`: a new
   * version of a file (an editor saving it), the bytes before it kept. Its picture is made again
   * when an app previews its kind.
   */
  replaceContent: 'replace-content',
  /** GET → `DriveVersionList`. A provider keeping none leaves it out, and `restore-version`. */
  versions: 'versions',
  /** POST `DriveVersionRestore` → 200 `DriveReplaceResult`: a new version with the old bytes. */
  restoreVersion: 'restore-version',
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

/** How many earlier versions of a file are kept, and for how many days. */
export const DRIVE_KEPT_VERSIONS = 10;
export const DRIVE_VERSION_DAYS = 30;

export const DriveVersionSchema = z.object({
  version: z.int().positive(),
  size: z.int().nonnegative(),
  contentType: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  createdBy: DriveItemProvenanceSchema,
});

export type DriveVersion = z.infer<typeof DriveVersionSchema>;

/** Latest first; the first is the file as it is. */
export const DriveVersionListSchema = z.object({ versions: z.array(DriveVersionSchema) });

export type DriveVersionList = z.infer<typeof DriveVersionListSchema>;

export const DriveVersionRestoreSchema = z.object({ version: z.int().positive() });

export type DriveVersionRestore = z.infer<typeof DriveVersionRestoreSchema>;

export const DriveReplaceResultSchema = z.object({
  /** The file's version now; `null` from a provider that doesn't count. */
  version: z.int().positive().nullable(),
});

export type DriveReplaceResult = z.infer<typeof DriveReplaceResultSchema>;

/*
 * Kinds and actions: what other apps do with files, whoever provides them. An app supports kinds
 * (`kinds` of its manifest): their icons, and the blank templates new files of a kind start from
 * (the drive's "New" menu). An editor handles `open` (its page shows the file); a previewer
 * handles `preview` (its server answers a picture of the file, the drive's thumbnail of it).
 */

/** The actions of `drive.item` other apps handle. */
export const DRIVE_ITEM_ACTIONS = {
  /** A page showing the file (`read` on it); editing too when the account may write it. */
  open: 'open',
  /** A server answering a picture of the file (`read` on it): PNG, JPEG or WebP. */
  preview: 'preview',
} as const;

export const driveItemType = defineEntityType({
  id: DRIVE_ITEM_TYPE_ID,
  version: 1,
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
    [DRIVE_ITEM_OPERATIONS.versions]: 'read',
    [DRIVE_ITEM_OPERATIONS.restoreVersion]: 'write',
  },
  view: {
    shape: 'file',
    name: { field: 'name' },
    contentType: { field: 'contentType' },
    size: { field: 'size' },
    preview: { operation: DRIVE_ITEM_OPERATIONS.thumbnail },
  },
  searchable: true,
  listParams: DriveItemListParamsSchema.omit({ search: true, limit: true }),
  tools: {
    create_folder: {
      description: 'Make a folder.',
      input: DriveCreateFolderToolSchema,
      permission: 'write',
      target: 'parent',
      effect: 'change',
      preview: { shape: 'record', title: { field: 'name' } },
    },
    gather: {
      description: 'Make a folder and move several files or folders of the same source into it.',
      input: DriveGatherToolSchema,
      permission: 'write',
      target: 'parent',
      effect: 'change',
      preview: { shape: 'record', title: { field: 'name' } },
    },
    place: {
      description: 'Move files or folders of one source to folders.',
      input: DrivePlaceToolSchema,
      permission: 'write',
      target: 'none',
      effect: 'change',
    },
    rename: {
      description: 'Rename a file or a folder.',
      input: DriveRenameToolSchema,
      permission: 'write',
      target: 'entity',
      effect: 'change',
      preview: { shape: 'record', title: { field: 'name' } },
    },
    copy: {
      description: 'Copy a file or a folder in its source.',
      input: DriveCopyToolSchema,
      permission: 'write',
      target: 'entity',
      effect: 'change',
    },
    upload: {
      description: 'Save files in a folder.',
      input: DriveNoInputToolSchema,
      permission: 'write',
      target: 'parent',
      effect: 'change',
      files: { min: 1, max: DRIVE_UPLOAD_FILES_MAX },
    },
    trash: {
      description: 'Move a file or a folder to the trash.',
      input: DriveNoInputToolSchema,
      permission: 'write',
      target: 'entity',
      effect: 'trash',
    },
    restore: {
      description: 'Take a file or a folder out of the trash.',
      input: DriveNoInputToolSchema,
      permission: 'write',
      target: 'entity',
      effect: 'change',
    },
    delete: {
      description: 'Delete a file or a folder of the trash for good.',
      input: DriveNoInputToolSchema,
      permission: 'write',
      target: 'entity',
      effect: 'destroy',
    },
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
        versions: 'Show earlier versions',
        'restore-version': 'Bring back an earlier version',
      },
      tools: {
        create_folder: { name: 'Create folders', done: 'Created “{title}”' },
        gather: { name: 'Gather files in a folder', done: 'Gathered in “{title}”' },
        place: { name: 'Move files', done: 'Moved the files' },
        rename: { name: 'Rename files', done: 'Renamed “{title}”' },
        copy: { name: 'Copy files', done: 'Copied “{title}”' },
        upload: { name: 'Save files', done: 'Saved “{title}”' },
        trash: { name: 'Move files to Trash', done: 'Moved “{title}” to Trash' },
        restore: { name: 'Restore files', done: 'Restored “{title}”' },
        delete: { name: 'Delete files permanently', done: 'Deleted “{title}”' },
      },
      fields: { name: 'Name', items: 'Files', placements: 'Moves', folder: 'Folder' },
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
        versions: 'Voir les versions précédentes',
        'restore-version': 'Reprendre une version précédente',
      },
      tools: {
        create_folder: { name: 'Créer des dossiers', done: 'Dossier « {title} » créé' },
        gather: { name: 'Réunir des fichiers dans un dossier', done: 'Réunis dans « {title} »' },
        place: { name: 'Déplacer des fichiers', done: 'Fichiers déplacés' },
        rename: { name: 'Renommer des fichiers', done: '« {title} » renommé' },
        copy: { name: 'Copier des fichiers', done: '« {title} » copié' },
        upload: { name: 'Enregistrer des fichiers', done: '« {title} » enregistré' },
        trash: { name: 'Mettre à la corbeille', done: '« {title} » mis à la corbeille' },
        restore: { name: 'Restaurer des fichiers', done: '« {title} » restauré' },
        delete: { name: 'Supprimer définitivement', done: '« {title} » supprimé' },
      },
      fields: { name: 'Nom', items: 'Fichiers', placements: 'Déplacements', folder: 'Dossier' },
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
