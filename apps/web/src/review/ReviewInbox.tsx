/**
 * Review inbox of the reader.
 *
 * Lists the review rounds awaiting the signed-in viewer across the repository's
 * manuscripts. Each entry names its round, shows the optional due date and an
 * overdue badge, and links to the manuscript through `?manuscript=<id>`.
 */

import type { ReactNode } from 'react';

import type { InboxEntry } from '@opendraft/review';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import type { ManuscriptEntry } from '../reader/load-repo';
import type { ReaderRoute } from '../reader/route';
import { useReviewInbox } from './use-review-inbox';

const CONTAINER =
  'flex flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 p-4';
const TITLE = 'text-sm font-semibold text-gray-900';
const LIST = 'flex flex-col gap-2';
const ENTRY =
  'flex flex-wrap items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 hover:border-blue-600-18';
const LABEL = 'font-medium text-gray-900';
const DUE = 'text-xs text-gray-600';
const OVERDUE = 'rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-800';

/** Props for {@link ReviewInbox}. */
export interface ReviewInboxProps {
  /** Pre-loaded entries; when omitted they are derived from the workspace. */
  entries?: readonly InboxEntry[];
  /** Read-only workspace used to derive entries. */
  workspace?: WorkspaceAdapter;
  /** Manuscripts used to derive entries. */
  manuscripts?: readonly ManuscriptEntry[];
  /** GitHub login of the signed-in viewer. */
  login?: string;
  /** Current reader route; supplies the link path. */
  route?: ReaderRoute;
  /** Instant used for any time-dependent round decisions. */
  now?: () => Date;
}

/**
 * Build the inbox link of one manuscript.
 *
 * @param route - Current reader route, when inside the reader.
 * @param id - Manuscript id to select.
 * @returns The reader path with `?manuscript=<id>`.
 */
function inboxHref(route: ReaderRoute | undefined, id: string): string {
  if (route === undefined) {
    return `?manuscript=${encodeURIComponent(id)}`;
  }
  const base = `/${route.owner}/${route.repo}`;
  const path = route.ref === undefined ? base : `${base}/tree/${route.ref}`;
  return `${path}?manuscript=${encodeURIComponent(id)}`;
}

/** Render the label of one inbox entry. */
function entryLabel(entry: InboxEntry): string {
  return entry.kind === 'review'
    ? `Review round ${entry.roundIndex}`
    : `Revise round ${entry.roundIndex}`;
}

/**
 * Render the inbox entries in display order.
 *
 * @param props - Entries and the current reader route.
 * @returns The entry list, or nothing when no round awaits the viewer.
 */
function InboxList({
  entries,
  route,
}: {
  entries: readonly InboxEntry[];
  route?: ReaderRoute;
}): ReactNode {
  if (entries.length === 0) {
    return null;
  }
  return (
    <section data-testid="review-inbox" className={CONTAINER} aria-label="Review inbox">
      <p className={TITLE}>Inbox</p>
      <ul className={LIST}>
        {entries.map((entry) => (
          <li key={`${entry.manuscriptId}-${entry.kind}-${entry.roundIndex}`}>
            <a
              data-testid="review-inbox-entry"
              data-manuscript={entry.manuscriptId}
              className={ENTRY}
              href={inboxHref(route, entry.manuscriptId)}
            >
              <span data-testid="review-inbox-label" className={LABEL}>
                {entryLabel(entry)}
              </span>
              {entry.due !== undefined ? (
                <span className={DUE}>
                  Due <time dateTime={entry.due}>{entry.due}</time>
                </span>
              ) : null}
              {entry.overdue ? (
                <span data-testid="review-inbox-overdue" className={OVERDUE}>
                  Overdue
                </span>
              ) : null}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Derive the inbox from the repository's review sessions and render it.
 *
 * @param props - Workspace, manuscripts, login, route and clock.
 * @returns The derived inbox list.
 */
function DerivedInbox({
  workspace,
  manuscripts,
  login,
  route,
  now,
}: {
  workspace: WorkspaceAdapter;
  manuscripts: readonly ManuscriptEntry[];
  login: string;
  route?: ReaderRoute;
  now?: () => Date;
}): ReactNode {
  const { entries } = useReviewInbox({
    workspace,
    manuscripts,
    login,
    ...(now !== undefined ? { now } : {}),
  });
  return <InboxList entries={entries} {...(route !== undefined ? { route } : {})} />;
}

/**
 * Render the review inbox of the signed-in viewer.
 *
 * Entries can be supplied directly, or derived from the repository's review
 * sessions through the workspace adapter. Nothing renders without a signed-in
 * login when entries are derived.
 *
 * @param props - See {@link ReviewInboxProps}.
 * @returns The inbox, or nothing when no round awaits the viewer.
 */
export function ReviewInbox({
  entries,
  workspace,
  manuscripts,
  login,
  route,
  now,
}: ReviewInboxProps): ReactNode {
  if (login === '') {
    return null;
  }
  if (entries !== undefined) {
    return <InboxList entries={entries} {...(route !== undefined ? { route } : {})} />;
  }
  if (workspace === undefined || manuscripts === undefined || login === undefined || login === '') {
    return null;
  }
  return (
    <DerivedInbox
      workspace={workspace}
      manuscripts={manuscripts}
      login={login}
      {...(route !== undefined ? { route } : {})}
      {...(now !== undefined ? { now } : {})}
    />
  );
}

export default ReviewInbox;
