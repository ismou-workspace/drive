import type { AppBarProps } from '@ismou-workspace/app-react';
import { createContext, type ReactNode, use } from 'react';
import type { Extras } from './use-entries';

export interface BrowserValue {
  extras: Extras;
  add?: AppBarProps['add'];
  /** In place of the bar: the selection's, or where things may be dropped. */
  instead?: ReactNode;
}

/** What the things of a page give its frame and its list. */
export const BrowserContext = createContext<BrowserValue>({ extras: {} });

export const useBrowser = () => use(BrowserContext);
