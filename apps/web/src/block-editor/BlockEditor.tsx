/**
 * Block editor shell: one collapsible container per included block,
 * hover-revealed '+' insert points, and a delete confirmation listing
 * every `@sec-` reference that would break.
 */
import { useEffect, useState } from 'react';
import { listBlocks } from '@opendraft/manuscript';
import { blockFileName } from '@opendraft/schema';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import type { SaveStatus } from '../components/AppHeader';
import { AddSectionDialog } from './AddSectionDialog';
import { BlockBody, flushBlockBody } from './BlockBody';
import { findBreakingRefs } from './breaking-refs';
import { BlockContainer } from './BlockContainer';
import { DeleteConfirm } from './DeleteConfirm';
import type { DeleteTarget } from './DeleteConfirm';
import { EmptyState } from './EmptyState';
import type { SectionDraft } from './SectionPicker';
import { useBlocks } from './use-blocks';
import type { BlockEntry } from './use-blocks';
import { registerBlockFiles, useCollapseState } from './use-collapse-state';
import { useReadOnly } from './read-only-context';
import { requestFocusForShort } from '../caret-mode-switch';
import { useCrossrefIndex } from '../crossref/use-crossref-index';
import type { CrossrefIndexHandle } from '../crossref/use-crossref-index';

/** Props for {@link BlockEditor}. */
export interface BlockEditorProps {
  /** Workspace holding the manuscript files. */
  ws: WorkspaceAdapter;
  /** Manuscript directory, e.g. `manuscripts/demo`. */
  dir: string;
  /** Project key scoping the persisted collapse state. */
  projectKey: string;
}

/**
 * Build the title-commit handler: drain pending autosaves, then
 * rewrite only the heading title (identity unchanged, ADR-023).
 *
 * @param short - Short name of the block being retitled.
 * @param setTitle - Rewrites the heading title of a block.
 * @returns The async handler wired to a block header's title field.
 */
function titleSaver(
  short: string,
  setTitle: (short: string, title: string) => Promise<void>,
): (title: string) => Promise<void> {
  return async (title) => {
    flushBlockBody(short);
    await setTitle(short, title);
  };
}

/**
 * Build the overflow handler that collects breaking `@sec-`
 * references and opens the delete confirmation.
 *
 * @param ws - Workspace holding the manuscript.
 * @param dir - Manuscript directory.
 * @param setDeleting - Stores the delete target once refs are collected.
 * @returns The handler opening the confirmation for the clicked block.
 */
function openDeleteFor(
  ws: WorkspaceAdapter,
  dir: string,
  setDeleting: (target: DeleteTarget) => void,
): (block: BlockEntry) => void {
  return (block) => {
    void findBreakingRefs(ws, dir, block.short).then((refs) => setDeleting({ short: block.short, title: block.title, refs }));
  };
}

/** Resolved block file names keyed by short name. */
type BlockFiles = Record<string, string>;

/**
 * Resolve each included block's on-disk file name through `listBlocks`
 * (prefixed `_<short>.qmd` or legacy `<short>.qmd`).
 *
 * Results merge into the previous map; unresolved shorts use the derived default.
 *
 * @param ws - Workspace holding the manuscript.
 * @param dir - Manuscript directory, e.g. `manuscripts/demo`.
 * @param shorts - Short names currently in the assembly.
 * @param projectKey - Project key scoping the shared collapse file registry.
 * @returns Short name → file name map; empty before the first load.
 */
function useBlockFiles(
  ws: WorkspaceAdapter,
  dir: string,
  shorts: string[],
  projectKey: string,
): BlockFiles {
  const [files, setFiles] = useState<BlockFiles>({});
  const key = shorts.join('\n');
  useEffect(() => {
    let stale = false;
    void listBlocks(ws, dir)
      .then((items) => {
        if (stale) return;
        const resolved: BlockFiles = {};
        for (const item of items) resolved[item.short] = item.file;
        setFiles((prev) => ({ ...prev, ...resolved }));
      })
      .catch((err: unknown) => {
        console.error('block file resolution failed:', err);
      });
    return () => {
      stale = true;
    };
  }, [ws, dir, key]);
  useEffect(() => {
    registerBlockFiles(projectKey, files);
  }, [projectKey, files]);
  return files;
}

/**
 * Notify listeners (notably the file tree in App) that workspace files
 * changed so their listings refresh after a create or delete mutation.
 *
 * @returns Nothing; dispatches `opendraft:files-changed` on `window`.
 */
function notifyFilesChanged(): void {
  window.dispatchEvent(new CustomEvent('opendraft:files-changed'));
}

/**
 * Hover-revealed '+' insert point between blocks and at the end.
 *
 * @param props - Handler opening the add-section dialog at this point.
 * @returns The insert button.
 */
function InsertPoint({ onAdd }: { onAdd: () => void }) {
  return (
    <button
      type="button"
      aria-label="Insert block here"
      onClick={onAdd}
      className="flex h-6 w-full items-center justify-center text-lg text-gray-400 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
    >
      +
    </button>
  );
}

