/**
 * Read-only source view of a file inside a pending three-way merge.
 *
 * Clean segments are shown as markdown source, while each conflict hunk is
 * rendered as an inline {@link ConflictCard} at its position in the document.
 * Auto-merged clean text is tinted by origin as information only.
 * The file replaces the normal editor until the merge is finished.
 */

import { useCallback, useState } from 'react';
import type { Decisions, MergedSegment, Resolution } from '@opendraft/manuscript';

/** Origin carried by a clean merged segment, when tagged. */
type MergeOrigin = Extract<MergedSegment, { kind: 'clean' }>['origin'];

import { useFileConflict } from '../../conflicts/conflict-context';
import type { RemoteAuthor } from '../../conflicts/session-store';
import { ConflictCard } from './ConflictCard';
import { theirsLabel } from './conflict-panes';

/** Props for {@link ConflictFileView}. */
export interface ConflictFileViewProps {
  /** Repository-relative path of the merged file. */
  path: string;
}

const ORIGIN_CLASSES: Record<'local' | 'remote', string> = {
  local: 'border-blue-500 bg-blue-50',
  remote: 'border-purple-500 bg-purple-50',
};

/**
 * Heading label for a tinted clean segment, or null when it renders plain.
 *
 * @param origin - Merge origin of the segment.
 * @param author - First remote author of the file, when known.
 * @returns The display label, or null for base, both and untagged text.
 */
function originLabel(
  origin: MergeOrigin | undefined,
  author: RemoteAuthor | null,
): string | null {
  if (origin === 'local') return 'Yours';
  if (origin === 'remote') return theirsLabel(author);
  return null;
}

/**
 * Read-only markdown source of one clean merged segment.
 *
 * Local and remote origins get a colored border, tint and label; base, both
 * and untagged segments render plain.
 *
 * @param props - Text of the segment and its merge origin.
 */
function CleanSegment({
  text,
  origin,
  author,
}: {
  text: string;
  origin?: MergeOrigin;
  author: RemoteAuthor | null;
}) {
  const tag = origin === 'local' || origin === 'remote' ? origin : undefined;
  const label = originLabel(origin, author);
  const tint = tag ? `rounded-md border p-2 ${ORIGIN_CLASSES[tag]}` : '';
  return (
    <div className={`my-2 ${tint}`} data-origin={tag}>
      {label ? (
        <div className="mb-1 text-xs font-medium text-gray-700">{label}</div>
      ) : null}
      <pre
        data-testid="conflict-clean"
        aria-readonly="true"
        className="whitespace-pre-wrap break-words font-mono text-sm text-gray-900"
      >
        {text}
      </pre>
    </div>
  );
}

/**
 * Render one conflict hunk as its card.
 *
 * @param props - The segment, its decision and the card handlers.
 */
function ConflictSegmentView({
  segment,
  decision,
  author,
  onResolve,
  onChange,
}: {
  segment: Extract<MergedSegment, { kind: 'conflict' }>;
  decision: Resolution | null;
  author: RemoteAuthor | null;
  onResolve: (resolution: Resolution) => void;
  onChange: () => void;
}) {
  return (
    <div data-conflict-hunk={segment.hunk.id}>
      <ConflictCard
        hunk={segment.hunk}
        author={author}
        decision={decision}
        onResolve={onResolve}
        onChange={onChange}
      />
    </div>
  );
}

/** Props for {@link MergedSegments}. */
interface MergedSegmentsProps {
  segments: MergedSegment[];
  decisions: Decisions;
  reopened: ReadonlySet<string>;
  author: RemoteAuthor | null;
  onResolve: (hunkId: string, resolution: Resolution) => void;
  onChange: (hunkId: string) => void;
}

/**
 * Render a merged file's segments in source order.
 *
 * @param props - Segments, decisions and card handlers.
 */
function MergedSegments({ segments, decisions, reopened, author, onResolve, onChange }: MergedSegmentsProps) {
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.kind === 'clean') {
          const key = `clean-${index}`;
          return (
            <CleanSegment key={key} text={segment.text} origin={segment.origin} author={author} />
          );
        }
        const hunkId = segment.hunk.id;
        const decision = reopened.has(hunkId) ? null : decisions[hunkId] ?? null;
        return (
          <ConflictSegmentView
            key={hunkId}
            segment={segment}
            decision={decision}
            author={author}
            onResolve={(resolution) => onResolve(hunkId, resolution)}
            onChange={() => onChange(hunkId)}
          />
        );
      })}
    </>
  );
}

/**
 * Render a merged file: clean segments as read-only markdown source and
 * conflict hunks as cards, in document order.
 *
 * Renders nothing when no pending merge touches the path.
 *
 * @param props - See {@link ConflictFileViewProps}.
 * @returns The merged file view, or null without a pending merge.
 */
export function ConflictFileView({ path }: ConflictFileViewProps) {
  const { file, decisions, authors, resolveHunk } = useFileConflict(path);
  const [reopened, setReopened] = useState<ReadonlySet<string>>(() => new Set());
  const change = useCallback((hunkId: string): void => {
    setReopened((current) => new Set(current).add(hunkId));
  }, []);
  const resolve = useCallback((hunkId: string, resolution: Resolution): void => {
    setReopened((current) => {
      if (!current.has(hunkId)) return current;
      const next = new Set(current);
      next.delete(hunkId);
      return next;
    });
    void resolveHunk(hunkId, resolution);
  }, [resolveHunk]);
  if (file === null) return null;
  const author = authors.length > 0 ? authors[0] : null;
  return (
    <div data-testid="conflict-file-view" data-conflict-path={path}>
      <MergedSegments segments={file.segments} decisions={decisions} reopened={reopened}
        author={author} onResolve={resolve} onChange={change} />
    </div>
  );
}
