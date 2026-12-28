import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { appKind, item, renderDriveApp } from '../support/drive-app';

describe('the bar’s commands', () => {
  const at = (command: string, options = {}) =>
    renderDriveApp({ path: `/my-drive?new=${command}`, items: [item('a.txt')], ...options });

  it('asks for a new folder, once', async () => {
    const { router } = at('folder');
    expect(await screen.findByRole('dialog', { name: 'New folder' })).toBeDefined();
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('opens a zone to drop files on', async () => {
    at('upload');
    const dialog = await screen.findByRole('dialog', { name: 'Upload files' });
    expect(within(dialog).getByText('Upload to My Drive')).toBeDefined();
  });

  it('offers a new document of the app that makes them', async () => {
    at('document', { kinds: [appKind('document')] });
    expect(await screen.findByRole('dialog', { name: 'New document' })).toBeDefined();
    expect(screen.getByText('Opens with Office')).toBeDefined();
  });

  it('says when no app makes this kind', async () => {
    at('spreadsheet');
    expect(await screen.findByText('No app here creates this kind of file.')).toBeDefined();
  });
});
