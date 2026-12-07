import type { ProviderSummary } from '@ismou-workspace/contracts';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DRIVE_PROVIDER,
  driveEntity,
  GRACE,
  ME,
  relayedItemPath,
  renderDriveApp,
} from '../support/render-drive-app';

/** Grace's Team folder, shared with the account to read only, with a file inside. */
const TEAM = driveEntity('Team', { ownerId: GRACE, permissions: ['read'] });
const sharedTeam = {
  ...TEAM,
  access: { permissions: ['read'], via: { type: TEAM.type, id: TEAM.id } },
};
const BRIEF = driveEntity('brief.txt', {
  ownerId: GRACE,
  parentId: TEAM.id,
  permissions: ['read'],
  via: TEAM.id,
});

const PROJECTS = driveEntity('Projects');
const NOTES = driveEntity('notes.txt');
const PLAN = driveEntity('plan.txt', { parentId: PROJECTS.id });

/** The list (or grid) of the main panel. */
const itemNamed = (name: string) =>
  screen.findByRole('button', { name: new RegExp(`^${name.replaceAll('.', '\\.')}`) });

async function openMenuOf(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
  return screen.findByRole('menu', { name: `Actions for ${name}` });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('spaces', () => {
  const navigation = () => screen.getByRole('navigation', { name: 'Drive' });

  it('shows a single space without heading it', async () => {
    renderDriveApp({ items: [NOTES] });
    await itemNamed('notes.txt');

    const sidebar = navigation();
    expect(within(sidebar).getByRole('link', { name: 'My Drive' })).toBeDefined();
    expect(within(sidebar).getByRole('link', { name: 'Shared with me' })).toBeDefined();
    expect(within(sidebar).getByRole('link', { name: 'Trash' })).toBeDefined();
    expect(within(sidebar).queryByText('Drive')).toBeNull();
  });

  it('gives each provider a space of its own, headed by its name', async () => {
    const cloud: ProviderSummary = {
      ...DRIVE_PROVIDER,
      id: 'cloud',
      name: 'Cloud',
      // No trash there.
      operations: ['list', 'read', 'create', 'update', 'delete'],
    };
    const { router } = renderDriveApp({ items: [NOTES], providers: [DRIVE_PROVIDER, cloud] });
    await itemNamed('notes.txt');

    const sidebar = navigation();
    expect(within(sidebar).getByText('Drive')).toBeDefined();
    expect(within(sidebar).getByText('Cloud')).toBeDefined();
    expect(within(sidebar).getAllByRole('link', { name: 'My Drive' })).toHaveLength(2);
    expect(within(sidebar).getAllByRole('link', { name: 'Trash' })).toHaveLength(1);
    // The home page is the first space's drive.
    expect(router.state.location.pathname).toBe('/spaces/drive');
  });

  it('gives no space to a provider offering the account nothing now', async () => {
    // A bridge whose service is turned off, or whose account isn't linked.
    const google: ProviderSummary = {
      ...DRIVE_PROVIDER,
      id: 'google',
      name: 'Google Drive',
      active: false,
    };
    renderDriveApp({ items: [NOTES], providers: [DRIVE_PROVIDER, google] });
    await itemNamed('notes.txt');

    const sidebar = navigation();
    expect(within(sidebar).queryByText('Google Drive')).toBeNull();
    expect(within(sidebar).queryByText('Drive')).toBeNull();
    expect(within(sidebar).getAllByRole('link', { name: 'My Drive' })).toHaveLength(1);
  });

  it("unfolds each space's My Drive into that space's folders only", async () => {
    const cloud: ProviderSummary = { ...DRIVE_PROVIDER, id: 'cloud', name: 'Cloud' };
    const photos = { ...driveEntity('Photos'), providerId: cloud.id };
    renderDriveApp({ items: [PROJECTS, photos], providers: [DRIVE_PROVIDER, cloud] });
    await itemNamed('Projects');

    const sidebar = navigation();
    // The first space starts unfolded: its folder, never the other space's.
    expect(await within(sidebar).findByRole('link', { name: 'Projects' })).toBeDefined();
    expect(within(sidebar).queryByRole('link', { name: 'Photos' })).toBeNull();

    // The other space's My Drive, still folded.
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Show the folders of My Drive' }));
    expect(await within(sidebar).findAllByRole('link', { name: 'Photos' })).toHaveLength(1);
    expect(within(sidebar).getAllByRole('link', { name: 'Projects' })).toHaveLength(1);
  });
});

describe('the drive', () => {
  it('shows its own items in My Drive and the shared ones apart, from one list', async () => {
    renderDriveApp({ items: [PROJECTS, NOTES, sharedTeam, BRIEF, PLAN] });

    expect(await screen.findByText('2 items')).toBeDefined();
    expect(await itemNamed('notes.txt')).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Team/ })).toBeNull();

    fireEvent.click(screen.getByRole('link', { name: 'Shared with me' }));
    expect(await itemNamed('Team')).toBeDefined();
    expect(screen.getByText('1 item')).toBeDefined();
  });

  it('opens a folder, its trail read from the item, through the share it is reached by', async () => {
    const { router, requests } = renderDriveApp({
      items: [sharedTeam, BRIEF],
      path: '/shared',
    });

    fireEvent.doubleClick(await itemNamed('Team'));

    expect(await itemNamed('brief.txt')).toBeDefined();
    expect(router.state.location.pathname).toBe(`/folders/drive/${GRACE}/${TEAM.id}`);
    expect(router.state.location.search).toBe(`?via=${TEAM.id}`);
    const read = requests('GET', relayedItemPath(sharedTeam)).at(-1);
    expect(read?.search.get('via')).toBe(`drive.item:${TEAM.id}`);
    const breadcrumbs = screen.getByRole('navigation', { name: 'Folder path' });
    expect(within(breadcrumbs).getByRole('link', { name: 'Shared with me' })).toBeDefined();
  });

  it('offers only what the account may do on an item shared to read', async () => {
    renderDriveApp({ items: [sharedTeam, BRIEF], path: '/shared' });

    const menu = await openMenuOf('Team');

    expect(within(menu).getByRole('menuitem', { name: 'Open' })).toBeDefined();
    expect(within(menu).queryByRole('menuitem', { name: 'Rename' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: 'Move to trash' })).toBeNull();
  });

  it('creates a folder at the top of the account’s drive', async () => {
    const { state, requests } = renderDriveApp({ items: [NOTES] });
    await itemNamed('notes.txt');

    // Radix menus open on a key or a pointer press, not a click.
    fireEvent.keyDown(screen.getByRole('button', { name: 'New' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New folder' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Invoices' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create folder' }));

    expect(await itemNamed('Invoices')).toBeDefined();
    const [creation] = requests('POST', '/api/core/entities/drive.item/drive');
    expect(creation?.body).toEqual({ name: 'Invoices' });
    expect(creation?.search.get('parent')).toBeNull();
    expect(state.items.at(-1)?.ownerId).toBe(ME);
  });

  it('uploads picked files into the open folder, as multipart creations', async () => {
    const { state, requests } = renderDriveApp({
      items: [PROJECTS, PLAN],
      path: `/folders/drive/${ME}/${PROJECTS.id}`,
    });
    await itemNamed('plan.txt');
    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"]:not([webkitdirectory])',
    );
    if (!input) throw new Error('No file picker.');

    fireEvent.change(input, { target: { files: [new File(['hi'], 'report.pdf')] } });

    expect(await itemNamed('report.pdf')).toBeDefined();
    const [upload] = requests('POST', '/api/core/entities/drive.item/drive');
    expect(upload?.body).toBeInstanceOf(FormData);
    expect(upload?.search.get('parent')).toBe(`${ME}:${PROJECTS.id}`);
    expect(state.items.at(-1)?.parent?.id).toBe(PROJECTS.id);
  });

  it('renames an item from its menu', async () => {
    const { requests } = renderDriveApp({ items: [NOTES] });

    fireEvent.click(
      within(await openMenuOf('notes.txt')).getByRole('menuitem', { name: 'Rename' }),
    );
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'ideas.txt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

    expect(await itemNamed('ideas.txt')).toBeDefined();
    expect(requests('PATCH', relayedItemPath(NOTES))[0]?.body).toEqual({ name: 'ideas.txt' });
  });

  it('moves an item to the trash, then restores it from there', async () => {
    const { requests } = renderDriveApp({ items: [NOTES] });

    fireEvent.click(
      within(await openMenuOf('notes.txt')).getByRole('menuitem', { name: 'Move to trash' }),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: /notes\.txt/ })).toBeNull());
    expect(requests('POST', relayedItemPath(NOTES, 'trash'))).toHaveLength(1);

    fireEvent.click(screen.getByRole('link', { name: 'Trash' }));
    fireEvent.click(
      within(await openMenuOf('notes.txt')).getByRole('menuitem', { name: 'Restore' }),
    );

    await waitFor(() =>
      expect(requests('POST', relayedItemPath(NOTES, 'restore'))).toHaveLength(1),
    );
  });

  it('searches every item the account reaches', async () => {
    const { router, requests } = renderDriveApp({ items: [PROJECTS, PLAN, NOTES] });
    await itemNamed('notes.txt');

    await router.navigate('/?q=plan');

    expect(await itemNamed('plan.txt')).toBeDefined();
    expect(requests('GET', '/api/core/entities/drive.item').at(-1)?.search.get('search')).toBe(
      'plan',
    );
  });
});
