import { useSyncExternalStore } from 'react';

const query = '(max-width: 640px)';

/** A phone's screen: where a finger, not a mouse, does the work. */
export function usePhone(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia?.(query);
      media?.addEventListener('change', changed);
      return () => media?.removeEventListener('change', changed);
    },
    () => window.matchMedia?.(query).matches ?? false,
  );
}
