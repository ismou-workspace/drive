import type { Logger } from '@ismou-workspace/server-kit';

const EVERY_DAY_MS = 24 * 60 * 60 * 1000;

/** Runs `expire` now, then every day, for as long as the server runs. */
export function startTrashExpiry(expire: () => Promise<void>, logger: Logger): void {
  const run = () =>
    void expire().catch((error) => logger.error({ err: error }, 'The trash was not emptied.'));
  run();
  setInterval(run, EVERY_DAY_MS).unref();
}
