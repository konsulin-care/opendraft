/**
 * Drawer listing the undecided conflict hunks of a pending merge.
 *
 * Hunks are grouped by file. Block files offer a jump action that scrolls
 * their block into view, while non-block files (`.yml`, `.yaml`, `.bib`) show
 * their cards inline so they can be resolved without leaving the list.
 */
import type { ConflictHunk, Decisions } from '@opendraft/manuscript';
import { useConflictContext } from '../../conflicts/conflict-context';
import type { ConflictSession } from '../../conflicts/session-store';
import { ConflictCard } from './ConflictCard';

/** Props for {@link ConflictList}. */
export interface ConflictListProps {
  /** Called with the file path when the user jumps to a block. */
  onJump?: (path: string) => void;
}

/** One file with at least one undecided hunk. */
interface FileGroup {
  /** Repository-relative file path. */
  path: string;
  /** Undecided hunks of the file in document order. */
  hunks: ConflictHunk[];
}

/** File extensions whose conflicts are resolved inside the list. */
const INLINE_SUFFIXES = ['.yml', '.yaml', '.bib'];

/**
 * Whether a path is a non-block file resolved inline in the list.
 *
 * @param path - Repository-relative file path.
 * @returns True for yml, yaml and bib files.
 */
function isInlineFile(path: string): boolean {
  return INLINE_SUFFIXES.some((suffix) => path.endsWith(suffix));
}

/**
 * Group the undecided hunks of a merge by their file.
 *
 * @param session - Pending merge session.
 * @param decisions - Decisions made so far, keyed by hunk id.
 * @returns File groups in merge order, without files whose hunks are decided.
 */
function groupUndecided(session: ConflictSession, decisions: Decisions): FileGroup[] {
  const groups: FileGroup[] = [];
  for (const file of session.merge.files) {
    const hunks: ConflictHunk[] = [];
    for (const segment of file.segments) {
      if (segment.kind === 'conflict' && decisions[segment.hunk.id] === undefined) {
        hunks.push(segment.hunk);
      }
    }
    if (hunks.length > 0) groups.push({ path: file.path, hunks });
  }
  return groups;
}

/**
 * Scroll the block that owns a file into view.
 *
 * @param path - Repository-relative path of the merged block file.
 */
function scrollToBlock(path: string): void {
  if (typeof document === 'undefined') return;
  const fileName = path.split('/').pop() ?? path;
  const hosts = document.querySelectorAll<HTMLElement>('[data-block-file]');
  for (const host of hosts) {
    if (host.dataset.blockFile !== fileName && host.dataset.blockFile !== path) continue;
    host.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
}

/** Count label for a file group. */
function conflictCountLabel(count: number): string {
  return `${count} conflict${count === 1 ? '' : 's'}`;
}

/** Header row of one file group, with the jump action for block files. */
function GroupHeader({ path, hunks, onJump }: { path: string; hunks: ConflictHunk[]; onJump: (path: string) => void }) {
  return (
    <header className="flex items-center justify-between gap-2 border-b border-gray-200 px-2 py-1">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-gray-900">{path}</p>
        <p className="text-xs text-gray-500">{conflictCountLabel(hunks.length)}</p>
      </div>
      {!isInlineFile(path) && (
        <button
          type="button"
          aria-label={`Jump to ${path}`}
          onClick={() => onJump(path)}
          className="min-h-11 rounded-md border border-gray-300 bg-white px-3 py-1 text-sm text-gray-700 hover:bg-gray-100"
        >
          Jump
        </button>
      )}
    </header>
  );
}

/**
 * Drawer of undecided conflict hunks grouped by file.
 *
 * Renders nothing when no merge is pending or every hunk is decided.
 *
 * @param props - See {@link ConflictListProps}.
 * @returns The conflict list, or null.
 */
export function ConflictList({ onJump }: ConflictListProps) {
  const { session, decisions, resolveHunk } = useConflictContext();
  if (session === null) return null;
  const groups = groupUndecided(session, decisions);
  if (groups.length === 0) return null;
  const jump = (path: string): void => {
    onJump?.(path);
    scrollToBlock(path);
  };
  return (
    <aside
      data-testid="conflict-list"
      aria-label="Conflicts"
      className="fixed right-4 top-16 z-40 max-h-[70dvh] w-80 overflow-y-auto rounded-lg border border-amber-300 bg-white p-2 shadow-xl"
    >
      <h2 className="px-2 py-1 text-sm font-semibold text-gray-900">Conflicts</h2>
      {groups.map((group) => (
        <section
          key={group.path}
          data-testid="conflict-file"
          data-conflict-path={group.path}
        >
          <GroupHeader path={group.path} hunks={group.hunks} onJump={jump} />
          {isInlineFile(group.path) &&
            group.hunks.map((hunk) => (
              <ConflictCard
                key={hunk.id}
                hunk={hunk}
                author={session.authors[group.path]?.[0] ?? null}
                decision={decisions[hunk.id] ?? null}
                onResolve={(resolution) => {
                  void resolveHunk(hunk.id, resolution);
                }}
              />
            ))}
        </section>
      ))}
    </aside>
  );
}
