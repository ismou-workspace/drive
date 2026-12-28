import { driveItemFamily } from '@ismou-workspace/drive-contracts';
import { getDocumentProxy } from 'unpdf';
import { readZipEntries } from './zip-reader';

/** The most characters of a file's text kept for search. */
export const MAX_TEXT_CHARACTERS = 200_000;
/** The most of a plain text file read. */
export const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_UNZIPPED_BYTES = 20 * 1024 * 1024;
const MAX_PDF_PAGES = 200;

/** The parts of an office document holding its words. */
const OFFICE_PARTS: Readonly<Record<string, RegExp>> = {
  docx: /^word\/document\.xml$/,
  pptx: /^ppt\/slides\/[^/]+\.xml$/,
  xlsx: /^xl\/sharedStrings\.xml$/,
  odt: /^content\.xml$/,
  ods: /^content\.xml$/,
  odp: /^content\.xml$/,
};

/** Where one run of words ends: elsewhere, removing a tag must not split a word. */
const BREAKS =
  /<\/(?:w:p|a:p|si|text:p|text:h|table:table-cell)>|<(?:w:tab|w:br|text:tab|text:s|text:line-break)\b[^>]*>/g;

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

function xmlText(xml: string): string {
  return xml
    .replace(BREAKS, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[\da-f]+|\w+);/gi, (found, name: string) => {
      if (name.startsWith('#')) {
        const code = Number(name[1] === 'x' ? `0x${name.slice(2)}` : name.slice(1));
        return code <= 0x10ffff ? String.fromCodePoint(code) : found;
      }
      return ENTITIES[name] ?? found;
    });
}

/** What of a file says it holds text the drive can search: `undefined` otherwise. */
export function textSourceOf(file: {
  name: string;
  contentType: string | null;
}): 'plain' | 'office' | 'pdf' | undefined {
  const extension = extensionOf(file.name);
  if (Object.hasOwn(OFFICE_PARTS, extension)) return 'office';
  const family = driveItemFamily({ kind: 'file', ...file });
  if (family === 'pdf') return 'pdf';
  const plain =
    family === 'code' ||
    file.contentType?.startsWith('text/') ||
    ['txt', 'md', 'markdown', 'csv'].includes(extension);
  return plain ? 'plain' : undefined;
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const document = await getDocumentProxy(bytes);
  let text = '';
  const pages = Math.min(document.numPages, MAX_PDF_PAGES);
  for (let number = 1; number <= pages && text.length < MAX_TEXT_CHARACTERS; number++) {
    const content = await (await document.getPage(number)).getTextContent();
    text += `${content.items.map((item) => ('str' in item ? item.str : '')).join(' ')} `;
  }
  await document.loadingTask.destroy();
  return text;
}

/**
 * The words of a file, for search: at most `MAX_TEXT_CHARACTERS`. Throws on a file that isn't
 * what it says, or that unzips past the limit.
 */
export async function documentText(
  file: { name: string; contentType: string | null },
  bytes: Buffer,
): Promise<string> {
  const source = textSourceOf(file);
  if (!source) return '';
  let text: string;
  if (source === 'plain') {
    text = bytes.subarray(0, MAX_TEXT_BYTES).toString('utf8');
  } else if (source === 'pdf') {
    text = await pdfText(new Uint8Array(bytes));
  } else {
    const part = OFFICE_PARTS[extensionOf(file.name)] as RegExp;
    const entries = await readZipEntries(bytes, (path) => part.test(path), MAX_UNZIPPED_BYTES);
    text = entries.map((entry) => xmlText(entry.toString('utf8'))).join(' ');
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_CHARACTERS);
}
