import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** The earlier contents of a file: the current one is on the item itself. */
export const driveItemVersions = sqliteTable(
  'drive_item_versions',
  {
    itemId: text().notNull(),
    version: integer().notNull(),
    /** A private file of the core storage. */
    fileId: text().notNull(),
    contentType: text().notNull(),
    size: integer().notNull(),
    createdByAccountId: text().notNull(),
    createdByAppId: text().notNull(),
    /** When these bytes became the file's. */
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    /** When newer bytes took their place: the days it is kept count from then. */
    replacedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.version] }),
    index('drive_item_versions_replaced_index').on(table.replacedAt),
  ],
);
