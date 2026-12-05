/**
 * Details panel of the reader header.
 *
 * Below md the reader header collapses into a title trigger; this panel is
 * what that trigger opens. It lists where the repository is published, shows
 * the current manuscript read-only (switching goes through the same picker the
 * editor uses), and keeps the manuscript selection reachable on a phone, where
 * the inline switcher is hidden.
 */

import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ManuscriptDetailRow } from '../components/header/ManuscriptDetailRow';
import { ManuscriptPicker } from '../components/header/ManuscriptPicker';
import type { ManuscriptSwitcherOption } from '../components/header/ManuscriptSwitcher';
import { RepoSubtitle } from '../components/header/RepoSubtitle';
import { DetailList, DetailRow } from '../components/header/detail-list';
import { Surface } from '../components/surface/Surface';
import { listProposals } from '../github/bff-review';
import type { Proposal } from '../github/bff-review';
import type { BffSession } from '../github/bff-client';
import { useEditorMode } from '../review/editor-mode';
import type { EditorMode } from '../review/editor-mode';
import { ProposalList } from '../review/ProposalList';
import type { ReaderRoute } from './route';

/** Props for {@link ReaderDetailsPanel}. */
export interface ReaderDetailsPanelProps {
  /** Id of the panel element, referenced by the trigger's aria-controls. */
  id: string;
  /** Called when the scrim, the close button or a dismissal fires. */
  onClose: () => void;
  /** Published repository slug (`owner/repo`), or an empty string when local. */
  repo: string;
  /** Manuscripts offered by the picker. */
  manuscripts: readonly ManuscriptSwitcherOption[];
  /** Id of the manuscript currently open. */
  selectedId?: string;
  /** Called with the id of the manuscript chosen in the picker. */
  onSelect: (id: string) => void;
  /** When given, adds an "All manuscripts" entry to the picker. */
  onSelectAll?: () => void;
}

/** Heading used when no manuscript is selected. */
const ALL_MANUSCRIPTS = 'All manuscripts';
/** Open proposals of the viewed repository, or null for an anonymous reader. */
const ProposalsContext = createContext<readonly Proposal[] | null>(null);

/** Props for {@link ReaderProposalsProvider}. */
export interface ReaderProposalsProviderProps {
  /** Open proposals loaded for the reader, or null when none were loaded. */
  proposals: readonly Proposal[] | null;
  /** Subtree that may render the proposals section. */
  children: ReactNode;
}

/**
 * Provide the open proposals of the viewed repository to the details panel.
 *
 * @param props - See {@link ReaderProposalsProviderProps}.
 * @returns The provider wrapping its children.
 */
export function ReaderProposalsProvider({ proposals, children }: ReaderProposalsProviderProps) {
  return <ProposalsContext.Provider value={proposals}>{children}</ProposalsContext.Provider>;
}

/**
 * Read the open proposals provided by the reader page.
 *
 * @returns The open proposals, or null when the reader is anonymous or still loading.
 */
export function useOpenProposals(): readonly Proposal[] | null {
  return useContext(ProposalsContext);
}

/** Props for {@link ProposalsSection}. */
interface ProposalsSectionProps {
  /** Published repository slug (`owner/repo`). */
  repo: string;
  /** Open proposals, as loaded by the reader page. */
  proposals: readonly Proposal[];
}

/**
 * List the open proposals of the repository with a count in the heading.
 *
 * @param props - See {@link ProposalsSectionProps}.
 * @returns The proposals section.
 */
function ProposalsSection({ repo, proposals }: ProposalsSectionProps) {
  const [owner = '', name = ''] = repo.split('/');
  return (
    <section aria-label="Open proposals" className="flex flex-col gap-2 px-3 pb-2 md:pr-10">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
        {`Open proposals (${proposals.length})`}
      </h3>
      <ProposalList owner={owner} repo={name} proposals={proposals} />
    </section>
  );
}

/** Props for {@link PanelPicker}. */
interface PanelPickerProps {
  /** Whether the picker is open. */
  open: boolean;
  /** Manuscripts offered by the picker. */
  manuscripts: readonly ManuscriptSwitcherOption[];
  /** Id of the manuscript currently open. */
  selectedId?: string;
  /** Called with the picked manuscript id. */
  onSelect: (id: string) => void;
  /** Called when the picker closes without a pick. */
  onClose: () => void;
  /** When given, adds an "All manuscripts" entry to the picker. */
  onSelectAll?: () => void;
}

/** Render the manuscript picker while it is open. */
function PanelPicker({ open, manuscripts, selectedId, onSelect, onClose, onSelectAll }: PanelPickerProps) {
  if (!open) return null;
  return (
    <ManuscriptPicker
      manuscripts={manuscripts}
      currentId={selectedId}
      onPick={(picked) => { onClose(); onSelect(picked); }}
      onClose={onClose}
      onSelectAll={onSelectAll}
    />
  );
}

