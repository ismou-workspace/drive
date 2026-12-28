import { createHash } from 'node:crypto';

/** Names the thumbnail stored, without telling its storage id: a new picture, a new version. */
export function thumbnailVersionOf(thumbnailFileId: string): string {
  return createHash('sha256').update(thumbnailFileId).digest('base64url').slice(0, 16);
}
