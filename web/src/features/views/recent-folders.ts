const KEY = 'drive:recentFolders';

export interface RecentFolder {
  providerId: string;
  ownerId: string;
  id: string;
  name: string;
}

/** The folders used last: places a held thing may be dropped. */
export function recentFolders(): RecentFolder[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(stored) ? (stored as RecentFolder[]) : [];
  } catch {
    return [];
  }
}

export function rememberFolder(folder: RecentFolder): void {
  const others = recentFolders().filter((one) => one.id !== folder.id);
  window.localStorage.setItem(KEY, JSON.stringify([folder, ...others].slice(0, 6)));
}
