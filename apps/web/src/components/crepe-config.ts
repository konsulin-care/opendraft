import { createElement, useEffect, useRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EditorView } from '@codemirror/view';
import { Crepe } from '@milkdown/crepe';
import { MessageSquarePlus } from 'lucide-react';
import { triggerComment } from '../review/comment-command';
import { codeBlockConfig } from '@milkdown/kit/component/code-block';
import { editorViewCtx, remarkPluginsCtx, remarkStringifyOptionsCtx, serializerCtx, type Editor } from '@milkdown/kit/core';
import { listenerCtx } from '@milkdown/kit/plugin/listener';
import { Plugin } from '@milkdown/kit/prose/state';
import { headingIdGenerator } from '@milkdown/kit/preset/commonmark';
import { $prose, getMarkdown } from '@milkdown/kit/utils';
import { headingAttributeDecoration, headingId } from '../block-editor/heading-attributes';
import type { Ctx } from '@milkdown/kit/ctx';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import type { CrossrefLabel } from '@opendraft/manuscript';
import { createCitationPlugin } from '../citation/plugin';
import type { CitationState } from '../citation/types';
import { quartoRemarkPlugin, quartoInlineCodePlugin, quartoChunkOptionPlugin, quartoCodeHandler } from '../quarto-syntax';
import { citationRemarkPlugin } from '../citation/citation-remark-plugin';
import { pandocInlineRemarkPlugin } from '../pandoc-inline';
import { fencedDivRemarkPlugin } from '../fenced-div';
import { listTablePlaceholder } from '../list-table/list-table-placeholder';
import { withListTablePreview } from '../list-table/list-table-preview';
import { quartoDivDecoration } from '../list-table/quarto-div-decoration';
import { fencedDivInputRule } from '../list-table/fenced-div-input-rule';
import { buildListTableMenu } from '../list-table/list-table-slash-item';
import { focusBlockEditor, registerBlockEditor, type EditorTestApi } from '../caret-mode-switch';
import { createTestApi, fulfillPendingFocus } from '../block-editor/editor-inspection';
import type { DebouncedSaver } from './editor/autosave';
import { previewClickToEdit } from './preview-click-to-edit';
import { isEditorViewLive, trackEditorView } from '../block-editor/editor-liveness';
import { committedDoc } from '../review/suggest-track';

/** Code blocks: translucent active line (selection shows through) and a
 *  distinct selection background, via @theme tokens in index.css. */
export const lightCodeBlockTheme = EditorView.theme({
  '.cm-activeLine': { backgroundColor: 'var(--color-active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--color-active-line)' },
  '.cm-selectionBackground': { backgroundColor: 'var(--color-selection)' },
  '.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--color-selection)' },
});

/** Options for {@link createCrepeConfig}. */
interface CrepeConfigOptions {
  root: HTMLElement;
  defaultValue: string;
  workspace: WorkspaceAdapter;
  onStateChangeRef: React.MutableRefObject<(state: CitationState) => void>;
  /** Bib file the citation plugin reads and appends to. */
  bibPath?: string;
  /** Reads the current cross-reference labels for the `@` completions. */
  getCrossrefs?: () => CrossrefLabel[];
}

/**
 * Build the unmounted Crepe with the block-body feature set: no top
 * bar, AI or placeholder; non-virtual cursor; the Quarto chunk-option
 * CodeMirror extension; a slash menu without an H1 action.
 *
 * @param root - Container the editor mounts into.
 * @param defaultValue - Seed markdown for the document.
 * @returns A new Crepe instance, not yet created.
 */
function createBaseCrepe(root: HTMLElement, defaultValue: string): Crepe {
  return new Crepe({
    root,
    defaultValue,
    features: {
      [Crepe.Feature.TopBar]: false,
      [Crepe.Feature.AI]: false,
      // Placeholder hint disabled: empty block bodies show no text.
      [Crepe.Feature.Placeholder]: false,
    },
    featureConfigs: {
      [Crepe.Feature.Cursor]: { virtual: false },
      [Crepe.Feature.Toolbar]: {
        buildToolbar: (builder) => {
          builder.addGroup('review', 'Review').addItem('comment', {
            icon: renderToStaticMarkup(createElement(MessageSquarePlus, { size: 20 })),
            label: 'Comment',
            active: () => false,
            onRun: (ctx) => triggerComment(ctx.get(editorViewCtx)),
          });
        },
      },
      [Crepe.Feature.CodeMirror]: {
        theme: lightCodeBlockTheme,
        extensions: [quartoChunkOptionPlugin, listTablePlaceholder],
      },
      [Crepe.Feature.BlockEdit]: {
        blockHandle: { shouldShow: () => false },
        // Slash menu (verified against Crepe 7.23.0 types and
        // menu/config.ts, which skips the h1 entry when it is null):
        // block bodies never offer an H1 action. The heading guard
        // registered in BlockBody is the backstop for every other
        // heading-1 path (input rule, command, paste).
        textGroup: { h1: null },
        // Replace Crepe's stock pipe-table slash entry with the
        // Quarto list-table template; the GFM table feature stays on.
        advancedGroup: { table: null },
        buildMenu: buildListTableMenu,
      },
    },
  });
}

