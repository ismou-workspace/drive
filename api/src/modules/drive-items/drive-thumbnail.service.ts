import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { isAcceptedImageType, MAX_IMAGE_UPLOAD_BYTES } from '@ismou-workspace/contracts';
import type { Logger } from '@ismou-workspace/server-kit';
import { normalizeImage } from '@ismou-workspace/server-kit/images';

const run = promisify(execFile);

/** A frame is taken within this delay, or the video gets no thumbnail. */
const FRAME_TIMEOUT_MS = 30_000;

/**
 * How ffmpeg takes a frame of a file people uploaded: read only as a video container (never a
 * playlist, a list of files or an image sequence, which name other files to read), decode its
 * first key frame alone, refuse pictures larger than 8K, and scale it down before anything else.
 * A few megabytes at most, whatever the video.
 */
const frameArguments = (input: string, output: string) => [
  '-v',
  'error',
  '-format_whitelist',
  'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg',
  '-skip_frame',
  'nokey',
  '-max_pixels',
  String(7680 * 4320),
  '-i',
  input,
  '-vf',
  'scale=512:512:force_original_aspect_ratio=decrease',
  '-frames:v',
  '1',
  '-y',
  output,
];

export interface DriveThumbnailServiceOptions {
  /** The ffmpeg binary that takes a video's frame; without one, videos get no thumbnail. */
  ffmpegPath: string | null;
  logger: Logger;
}

/**
 * The thumbnails the drive makes itself: a picture's, and a video's (its first key frame, taken
 * by ffmpeg, one video at a time), both normalised (`normalizeImage`). A file it can't read only
 * means no thumbnail.
 */
export function createDriveThumbnailService({ ffmpegPath, logger }: DriveThumbnailServiceOptions) {
  /** The frame taken last: the next one waits for it, so ffmpeg runs once at a time. */
  let previous: Promise<unknown> = Promise.resolve();

  /** A PNG of the video's first key frame, scaled down; `undefined` when ffmpeg can't. */
  async function takeFrame(video: Blob, binary: string): Promise<Blob | undefined> {
    // A file, not a pipe: an MP4 may keep its index at its end, which ffmpeg seeks to.
    const folder = await mkdtemp(join(tmpdir(), 'drive-thumbnail-'));
    const input = join(folder, 'video');
    const output = join(folder, 'frame.png');
    try {
      await writeFile(input, new Uint8Array(await video.arrayBuffer()));
      await run(binary, frameArguments(input, output), {
        timeout: FRAME_TIMEOUT_MS,
        windowsHide: true,
      });
      return new Blob([new Uint8Array(await readFile(output))], { type: 'image/png' });
    } catch (error) {
      logger.debug({ err: error }, 'No frame could be taken from a video.');
      return undefined;
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  function frameOf(video: Blob, binary: string): Promise<Blob | undefined> {
    const frame = previous.then(() => takeFrame(video, binary));
    previous = frame.catch(() => undefined);
    return frame;
  }

  return {
    /** Whether the drive makes the file's thumbnail itself (else an app may preview it). */
    handles(file: Blob): boolean {
      return (
        (isAcceptedImageType(file.type) && file.size <= MAX_IMAGE_UPLOAD_BYTES) ||
        (file.type.startsWith('video/') && ffmpegPath !== null)
      );
    },

    /** The file's thumbnail, normalised; `undefined` when the drive makes none of it. */
    async make(file: Blob): Promise<Blob | undefined> {
      try {
        if (isAcceptedImageType(file.type)) {
          return file.size <= MAX_IMAGE_UPLOAD_BYTES ? await normalizeImage(file) : undefined;
        }
        if (!file.type.startsWith('video/') || ffmpegPath === null) return undefined;
        const frame = await frameOf(file, ffmpegPath);
        return frame && (await normalizeImage(frame));
      } catch {
        return undefined;
      }
    },
  };
}

export type DriveThumbnailService = ReturnType<typeof createDriveThumbnailService>;
