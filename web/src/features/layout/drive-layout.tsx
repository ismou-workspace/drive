import {
  AppAccountMenu,
  AssistantDock,
  useHasPermission,
  useLauncherApps,
} from '@ismou-workspace/app-react';
import { AppFrame, DriveAppIcon, FileDropZone, SidebarNavNote, Stack } from '@ismou-workspace/ui';
import { LockIcon } from '@phosphor-icons/react';
import { Link, Outlet, useLocation, useNavigationType } from 'react-router';
import { DRIVE_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import { NewItemAction } from '../browser/new-item-action';
import { DriveProvidersProvider } from '../items/drive-providers';
import { DriveSearch } from '../search/drive-search';
import { UploadIndicator } from '../uploads/upload-indicator';
import { UploadsProvider, useUploads } from '../uploads/uploads-provider';
import { useUploadDestination } from '../uploads/use-upload-destination';
import { DriveWorkspace } from '../workspace/drive-workspace';
import { DriveNavigation } from './drive-navigation';

/** Tells read-only accounts why nothing is editable. */
function ReadOnlyNotice() {
  const t = useMessages();
  return (
    <SidebarNavNote asChild icon={<LockIcon />}>
      <p>{t.navigation.readOnly}</p>
    </SidebarNavNote>
  );
}

/** The frame, taking files dropped anywhere on the window into the open folder. */
function DriveFrame() {
  const t = useMessages();
  const canWrite = useHasPermission('drive.item:write');
  const apps = useLauncherApps();
  const destination = useUploadDestination();
  const { uploads, upload } = useUploads();
  const { pathname } = useLocation();
  const navigation = useNavigationType();

  return (
    <>
      <FileDropZone
        label={destination && t.navigation.dropToUpload(destination.name)}
        disabled={!destination}
        onDrop={(files) => destination && upload(files, destination)}
      >
        <AppFrame
          appIcon={<DriveAppIcon />}
          appName={t.drive.appName}
          apps={apps}
          brandLink={<Link to={DRIVE_WEB_PATHS.home} />}
          action={canWrite ? <NewItemAction /> : undefined}
          search={<DriveSearch />}
          navigation={<DriveNavigation />}
          sidebarFooter={
            (uploads.length > 0 || !canWrite) && (
              <Stack gap="sm">
                <UploadIndicator />
                {!canWrite && <ReadOnlyNotice />}
              </Stack>
            )
          }
          account={<AppAccountMenu />}
          pageKey={pathname}
          pageDirection={navigation === 'POP' ? 'back' : 'forward'}
          layout="panels"
        >
          <Outlet />
        </AppFrame>
      </FileDropZone>
      <AssistantDock />
    </>
  );
}

export function DriveLayout() {
  return (
    <DriveProvidersProvider>
      <UploadsProvider>
        <DriveWorkspace>
          <DriveFrame />
        </DriveWorkspace>
      </UploadsProvider>
    </DriveProvidersProvider>
  );
}
