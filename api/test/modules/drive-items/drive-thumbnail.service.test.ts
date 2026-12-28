import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createSilentLogger } from '@ismou-workspace/server-kit';
import ffmpegPath from 'ffmpeg-static';
import { describe, expect, it } from 'vitest';
import { createDriveThumbnailService } from '../../../src/modules/drive-items/drive-thumbnail.service';

const run = promisify(execFile);

/** A one-second test video (ffmpeg's test pattern), as an upload would bring it. */
async function testVideo(): Promise<File> {
  if (!ffmpegPath) throw new Error('ffmpeg-static has no binary for this platform.');
  const folder = await mkdtemp(join(tmpdir(), 'drive-thumbnail-test-'));
  try {
    const output = join(folder, 'clip.mp4');
    await run(ffmpegPath, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=1:size=320x240:rate=10',
      '-pix_fmt',
      'yuv420p',
      output,
    ]);
    return new File([new Uint8Array(await readFile(output))], 'clip.mp4', { type: 'video/mp4' });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

describe('drive thumbnails', () => {
  const thumbnails = createDriveThumbnailService({ ffmpegPath, logger: createSilentLogger() });

  it('takes a frame of a video, as a normalised picture', async () => {
    const video = await testVideo();

    expect(thumbnails.handles(video)).toBe(true);
    const thumbnail = await thumbnails.make(video);
    expect(thumbnail?.type).toBe('image/webp');
    expect(thumbnail?.size).toBeGreaterThan(0);
  }, 30_000);

  it('makes none of what it can not read, nor without ffmpeg', async () => {
    const broken = new File([new Uint8Array([1, 2, 3])], 'broken.mp4', { type: 'video/mp4' });
    expect(await thumbnails.make(broken)).toBeUndefined();

    const withoutFfmpeg = createDriveThumbnailService({
      ffmpegPath: null,
      logger: createSilentLogger(),
    });
    expect(withoutFfmpeg.handles(broken)).toBe(false);
    expect(await withoutFfmpeg.make(await testVideo())).toBeUndefined();
    const text = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    expect(await thumbnails.make(text)).toBeUndefined();
  }, 30_000);
});
