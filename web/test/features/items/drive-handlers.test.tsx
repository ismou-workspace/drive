import { entityKey, relayed } from '@ismou-workspace/app-react';
import { CORE_API_PATHS, fillPath, parseHandleQuery } from '@ismou-workspace/contracts';
import { DRIVE_FILE_PART, DRIVE_ITEM_TYPE_ID } from '@ismou-workspace/drive-contracts';
import { navigateToUrl } from '@ismou-workspace/web-kit';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DRIVE_PROVIDER,
  driveEntity,
  driveHandler,
  driveKind,
  GRACE,
  ME,
  renderDriveApp,
  templatePath,
} from '../../support/render-drive-app';

vi.mock('@ismou-workspace/web-kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ismou-workspace/web-kit')>()),
  navigateToUrl: vi.fn(),
}));

const REPORT = driveEntity('report.docx', {
  contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
});
const PHOTOS = driveEntity('photos.zip', { contentType: 'application/zip' });
const PROJECTS = driveEntity('Projects');
const TEAM = driveEntity('Team', { ownerId: GRACE, permissions: ['read'] });
const sharedTeam = {
  ...TEAM,
  access: { permissions: ['read'], via: { type: TEAM.type, id: TEAM.id } },
};

const SHEETS = { id: 'sheets', name: 'Sheets' };

/** Where the browser was sent, as the handling page reads it. */
function sentTo() {
  const url = vi.mocked(navigateToUrl).mock.lastCall?.[0] ?? '';
  const [page = '', query] = url.split('?');
  return { page, target: parseHandleQuery(new URLSearchParams(query)) };
}

const itemNamed = (name: string) =>
  screen.findByRole('button', { name: new RegExp(`^${name.replaceAll('.', '\\.')}`) });

async function openMenuOf(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
  return screen.findByRole('menu', { name: `Actions for ${name}` });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(navigateToUrl).mockClear();
});

