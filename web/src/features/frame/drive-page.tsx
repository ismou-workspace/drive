import { AppAccount, AppBar } from '@ismou-workspace/app-react';
import { AppPage, Words } from '@ismou-workspace/ui';
import type { ReactNode } from 'react';
import { useHref, useNavigate } from 'react-router';
import { DRIVE_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import { UploadsTracker, useUploads } from '../uploads/uploads-provider';
import { useBrowser } from '../views/browser-context';

export type Place = 'recent' | 'myDrive' | 'shared' | 'trash';

const PLACES = ['recent', 'myDrive', 'shared', 'trash'] as const;

export interface DrivePageProps {
  /** One of the four places: its word is the page's name. */
  place?: Place;
  /** In place of the words: a `PageHead`, in a folder or a search. */
  head?: ReactNode;
  /** `Display`, at the right of the words. */
  tools?: ReactNode;
  children: ReactNode;
}

export function DrivePage({ place, head, tools, children }: DrivePageProps) {
  const t = useMessages();
  const navigate = useNavigate();
  const { add, instead } = useBrowser();
  const { uploads } = useUploads();
  const hrefs: Record<Place, string> = {
    recent: useHref(DRIVE_WEB_PATHS.recent),
    myDrive: useHref(DRIVE_WEB_PATHS.myDrive),
    shared: useHref(DRIVE_WEB_PATHS.shared),
    trash: useHref(DRIVE_WEB_PATHS.trash),
  };
  return (
    <AppPage
      {...(head
        ? { head }
        : {
            words: (
              <Words
                places={PLACES.map((id) => ({ id, label: t.places[id], href: hrefs[id] }))}
                current={place ?? ''}
                onSelect={(id) => navigate(DRIVE_WEB_PATHS[id as Place])}
              />
            ),
            tools,
            account: <AppAccount />,
          })}
      bar={
        <AppBar
          placeholder={t.frame.placeholder}
          {...(add && { add })}
          {...(instead !== undefined && { instead })}
          {...(uploads.length > 0 && { above: <UploadsTracker /> })}
        />
      }
    >
      {children}
    </AppPage>
  );
}