/**
 * Configure the editor at ConfigReady: serializer handler, remark plugins
 * and code-block preview rendering.
 *
 * @param ctx - Milkdown editor context.
 */
function configureEditor(ctx: Ctx): void {
  // Pandoc heading attribute blocks are document text; give the heading
  // the block's #id (or a slug of the title) without rewriting the text.
  ctx.set(headingIdGenerator.key, (node) => headingId(node.textContent));
  ctx.update(remarkStringifyOptionsCtx, (options) => ({
    ...options,
    bullet: '-' as const,
    rule: '-' as const,
    bulletOrdered: '.' as const,
    // Custom `code` handler emits fence info verbatim (Quarto
    // headers like `{r label, echo=FALSE}` get mangled by the
    // stock handler's unsafe rules) and prints `quarto-div` fenced
    // div source byte-for-byte. Spread so Milkdown's
    // text/strong/emphasis customizations survive; its defaults
    // carry no code entry.
    handlers: { ...options.handlers, code: quartoCodeHandler },
  }));
  // Register remark plugins here, at ConfigReady: the editor reduces
  // remarkPluginsCtx into the processor exactly once at SchemaReady,
  // so registering after create() (wireEditor) never reaches the
  // serializer. Each entry must be {plugin, options}.
  ctx.update(remarkPluginsCtx, (ps) => [
    // First: collapse fenced divs before other plugins touch the
    // nodes they span, and read the div text from source lines.
    fencedDivRemarkPlugin,
    { plugin: citationRemarkPlugin, options: {} },
    { plugin: pandocInlineRemarkPlugin, options: {} },
    quartoRemarkPlugin,
    quartoInlineCodePlugin,
    ...ps,
  ] as unknown as typeof ps);
  // Render the table a `.list-table` div describes below its editable
  // source. Chaining order with Crepe's LaTeX preview is irrelevant:
  // each handler delegates languages it does not own to the previous
  // one.
  ctx.update(codeBlockConfig.key, (prev) => ({
    ...prev,
    // Blocks with a rendered preview (list tables, LaTeX math) start
    // preview-only; code-preview.css keeps the source visible while it
    // holds focus so typing is never obscured by the preview.
    previewOnlyByDefault: true,
    renderPreview: withListTablePreview(prev.renderPreview),
  }));
}

/**
 * Create the Crepe instance for a manuscript block file: features, the
 * citation plugin, and serializer options (visual edits serialize lists
 * with '-' bullets instead of the remark default '*'; config callbacks
 * run at ConfigReady, before InitReady snapshots remarkStringifyOptionsCtx
 * into the serializer).
 *
 * @param options - See {@link CrepeConfigOptions}.
 * @returns The configured Crepe instance, not yet mounted.
 */
export function createCrepeConfig(options: CrepeConfigOptions): Crepe {
  const { root, defaultValue, workspace, onStateChangeRef, bibPath, getCrossrefs } = options;
  const crepe = createBaseCrepe(root, defaultValue);
  crepe.addFeature((editor) => {
    editor.use($prose(() => createCitationPlugin(workspace, onStateChangeRef.current, bibPath, getCrossrefs)));
  });
  crepe.addFeature((editor) => {
    editor.use(quartoDivDecoration);
  });
  crepe.addFeature((editor) => {
    editor.use(fencedDivInputRule);
  });
  crepe.addFeature((editor) => {
    editor.use(previewClickToEdit);
  });
  crepe.addFeature((editor) => {
    editor.use(headingAttributeDecoration);
  });
  crepe.editor.config(configureEditor);
  return crepe;
}

