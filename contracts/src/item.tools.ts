import { EntityIdSchema } from '@ismou-workspace/contracts';
import { z } from 'zod';
import { DriveItemNameSchema } from './item-name.ts';

/*
 * The inputs of `drive.item`'s tools: only what makes sense to say. What a call acts on (the
 * entity, or the folder a new one goes in) is the call's own (`ref`, `parent`).
 */

/** The most items one tool call moves. */
export const DRIVE_TOOL_ITEMS_MAX = 200;
/** The most files one `upload` saves. */
export const DRIVE_UPLOAD_FILES_MAX = 10;

/** A folder of the owner, or the top of the owner's drive (`null`). */
const Destination = EntityIdSchema.nullable().describe(
  'The folder, or null for the top of the drive.',
);

export const DriveCreateFolderToolSchema = z.object({ name: DriveItemNameSchema });

export const DriveGatherToolSchema = z.object({
  name: DriveItemNameSchema.describe('The new folder.'),
  items: z
    .array(EntityIdSchema)
    .min(1)
    .max(DRIVE_TOOL_ITEMS_MAX)
    .describe('Files and folders of one source.'),
});

export const DrivePlaceToolSchema = z.object({
  placements: z
    .array(z.object({ item: EntityIdSchema, folder: Destination }))
    .min(1)
    .max(DRIVE_TOOL_ITEMS_MAX),
  drop_folder: EntityIdSchema.optional().describe(
    'A folder deleted after the moves, only if it is then empty.',
  ),
});

export const DriveRenameToolSchema = z.object({ name: DriveItemNameSchema });

export const DriveCopyToolSchema = z.object({ folder: Destination });

/** `upload`, `trash`, `restore` and `delete` say nothing more than what they act on. */
export const DriveNoInputToolSchema = z.object({});

export type DriveCreateFolderTool = z.infer<typeof DriveCreateFolderToolSchema>;
export type DriveGatherTool = z.infer<typeof DriveGatherToolSchema>;
export type DrivePlaceTool = z.infer<typeof DrivePlaceToolSchema>;
export type DriveRenameTool = z.infer<typeof DriveRenameToolSchema>;
export type DriveCopyTool = z.infer<typeof DriveCopyToolSchema>;
