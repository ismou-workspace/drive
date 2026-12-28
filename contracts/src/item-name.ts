import { z } from 'zod';

/** Characters a name never holds: path separators and control characters. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it rejects.
const FORBIDDEN_NAME_CHARACTERS = /[/\\\u0000-\u001f\u007f]/;

/** The name of a file or a folder, as shown and as downloaded. */
export const DriveItemNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((name) => !FORBIDDEN_NAME_CHARACTERS.test(name), {
    message: 'A name cannot contain slashes or control characters.',
  })
  .refine((name) => name !== '.' && name !== '..', { message: 'This name is reserved.' });
