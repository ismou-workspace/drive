import { createLogger, startHttpServer } from '@ismou-workspace/server-kit';
import { openDriveDatabase } from './database/drive-database';
import { createDriveApp } from './drive.app';
import { loadDriveConfig } from './drive.config';

const logger = createLogger({ name: 'drive-api' });
const config = loadDriveConfig();
const { database, close } = openDriveDatabase(config);
const app = createDriveApp({ database, config, logger, runBackgroundJobs: true });
startHttpServer({ app, port: config.port, name: 'drive-api', logger, onShutdown: close });
