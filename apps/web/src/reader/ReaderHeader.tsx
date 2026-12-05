/**
 * Reader header built on the shared responsive header frame.
 *
 * The header follows the editor's contract: below md the title collapses into
 * a trigger that opens the reader details panel (repository link plus the
 * manuscript picker, since the inline switcher is hidden there), and from md
 * up it shows the inline title with its switcher. The leading book mark links
 * back to the editor, and the main reader action sits before the account menu.
 */

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { BookOpenText, ChevronDown, MessageSquareDiff, PencilLine } from 'lucide-react';
import type { BffSession } from '../github/bff-client';
import { defaultMode, useEditorMode } from '../review/editor-mode';
import type { EditorMode } from '../review/editor-mode';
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

/** Modes offered by the reader chip and its details-panel switch. */
const READER_MODE_ITEMS: ReadonlyArray<{ mode: EditorMode; label: string }> = [
  { mode: 'suggesting', label: 'Suggesting' },
  { mode: 'commenting', label: 'Commenting' },
];

/**
 * Pick the chip label for a reader mode.
 *
 * @param mode - Shared review mode.
 * @returns `Commenting` for commenting mode, `Suggesting` otherwise.
 */
function readerModeLabel(mode: EditorMode): string {
  return mode === 'commenting' ? 'Commenting' : 'Suggesting';
}

const MENU_ITEM = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-100';

interface ReaderModeMenuProps {
  open: boolean;
  mode: EditorMode;
  showComments: boolean;
  setMode: (mode: EditorMode) => void;
  setShowComments: (value: boolean) => void;
  onClose: () => void;
}

function ReaderModeMenu({ open, mode, showComments, setMode, setShowComments, onClose }: ReaderModeMenuProps) {
  if (!open) return null;
  return (
    <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-48 rounded-md border border-gray-200 bg-white p-1 text-left shadow-lg">
      {READER_MODE_ITEMS.map((entry) => (
        <button
          key={entry.mode}
          type="button"
          role="menuitem"
          aria-pressed={mode === entry.mode}
          onClick={() => { setMode(entry.mode); onClose(); }}
          className={MENU_ITEM}
        >
          {entry.label}
        </button>
      ))}
      <button
        type="button"
        role="switch"
        aria-checked={showComments}
        onClick={() => setShowComments(!showComments)}
        className={MENU_ITEM}
      >
        Show comments
      </button>
    </div>
  );
}

function ReaderModeChip() {
  const { mode, setMode, showComments, setShowComments } = useEditorMode();
  const [open, setOpen] = useState(false);
  const label = readerModeLabel(mode);
  const Icon = mode === 'commenting' ? PencilLine : MessageSquareDiff;
  return (
    <div className="relative hidden shrink-0 md:inline-flex">
      <button
        type="button"
        data-testid="reader-mode-chip"
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex min-h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium ${
          mode === 'suggesting'
            ? 'border-green-700 bg-gray-100 text-green-700'
            : 'border-gray-300 bg-gray-100 text-gray-700'
        }`}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </button>
      <ReaderModeMenu
        open={open}
        mode={mode}
        showComments={showComments}
        setMode={setMode}
        setShowComments={setShowComments}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

function useReaderDefaultMode(canWrite: boolean): void {
  const { setMode } = useEditorMode();
  useEffect(() => {
    setMode(defaultMode({ surface: 'reader', canPush: canWrite }));
  }, [setMode, canWrite]);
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
  canWrite = false,
}: ReaderHeaderProps) {
  useReaderDefaultMode(canWrite);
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
      action={
        <>
          <ReaderModeChip />
          {action}
        </>
      }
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