/**
 * Load the open proposals of a repository for a signed-in reader.
 *
 * Anonymous readers and non-OpenDraft repositories never list proposals, and a
 * failed listing leaves the section hidden instead of failing the page.
 *
 * @param route - Repository owner and name of the reader route.
 * @param session - Signed-in session, or null for an anonymous reader.
 * @param isOpenDraft - Whether the loaded repository is an OpenDraft project.
 * @param load - Proposal listing implementation, injectable for tests.
 * @returns The open proposals, or null when none were loaded.
 */
export function useReaderProposals(
  route: ReaderRoute,
  session: BffSession | null,
  isOpenDraft: boolean,
  load: (owner: string, repo: string) => Promise<Proposal[]> = listProposals,
): readonly Proposal[] | null {
  const [proposals, setProposals] = useState<readonly Proposal[] | null>(null);
  useEffect(() => {
    setProposals(null);
    if (session === null || !isOpenDraft) return;
    let cancelled = false;
    void load(route.owner, route.repo)
      .then((loaded) => { if (!cancelled) setProposals(loaded); })
      .catch(() => { if (!cancelled) setProposals(null); });
    return () => { cancelled = true; };
  }, [route.owner, route.repo, session, isOpenDraft, load]);
  return proposals;
}

/**
 * Resolve the title of the selected manuscript.
 *
 * @param manuscripts - Manuscripts offered by the picker.
 * @param selectedId - Id of the manuscript currently open.
 * @returns Its display title, falling back to the id and then to all manuscripts.
 */
function selectedTitle(
  manuscripts: readonly ManuscriptSwitcherOption[],
  selectedId: string | undefined,
): string {
  if (selectedId === undefined) return ALL_MANUSCRIPTS;
  return manuscripts.find((manuscript) => manuscript.id === selectedId)?.title ?? selectedId;
}

/** Reader modes offered by the details-panel switch. */
const MODE_OPTIONS: ReadonlyArray<{ mode: EditorMode; label: string }> = [
  { mode: 'suggesting', label: 'Suggesting' },
  { mode: 'commenting', label: 'Commenting' },
];

/** Segmented reader mode switch bound to the shared mode store. */
function ModeSwitch() {
  const { mode, setMode } = useEditorMode();
  return (
    <div role="group" aria-label="Mode" className="inline-flex rounded-full border border-gray-300 p-0.5">
      {MODE_OPTIONS.map((option) => (
        <button
          key={option.mode}
          type="button"
          aria-pressed={mode === option.mode}
          onClick={() => setMode(option.mode)}
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            mode === option.mode ? 'bg-green-600 text-white' : 'text-gray-600'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Props for {@link DetailsBody}. */
interface DetailsBodyProps {
  repo: string;
  manuscripts: readonly ManuscriptSwitcherOption[];
  selectedId?: string;
  onOpenPicker: () => void;
  proposals: readonly Proposal[] | null;
}

function DetailsBody({ repo, manuscripts, selectedId, onOpenPicker, proposals }: DetailsBodyProps) {
  const [owner = '', name = ''] = repo.split('/');
  return (
    <>
      <DetailList>
        <PublishedRow repo={repo} />
        <ManuscriptDetailRow
          name={selectedTitle(manuscripts, selectedId)}
          onOpenPicker={onOpenPicker}
        />
        <DetailRow term="Mode">
          <ModeSwitch />
        </DetailRow>
      </DetailList>
      {proposals !== null && owner !== '' && name !== '' ? (
        <ProposalsSection repo={repo} proposals={proposals} />
      ) : null}
    </>
  );
}

/** Delete the repository row: the published location of the manuscript. */
function PublishedRow({ repo }: { repo: string }) {
  return (
    <DetailRow term="Repository">
      {repo === '' ? (
        <RepoSubtitle prefix="Published at" />
      ) : (
        <RepoSubtitle prefix="Published at" repo={repo} href={`https://github.com/${repo}`} />
      )}
    </DetailRow>
  );
}

/**
 * Render the reader's manuscript details surface and its picker.
 *
 * @param props - See {@link ReaderDetailsPanelProps}.
 * @returns The panel surface plus the picker when it is open.
 */
export function ReaderDetailsPanel({
  id,
  onClose,
  repo,
  manuscripts,
  selectedId,
  onSelect,
  onSelectAll,
}: ReaderDetailsPanelProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const proposals = useOpenProposals();

  return (
    <>
      <Surface
        id={id}
        role="region"
        label="Published details"
        variant="top-sheet"
        mdVariant="popover"
        scrim="below-md"
        closeButton="md"
        closeLabel="Close details"
        onClose={onClose}
      >
        <DetailsBody
          repo={repo}
          manuscripts={manuscripts}
          selectedId={selectedId}
          onOpenPicker={() => setPickerOpen(true)}
          proposals={proposals}
        />
      </Surface>
      <PanelPicker
        open={pickerOpen}
        manuscripts={manuscripts}
        selectedId={selectedId}
        onSelect={onSelect}
        onClose={() => setPickerOpen(false)}
        onSelectAll={onSelectAll}
      />
    </>
  );
}
export default ReaderDetailsPanel;
