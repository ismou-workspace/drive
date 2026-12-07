import { useAppSession, useEntityAbility, useEntityTypes } from '@ismou-workspace/app-react';
import { isOwnProvider, type ProviderSummary, typePermission } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_OPERATIONS, DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import * as React from 'react';

interface DriveProvidersValue {
  providers: ReadonlyMap<string, ProviderSummary>;
  /** Keeps what a list said of its providers (the operations each implements). */
  remember: (providers: readonly ProviderSummary[]) => void;
}

const DriveProvidersContext = React.createContext<DriveProvidersValue | undefined>(undefined);

/** The providers of drive items the lists named, by id: what each one implements. */
export function DriveProvidersProvider({ children }: { children: React.ReactNode }) {
  const [providers, setProviders] = React.useState<ReadonlyMap<string, ProviderSummary>>(
    () => new Map(),
  );
  const remember = React.useCallback((listed: readonly ProviderSummary[]) => {
    setProviders((current) => {
      const changed = listed.some(
        (provider) => JSON.stringify(current.get(provider.id)) !== JSON.stringify(provider),
      );
      return changed
        ? new Map([...current, ...listed.map((provider) => [provider.id, provider] as const)])
        : current;
    });
  }, []);
  const value = React.useMemo(() => ({ providers, remember }), [providers, remember]);
  return <DriveProvidersContext.Provider value={value}>{children}</DriveProvidersContext.Provider>;
}

export function useDriveProviders(): DriveProvidersValue {
  const value = React.useContext(DriveProvidersContext);
  if (!value) throw new Error('useDriveProviders must be used inside DriveProvidersProvider.');
  return value;
}

/** Remembers the providers a list answered with. */
export function useRememberProviders(providers: readonly ProviderSummary[] | undefined) {
  const { remember } = useDriveProviders();
  React.useEffect(() => {
    if (providers) remember(providers);
  }, [providers, remember]);
}

/**
 * Whether a provider holds a drive of the account's own: it allowed it, so the provider stores
 * its files (its space has a "My Drive"), and it offers them now (a bridge turned off or not
 * linked doesn't).
 */
export function hasOwnDrive(provider: ProviderSummary): boolean {
  return isOwnProvider(provider);
}

/** Whether a space has a trash: its provider holds the account's drive and trashes items. */
export function hasTrash(provider: ProviderSummary): boolean {
  return hasOwnDrive(provider) && provider.operations.includes(DRIVE_ITEM_OPERATIONS.trash);
}

/** A space's provider, once a list named it. */
export function useSpaceProvider(space: string | undefined): ProviderSummary | undefined {
  const { providers } = useDriveProviders();
  return space === undefined ? undefined : providers.get(space);
}

/** What a place offers: the access the account holds there (a folder's, or its own drive's). */
export interface DriveAccessed {
  providerId: string;
  access: { permissions: readonly string[] };
}

/**
 * Whether an operation can be offered on an item (or a folder's place, for `create`): its
 * provider implements it, the account holds the permission it needs there, and the drive app
 * received that permission.
 */
export function useDriveAbility() {
  const ability = useEntityAbility();
  const definition = useEntityTypes()?.get(DRIVE_ITEM_TYPE_ID);
  const { providers } = useDriveProviders();
  const session = useAppSession();
  return React.useMemo(
    () => ({
      can: (item: DriveAccessed, operation: string) =>
        ability(
          {
            type: DRIVE_ITEM_TYPE_ID,
            access: { permissions: [...item.access.permissions], via: null },
          },
          definition,
          providers.get(item.providerId),
          operation,
        ),
      /** Whether the account may share the item with others (or only see who has access). */
      canShare: (item: DriveAccessed) =>
        item.access.permissions.includes('share') &&
        session.permissions.includes(typePermission(DRIVE_ITEM_TYPE_ID, 'share')),
    }),
    [ability, definition, providers, session.permissions],
  );
}
