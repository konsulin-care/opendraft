/**
 * Read-only source view of a file inside a pending three-way merge.
 *
 * Clean segments are shown as markdown source, while each conflict hunk is
 * rendered as an inline {@link ConflictCard} at its position in the document.
 * The file replaces the normal editor until the merge is finished.
 */

import { useCallback, useState } from 'react';
import type { Decisions, MergedSegment, Resolution } from '@opendraft/manuscript';

import { useFileConflict } from '../../conflicts/conflict-context';
import type { RemoteAuthor } from '../../conflicts/session-store';
import { ConflictCard } from './ConflictCard';

/** Props for {@link ConflictFileView}. */
export interface ConflictFileViewProps {
  /** Repository-relative path of the merged file. */
  path: string;
}

/**
 * Read-only markdown source of one clean merged segment.
 *
 * @param props - Text of the segment.
 */
function CleanSegment({ text }: { text: string }) {
  return (
    <pre
      data-testid="conflict-clean"
      aria-readonly="true"
      className="my-2 whitespace-pre-wrap break-words font-mono text-sm text-gray-900"
    >
      {text}
    </pre>
  );
}

/**
 * Render one merged segment: clean text as source, a conflict as its card.
 *
 * @param props - The segment, its decision and the card handlers.
 */
function SegmentView({
  segment,
  decision,
  author,
  onResolve,
  onChange,
}: {
  segment: MergedSegment;
  decision: Resolution | null;
  author: RemoteAuthor | null;
  onResolve: (resolution: Resolution) => void;
  onChange: () => void;
}) {
  if (segment.kind === 'clean') return <CleanSegment text={segment.text} />;
  return (
    <ConflictCard
      hunk={segment.hunk}
      author={author}
      decision={decision}
      onResolve={onResolve}
      onChange={onChange}
    />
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
          return (
            <SegmentView key={`clean-${index}`} segment={segment} decision={null} author={author}
              onResolve={() => undefined} onChange={() => undefined} />
          );
        }
        const hunkId = segment.hunk.id;
        const decision = reopened.has(hunkId) ? null : decisions[hunkId] ?? null;
        return (
          <SegmentView key={hunkId} segment={segment} decision={decision} author={author}
            onResolve={(resolution) => onResolve(hunkId, resolution)} onChange={() => onChange(hunkId)} />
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
