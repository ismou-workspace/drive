import type { SettingsDefinition } from '@ismou-workspace/app-server';
import { AppIdSchema, type Locale, type SettingsPage } from '@ismou-workspace/contracts';
import { DRIVE_ITEM_TYPE_ID, type OpenWith } from '@ismou-workspace/drive-contracts';
import { FieldError } from '@ismou-workspace/server-kit';
import { z } from 'zod';
import type { DrivePreferenceService } from './drive-preference.service';

const WORDS = {
  en: {
    title: 'Drive',
    storage: 'Storage',
    newFiles: 'Save new files',
    newFilesHint: 'Unless you choose somewhere else',
    trashDays: 'Empty trash',
    days: { '30': 'After 30 days', '7': 'After 7 days' },
    openWith: 'Open with',
    documents: 'Documents',
    spreadsheets: 'Spreadsheets',
    pdfs: 'PDFs',
    drive: 'Drive',
    download: 'Download',
    tooOld: (count: number) =>
      count === 1
        ? '1 item is older than 7 days. Empty it from the trash first.'
        : `${count} items are older than 7 days. Empty them from the trash first.`,
    place: (id: string) => ({ drive: 'your server', google: 'Google' })[id] ?? 'another server',
    summary: (place: string, days: number) =>
      `Files go to ${place}, trash emptied after ${days} days`,
  },
  fr: {
    title: 'Drive',
    storage: 'Stockage',
    newFiles: 'Enregistrer les nouveaux fichiers',
    newFilesHint: 'Sauf si vous choisissez un autre endroit',
    trashDays: 'Vider la corbeille',
    days: { '30': 'Après 30 jours', '7': 'Après 7 jours' },
    openWith: 'Ouvrir avec',
    documents: 'Documents',
    spreadsheets: 'Feuilles de calcul',
    pdfs: 'PDF',
    drive: 'Drive',
    download: 'Télécharger',
    tooOld: (count: number) =>
      count === 1
        ? '1 élément a plus de 7 jours. Videz-le d’abord depuis la corbeille.'
        : `${count} éléments ont plus de 7 jours. Videz-les d’abord depuis la corbeille.`,
    place: (id: string) => ({ drive: 'votre serveur', google: 'Google' })[id] ?? 'un autre serveur',
    summary: (place: string, days: number) =>
      `Les fichiers vont sur ${place}, corbeille vidée après ${days} jours`,
  },
} satisfies Record<Locale, unknown>;

/** The drive's own viewer, as the fields name it: the drive's app id. */
const VIEWER = 'drive';
const DOWNLOAD = 'download';

/** The "Open with" fields: what each sets, and the kind of file apps handle it for. */
const OPENING = [
  { field: 'open-documents', preference: 'documents', kind: 'document' },
  { field: 'open-spreadsheets', preference: 'spreadsheets', kind: 'spreadsheet' },
  { field: 'open-pdfs', preference: 'pdfs', kind: 'pdf' },
] as const;

const fieldValue = (opening: OpenWith | undefined): string | null => {
  if (opening === undefined) return null;
  if (opening === 'viewer') return VIEWER;
  return opening === DOWNLOAD ? DOWNLOAD : opening.app;
};

const openWithOf = (value: string): OpenWith => {
  if (value === VIEWER) return 'viewer';
  return value === DOWNLOAD ? DOWNLOAD : { app: value };
};

const SourceSchema = AppIdSchema;
const TrashDaysSchema = z.enum(['7', '30']);

/**
 * The Drive settings of an account (scope `account`). `preferences` is read at each call: the
 * platform takes its settings before the services exist. The core lists the apps of the `app`
 * fields: the drive asks it nothing.
 */
export function createDriveSettings(services: {
  preferences: DrivePreferenceService;
}): SettingsDefinition {
  function main(accountId: string, locale: Locale): SettingsPage {
    const words = WORDS[locale];
    const { newFilesIn, trashDays, openWith } = services.preferences.get(accountId);
    return {
      title: words.title,
      blocks: [
        {
          block: 'section',
          title: words.storage,
          fields: [
            {
              kind: 'app',
              id: 'new-files',
              label: words.newFiles,
              hint: words.newFilesHint,
              from: { provides: DRIVE_ITEM_TYPE_ID },
              value: newFilesIn,
              options: [],
            },
            {
              kind: 'choice',
              id: 'trash-days',
              label: words.trashDays,
              value: String(trashDays),
              options: (['30', '7'] as const).map((value) => ({
                value,
                label: words.days[value],
              })),
            },
          ],
        },
        {
          block: 'section',
          title: words.openWith,
          fields: OPENING.map(({ field, preference, kind }) => ({
            kind: 'app',
            id: field,
            label: words[preference],
            from: { handles: { type: DRIVE_ITEM_TYPE_ID, action: 'open', kind } },
            // PDFs open in the viewer unless told; the others, in the first app handling them.
            value: fieldValue(openWith[preference]) ?? (kind === 'pdf' ? VIEWER : null),
            options: [
              { value: VIEWER, label: words.drive },
              { value: DOWNLOAD, label: words.download },
            ],
          })),
        },
      ],
    };
  }

  return {
    overview({ accountId, locale }) {
      const words = WORDS[locale];
      const { newFilesIn, trashDays } = services.preferences.get(accountId);
      const entry = (field: string, label: string) => ({ label, page: 'main', field });
      return {
        summary: words.summary(words.place(newFilesIn), trashDays),
        entries: [
          entry('new-files', words.newFiles),
          entry('trash-days', words.trashDays),
          ...OPENING.map(({ field, preference }) =>
            entry(field, `${words.openWith}: ${words[preference]}`),
          ),
        ],
      };
    },

    pages: {
      main: {
        page: ({ accountId, locale }) => main(accountId, locale),
        fields: {
          'new-files': ({ accountId, value }) =>
            services.preferences.set(accountId, { newFilesIn: SourceSchema.parse(value) }),

          'trash-days': ({ accountId, locale, value }) => {
            const days = TrashDaysSchema.parse(value) === '7' ? 7 : 30;
            // A shorter trash never deletes by surprise.
            const older = days === 7 ? services.preferences.olderThan(accountId, days) : 0;
            if (older > 0) throw new FieldError({ 'trash-days': WORDS[locale].tooOld(older) });
            services.preferences.setTrashDays(accountId, days);
          },

          ...Object.fromEntries(
            OPENING.map(({ field, preference }) => [
              field,
              ({ accountId, value }: { accountId: string; value: unknown }) => {
                const chosen = z.union([z.literal(DOWNLOAD), AppIdSchema]).parse(value);
                const { openWith } = services.preferences.get(accountId);
                services.preferences.set(accountId, {
                  openWith: { ...openWith, [preference]: openWithOf(chosen) },
                });
              },
            ]),
          ),
        },
      },
    },
  };
}
