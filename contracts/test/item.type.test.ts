import {
  EntityTypeDefinitionSchema,
  levelPermissions,
  manifestProblems,
  modelToolName,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  DriveItemListParamsSchema,
  DriveItemNameSchema,
  DriveItemUpdateSchema,
  DrivePlaceToolSchema,
  DrivePreferencesSchema,
  driveItemFamily,
  driveItemKind,
  driveItemType,
} from '../src/index.ts';

const file = (name: string, contentType: string | null) => ({
  kind: 'file' as const,
  name,
  contentType,
});

describe('drive.item', () => {
  it('is a valid definition, an item living in a folder of the same type', () => {
    expect(EntityTypeDefinitionSchema.parse(driveItemType)).toEqual(driveItemType);
    expect(driveItemType.parent).toBe(driveItemType.id);
    expect(
      manifestProblems({
        permissions: [],
        types: [driveItemType],
        provides: {
          [driveItemType.id]: {
            operations: ['list', 'read'],
            tools: Object.keys(driveItemType.tools),
          },
        },
      }),
    ).toEqual([]);
  });

  it('gives a file’s bytes through a content operation a reader may call', () => {
    expect(driveItemType.operations[driveItemType.file?.operation ?? '']).toBe('read');
  });

  it('lets writers edit and only managers share', () => {
    expect(levelPermissions(driveItemType, 'reader')).toEqual(['read']);
    expect(levelPermissions(driveItemType, 'writer')).toEqual(['read', 'write']);
    expect(levelPermissions(driveItemType, 'manager')).toEqual(['read', 'write', 'share']);
  });

  it('gives the model nine tools, only deleting for good destroying', () => {
    expect(Object.keys(driveItemType.tools).map((t) => modelToolName(driveItemType.id, t))).toEqual(
      [
        'drive_create_folder',
        'drive_gather',
        'drive_place',
        'drive_rename',
        'drive_copy',
        'drive_upload',
        'drive_trash',
        'drive_restore',
        'drive_delete',
      ],
    );
    const destroying = Object.entries(driveItemType.tools).filter(
      ([, t]) => t.effect === 'destroy',
    );
    expect(destroying.map(([name]) => name)).toEqual(['delete']);
  });

  it('says every tool and operation in both languages', () => {
    for (const locale of ['en', 'fr'] as const) {
      const messages = driveItemType.messages[locale];
      expect(Object.keys(messages?.tools ?? {})).toEqual(Object.keys(driveItemType.tools));
      expect(Object.keys(messages?.operations ?? {}).sort()).toEqual(
        Object.keys(driveItemType.operations).sort(),
      );
    }
  });

  it('moves at least one thing, to a folder or to the top', () => {
    expect(DrivePlaceToolSchema.safeParse({ placements: [] }).success).toBe(false);
    expect(
      DrivePlaceToolSchema.safeParse({ placements: [{ item: 'a', folder: null }] }).success,
    ).toBe(true);
  });

  it('refuses names a path or a file system would misread', () => {
    for (const name of ['', '   ', 'a/b', 'a\\b', 'tab\there', '.', '..', 'x'.repeat(256)]) {
      expect(DriveItemNameSchema.safeParse(name).success, name).toBe(false);
    }
    expect(DriveItemNameSchema.parse('  Rapport été.pdf ')).toBe('Rapport été.pdf');
  });

  it('updates by renaming or moving to the top, never with nothing', () => {
    expect(DriveItemUpdateSchema.safeParse({ name: 'New' }).success).toBe(true);
    expect(DriveItemUpdateSchema.safeParse({ root: true }).success).toBe(true);
    expect(DriveItemUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('reads list parameters as the core passes them on', () => {
    expect(DriveItemListParamsSchema.parse({ folder: 'f1', trashed: 'true' })).toEqual({
      folder: 'f1',
      trashed: true,
      files: false,
      sort: 'updated',
    });
    expect(
      DriveItemListParamsSchema.parse({ files: 'true', families: 'video,photo', limit: '10' }),
    ).toMatchObject({ families: ['photo', 'video'], limit: 10 });
    expect(DriveItemListParamsSchema.safeParse({ families: 'photo,movie' }).success).toBe(false);
    expect(DriveItemListParamsSchema.safeParse({ limit: '501' }).success).toBe(false);
  });

  it('tells Artemis what its list takes besides words and a limit', () => {
    expect(Object.keys(driveItemType.listParams?.properties ?? {})).toEqual([
      'folder',
      'trashed',
      'files',
      'families',
      'sort',
      'before',
    ]);
  });

  it('takes what was never typed as no preference of an opener', () => {
    const preferences = { newFilesIn: 'drive', trashDays: 30, openWith: {} };
    expect(DrivePreferencesSchema.parse(preferences)).toEqual(preferences);
    expect(DrivePreferencesSchema.safeParse({ ...preferences, trashDays: 14 }).success).toBe(false);
  });

  it('knows a file’s kind by its extension first, its content type otherwise', () => {
    expect(driveItemKind(file('notes.md', 'application/octet-stream'))).toBe('markdown');
    expect(driveItemKind(file('notes.MD', 'text/plain'))).toBe('markdown');
    expect(driveItemKind(file('budget.xlsx', null))).toBe('spreadsheet');
    expect(driveItemKind(file('report', 'application/pdf'))).toBe('pdf');
    expect(driveItemKind(file('blob.bin', 'application/octet-stream'))).toBeUndefined();
    expect(driveItemKind({ kind: 'folder', name: 'notes.md', contentType: null })).toBeUndefined();
  });

  it('sorts files into families', () => {
    expect(driveItemFamily({ kind: 'folder', name: 'x.jpg', contentType: null })).toBe('folder');
    const families = [
      file('a.jpg', 'image/jpeg'),
      file('a.mp4', 'video/mp4'),
      file('a.mp3', 'audio/mpeg'),
      file('a.md', 'text/markdown'),
      file('a.txt', 'text/plain'),
      file('a.csv', 'text/csv'),
      file('a.odp', null),
      file('a.pdf', 'application/pdf'),
      file('a.tar.gz', 'application/gzip'),
      file('a.ts', 'application/octet-stream'),
      file('data', 'application/json'),
      file('a.bin', 'application/octet-stream'),
    ].map(driveItemFamily);
    expect(families).toEqual([
      'photo',
      'video',
      'audio',
      'document',
      'document',
      'spreadsheet',
      'presentation',
      'pdf',
      'archive',
      'code',
      'code',
      'other',
    ]);
  });
});
