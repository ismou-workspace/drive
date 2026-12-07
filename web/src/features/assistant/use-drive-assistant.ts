import {
  AssistantActionError,
  entityKey,
  useAssistantAction,
  useAssistantContext,
} from '@ismou-workspace/app-react';
import type { PageEntity } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { DriveEntity, DriveFolderRef } from '../items/drive-entity';
import { isPreviewable } from '../items/drive-item-labels';
import { folderQueryOptions } from '../items/use-drive-items';
import { type DriveScope, useDriveLocation } from '../items/use-drive-location';
import { useDriveWorkspace } from '../workspace/drive-workspace';

/** An item as the assistant names it: the reference of a page entity. */
const ItemRefSchema = z.object({
  providerId: z.string().min(1),
  ownerId: z.string().min(1),
  id: z.string().min(1),
});

const OpenFolderInput = ItemRefSchema.extend({
  /** The shared item the folder is reached through, as the page's entities give it. */
  via: z
    .object({ type: z.literal(DRIVE_ITEM_TYPE_ID), id: z.string().min(1) })
    .nullable()
    .default(null),
});

const SelectItemsInput = z.object({ items: z.array(ItemRefSchema).max(200) });

/** What the page lists, for the model, in English. */
function placeOf(scope: DriveScope, title: string, search: string): string {
  if (search) return `Search results for "${search}", across every drive the person reaches.`;
  switch (scope.kind) {
    case 'folder':
      return scope.folder.via
        ? `The folder "${title}", shared with the person.`
        : `The folder "${title}" of the person's drive.`;
    case 'my-drive':
      return "The top of the person's own drive.";
    case 'shared':
      return 'What others shared with the person.';
    case 'trash':
      return "The trash of the person's drive: what it holds can be restored, or deleted for good.";
    default:
      return "The person's drive.";
  }
}

/**
 * Tells the platform's assistant what a list of items shows (the place, the items, those picked
 * or open in the details panel) and lets it open a folder, pick items and preview one.
 */
export function useDriveAssistant({
  title,
  items,
}: {
  /** The place's title, as the page heads it. */
  title: string;
  /** The listed items, in their order; `undefined` while loading. */
  items: readonly DriveEntity[] | undefined;
}) {
  const queryClient = useQueryClient();
  const { scope, search, openItemKey, openFolder, openDetails } = useDriveLocation();
  const { selectedKeys, setSelection, preview } = useDriveWorkspace();
  const listed = items ?? [];

  const picked = listed.filter(
    (item) => selectedKeys.has(entityKey(item)) || entityKey(item) === openItemKey,
  );
  const details = listed.find((item) => entityKey(item) === openItemKey);
  const description = [
    placeOf(scope, title, search),
    items === undefined
      ? 'Its items are loading.'
      : `${listed.length} items listed, folders first; ${picked.length} selected.`,
    details && `The details panel shows "${details.data.name}".`,
  ]
    .filter(Boolean)
    .join(' ');

  useAssistantContext({
    ...(title.trim() ? { title } : {}),
    description,
    entities: listed.map(
      (item): PageEntity => ({
        type: item.type,
        providerId: item.providerId,
        ownerId: item.ownerId,
        id: item.id,
        via: item.access.via,
        title: item.data.name,
        selected: picked.includes(item),
      }),
    ),
  });

  const listedItem = (ref: z.output<typeof ItemRefSchema>) => {
    const item = listed.find((candidate) => entityKey(candidate) === entityKey(ref));
    if (!item) throw new AssistantActionError(`The item ${ref.id} is not listed on this page.`);
    return item;
  };

  useAssistantAction({
    name: 'open_folder',
    description:
      'Opens a folder the person reaches, listing its items. Give its reference, with `via` as the page or the entity gives it for a shared folder.',
    input: OpenFolderInput,
    run: async (ref) => {
      const folder: DriveFolderRef = ref;
      const read = await queryClient.fetchQuery(folderQueryOptions(folder)).catch(() => undefined);
      const entity = read?.entity;
      if (!entity) throw new AssistantActionError('No such folder: it is gone, or out of reach.');
      if (entity.data.kind !== 'folder') {
        throw new AssistantActionError('This is a file: `preview_item` shows a listed file.');
      }
      if (entity.data.trashedAt !== null) {
        throw new AssistantActionError('This folder is in the trash: it opens no more.');
      }
      openFolder(folder);
      return { opened: entity.data.name };
    },
  });

  useAssistantAction({
    name: 'select_items',
    description:
      'Selects items listed on the page, in place of the selection (none clears it): the person then acts on them.',
    input: SelectItemsInput,
    run: ({ items: refs }) => {
      const chosen = refs.map(listedItem);
      setSelection(chosen.map(entityKey));
      return { selected: chosen.map((item) => item.data.name) };
    },
  });

  useAssistantAction({
    name: 'preview_item',
    description:
      'Shows an item listed on the page: a picture or a video in the viewer, any other item in the details panel.',
    input: ItemRefSchema,
    run: (ref) => {
      const item = listedItem(ref);
      if (isPreviewable(item)) {
        preview(item);
        return { shown: 'viewer' };
      }
      openDetails(entityKey(item));
      return { shown: 'details' };
    },
  });
}
