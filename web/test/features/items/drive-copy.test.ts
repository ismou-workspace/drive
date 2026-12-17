import { describe, expect, it } from 'vitest';
import { copiesInPlace } from '../../../src/features/items/drive-copy';
import {
  type DriveDestination,
  folderRefOf,
  foldersFirst,
  sameVia,
  viaPointer,
} from '../../../src/features/items/drive-entity';
import { driveEntity, GRACE, ME } from '../../support/render-drive-app';

const SHARED = viaPointer('shared-folder');

describe('copiesInPlace', () => {
  const file = driveEntity('report.txt');
  const own = driveEntity('Projects');
  const destinationIn = (folder: ReturnType<typeof driveEntity> | null): DriveDestination => ({
    providerId: folder?.providerId ?? file.providerId,
    folder: folder && folderRefOf(folder),
    name: folder?.data.name ?? 'My Drive',
  });

  it('lets the provider copy within the account’s own drive, into a folder or at the top', () => {
    expect(copiesInPlace(file, destinationIn(own), ME)).toBe(true);
    expect(copiesInPlace(file, destinationIn(null), ME)).toBe(true);
  });

  it('copies through the app instead across providers, owners and ways of reaching the drive', () => {
    expect(copiesInPlace(file, { ...destinationIn(own), providerId: 'other' }, ME)).toBe(false);
    // A shared item copied into one's own folder: another owner's drive.
    const shared = driveEntity('plan.txt', { ownerId: GRACE, via: 'shared-folder' });
    expect(copiesInPlace(shared, destinationIn(own), ME)).toBe(false);
    expect(copiesInPlace(shared, destinationIn(null), ME)).toBe(false);
    // Inside the same share, it is the provider's.
    const sharedFolder = driveEntity('Team', { ownerId: GRACE, via: 'shared-folder' });
    expect(copiesInPlace(shared, destinationIn(sharedFolder), ME)).toBe(true);
    // The owner's item reached through a share, into the owner's folder reached directly.
    const another = driveEntity('Other', { ownerId: GRACE, via: 'another-share' });
    expect(copiesInPlace(shared, destinationIn(another), ME)).toBe(false);
  });
});

describe('places and lists', () => {
  it('tells whether two places are reached through the same share', () => {
    expect(sameVia(null, null)).toBe(true);
    expect(sameVia(SHARED, viaPointer('shared-folder'))).toBe(true);
    expect(sameVia(SHARED, viaPointer('another-share'))).toBe(false);
    expect(sameVia(SHARED, null)).toBe(false);
    expect(viaPointer(null)).toBeNull();
  });

  it('puts folders before files, each group keeping its order', () => {
    const items = [
      driveEntity('b.txt'),
      driveEntity('Zeta'),
      driveEntity('a.txt'),
      driveEntity('Alpha'),
    ];

    expect(foldersFirst(items).map((item) => item.data.name)).toEqual([
      'Zeta',
      'Alpha',
      'b.txt',
      'a.txt',
    ]);
  });
});
