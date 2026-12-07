import { entityKey } from '@ismou-workspace/app-react';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { driveEntity, GRACE, ME, renderDriveApp } from '../../support/render-drive-app';

const PROJECTS = driveEntity('Projects');
const PLANNING = driveEntity('planning');
const PLAN = driveEntity('plan.txt', { parentId: PROJECTS.id, updatedAt: '2026-03-01T10:00:00Z' });
const PLAN_PHOTO = driveEntity('plan.png', { contentType: 'image/png' });
const NOTES = driveEntity('notes.txt', { updatedAt: '2026-04-01T10:00:00Z' });
/** Grace's Team folder, shared with the account, with a file inside. */
const TEAM = driveEntity('Team', { ownerId: GRACE, permissions: ['read'] });
const SHARED_TEAM = {
  ...TEAM,
  access: { permissions: ['read'], via: { type: TEAM.type, id: TEAM.id } },
};
const TEAM_PLAN = driveEntity('team-plan.txt', {
  ownerId: GRACE,
  parentId: TEAM.id,
  permissions: ['read'],
  via: TEAM.id,
});

const ITEMS = [PROJECTS, PLANNING, PLAN, PLAN_PHOTO, NOTES, SHARED_TEAM, TEAM_PLAN];

async function openSearch() {
  fireEvent.click(await screen.findByRole('button', { name: 'Search in Drive' }));
  return screen.findByRole('combobox', { name: 'Search in Drive' });
}

async function search(text: string) {
  fireEvent.change(await openSearch(), { target: { value: text } });
}

/** The results under a heading, as their texts (the name, then the details). */
async function groupTexts(label: string) {
  const group = await screen.findByRole('group', { name: label });
  return within(group)
    .getAllByRole('option')
    .map((option) => option.textContent);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the search across the drive', () => {
  it('shows the files changed last before anything is typed', async () => {
    const { requests } = renderDriveApp({ items: ITEMS });

    await openSearch();

    const recent = await groupTexts('Recent files');
    expect(recent[0]).toMatch(/^notes\.txt.*My Drive · Apr 1, 2026 · 5 bytes$/);
    expect(recent[1]).toMatch(/^plan\.txt/);
    expect(recent).toHaveLength(4);
    const lists = requests('GET', '/api/core/entities/drive.item').map(({ search }) => search);
    expect(lists.some((search) => search.get('recent') === 'true')).toBe(true);
  });

  it('searches every item once typing settles, grouped by kind, saying where each is', async () => {
    const { requests } = renderDriveApp({ items: ITEMS });

    await search('plan');

    expect(await groupTexts('Folders')).toEqual(['planningMy Drive · Jan 2, 2026']);
    await waitFor(async () =>
      expect(await groupTexts('Documents')).toEqual([
        'plan.txtProjects · Mar 1, 2026 · 5 bytes',
        'team-plan.txtTeam · Jan 2, 2026 · 5 bytes',
      ]),
    );
    expect(await groupTexts('Pictures & videos')).toEqual([
      'plan.pngMy Drive · Jan 2, 2026 · 5 bytes',
    ]);
    const searches = requests('GET', '/api/core/entities/drive.item').filter((request) =>
      request.search.has('search'),
    );
    expect(searches.map((request) => request.search.get('search'))).toEqual(['plan']);
  });

  it('narrows the results to one kind', async () => {
    renderDriveApp({ items: ITEMS });
    await search('plan');
    await screen.findByRole('group', { name: 'Folders' });

    const chip = screen.getByRole('button', { name: /^Pictures & videos/ });
    expect(chip.textContent).toBe('Pictures & videos1');
    expect(screen.getByRole('button', { name: /^Other files/ }).hasAttribute('disabled')).toBe(
      true,
    );
    fireEvent.click(chip);

    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('group', { name: 'Folders' })).toBeNull();
    expect(await groupTexts('Pictures & videos')).toHaveLength(1);
  });

  it('opens a folder found', async () => {
    const { router } = renderDriveApp({ items: ITEMS });
    await search('planning');

    fireEvent.click(await screen.findByRole('option', { name: /^planning/ }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/folders/drive/${ME}/${PLANNING.id}`),
    );
    expect(screen.queryByRole('combobox', { name: 'Search in Drive' })).toBeNull();
  });

  it('shows a picture found in the viewer', async () => {
    renderDriveApp({ items: ITEMS });
    await search('plan.png');

    fireEvent.click(await screen.findByRole('option', { name: /^plan\.png/ }));

    expect(await screen.findByRole('dialog', { name: 'plan.png' })).toBeDefined();
  });

  it('shows a file nothing opens in its folder, its details open', async () => {
    const { router } = renderDriveApp({ items: ITEMS });
    await search('team-plan');

    fireEvent.click(await screen.findByRole('option', { name: /^team-plan\.txt/ }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/folders/drive/${GRACE}/${TEAM.id}`),
    );
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get('via')).toBe(TEAM.id);
    expect(params.get('item')).toBe(entityKey(TEAM_PLAN));
  });

  it('lists every result on the search page', async () => {
    const { router } = renderDriveApp({ items: ITEMS });
    await search('plan');
    await screen.findByRole('group', { name: 'Folders' });

    fireEvent.click(screen.getByRole('option', { name: 'See all results for “plan”' }));

    await waitFor(() => expect(router.state.location.search).toContain('q=plan'));
    expect(await screen.findByText('4 results for “plan”')).toBeDefined();
  });
});
