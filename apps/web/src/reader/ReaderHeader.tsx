/**
 * Reader header built on the shared responsive header frame.
 *
 * The header follows the editor's contract: below md the title collapses into
 * a trigger that opens the reader details panel (repository link plus the
 * manuscript picker, since the inline switcher is hidden there), and from md
 * up it shows the inline title with its switcher. The leading book mark links
 * back to the editor, and the main reader action sits before the account menu.
 * The reader offers no mode chip: it is a read-only surface that enters reading
 * mode on its own.
 */

import type { ReactNode } from 'react';
import { BookOpenText } from 'lucide-react';
import type { BffSession } from '../github/bff-client';
import { HeaderFrame } from '../components/header/HeaderFrame';
import { ManuscriptSwitcher } from '../components/header/ManuscriptSwitcher';
import type { ManuscriptSwitcherOption } from '../components/header/ManuscriptSwitcher';
import { RepoSubtitle } from '../components/header/RepoSubtitle';
import { TitleTrigger } from '../components/header/TitleTrigger';
import type { HeaderOverlays } from '../components/header/use-header-overlays';
import { UserMenu } from '../components/header/UserMenu';
import { ReaderDetailsPanel } from './ReaderDetailsPanel';

/** Props for {@link ReaderHeader}. */
export interface ReaderHeaderProps {
  session: BffSession | null;
  returnTo: string;
  onLogout: () => void;
  loginEnabled?: boolean;
  title?: string;
  manuscripts?: readonly ManuscriptSwitcherOption[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  onSelectAll?: () => void;
  action?: ReactNode;
  canWrite?: boolean;
}

const ICON_LINK =
  'inline-flex h-9 w-9 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

const DETAILS_PANEL_ID = 'reader-details-panel';

function EditorLink() {
  return (
    <a href="/" aria-label="Open editor" title="Open editor" className={ICON_LINK}>
      <BookOpenText className="h-5 w-5" aria-hidden="true" />
    </a>
  );
}

interface CompactTitleProps {
  heading: string;
  overlays: HeaderOverlays;
}

function CompactTitle({ heading, overlays }: CompactTitleProps) {
  return (
    <TitleTrigger
      title={heading}
      open={overlays.view !== 'closed'}
      panelId={DETAILS_PANEL_ID}
      onToggle={overlays.toggleDetails}
      triggerRef={overlays.triggerRef}
    />
  );
}

interface WideTitleProps {
  heading: string;
  canSwitch: boolean;
  manuscripts: readonly ManuscriptSwitcherOption[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  onSelectAll?: () => void;
}

function WideTitle({ heading, canSwitch, manuscripts, selectedId, onSelect, onSelectAll }: WideTitleProps) {
  return (
    <>
      <span className="truncate text-sm font-semibold text-gray-900">{heading}</span>
      {canSwitch && onSelect !== undefined ? (
        <ManuscriptSwitcher
          manuscripts={manuscripts}
          currentId={selectedId}
          onSelect={onSelect}
          onSelectAll={onSelectAll}
        />
      ) : null}
    </>
  );
}

interface ReaderPanelSlotProps {
  overlays: HeaderOverlays;
  repo: string;
  manuscripts: readonly ManuscriptSwitcherOption[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  onSelectAll?: () => void;
}

function ReaderPanelSlot({
  overlays,
  repo,
  manuscripts,
  selectedId,
  onSelect,
  onSelectAll,
}: ReaderPanelSlotProps) {
  if (overlays.view === 'closed') return null;
  const pick = (): void => overlays.pick();
  return (
    <ReaderDetailsPanel
      id={DETAILS_PANEL_ID}
      onClose={overlays.dismiss}
      repo={repo}
      manuscripts={manuscripts}
      selectedId={selectedId}
      onSelect={(id) => {
        onSelect?.(id);
        pick();
      }}
      onSelectAll={
        onSelectAll === undefined
          ? undefined
          : () => {
              onSelectAll();
              pick();
            }
      }
    />
  );
}

/**
 * Render the reader header with title, switcher, action and account menu.
 *
 * @param props - See {@link ReaderHeaderProps}.
 * @returns The shared header frame configured for the reader.
 */
export function ReaderHeader({
  session,
  returnTo,
  onLogout,
  loginEnabled = true,
  title,
  manuscripts = [],
  selectedId,
  onSelect,
  onSelectAll,
  action,
}: ReaderHeaderProps) {
  const heading = title ?? 'All manuscripts';
  const repo = readerRepoName(returnTo);
  const canSwitch = onSelect !== undefined && manuscripts.length > 1;
  const picker = { repo, manuscripts, selectedId, onSelect, onSelectAll };
  const titleProps = { heading, canSwitch, manuscripts, selectedId, onSelect, onSelectAll };

  return (
    <HeaderFrame
      testId="reader-header"
      leading={<EditorLink />}
      compact={(overlays) => <CompactTitle heading={heading} overlays={overlays} />}
      wide={<WideTitle {...titleProps} />}
      subtitle={<PublishedSubtitle repo={repo} />}
      action={action}
      userMenu={
        <UserMenu
          session={session}
          returnTo={returnTo}
          onLogout={onLogout}
          loginEnabled={loginEnabled}
        />
      }
      panel={(overlays) => <ReaderPanelSlot overlays={overlays} {...picker} />}
    />
  );
}

function PublishedSubtitle({ repo }: { repo: string }) {
  if (repo === '') return <RepoSubtitle prefix="Published at" />;
  return (
    <RepoSubtitle prefix="Published at" repo={repo} href={`https://github.com/${repo}`} />
  );
}

function readerRepoName(path: string): string {
  const [owner = '', repo = ''] = path.split('?')[0].split('/').filter(Boolean);
  return repo === '' ? owner : `${owner}/${repo}`;
}
export default ReaderHeader;
