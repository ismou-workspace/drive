import { type Entry, fromBuffer, type ZipFile } from 'yauzl';

/** A `.zip` held in memory, its entries read one by one. */
export function openZip(bytes: Buffer): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true }, (error, zip) => {
      if (error) reject(error);
      else resolve(zip);
    });
  });
}

/** Calls `visit` on every entry of the zip, in the order of its directory. */
export async function eachZipEntry(
  zip: ZipFile,
  visit: (entry: Entry) => Promise<void> | void,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    zip.on('error', reject);
    zip.on('end', resolve);
    zip.on('entry', (entry: Entry) => {
      Promise.resolve(visit(entry)).then(() => zip.readEntry(), reject);
    });
    zip.readEntry();
  });
}

/**
 * The contents of the entries `wanted` names. Refuses once they unzip past `limit` bytes,
 * whatever the archive declares of them.
 */
export async function readZipEntries(
  bytes: Buffer,
  wanted: (path: string) => boolean,
  limit: number,
): Promise<Buffer[]> {
  const zip = await openZip(bytes);
  const contents: Buffer[] = [];
  let total = 0;
  await eachZipEntry(zip, async (entry) => {
    if (!wanted(entry.fileName)) return;
    const stream = await new Promise<NodeJS.ReadableStream>((resolve, reject) => {
      zip.openReadStream(entry, (error, opened) => (error ? reject(error) : resolve(opened)));
    });
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      total += (chunk as Buffer).length;
      if (total > limit) throw new Error('The archive unzips too large.');
      chunks.push(chunk as Buffer);
    }
    contents.push(Buffer.concat(chunks));
  });
  return contents;
}