describe('opening files in other apps', () => {
  it('opens a file with the app handling its kind, from its menu', async () => {
    renderDriveApp({
      items: [REPORT, PHOTOS],
      handlers: [driveHandler('open', 'document'), driveHandler('open', 'spreadsheet')],
    });

    const menu = await openMenuOf('report.docx');
    expect(within(menu).queryByRole('menuitem', { name: 'Open' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Open with Office' }));

    expect(sentTo()).toEqual({
      page: driveHandler('open', 'document').url,
      target: {
        providerId: DRIVE_PROVIDER.id,
        ownerId: ME,
        id: REPORT.id,
        kind: 'document',
        via: null,
      },
    });
  });

  it('opens it there on a double click', async () => {
    renderDriveApp({ items: [REPORT], handlers: [driveHandler('open', 'document')] });

    fireEvent.doubleClick(await itemNamed('report.docx'));

    expect(sentTo().target?.id).toBe(REPORT.id);
  });

  it('offers nothing more for a kind no app opens', async () => {
    renderDriveApp({ items: [REPORT, PHOTOS], handlers: [driveHandler('open', 'spreadsheet')] });

    const menu = await openMenuOf('photos.zip');

    expect(within(menu).getByRole('menuitem', { name: 'Open' })).toBeDefined();
    expect(within(menu).queryByRole('menuitem', { name: /Open with/ })).toBeNull();
  });
});

describe('creating files of the kinds apps support', () => {
  const kinds = [
    driveKind('spreadsheet', SHEETS),
    driveKind('document'),
    driveKind('spreadsheet'),
    // No template: nothing to create it from.
    driveKind('pdf', undefined, { hasTemplate: false }),
  ];
  const templates = {
    [templatePath('office', 'document')]: 'Document.docx',
    [templatePath('office', 'spreadsheet')]: 'Spreadsheet.xlsx',
    [templatePath('sheets', 'spreadsheet')]: 'Sheet.ods',
  };
  const ENTITIES = relayed(fillPath(CORE_API_PATHS.entities, { type: DRIVE_ITEM_TYPE_ID }));

  /** The file the drive posted last, and where. */
  function createdFile(requests: ReturnType<typeof renderDriveApp>['requests']) {
    const request = requests('POST', ENTITIES).at(-1);
    const form = request?.body as FormData | undefined;
    return {
      parent: request?.search.get('parent') ?? null,
      file: form?.get(DRIVE_FILE_PART) as File | undefined,
    };
  }

  /** Picks a kind in the New button's menu: its naming dialog, once the template is known. */
  async function pickNew(label: string, extension: string) {
    fireEvent.keyDown(screen.getByRole('button', { name: 'New' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: label }));
    const dialog = await screen.findByRole('dialog', { name: 'New file' });
    await within(dialog).findByText(extension);
    return dialog;
  }

  it('offers New, a folder then the kinds with a template, on a right-click beside the items', async () => {
    const { requests } = renderDriveApp({
      items: [PROJECTS],
      kinds,
      templates,
      path: `/folders/drive/${ME}/${PROJECTS.id}`,
    });

    // Once the folder is known to take new items.
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'New' }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    fireEvent.contextMenu(await screen.findByText('This folder is empty'));
    const menu = await screen.findByRole('menu', { name: 'Add to Projects' });
    fireEvent.keyDown(within(menu).getByRole('menuitem', { name: 'New' }), { key: 'ArrowRight' });
    const document = await screen.findByRole('menuitem', { name: 'Document' });
    const submenu = document.closest('[role="menu"]') as HTMLElement;

    expect(
      within(submenu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Folder', 'Document', 'Spreadsheet (Sheets)', 'Spreadsheet (Office)']);
    expect(document.querySelector('img')?.getAttribute('src')).toBe(driveKind('document').iconUrl);
    fireEvent.click(document);

    const dialog = await screen.findByRole('dialog', { name: 'New file' });
    const name = within(dialog).getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    expect(name.value).toBe('Document');
    expect(await within(dialog).findByText('.docx')).toBeDefined();
    fireEvent.change(name, { target: { value: 'Minutes' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create file' }));

    expect(await itemNamed('Minutes.docx')).toBeDefined();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const { parent, file } = createdFile(requests);
    expect(parent).toBe(`${ME}:${PROJECTS.id}`);
    expect(file?.name).toBe('Minutes.docx');
    expect(await file?.text()).toBe('blank (en)');
    // Created, not opened.
    expect(navigateToUrl).not.toHaveBeenCalled();
  });

  it('creates one at the top of My drive too, from the New button', async () => {
    const { requests } = renderDriveApp({ items: [PROJECTS], kinds, templates });
    await itemNamed('Projects');

    const dialog = await pickNew('Spreadsheet (Sheets)', '.ods');
    expect((within(dialog).getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
      'Spreadsheet',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create file' }));

    expect(await itemNamed('Spreadsheet.ods')).toBeDefined();
    expect(createdFile(requests).parent).toBeNull();
  });

  it('keeps the extension once, typed again or not', async () => {
    const { requests } = renderDriveApp({ items: [PROJECTS], kinds, templates });
    await itemNamed('Projects');

    const dialog = await pickNew('Document', '.docx');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Minutes.DOCX' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create file' }));

    await waitFor(() => expect(createdFile(requests).file?.name).toBe('Minutes.docx'));
  });

  it('refuses a blank name', async () => {
    const { requests } = renderDriveApp({ items: [PROJECTS], kinds, templates });
    await itemNamed('Projects');

    const dialog = await pickNew('Document', '.docx');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), {
      target: { value: ' ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create file' }));

    expect(
      await within(dialog).findByText('Enter a name of at most 255 characters, without slashes.'),
    ).toBeDefined();
    expect(requests('POST', ENTITIES)).toEqual([]);
  });

  it('says so when the template can’t be had, creating nothing', async () => {
    const { requests } = renderDriveApp({
      items: [PROJECTS],
      kinds,
      templates: { ...templates, [templatePath('office', 'document')]: 502 },
    });
    await itemNamed('Projects');

    fireEvent.keyDown(screen.getByRole('button', { name: 'New' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Document' }));
    const dialog = await screen.findByRole('dialog', { name: 'New file' });

    expect(await within(dialog).findByText('Unable to get the blank file')).toBeDefined();
    expect(within(dialog).getByText('The app is unreachable.')).toBeDefined();
    const create = within(dialog).getByRole('button', { name: 'Create file' });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect(requests('POST', ENTITIES)).toEqual([]);
  });

  it('offers New on a folder the account may add to, not on one shared to read', async () => {
    renderDriveApp({ items: [PROJECTS, sharedTeam], kinds, templates });

    const own = await openMenuOf('Projects');
    expect(within(own).getByRole('menuitem', { name: 'New' })).toBeDefined();
    fireEvent.keyDown(own, { key: 'Escape' });

    fireEvent.click(screen.getByRole('link', { name: 'Shared with me' }));
    const shared = await openMenuOf('Team');
    expect(within(shared).queryByRole('menuitem', { name: 'New' })).toBeNull();
  });

  it('keeps a plain New folder when no app has a template', async () => {
    renderDriveApp({
      items: [PROJECTS],
      kinds: [driveKind('pdf', undefined, { hasTemplate: false })],
    });
    await itemNamed('Projects');

    fireEvent.keyDown(screen.getByRole('button', { name: 'New' }), { key: 'Enter' });

    expect(await screen.findByRole('menuitem', { name: 'New folder' })).toBeDefined();
    expect(screen.queryByRole('menuitem', { name: 'Folder' })).toBeNull();
  });
});

describe('icons of kinds', () => {
  it('shows the icon of a file’s kind, from the first app supporting it, in its row and its details', async () => {
    renderDriveApp({
      items: [REPORT, PHOTOS],
      kinds: [driveKind('document', SHEETS), driveKind('document')],
      path: `/spaces/drive?${new URLSearchParams({ item: entityKey(REPORT) })}`,
    });
    const icon = driveKind('document', SHEETS).iconUrl;

    const title = await screen.findByRole('heading', { name: 'report.docx' });
    const details = title.closest('section') as HTMLElement;
    await waitFor(() => expect(details.querySelector(`img[src="${icon}"]`)).not.toBeNull());
    const row = await itemNamed('report.docx');
    expect(row.querySelector('img')?.getAttribute('src')).toBe(icon);
    // A kind no app supports keeps the icon of its category.
    const archive = (await itemNamed('photos.zip')).querySelector('[data-category="archive"]');
    expect(archive?.getAttribute('src')).not.toBe(icon);
  });
});
