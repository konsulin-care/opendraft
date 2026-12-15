/**
 * Block body: lazily mounts one Milkdown (Crepe) editor per block,
 * loads it through `splitHeading`, autosaves edits reattached to the
 * canonical heading, and demotes every body heading-1 to an H2.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { Editor } from '@milkdown/kit/core';
import { $prose } from '@milkdown/kit/utils';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { splitHeading } from '@opendraft/manuscript';
import { blockFileName } from '@opendraft/schema';
import type { SaveStatus } from '../components/AppHeader';
import type { EditorTestApi } from '../caret-mode-switch';
import type { CitationState } from '../citation/types';
import { createCrepeConfig, useEditorWiring } from '../components/crepe-config';
import type { DebouncedSaver } from '../components/editor/autosave';
import { createHeadingGuard } from './heading-guard';
import { reportLoadedBody } from './BlockHeader';
import type { BlockHeading } from './heading';
import { captureLoadedHeading } from './heading-capture';
import { useBlockFileText } from './use-block-file-text';
import { useLazyMount } from './use-lazy-mount';
import {
  countWords,
  useBodySaver,
  useLatestRef,
  useReadOnly,
  useSuggestingAllowed,
} from './read-only-context';
import type { WordCountSink } from './read-only-context';
import { useBlockReview } from '../review/use-block-review';
import { useFileConflict } from '../conflicts/conflict-context';
import { ConflictFileView } from '../components/conflicts/ConflictFileView';
import { registerDiffView, startDiffReview } from '../review/diff-view';
import { isSuggestionMode, useEditorMode } from '../review/editor-mode';
import { useReviewContext } from '../review/review-context';
import { sharedBibPath } from '../citation/references-source';
import type { CrossrefIndexHandle } from '../crossref/use-crossref-index';

/** Section type given to blocks that carry no type of their own. */
const GENERIC_TYPE = 'section';

/** Stable no-op surface-sync callback (mode switching was removed). */
const NOOP_SYNC = () => undefined;

/** Registered autosave flush hooks of mounted bodies, keyed by block short. */
const bodyFlushers = new Map<string, () => void>();

/** Review revision of one block file plus whether a provider is present. */
function useReviewState(file: string): { revision: number; available: boolean } {
  try {
    const review = useReviewContext();
    return { revision: review.fileRevision(file), available: true };
  } catch { return { revision: 0, available: false }; }
}

/**
 * Flush a mounted block body's pending autosave immediately.
 *
 * Called before a committed retitle so a pending body edit lands on the
 * current file before the rename path moves it; no-ops while the body
 * is not mounted (no editor, no pending save).
 *
 * @param short - Short name of the block whose autosave should flush.
 */
export function flushBlockBody(short: string): void {
  bodyFlushers.get(short)?.();
}

/** Props for {@link BlockBody}. */
export interface BlockBodyProps {
  /** Workspace holding the manuscript files. */
  ws: WorkspaceAdapter;
  /** Manuscript directory, e.g. `manuscripts/demo`. */
  dir: string;
  /** Block short name — the file name without `.qmd`. */
  short: string;
  /** Block file name inside `blocks/`; defaults to `blockFileName(short)`. */
  file?: string;
  /** Section title used when the block file has no heading of its own. */
  title: string;
  /** Collapsed blocks never earn an editor mount. */
  collapsed: boolean;
  /** Reports the body word count so the header can display it. */
  onWordCount?: (count: number) => void;
  /** Reports autosave progress so the header can display it. */
  onSaveStatus?: (status: SaveStatus) => void;
  /** Receives the editor test API once the editor is wired (tests/tools). */
  onEditorReady?: (api: EditorTestApi) => void;
  /** In-memory cross-reference index shared with the citation plugin. */
  crossrefs?: CrossrefIndexHandle;
}

/** Options for {@link useCrepeEditor}. */
interface CrepeEditorOptions {
  mounted: boolean;
  fileText: string | null;
  ws: WorkspaceAdapter;
  bibPath: string;
  short: string;
  title: string;
  rootRef: RefObject<HTMLDivElement | null>;
  editorRef: RefObject<Editor | null>;
  headingRef: RefObject<BlockHeading>;
  citationStateRef: RefObject<(state: CitationState) => void>;
  onWordCountRef: RefObject<WordCountSink>;
  crossrefsRef: RefObject<CrossrefIndexHandle | undefined>;
  readOnly: boolean;
  diff: boolean;
}

