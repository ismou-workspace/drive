import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type EntityMenuChoice,
  MainAction,
} from '@ismou-workspace/ui';
import { Fragment } from 'react';
import { useMessages } from '../../translations';
import { useUploadDestination } from '../uploads/use-upload-destination';
import { useNewItemActions } from './use-new-item-actions';

/**
 * The app's main action, at the head of the sidebar on every page: "New", opening the same
 * actions as a right-click of the list where the account browses. Being "New" itself, it lists
 * the choices of the list's "New" submenu (a folder, the kinds of files apps create) at its top.
 * Pasting is a right-click's, or Ctrl/⌘ + V: the button only creates. Where nothing can be added
 * (searching, "Shared with me", a trash), it is disabled.
 */
export function NewItemAction() {
  const t = useMessages();
  const { actions, pickers } = useNewItemActions(useUploadDestination());
  const [create, ...uploads] = actions.filter((action) => action.id !== 'paste');
  const creations: EntityMenuChoice[] =
    create?.choices ??
    (create?.onSelect
      ? [{ id: create.id, label: create.label, icon: create.icon, onSelect: create.onSelect }]
      : []);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <MainAction label={t.browser.new} disabled={create === undefined} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          {creations.map((choice) => (
            <Fragment key={choice.id}>
              {choice.startsGroup && <DropdownMenuSeparator />}
              <DropdownMenuItem onSelect={choice.onSelect}>
                {choice.icon}
                {choice.label}
              </DropdownMenuItem>
            </Fragment>
          ))}
          <DropdownMenuSeparator />
          {uploads.map((action) => (
            <DropdownMenuItem key={action.id} onSelect={action.onSelect}>
              {action.icon}
              {action.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {pickers}
    </>
  );
}
