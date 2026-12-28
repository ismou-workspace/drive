import { parseBuffer } from 'music-metadata';
import sharp from 'sharp';

/** Sizes in pixels and durations; `null`: not a picture, not timed, or not said. */
export interface MediaFacts {
  width: number | null;
  height: number | null;
  durationMs: number | null;
}

export const NO_MEDIA_FACTS: MediaFacts = { width: null, height: null, durationMs: null };

export const isMedia = (contentType: string | null) =>
  /^(image|audio|video)\//.test(contentType ?? '');

/** A picture's size once turned upright, as its own rotation says. */
async function pictureSize(bytes: Buffer) {
  const { autoOrient } = await sharp(bytes).metadata();
  return autoOrient?.width && autoOrient.height
    ? { width: autoOrient.width, height: autoOrient.height }
    : undefined;
}

/**
 * The facts of a picture, a sound or a video. A video that says no size of its own takes its
 * frame's (`thumbnail`). Throws on a file that can't be read.
 */
export async function mediaFacts(
  contentType: string,
  bytes: Buffer,
  thumbnail: () => Promise<Buffer | undefined>,
): Promise<MediaFacts> {
  if (contentType.startsWith('image/')) {
    return { ...NO_MEDIA_FACTS, ...(await pictureSize(bytes)) };
  }
  const { format } = await parseBuffer(bytes, { mimeType: contentType }, { duration: true });
  const durationMs = format.duration === undefined ? null : Math.round(format.duration * 1000);
  if (!contentType.startsWith('video/')) return { ...NO_MEDIA_FACTS, durationMs };
  const track = format.trackInfo.find(({ video }) => video?.pixelWidth)?.video;
  if (track?.pixelWidth && track.pixelHeight) {
    return { width: track.pixelWidth, height: track.pixelHeight, durationMs };
  }
  const frame = await thumbnail();
  return { ...NO_MEDIA_FACTS, ...(frame && (await pictureSize(frame))), durationMs };
}