/** Crepe instance type returned by {@link buildBlockEditor}. */
type CrepeInstance = ReturnType<typeof createCrepeConfig>;

/** Capture the heading and configure one Crepe instance from loaded text. */
function buildBlockEditor(
  options: CrepeEditorOptions,
  fileText: string,
  fallbackTitle: string,
): CrepeInstance | null {
  const { ws, short, bibPath, rootRef, headingRef, citationStateRef, onWordCountRef, crossrefsRef } = options;
  const root = rootRef.current;
  if (root === null) return null;
  const { heading, body } = captureLoadedHeading(fileText, fallbackTitle, short, GENERIC_TYPE);
  headingRef.current = heading;
  onWordCountRef.current?.(countWords(body));
  reportLoadedBody(short, body);
  const crepe = createCrepeConfig({
    root,
    defaultValue: body,
    workspace: ws,
    onStateChangeRef: citationStateRef,
    bibPath,
    getCrossrefs: () => crossrefsRef.current?.getCrossrefs() ?? [],
  });
  if (options.diff) registerDiffView(crepe);
  crepe.addFeature((editor) => editor.use($prose(() => createHeadingGuard())));
  return crepe;
}

/** Destroy an editor after its already-scheduled plugin timers ran. */
function deferDestroy(crepe: CrepeInstance): Promise<void> {
  const settle = async (): Promise<void> => {
    try { await crepe.destroy(); } catch (err: unknown) { console.warn('block editor teardown failed:', err); }
  };
  return new Promise((resolve) => { setTimeout(() => { void settle().then(resolve); }, 0); });
}

/**
 * Create the Crepe editor from the loaded block file once the block has
 * earned mounting; a revision bump rebuilds it from the rewritten raw text.
 */
function useCrepeEditor(options: CrepeEditorOptions): boolean {
  const { mounted, fileText, ws, short, bibPath, readOnly, title, diff, rootRef, editorRef } = options;
  const [ready, setReady] = useState(false);
  const titleRef = useRef(title);
  titleRef.current = title;
  const teardownRef = useRef<Promise<unknown> | null>(null);
  const crepeRef = useRef<CrepeInstance | null>(null);
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  useEffect(() => {
    if (!mounted || fileText === null || rootRef.current === null) return undefined;
    let cancelled = false;
    let crepe: CrepeInstance | null = null;
    let created: Promise<unknown> | null = null;
    const previous = teardownRef.current;
    teardownRef.current = null;
    const create = async () => {
      if (previous !== null) await previous;
      if (cancelled) return;
      const instance = buildBlockEditor(options, fileText, titleRef.current);
      if (instance === null) return;
      crepe = instance;
      crepeRef.current = instance;
      created = instance.create();
      await created;
      if (cancelled) return;
      instance.setReadonly(readOnlyRef.current);
      editorRef.current = instance.editor;
      setReady(true);
    };
    void create().catch((err: unknown) => console.warn('block editor create failed:', err));
    return () => {
      cancelled = true;
      editorRef.current = null;
      setReady(false);
      if (crepe === null) return;
      const instance = crepe;
      if (crepeRef.current === instance) crepeRef.current = null;
      const started = created ?? Promise.resolve();
      teardownRef.current = started.then(() => deferDestroy(instance), () => deferDestroy(instance));
    };
  }, [mounted, fileText, ws, short, bibPath, diff]);
  useEffect(() => {
    const instance = crepeRef.current;
    if (instance !== null && instance.readonly !== readOnly) instance.setReadonly(readOnly);
  }, [readOnly, ready]);
  return ready;
}

/** Start the read-only diff view once the editor and head text exist. */ // eslint-disable-next-line max-params
function useDiffView(ready: boolean, base: string | null, head: string | null, editorRef: RefObject<Editor | null>, rootRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    if (!ready || base === null || head === null) return;
    const editor = editorRef.current, root = rootRef.current;
    if (editor !== null && root !== null) startDiffReview(editor, splitHeading(head).body, root);
  }, [ready, base, head, editorRef, rootRef]);
}
/** Expose the flush hook so a retitle can drain pending body saves. */
function useBodyFlush(short: string, joinedSaver: DebouncedSaver): void {
  useEffect(() => {
    bodyFlushers.set(short, joinedSaver.flush);
    return () => { bodyFlushers.delete(short); };
  }, [short, joinedSaver]);
}

