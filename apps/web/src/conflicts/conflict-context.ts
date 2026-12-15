/**
 * React context carrying the pending three-way merge of the active project.
 *
 * The provider owns the merge session and the decisions made so far; block
 * bodies and the flat-file editor ask {@link useFileConflict} for the merged
 * segments of one path. Without a provider the context reports no merge, so
 * surfaces render their normal editor.
 */

import { createContext, createElement, useContext } from 'react';
import type { ReactNode } from 'react';
import type {
  Decisions,
  MergedSegment,
  MergedText,
  Resolution,
  TreeMerge,
} from '@opendraft/manuscript';

import type { ConflictSession, RemoteAuthor } from './session-store';

/** Merge state shared with the editor surfaces. */
export interface ConflictContextValue {
  /** Pending session, or null when no merge waits for decisions. */
  session: ConflictSession | null;
  /** Decisions made so far, keyed by conflict hunk id. */
  decisions: Decisions;
  /** Record the resolution of one hunk. */
  resolveHunk: (hunkId: string, resolution: Resolution) => Promise<void> | void;
  /** Finish the merge once every hunk is decided. */
  finishMerge?: () => Promise<void> | void;
  /** Abort the merge and restore the pre-merge branch. */
  abortMerge?: () => Promise<void> | void;
}

/** Props of {@link ConflictProvider}. */
export interface ConflictProviderProps {
  /** Pending session, or null when no merge waits for decisions. */
  session?: ConflictSession | null;
  /** Decisions made so far, keyed by conflict hunk id. */
  decisions?: Decisions;
  /** Record the resolution of one hunk. */
  resolveHunk?: (hunkId: string, resolution: Resolution) => Promise<void> | void;
  /** Finish the merge once every hunk is decided. */
  finishMerge?: () => Promise<void> | void;
  /** Abort the merge and restore the pre-merge branch. */
  abortMerge?: () => Promise<void> | void;
  /** Subtree that consumes the merge state. */
  children: ReactNode;
}

/** The merge view of one file, as read by {@link useFileConflict}. */
export interface FileConflict {
  /** Repository-relative path the view was requested for. */
  path: string;
  /** Merged file, or null when no pending merge touches the path. */
  file: MergedText | null;
  /** Segments of the merged file in source order; empty without a merge. */
  segments: MergedSegment[];
  /** Decisions made so far, keyed by conflict hunk id. */
  decisions: Decisions;
  /** Remote authors whose commits touched the path. */
  authors: RemoteAuthor[];
  /** Record the resolution of one hunk. */
  resolveHunk: (hunkId: string, resolution: Resolution) => Promise<void> | void;
}

/** No-op resolver used when no provider is present. */
const NOOP_RESOLVE = (): void => undefined;

/** No-op merge action used when no provider is present. */
const NOOP_ACTION = (): void => undefined;

/** Empty decisions shared by every provider-less read. */
const EMPTY_DECISIONS: Decisions = {};

/** Default merge state: no session, no decisions, no-op resolver. */
export const NO_MERGE: ConflictContextValue = {
  session: null,
  decisions: EMPTY_DECISIONS,
  resolveHunk: NOOP_RESOLVE,
  finishMerge: NOOP_ACTION,
  abortMerge: NOOP_ACTION,
};

/** Context carrying the merge state of the active project. */
export const ConflictContext = createContext<ConflictContextValue>(NO_MERGE);

/**
 * Provide the pending merge of the active project to its subtree.
 *
 * @param props - Session, decisions, resolver and the consuming subtree.
 * @returns The provider element.
 */
export function ConflictProvider({
  session = null,
  decisions = EMPTY_DECISIONS,
  resolveHunk = NOOP_RESOLVE,
  finishMerge = NOOP_ACTION,
  abortMerge = NOOP_ACTION,
  children,
}: ConflictProviderProps): ReactNode {
  return createElement(
    ConflictContext.Provider,
    { value: { session, decisions, resolveHunk, finishMerge, abortMerge } },
    children,
  );
}

/**
 * Find the merged file for a repository-relative path.
 *
 * @param merge - Tree merge of the pending session.
 * @param path - Repository-relative file path.
 * @returns The merged file, or null when the merge does not touch the path.
 */
function findFile(merge: TreeMerge, path: string): MergedText | null {
  return merge.files.find((file) => file.path === path) ?? null;
}

/**
 * Read the merge view of one file from the nearest conflict provider.
 *
 * Defaults to no merge outside a provider, so existing editor surfaces keep
 * rendering their normal editor.
 *
 * @param path - Repository-relative path of the file to inspect.
 * @returns Merged segments, decisions, authors and the hunk resolver.
 */
export function useFileConflict(path: string): FileConflict {
  const { session, decisions, resolveHunk } = useContext(ConflictContext);
  const file = session === null ? null : findFile(session.merge, path);
  return {
    path,
    file,
    segments: file?.segments ?? [],
    decisions,
    authors: session?.authors[path] ?? [],
    resolveHunk,
  };
}

/**
 * Read the whole merge context when a provider is present.
 *
 * @returns The shared merge state, or {@link NO_MERGE} outside a provider.
 */
export function useConflictContext(): ConflictContextValue {
  return useContext(ConflictContext);
}