/** Props for {@link BlockRow}. */
interface BlockRowProps {
  /** The block rendered in this row. */
  block: BlockEntry;
  /** Whether the add-section dialog is open at this row's insert point. */
  formOpen: boolean;
  /** Whether the row is rendered read-only (no insert points or dialogs). */
  readOnly: boolean;
  /** Whether the block body is collapsed. */
  collapsed: boolean;
  /** Workspace holding the manuscript files, forwarded to the body. */
  ws: WorkspaceAdapter;
  /** Manuscript directory, forwarded to the body. */
  dir: string;
  /** Resolved block file name, forwarded to the body. */
  file: string;
  /** Cross-reference index shared with every block body. */
  crossrefs: CrossrefIndexHandle;
  /** Flip the collapsed state. */
  onToggle: () => void;
  /** Open the delete confirmation for this block. */
  onOverflow: () => void;
  /** Open the add-section dialog at this row's insert point. */
  onAdd: () => void;
  /** Create the block from the dialog draft. */
  onCreate: (draft: SectionDraft) => void;
  /** Close the add-section dialog. */
  onClose: () => void;
  /** Save an edited section title; forwarded to the header field. */
  onTitleSave?: (title: string) => void | Promise<void>;
}

/**
 * One list row: the insert point, an optional add-section dialog and the
 * collapsible block container.
 *
 * @param props - See {@link BlockRowProps}.
 * @returns The row markup.
 */
function BlockRow({
  block,
  formOpen,
  readOnly,
  collapsed,
  ws,
  dir,
  file,
  crossrefs,
  onToggle,
  onOverflow,
  onAdd,
  onCreate,
  onClose,
  onTitleSave,
}: BlockRowProps) {
  // Seed from the list-loaded count; the live count overrides via onWordCount.
  const [wordCount, setWordCount] = useState(block.wordCount);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  return (
    <div className="group">
      {!readOnly && <InsertPoint onAdd={onAdd} />}
      {!readOnly && formOpen && <AddSectionDialog onCreate={onCreate} onClose={onClose} />}
      <BlockContainer
        short={block.short}
        title={block.title}
        mode="visual"
        collapsed={collapsed}
        onToggle={onToggle}
        onOverflow={onOverflow}
        wordCount={wordCount}
        saveStatus={saveStatus}
        onTitleSave={onTitleSave}
      >
        <BlockBody
          ws={ws}
          dir={dir}
          short={block.short}
          file={file}
          crossrefs={crossrefs}
          title={block.title}
          collapsed={collapsed}
          onWordCount={setWordCount}
          onSaveStatus={setSaveStatus}
        />
      </BlockContainer>
    </div>
  );
}

/**
 * Block editor shell: renders the include-ordered block list as
 * collapsible containers with hover '+' insert points between them and
 * at the end, wires the add-section dialog to `createBlock` at the clicked
 * position, and opens one delete confirmation per block that names the
 * section and lists every breaking `@sec-` reference before deleting.
 *
 * @param props - See {@link BlockEditorProps}.
 * @returns The shell markup, or nothing while the list loads.
 */
export function BlockEditor({ ws, dir, projectKey }: BlockEditorProps) {
  const readOnly = useReadOnly();
  const { loading, blocks, createBlock, deleteBlock, setTitle } = useBlocks(ws, dir);
  const shorts = blocks.map((block) => block.short);
  const files = useBlockFiles(ws, dir, shorts, projectKey);
  const crossrefs = useCrossrefIndex(ws, dir, shorts);
  const { isCollapsed, toggle } = useCollapseState(projectKey, shorts);
  const [addingAt, setAddingAt] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const closeForm = (): void => setAddingAt(null);
  const createAt = (position: number) => (draft: SectionDraft): void => {
    closeForm();
    void createBlock(position, { title: draft.title, short: draft.short, role: draft.role }).then(() => { notifyFilesChanged(); requestFocusForShort(draft.short); });
  };
  const openDelete = openDeleteFor(ws, dir, setDeleting);
  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    await deleteBlock(deleting.short); setDeleting(null);
    notifyFilesChanged();
  };
  const closeDelete = (): void => setDeleting(null);
  if (loading || (shorts.length > 0 && Object.keys(files).length === 0)) return null; // Gate until list + file names resolve.
  if (blocks.length === 0 && readOnly) return null; // Read-only: nothing to read, no create action.
  if (blocks.length === 0) return <EmptyState onCreate={createAt(0)} />; // Zero blocks: preset picker replaces the list.
  return (
    <div className="space-y-2">
      {blocks.map((block, index) => (
        <BlockRow
          key={block.short} block={block} formOpen={addingAt === index} readOnly={readOnly}
          collapsed={isCollapsed(block.short)} ws={ws} dir={dir}
          file={files[block.short] ?? blockFileName(block.short)}
          crossrefs={crossrefs}
          onToggle={() => toggle(block.short)} onOverflow={() => openDelete(block)}
          onAdd={() => setAddingAt(index)} onCreate={createAt(index)}
          onClose={closeForm}
          onTitleSave={readOnly ? undefined : titleSaver(block.short, setTitle)}
        />
      ))}
      {!readOnly && (
        <div>
          <button type="button" onClick={() => setAddingAt(blocks.length)} className="flex h-9 w-full items-center justify-center rounded-md border border-dashed border-gray-300 text-sm text-gray-500 hover:bg-gray-50">+ Add section</button>
          {addingAt === blocks.length && <AddSectionDialog onCreate={createAt(blocks.length)} onClose={closeForm} />}
        </div>
      )}
      {!readOnly && <DeleteConfirm target={deleting} onConfirm={confirmDelete} onCancel={closeDelete} />}
    </div>
  );
}
