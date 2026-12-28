import { AppAccount } from '@ismou-workspace/app-react';
import { Button, Empty, PageHead } from '@ismou-workspace/ui';
import { useNavigate } from 'react-router';
import { DRIVE_WEB_PATHS } from '../app.paths';
import { DrivePage } from '../features/frame/drive-page';
import { NotFound } from '../features/frame/page-states';
import { useMessages } from '../translations';

export function NotFoundPage() {
  const t = useMessages();
  const navigate = useNavigate();
  return (
    <DrivePage
      head={
        <PageHead
          title={t.places.myDrive}
          onBack={() => navigate(DRIVE_WEB_PATHS.myDrive)}
          account={<AppAccount />}
        />
      }
    >
      <NotFound />
    </DrivePage>
  );
}

/** A rendering that failed: outside the shell. */
export function ErrorPage() {
  const t = useMessages();
  return (
    <Empty
      title={t.states.failedTitle}
      action={
        <Button variant="ink" onClick={() => window.location.reload()}>
          {t.common.retry}
        </Button>
      }
    />
  );
}
