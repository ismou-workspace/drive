import {
  EntityTypeDefinitionSchema,
  levelPermissions,
  manifestProblems,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  DriveItemListParamsSchema,
  DriveItemNameSchema,
  DriveItemUpdateSchema,
  driveItemKind,
  driveItemType,
  FolderCreationSchema,
} from '../src/index.ts';

describe('drive.item', () => {
  it('is a valid definition, an item living in a folder of the same type', () => {
    expect(EntityTypeDefinitionSchema.parse(driveItemType)).toEqual(driveItemType);
    expect(driveItemType.parent).toBe(driveItemType.id);
    expect(
      manifestProblems({
        permissions: [],
        types: [driveItemType],
        provides: { [driveItemType.id]: { operations: ['list', 'read'] } },
      }),
    ).toEqual([]);
  });

  it('gives a file’s bytes through its content, a folder being no file', () => {
    expect(driveItemType.file).toEqual({
      operation: 'content',
      nameField: 'name',
      contentTypeField: 'contentType',
      sizeField: 'size',
    });
    expect(driveItemType.operations[driveItemType.file?.operation ?? '']).toBe('read');
  });

  it('lets writers edit and only managers share', () => {
    expect(levelPermissions(driveItemType, 'reader')).toEqual(['read']);
    expect(levelPermissions(driveItemType, 'writer')).toEqual(['read', 'write']);
    expect(levelPermissions(driveItemType, 'manager')).toEqual(['read', 'write', 'share']);
  });

  it('refuses names a path or a file system would misread', () => {
    for (const name of ['', '   ', 'a/b', 'a\\b', 'tab\there', '.', '..', 'x'.repeat(256)]) {
      expect(DriveItemNameSchema.safeParse(name).success, name).toBe(false);
    }
    expect(DriveItemNameSchema.parse('  Rapport été.pdf ')).toBe('Rapport été.pdf');
  });

  it('creates folders failing on a taken name unless told to reuse it', () => {
    expect(FolderCreationSchema.parse({ name: 'Photos' })).toEqual({
      name: 'Photos',
      ifExists: 'fail',
    });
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
      recent: false,
    });
    expect(DriveItemListParamsSchema.parse({}).trashed).toBe(false);
    expect(DriveItemListParamsSchema.parse({ recent: 'true' }).recent).toBe(true);
  });

  it('knows a file’s kind by its extension first, its content type otherwise', () => {
    const file = (name: string, contentType: string | null) => ({
      kind: 'file' as const,
      name,
      contentType,
    });
    expect(driveItemKind(file('notes.md', 'application/octet-stream'))).toBe('markdown');
    expect(driveItemKind(file('notes.MD', 'text/plain'))).toBe('markdown');
    expect(driveItemKind(file('budget.xlsx', null))).toBe('spreadsheet');
    expect(driveItemKind(file('report', 'application/pdf'))).toBe('pdf');
    expect(driveItemKind(file('blob.bin', 'application/octet-stream'))).toBeUndefined();
    expect(driveItemKind({ kind: 'folder', name: 'notes.md', contentType: null })).toBeUndefined();
  });
});
