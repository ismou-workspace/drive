/**
 * The form of a name items are sorted and searched by: Unicode lower case, without accents, so
 * "école" finds "École.pdf" and sorts it with the other E's.
 */
export function nameKey(name: string): string {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * `name` if it is free among `taken` (name keys), else the first free `name (2)`, `name (3)`...
 * with the number before the extension: "report (2).pdf".
 */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(nameKey(name))) return name;
  const dot = name.lastIndexOf('.');
  const [base, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let number = 2; ; number++) {
    const candidate = `${base} (${number})${extension}`;
    if (!taken.has(nameKey(candidate))) return candidate;
  }
}

/** What a file system refuses in a name. */
const REFUSED = /[\\/:*?"<>|\p{Cc}]/gu;

/** The name as a file system takes it, in an export or an archive. */
export function fileSystemName(name: string): string {
  const safe = name.replace(REFUSED, '_');
  return safe === '.' || safe === '..' ? '_' : safe;
}
