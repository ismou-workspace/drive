import type { RouteObject } from 'react-router';
import { DRIVE_WEB_PATHS } from './app.paths';
import { DriveShell } from './features/frame/drive-shell';
import { ErrorPage, NotFoundPage } from './pages/error.page';
import { FolderPage } from './pages/folder.page';
import { MyDrivePage } from './pages/my-drive.page';
import { RecentPage } from './pages/recent.page';
import { SearchPage } from './pages/search.page';
import { SharedPage } from './pages/shared.page';
import { TrashPage } from './pages/trash.page';

export const appRoutes: RouteObject[] = [
  {
    Component: DriveShell,
    ErrorBoundary: ErrorPage,
    children: [
      { path: DRIVE_WEB_PATHS.recent, Component: RecentPage },
      { path: DRIVE_WEB_PATHS.myDrive, Component: MyDrivePage },
      { path: DRIVE_WEB_PATHS.shared, Component: SharedPage },
      { path: DRIVE_WEB_PATHS.trash, Component: TrashPage },
      { path: DRIVE_WEB_PATHS.folder, Component: FolderPage },
      { path: DRIVE_WEB_PATHS.search, Component: SearchPage },
      { path: '*', Component: NotFoundPage },
    ],
  },
];