/**
 * Create the refs shared by the block body's editor, save and wiring hooks.
 *
 * @param props - See {@link BlockBodyProps}.
 * @returns Refs for the mount host, editor, heading and callback sinks.
 */
function useBlockRefs(props: BlockBodyProps) {
  const { short, title, onWordCount, onEditorReady, crossrefs } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const headingRef = useRef<BlockHeading>({ title, anchor: `sec-${short}`, type: GENERIC_TYPE });
  const citationStateRef = useRef<(state: CitationState) => void>(() => undefined);
  const onWordCountRef = useLatestRef(onWordCount);
  const onEditorReadyRef = useLatestRef(onEditorReady);
  const crossrefsRef = useLatestRef(crossrefs);
  return { hostRef, rootRef, editorRef, headingRef, citationStateRef, onWordCountRef, onEditorReadyRef, crossrefsRef };
}

/** Host of a block body: the conflict view when merged, else the editor root. */
function BlockBodyHost({ hostRef, rootRef, fileName, path, merging, mounted, editorText, review }: {
  hostRef: RefObject<HTMLDivElement | null>; rootRef: RefObject<HTMLDivElement | null>;
  fileName: string; path: string; merging: boolean; mounted: boolean;
  editorText: string | null; review: ReactNode;
}) {
  return (
    <div ref={hostRef} data-testid="block-body-host" data-block-file={fileName}>
      {merging ? <ConflictFileView path={path} /> : mounted && editorText !== null ? <div ref={rootRef} data-testid="block-body-editor" /> : null}
      {review}
    </div>
  );
}

/**
 * One lazily mounted visual editor for a block body: loads the block
 * file, mounts Crepe once the block has earned mounting, autosaves user
 * edits joined back onto the canonical heading, and reports word count.
 *
 * @param props - See {@link BlockBodyProps}.
 * @returns The mount host; the editor root appears once mounted.
 */
export function BlockBody(props: BlockBodyProps) {
  const { ws, dir, short, file, title, collapsed, onSaveStatus } = props;
  const { hostRef, rootRef, editorRef, headingRef, citationStateRef, onWordCountRef, onEditorReadyRef, crossrefsRef } =
    useBlockRefs(props);
  const fileName = file ?? blockFileName(short);
  const path = `${dir}/blocks/${fileName}`;
  const merging = useFileConflict(path).file !== null;
  const mounted = useLazyMount(hostRef, !collapsed && !merging);
  const readOnly = useReadOnly();
  const suggestingAllowed = useSuggestingAllowed();
  const { mode, diffBase } = useEditorMode();
  const { revision, available } = useReviewState(`blocks/${fileName}`);
  // A read-only block is editable only while Suggesting and a review provider can intercept edits.
  const accepting = readOnly && suggestingAllowed && available && isSuggestionMode(mode);
  const diffText = diffBase === null ? null : diffBase.get(path) ?? '';
  const editorReadOnly = diffText !== null || (readOnly && !accepting);
  const fileText = useBlockFileText(ws, path, mounted, revision);
  // The diff plugin renders the base document and diffs the head against it.
  const editorText = diffText ?? fileText;
  const ready = useCrepeEditor({
    mounted, fileText: editorText, ws, short, title, rootRef, bibPath: sharedBibPath(dir),
    editorRef, headingRef, citationStateRef, onWordCountRef, crossrefsRef,
    readOnly: editorReadOnly, diff: diffText !== null,
  });
  const joinedSaver = useBodySaver({
    ws, path, file: fileName, readOnly: readOnly || diffText !== null || isSuggestionMode(mode),
    headingRef, onWordCountRef, crossrefsRef, onSaveStatus,
  });
  useBodyFlush(short, joinedSaver);
  useDiffView(ready, diffText, fileText, editorRef, rootRef);
  const review = useBlockReview({
    editorRef, ready, file: `blocks/${fileName}`,
    rawText: diffText !== null ? null : fileText,
  });
  useEditorWiring({
    loading: !ready, short, get: () => editorRef.current, workspace: ws, editorRef,
    saver: joinedSaver, syncContent: NOOP_SYNC,
    onEditorReady: (api) => onEditorReadyRef.current?.(api),
  });
  return <BlockBodyHost hostRef={hostRef} rootRef={rootRef} fileName={fileName} path={path} merging={merging} mounted={mounted} editorText={editorText} review={review.ui} />;
}
