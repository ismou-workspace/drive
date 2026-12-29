import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { appKind, GRACE, handler, item, provider, renderDriveApp } from '../support/drive-app';

const link = async (name: RegExp) => {
  const found = await screen.findByRole('link', { name });
  return found.getAttribute('href') ?? '';
};

describe('recent files', () => {
  it('lists the files and not the folders', async () => {
    renderDriveApp({ items: [item('Trips'), item('notes.txt')] });
    expect((await screen.findAllByText('notes.txt')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Trips')).toBeNull();
  });

  it('says so when there is nothing', async () => {
    renderDriveApp();
    expect(await screen.findByText('No recent files')).toBeDefined();
  });

  it('asks for the files of the filter of the address, and clears it', async () => {
    const { requests, router } = renderDriveApp({
      path: '/?only=photos',
      items: [item('notes.txt')],
    });
    expect(await screen.findByText('No results')).toBeDefined();
    expect(requests('GET').some((one) => one.search.get('families') === 'photo')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect((await screen.findAllByText('notes.txt')).length).toBeGreaterThan(0);
    expect(router.state.location.search).toBe('');
  });

  it('offers to try again after a failure', async () => {
    renderDriveApp({
      intercept: (request) =>
        request.search.get('files') === 'true' ? new Response('', { status: 500 }) : undefined,
    });
    expect(await screen.findByText('Your files couldn’t be loaded')).toBeDefined();
  });

  it('names a source that doesn’t answer', async () => {
    renderDriveApp({
      providers: [provider('drive', 'Drive'), provider('mail', 'Mail', { available: false })],
      items: [item('notes.txt')],
    });
    expect(await screen.findByText(/Mail isn’t responding/)).toBeDefined();
  });

  it('speaks French', async () => {
    renderDriveApp({ locale: 'fr' });
    expect(await screen.findByRole('link', { name: 'Récents' })).toBeDefined();
  });
});

describe('what a file opens with', () => {
  const report = () => item('report.docx', { id: 'report', contentType: 'application/msword' });
  const office = {
    handlers: [handler('document')],
    kinds: [appKind('document')],
  };

  it('leads to the first app that opens its kind', async () => {
    renderDriveApp({ items: [report()], ...office });
    await waitFor(async () => expect(await link(/report\.docx/)).toContain('office.test'));
  });

  it('leads to the viewer when a setting says so', async () => {
    renderDriveApp({
      items: [report()],
      ...office,
      preferences: { openWith: { documents: 'viewer' } },
    });
    await waitFor(async () => expect(await link(/report\.docx/)).toContain('open=%5B%22drive%22'));
  });

  it('leads to the content when a setting says to download', async () => {
    renderDriveApp({
      items: [report()],
      ...office,
      preferences: { openWith: { documents: 'download' } },
    });
    await waitFor(async () => expect(await link(/report\.docx/)).toContain('/operations/content'));
  });

  it('leads to a folder for a folder', async () => {
    renderDriveApp({ path: '/my-drive', items: [item('Trips', { id: 'trips' })] });
    await waitFor(async () => expect(await link(/Trips/)).toMatch(/^\/folders\/drive\/.+\/trips$/));
  });
});

describe('the viewer', () => {
  it('shows the file of the address and closes on the list', async () => {
    const { router } = renderDriveApp({
      items: [item('notes.txt', { id: 'notes' })],
    });
    fireEvent.click(await screen.findByRole('link', { name: /notes\.txt/ }));
    expect(await screen.findByRole('dialog')).toBeDefined();
    expect(await screen.findByText('hello world')).toBeDefined();
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(router.state.location.search).toBe('');
  });

  it('says so for a link to a file that is gone', async () => {
    renderDriveApp({
      path: `/?open=${encodeURIComponent(JSON.stringify(['drive', 'nobody', 'gone']))}`,
    });
    expect(await screen.findByRole('dialog')).toBeDefined();
  });
});

describe('folders', () => {
  it('lists what a folder holds, under its path', async () => {
    const trips = item('Trips', { id: 'trips' });
    renderDriveApp({
      path: `/folders/drive/${trips.ownerId}/trips`,
      items: [trips, item('plan.txt', { parentId: 'trips' }), item('other.txt')],
    });
    expect(await screen.findByRole('heading', { name: 'Trips' })).toBeDefined();
    expect((await screen.findAllByText('plan.txt')).length).toBeGreaterThan(0);
    expect(screen.queryByText('other.txt')).toBeNull();
  });

  it('offers to share the folder from its head', async () => {
    const trips = item('Trips', { id: 'trips' });
    renderDriveApp({ path: `/folders/drive/${trips.ownerId}/trips`, items: [trips] });
    expect(await screen.findByRole('heading', { name: 'Trips' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Share' })).toBeDefined();
  });

  it('says a folder is gone', async () => {
    renderDriveApp({ path: '/folders/drive/someone/gone' });
    expect(await screen.findByText('This folder is no longer available')).toBeDefined();
  });

  it('shows what others shared, apart from one’s own', async () => {
    const theirs = item('Plans', { id: 'plans', ownerId: GRACE, via: 'plans' });
    renderDriveApp({ path: '/shared', items: [theirs, item('mine.txt')] });
    expect(await screen.findByText('Plans')).toBeDefined();
    expect(screen.queryByText('mine.txt')).toBeNull();
  });

  it('shows the trash with what it keeps', async () => {
    renderDriveApp({
      path: '/trash',
      items: [item('old.txt', { trashedAt: '2026-08-01T00:00:00.000Z' }), item('new.txt')],
    });
    expect((await screen.findAllByText('old.txt')).length).toBeGreaterThan(0);
    expect(screen.queryByText('new.txt')).toBeNull();
    expect(screen.getByText(/deleted permanently after 30 days/)).toBeDefined();
  });
});

describe('search', () => {
  it('narrows the results by family', async () => {
    const { router } = renderDriveApp({
      path: '/search?q=trip',
      items: [item('Trip'), item('trip.txt')],
    });
    expect((await screen.findAllByText('trip.txt')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Folders/ }));
    await waitFor(() => expect(screen.queryByText('trip.txt')).toBeNull());
    expect(router.state.location.search).toContain('family=folders');
  });

  it('says nothing was found', async () => {
    renderDriveApp({ path: '/search?q=nothing' });
    expect(await screen.findByText('No results for “nothing”')).toBeDefined();
  });

  it('keeps the words of the place it was searched from', async () => {
    renderDriveApp({ path: '/search?q=trip&from=shared', items: [item('trip.txt')] });
    expect(await screen.findByRole('link', { name: 'Shared' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Shared' }).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('heading', { name: '“trip”' })).toBeNull();
  });
});
