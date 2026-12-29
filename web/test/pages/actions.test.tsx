import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GRACE, item, provider, renderDriveApp } from '../support/drive-app';

const tile = async (name: RegExp) => screen.findByRole('link', { name });
const menuOn = async (name: RegExp) => {
  fireEvent.contextMenu(await tile(name));
  return screen.findByRole('menu');
};
const choose = async (name: RegExp, label: string) => {
  const menu = await menuOn(name);
  fireEvent.click(within(menu).getByRole('menuitem', { name: label }));
};
const labels = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map((entry) => entry.textContent);

describe('the menu of a thing', () => {
  it('offers what may be done to one’s own file', async () => {
    renderDriveApp({ path: '/my-drive', items: [item('notes.txt')] });
    const offered = labels(await menuOn(/notes\.txt/));
    for (const label of ['Open', 'Share', 'Rename', 'Move', 'Copy', 'Download', 'Move to Trash']) {
      expect(offered).toContain(label);
    }
  });

  it('leaves out what a viewer of a share may not do', async () => {
    const theirs = item('theirs.txt', { id: 't', ownerId: GRACE, via: 't', permissions: ['read'] });
    renderDriveApp({ path: '/shared', items: [theirs] });
    const offered = labels(await menuOn(/theirs\.txt/));
    expect(offered).toContain('Who has access');
    expect(offered).toContain('Leave');
    for (const label of ['Rename', 'Move', 'Move to Trash']) expect(offered).not.toContain(label);
  });
});

describe('choosing', () => {
  const three = () => [item('a.txt'), item('b.txt'), item('c.txt')];

  it('picks a range with Shift and everything with Ctrl A', async () => {
    renderDriveApp({ path: '/my-drive', items: three() });
    fireEvent.keyDown(await tile(/a\.txt/), { key: 'x' });
    fireEvent.click(await tile(/c\.txt/), { shiftKey: true });
    expect(await screen.findByText('3 selected')).toBeDefined();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('3 selected')).toBeNull());
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
    expect(await screen.findByText('3 selected')).toBeDefined();
  });
});

describe('the trash and back', () => {
  it('moves to the trash and takes it back', async () => {
    const { requests } = renderDriveApp({ path: '/my-drive', items: [item('notes.txt')] });
    await choose(/notes\.txt/, 'Move to Trash');
    expect(await screen.findByText('“notes.txt” moved to Trash')).toBeDefined();
    await waitFor(() => expect(screen.queryByRole('link', { name: /notes\.txt/ })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await tile(/notes\.txt/)).toBeDefined();
    expect(requests('POST', '/operations/restore')).toHaveLength(1);
  });

  it('asks before deleting for good', async () => {
    const { requests } = renderDriveApp({
      path: '/trash',
      items: [item('old.txt', { trashedAt: '2026-08-01T00:00:00.000Z' })],
    });
    await choose(/old\.txt/, 'Delete permanently');
    const dialog = await screen.findByRole('dialog');
    expect(requests('DELETE')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(requests('DELETE')).toHaveLength(1));
  });
});

describe('names', () => {
  it('renames, refusing a slash and a taken name', async () => {
    const { requests } = renderDriveApp({
      path: '/my-drive',
      items: [item('notes.txt')],
      intercept: (request) =>
        request.method === 'PATCH' && (request.body as { name?: string }).name === 'taken.txt'
          ? Response.json({ error: { message: 'Taken.' } }, { status: 409 })
          : undefined,
    });
    await choose(/notes\.txt/, 'Rename');
    const field = await screen.findByLabelText('Name');
    const rename = () =>
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rename' }));
    fireEvent.change(field, { target: { value: 'a/b' } });
    rename();
    expect(await screen.findByText('Names can’t contain slashes.')).toBeDefined();
    fireEvent.change(field, { target: { value: 'taken.txt' } });
    rename();
    expect(await screen.findByText('This name is already used in this folder.')).toBeDefined();
    fireEvent.change(field, { target: { value: 'plan.txt' } });
    rename();
    expect(await screen.findByText('Renamed')).toBeDefined();
    expect(await tile(/plan\.txt/)).toBeDefined();
    expect(requests('PATCH')).toHaveLength(2);
  });
});

describe('creating', () => {
  it('makes a folder, numbered when the name is taken', async () => {
    let refused = false;
    const { requests } = renderDriveApp({
      path: '/my-drive',
      items: [item('notes.txt')],
      intercept: (request) => {
        if (request.method !== 'POST' || !request.path.endsWith('/drive') || refused) return;
        refused = true;
        return Response.json({ error: { message: 'Taken.' } }, { status: 409 });
      },
    });
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Add' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New folder' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Create' }),
    );
    expect(await screen.findByText('“Untitled (2)” created')).toBeDefined();
    expect(requests('POST', '/entities/drive.item/drive')).toHaveLength(2);
  });

  it('uploads the files dropped in the picker, and offers to take them back', async () => {
    const { requests } = renderDriveApp({ path: '/my-drive', items: [item('notes.txt')] });
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Add' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Upload files' }));
    await screen.findByRole('dialog');
    const input = [...document.querySelectorAll<HTMLInputElement>('input[type=file]')].find(
      (one) => !one.hasAttribute('webkitdirectory'),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['abc'], 'new.txt')] } });
    expect(await screen.findByText('1 file uploaded')).toBeDefined();
    expect(await tile(/new\.txt/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(requests('POST', '/operations/trash')).toHaveLength(1));
  });
});