/**
 * Wire autosave listener and custom plugins into the Crepe editor. The
 * markdownUpdated listener fires only for user-originated changes, so the
 * initial parse never schedules a save.
 *
 * @param editor - Milkdown editor of a mounted Crepe instance.
 * @param saver - Debounced autosave target.
 * @param syncContent - Syncs pending visual markdown into the source surface.
 * @param onEditorReady - Receives the editor test/inspection API once wired.
 */
export function wireEditor(
  editor: Editor,
  saver: DebouncedSaver,
  syncContent: (mode: 'wysiwyg' | 'source') => void,
  onEditorReady?: (api: EditorTestApi) => void,
): void {
  // Markdown as it stands once the load has settled (load-time
  // normalization, e.g. the heading guard demoting a legacy H1,
  // completes before wiring). An emission equal to this baseline
  // carries no user change, so it must not schedule a save — writing
  // it back would rewrite the just-loaded file.
  const loadedMarkdown = editor.action(getMarkdown());
  let lastScheduled: string | null = null;
  const emit = (markdown: string): void => {
    if (markdown === loadedMarkdown || markdown === lastScheduled) return;
    lastScheduled = markdown;
    saver.schedule(markdown);
  };
  editor.action((ctx) => {
    ctx.get(listenerCtx).markdownUpdated((currentCtx) => {
      const state = currentCtx.get(editorViewCtx).state;
      emit(currentCtx.get(serializerCtx)(committedDoc(state)));
    });
  });
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = (): void => {
    timer = undefined;
    if (!isEditorViewLive(view)) return;
    emit(editor.action((ctx) => ctx.get(serializerCtx)(committedDoc(view.state))));
  };
  const savePlugin = new Plugin({
    state: { init: () => null, apply(tr) {
      if (!tr.docChanged || tr.getMeta('addToHistory') === false) return null;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(flush, 200);
      return null;
    } },
  });
  view.updateState(view.state.reconfigure({ plugins: [...view.state.plugins, savePlugin] }));
  onEditorReady?.(createTestApi(editor, syncContent));
}

/** Options for {@link useEditorWiring}. */
interface EditorWiringOptions {
  loading: boolean;
  /** Short of the block body this wiring belongs to; matches the pending focus request. */
  short: string;
  get: () => Editor | null | undefined;
  workspace: WorkspaceAdapter;
  editorRef: React.MutableRefObject<Editor | null>;
  saver: DebouncedSaver;
  syncContent: (mode: 'wysiwyg' | 'source') => void;
  onEditorReady?: (api: EditorTestApi) => void;
}

/**
 * Register autosave/plugin wiring once per editor instance and enroll the
 * editor in the block-editor registry: toolbar commands and caret/content
 * sync target the most recently focused registered editor. `get` is a new
 * function every render, so it must not be a dependency; the editor-identity
 * ref guard keeps wiring to a single registration per editor instance
 * (Milkdown's markdownUpdated has no unsubscribe handle). `onEditorReady` is
 * also excluded from the deps: it may change identity on a mode-switch
 * rerender, and re-running the effect would unregister the editor mid-commit —
 * before the mode-sync effect reads the registry — silently switching the
 * caret target to another block. Registration only tears down when the editor
 * lifecycle deps change or the component unmounts, so an unmounted block
 * editor is never a command target.
 *
 * @param options - See {@link EditorWiringOptions}.
 */
export function useEditorWiring(options: EditorWiringOptions): void {
  const { loading, short, get, workspace, editorRef, saver, syncContent, onEditorReady } = options;
  const wiredEditorRef = useRef<Editor | null>(null);
  useEffect(() => {
    const editor = get();
    if (!editor) return;
    if (editor !== wiredEditorRef.current) {
      wiredEditorRef.current = editor;
      editorRef.current = editor;
      wireEditor(editor, saver, syncContent, onEditorReady);
    }
    const surface = editor.action((ctx) => ctx.get(editorViewCtx));
    const unregister = registerBlockEditor(editor, () => surface);
    // A focus request made at block creation is fulfilled here, once
    // the new block's editor finally exists (lazy mount + async create).
    // wireEditor, registerBlockEditor and this call run synchronously in
    // one effect, so waitForApi() implies fulfilment has run.
    fulfillPendingFocus(editor, short);
    // Liveness follows the editor's status: the view can outlive its context.
    trackEditorView(surface, editor);
    const onFocus = () => focusBlockEditor(editor);
    surface.dom.addEventListener('focusin', onFocus);
    return () => {
      surface.dom.removeEventListener('focusin', onFocus);
      unregister();
    };
  }, [loading, workspace, syncContent, saver]);
}
