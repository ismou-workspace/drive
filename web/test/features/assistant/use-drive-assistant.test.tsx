import { entityKey } from '@ismou-workspace/app-react';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { driveEntity, renderDriveApp } from '../../support/render-drive-app';

const PROJECTS = driveEntity('Projects');
const NOTES = driveEntity('notes.txt');
const PHOTO = driveEntity('beach.png', { contentType: 'image/png' });
const PLAN = driveEntity('plan.txt', { parentId: PROJECTS.id });

const refOf = ({
  providerId,
  ownerId,
  id,
}: {
  providerId: string;
  ownerId: string;
  id: string;
}) => ({
  providerId,
  ownerId,
  id,
});

/** Renders My Drive, its items listed. */
async function renderMyDrive() {
  const app = renderDriveApp({ items: [PROJECTS, NOTES, PHOTO, PLAN] });
  await screen.findByRole('button', { name: /^notes\.txt/ });
  const context = () => app.assistant().pageContext('Drive');
  await waitFor(() => expect(context().entities).toHaveLength(3));
  return { ...app, context };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('what Drive tells the assistant', () => {
  it('names the place and its items, folders first, none selected', async () => {
    const { context } = await renderMyDrive();

    const page = context();
    expect(page.title).toBe('My Drive');
    expect(page.description).toBe(
      "The top of the person's own drive. 3 items listed, folders first; 0 selected.",
    );
    expect(page.entities.map((entity) => [entity.title, entity.selected])).toEqual([
      ['Projects', false],
      ['notes.txt', false],
      ['beach.png', false],
    ]);
    expect(page.entities[0]).toMatchObject({ type: 'drive.item', ...refOf(PROJECTS), via: null });
    expect(page.actions.map((action) => action.name)).toEqual([
      'open_folder',
      'select_items',
      'preview_item',
    ]);
  });

  it('selects listed items, and only those', async () => {
    const { assistant, context } = await renderMyDrive();

    let output: unknown;
    await act(async () => {
      output = await assistant().runAction('select_items', {
        items: [refOf(NOTES), refOf(PHOTO)],
      });
    });
    expect(output).toEqual({ selected: ['notes.txt', 'beach.png'] });
    expect(await screen.findByText('2 items selected')).toBeDefined();
    await waitFor(() =>
      expect(context().entities.filter((entity) => entity.selected)).toHaveLength(2),
    );

    await expect(assistant().runAction('select_items', { items: [refOf(PLAN)] })).rejects.toThrow(
      `The item ${PLAN.id} is not listed on this page.`,
    );
  });

  it('opens a folder, never a file', async () => {
    const { assistant, context, router } = await renderMyDrive();

    await expect(assistant().runAction('open_folder', refOf(NOTES))).rejects.toThrow(
      'This is a file',
    );

    let output: unknown;
    await act(async () => {
      output = await assistant().runAction('open_folder', refOf(PROJECTS));
    });
    expect(output).toEqual({ opened: 'Projects' });
    expect(router.state.location.pathname).toBe(
      `/folders/drive/${PROJECTS.ownerId}/${PROJECTS.id}`,
    );
    await waitFor(() => expect(context().title).toBe('Projects'));
    await waitFor(() =>
      expect(context().entities.map((entity) => entity.title)).toEqual(['plan.txt']),
    );
    expect(context().description).toMatch(/^The folder "Projects" of the person's drive\./);
  });

  it('previews a picture in the viewer, and shows any other item in the details panel', async () => {
    const { assistant, router } = await renderMyDrive();

    await act(async () => {
      expect(await assistant().runAction('preview_item', refOf(PHOTO))).toEqual({
        shown: 'viewer',
      });
    });
    expect(await screen.findByRole('dialog', { name: /beach\.png/ })).toBeDefined();

    await act(async () => {
      expect(await assistant().runAction('preview_item', refOf(NOTES))).toEqual({
        shown: 'details',
      });
    });
    expect(new URLSearchParams(router.state.location.search).get('item')).toBe(entityKey(NOTES));
  });
});