describe('to another source', () => {
  const providers = [provider('drive', 'Drive'), provider('google', 'Google Drive')];

  it('asks before moving, and deletes nothing when the copy fails half-way', async () => {
    let made = 0;
    const trips = item('Trips', { id: 'trips' });
    const { requests } = renderDriveApp({
      path: '/my-drive',
      providers,
      items: [trips, item('plan.txt', { parentId: 'trips', size: 11 })],
      intercept: (request) => {
        if (request.method !== 'POST' || !request.path.endsWith('/google')) return;
        made += 1;
        return made > 1 ? new Response('', { status: 500 }) : undefined;
      },
    });
    await choose(/Trips/, 'Move');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Google Drive' }));
    expect(within(dialog).getByText(/This will make a copy in Google Drive/)).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move instead' }));
    const confirm = await screen.findByRole('dialog', { name: /Move “Trips” to Google Drive/ });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Move' }));
    expect(
      await screen.findByText('“Trips” wasn’t moved. 1 of 2 files were copied.'),
    ).toBeDefined();
    expect(requests('POST', '/operations/trash')).toHaveLength(0);
    expect(requests('DELETE')).toHaveLength(0);
  });
});

describe('downloading', () => {
  it('asks the server for an archive of several things', async () => {
    const assign = vi.fn();
    const { requests } = renderDriveApp({
      path: '/my-drive',
      items: [item('Trips')],
      intercept: (request) =>
        request.path === '/api/drive/archives' ? new Response('', { status: 413 }) : undefined,
    });
    await choose(/Trips/, 'Download');
    expect(await screen.findByText(/more than one download can hold/)).toBeDefined();
    expect(requests('POST', '/api/drive/archives')).toHaveLength(1);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('carrying a thing', () => {
  it('puts the places it may go in the bar’s place', async () => {
    const trips = item('Trips', { id: 'trips' });
    renderDriveApp({
      path: `/folders/drive/${trips.ownerId}/trips`,
      items: [trips, item('plan.txt', { parentId: 'trips' })],
    });
    const row = (await tile(/plan\.txt/)).closest('li') as HTMLElement;
    fireEvent.mouseDown(row, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.mouseMove(document, { clientX: 40, clientY: 40 });
    const places = await screen.findByRole('list', { name: /drop/i });
    expect(
      within(places)
        .getAllByRole('listitem')
        .map((one) => one.textContent),
    ).toEqual(['My Drive', 'Trips', 'Trash']);
    fireEvent.mouseUp(document);
  });
});

describe('moving', () => {
  it('offers each folder as a radio, and the one chosen is checked', async () => {
    renderDriveApp({
      path: '/my-drive',
      items: [item('Trips', { id: 'trips' }), item('Photos', { id: 'photos' })],
    });
    await choose(/Trips/, 'Move');
    const dialog = await screen.findByRole('dialog');
    const photos = (await within(dialog).findByRole('radio', {
      name: 'Photos',
    })) as HTMLInputElement;
    expect(photos.checked).toBe(false);
    fireEvent.click(photos);
    expect(photos.checked).toBe(true);
  });
});
