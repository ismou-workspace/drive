import { useAppSession, useEntityAbility, useEntityTypes } from '@ismou-workspace/app-react';
import { typePermission } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_OPERATIONS, DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { type DriveEntity, isShareRoot } from './drive-entity';
import { useProviders } from './use-drive-lists';

/** What the account may do to a thing: its provider, its access and the app's permission. */
export function useAbilities() {
  const ability = useEntityAbility();
  const definition = useEntityTypes()?.get(DRIVE_ITEM_TYPE_ID);
  const { providers } = useProviders();
  const session = useAppSession();

  const can = (item: DriveEntity, operation: string) =>
    ability(item, definition, providers.get(item.providerId), operation);
  /** Nothing is changed in the trash, but by restoring or deleting. */
  const live = (item: DriveEntity) => !item.data.inTrash;

  return {
    can,
    share: (item: DriveEntity) =>
      item.access.permissions.includes('share') &&
      session.permissions.includes(typePermission(DRIVE_ITEM_TYPE_ID, 'share')),
    rename: (item: DriveEntity) => live(item) && can(item, 'update') && !isShareRoot(item),
    move: (item: DriveEntity) => live(item) && can(item, 'update') && !isShareRoot(item),
    copy: (item: DriveEntity) => live(item) && can(item, DRIVE_ITEM_OPERATIONS.copy),
    trash: (item: DriveEntity) =>
      live(item) && can(item, DRIVE_ITEM_OPERATIONS.trash) && !isShareRoot(item),
    leave: (item: DriveEntity) => live(item) && isShareRoot(item),
    restore: (item: DriveEntity) =>
      item.data.trashedAt !== null && can(item, DRIVE_ITEM_OPERATIONS.restore),
    destroy: (item: DriveEntity) => item.data.trashedAt !== null && can(item, 'delete'),
    /** New things may be put in it. */
    addTo: (folder: DriveEntity) =>
      live(folder) && folder.data.kind === 'folder' && can(folder, 'create'),
    replace: (item: DriveEntity) =>
      live(item) &&
      item.data.kind === 'file' &&
      !item.data.contentType?.startsWith('application/vnd.google-apps') &&
      can(item, DRIVE_ITEM_OPERATIONS.replaceContent),
    versions: (item: DriveEntity) =>
      item.data.kind === 'file' && can(item, DRIVE_ITEM_OPERATIONS.versions),
  };
}
