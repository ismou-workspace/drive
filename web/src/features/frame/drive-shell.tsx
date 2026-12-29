import { useAppSession, usePageAction } from '@ismou-workspace/app-react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { DRIVE_WEB_PARAMS, DRIVE_WEB_PATHS } from '../../app.paths';
import { DriveActionsProvider } from '../actions/drive-actions';
import { folderPath } from '../items/drive-entity';
import { UploadsProvider } from '../uploads/uploads-provider';
import { searchOrigin } from './search-origin';

const OpenFolder = z.object({
  providerId: z.string(),
  ownerId: z.string(),
  id: z.string(),
});

const ShowSearch = z.object({ query: z.string().min(1).max(200) });

/** Every page of the drive: what goes on while one browses, and the dialogs. */
export function DriveShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { account } = useAppSession();
  usePageAction({
    name: 'open_folder',
    description: 'Shows the content of a folder of the drive.',
    input: OpenFolder,
    run: (folder) => navigate(folderPath({ ...folder, via: null })),
  });
  usePageAction({
    name: 'show_search',
    description: 'Shows the files and folders matching some words.',
    input: ShowSearch,
    run: ({ query }) => {
      const from = searchOrigin(location.pathname, location.search, account.id);
      navigate(
        `${DRIVE_WEB_PATHS.search}?${new URLSearchParams({
          [DRIVE_WEB_PARAMS.search]: query,
          [DRIVE_WEB_PARAMS.from]: from,
        })}`,
      );
    },
  });
  return (
    <UploadsProvider>
      <DriveActionsProvider>
        <Outlet />
      </DriveActionsProvider>
    </UploadsProvider>
  );
}
