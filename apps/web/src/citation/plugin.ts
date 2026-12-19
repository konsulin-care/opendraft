import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { DecorationSet } from "@milkdown/kit/prose/view";
import { SlashProvider } from "@milkdown/plugin-slash";
import type { WorkspaceAdapter } from "@opendraft/workspace";
import { readReferences } from "./references-source";
import type { Reference } from "@opendraft/references";
import type { CrossrefLabel } from "@opendraft/manuscript";
import { citationReducer, createInitialState } from "./state";
import { matchCitationTrigger } from "./input-rule";
import { applyCitekeySelection } from "./insert";
import { createGlobalKeyHandler } from "./keyboard";
import type { CitationState, CitationAction } from "./types";
import { createRoot } from "react-dom/client";
import React from "react";
import { CitationDropdown } from "./dropdown";
import { appendReference } from "./file-write";
import { buildCitekeyDecorations } from "./citekey-decoration";
import { handleClickEvent, handleMouseOver, handleMouseOut, handlePointerDown, hideTooltip } from "./citekey-interactions";
import { dispatchToView, isEditorViewLive } from "../block-editor/editor-liveness";

/** PluginKey for the citation plugin. */
export const citationPluginKey = new PluginKey("citation");

/** Citekey map for tracking position -> citekey mappings. */
const citekeyMap = new Map<number, string>();

/** Latest cross-reference getter, used when reloads omit it explicitly. */
let currentCrossrefs: () => CrossrefLabel[] = () => [];

/** Combined plugin state: citation UI state + inline decorations. */
export interface CitationPluginState {
  citation: CitationState;
  decorations: DecorationSet;
}

/** Extract citation state from the plugin state. */
export function getCitationState(
  pluginState: CitationPluginState | null | undefined,
): CitationState | null {
  return pluginState?.citation ?? null;
}

/**
 * Create the citation plugin for ProseMirror.
 *
 * @param workspace - Workspace adapter for reading references.bib.
 * @param onStateChange - Optional callback fired on every state transition.
 * @param bibPath - Path of the bib file to read and append to.
 * @param getCrossrefs - Reads the current cross-reference labels.
 * @returns ProseMirror Plugin instance.
 */
export function createCitationPlugin(
  workspace: WorkspaceAdapter,
  onStateChange?: (state: CitationState) => void,
  bibPath = "references.bib",
  getCrossrefs: () => CrossrefLabel[] = () => [],
): Plugin {
  return new Plugin({
    key: citationPluginKey,
    state: createState(onStateChange),
    props: {
      decorations: (state) => {
        const ps = citationPluginKey.getState(state) as CitationPluginState | null;
        return ps?.decorations ?? DecorationSet.empty;
      },
    },
    view: createView(workspace, bibPath, getCrossrefs),
  });
}

/** Create the plugin state spec. */
function createState(onStateChange?: (state: CitationState) => void) {
  return {
    init: (): CitationPluginState => ({
      citation: createInitialState(),
      decorations: DecorationSet.empty,
    }),
    apply: (
      tr: import("@milkdown/kit/prose/state").Transaction,
      prev: CitationPluginState,
    ): CitationPluginState => {
      const meta = tr.getMeta(citationPluginKey);
      if (meta?.type === "SET_DECORATIONS") {
        return { ...prev, decorations: meta.decorations };
      }
      const nextCitation = meta ? citationReducer(prev.citation, meta) : prev.citation;
      onStateChange?.(nextCitation);
      return { ...prev, citation: nextCitation };
    },
  };
}

/** Create dispatch function for citation actions. */
function createDispatch(view: EditorView) {
  return (action: CitationAction) => {
    dispatchToView(view, view.state.tr.setMeta(citationPluginKey, action));
  };
}

/**
 * Check whether the citation dropdown should be shown.
 *
 * True when the text before the cursor ends with an @ trigger that follows
 * whitespace, an opening bracket, a semicolon, or the start of the text.
 * Text after the cursor (e.g. a closing ]) does not prevent the picker.
 *
 * @param content - Paragraph text before the cursor, if any.
 * @returns True when the @ trigger rule matches.
 */
export function shouldShowCitation(content: string | undefined): boolean {
  if (!content) return false;
  return matchCitationTrigger(content) !== null;
}

/** Rebuild decorations based on current document and references. */
function rebuildDecorations(
  view: EditorView,
  references: Reference[],
  getCrossrefs: () => CrossrefLabel[],
) {
  if (!isEditorViewLive(view)) return;
  citekeyMap.clear();
  const decoSet = buildCitekeyDecorations(view.state.doc, references, citekeyMap, getCrossrefs());
  const tr = view.state.tr.setMeta(citationPluginKey, {
    type: "SET_DECORATIONS",
    decorations: decoSet,
  });
  dispatchToView(view, tr);
}

/** Set up DOM event delegation on editor container (click + tooltips). */
function setupDOMHandlers(view: EditorView) {
  const { dom } = view;
  const onClick = (e: Event) => handleClickEvent(view, e);
  const onPointerDown = (e: PointerEvent) => handlePointerDown(e);
  const onMouseOver = (e: MouseEvent) => handleMouseOver(view, e);
  const onMouseOut = (e: MouseEvent) => handleMouseOut(view, e);
  dom.addEventListener("click", onClick);
  dom.addEventListener("pointerdown", onPointerDown);
  dom.addEventListener("mouseover", onMouseOver);
  dom.addEventListener("mouseout", onMouseOut);
  return {
    destroy() {
      dom.removeEventListener("click", onClick);
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("mouseover", onMouseOver);
      dom.removeEventListener("mouseout", onMouseOut);
    },
  };
}

/** Create the plugin view spec. */
function createView(
  workspace: WorkspaceAdapter,
  bibPath: string,
  getCrossrefs: () => CrossrefLabel[],
) {
  return (view: EditorView) => {
    currentCrossrefs = getCrossrefs;
    loadReferences(workspace, bibPath, view, getCrossrefs);
    const dispatch = createDispatch(view);
    const { provider, root } = createSlashProviderConfig(dispatch, view, () => {
      void loadReferences(workspace, bibPath, view);
    }, getCrossrefs);
    const globalKeyHandler = createGlobalKeyHandler(view, dispatch);
    window.addEventListener("keydown", globalKeyHandler, { capture: true });
    const domHandlers = setupDOMHandlers(view);
    const onDoiResolved = createDoiResolvedHandler(workspace, bibPath, view, getCrossrefs);
    const updateDropdown = createUpdateDropdown(root, dispatch, view, onDoiResolved);

    setTimeout(() => {
      const ps = citationPluginKey.getState(view.state) as CitationPluginState | null;
      if (ps?.citation.items) rebuildDecorations(view, ps.citation.items, getCrossrefs);
    }, 0);

    return {
      update(editorView: EditorView, prevState: import("@milkdown/kit/prose/state").EditorState) {
        provider.update(editorView, prevState);
        syncQueryFromEditor(editorView, dispatch);
        const ps = citationPluginKey.getState(editorView.state) as CitationPluginState | null;
        if (ps) updateDropdown(ps.citation);
        if (editorView.state.doc !== prevState.doc) {
          const citePs = citationPluginKey.getState(editorView.state) as CitationPluginState | null;
          if (citePs?.citation.items) setTimeout(() => rebuildDecorations(editorView, citePs.citation.items, getCrossrefs), 0);
        }
      },
      destroy() {
        window.removeEventListener("keydown", globalKeyHandler, { capture: true });
        domHandlers.destroy();
        provider.destroy();
        // Unmount the React roots outside ProseMirror's plugin-view teardown:
        // a nested root unmount flushes pending app effects synchronously, and
        // those effects must not dispatch into an editor without editorState.
        // A microtask is enough: it lands after the teardown stack unwinds and
        // drains before the page (or a test environment) can go away.
        queueMicrotask(() => { root.unmount(); hideTooltip(); });
        citekeyMap.clear();
      },
    };
  };
}

/** Create SlashProvider configuration. */
function createSlashProviderConfig(
  dispatch: (action: CitationAction) => void,
  view: EditorView,
  onOpen?: () => void,
  getCrossrefs: () => CrossrefLabel[] = () => [],
) {
  const container = document.createElement("div");
  const root = createRoot(container);
  const provider = new SlashProvider({
    trigger: "@",
    content: container,
    debounce: 0,
    floatingUIOptions: { placement: "bottom-start" },
    shouldShow: (ev): boolean => shouldShowCitation(provider.getContent(ev)),
  });
  provider.element.style.position = "absolute";
  provider.onShow = () => {
    const { $from } = view.state.selection;
    const paragraphText = $from.parent.textBetween(0, $from.parentOffset, undefined, "\uFFFD");
    const trigger = matchCitationTrigger(paragraphText);
    if (!trigger) return;
    dispatch({
      type: "OPEN_CITATION",
      trigger: {
        from: $from.start() + trigger.from,
        bracketed: trigger.bracketed,
        grouped: trigger.grouped,
      },
    });
    dispatch({ type: "SET_CROSSREFS", crossrefs: getCrossrefs() });
    onOpen?.();
  };
  provider.onHide = () => dispatch({ type: "CLOSE_CITATION" });
  return { provider, container, root };
}

/** Create dropdown update function. */
function createUpdateDropdown(root: ReturnType<typeof createRoot>, dispatch: (action: CitationAction) => void, view: EditorView, onDoiResolved?: (bibtex: string) => void) {
  return (state: CitationState) => {
    const onSelectCitekey = (citekey: string) => {
      if (state.trigger) applyCitekeySelection(view, citekey, state.trigger);
      dispatch({ type: "CLOSE_CITATION" });
    };
    root.render(React.createElement(CitationDropdown, { state, dispatch, onDoiResolved, onSelectCitekey }));
  };
}

/** Extract query text from editor content after the @ trigger. */
function extractQueryFromEditor(view: EditorView, triggerFrom: number): string {
  const { $from } = view.state.selection;
  return view.state.doc.textBetween(Math.min(triggerFrom + 1, $from.pos), $from.pos, undefined, "\uFFFD");
}

/** Create the onDoiResolved handler for DOI resolution flow. */
function createDoiResolvedHandler(
  workspace: WorkspaceAdapter,
  bibPath: string,
  view: EditorView,
  getCrossrefs: () => CrossrefLabel[],
) {
  return async (bibtex: string) => {
    await appendReference(workspace, bibPath, bibtex);
    await loadReferences(workspace, bibPath, view, getCrossrefs);
  };
}

/** Sync query from editor text when dropdown is open. */
function syncQueryFromEditor(editorView: EditorView, dispatch: (action: CitationAction) => void) {
  const ps = citationPluginKey.getState(editorView.state) as CitationPluginState | null;
  const state = ps?.citation ?? null;
  if (!state?.open || !state.trigger) return;
  const query = extractQueryFromEditor(editorView, state.trigger.from);
  if (query !== state.query) dispatch({ type: "SET_QUERY", query });
}

/** Load references from workspace and dispatch to state. */
async function loadReferences(
  workspace: WorkspaceAdapter,
  bibPath: string,
  view: EditorView,
  getCrossrefs: () => CrossrefLabel[] = currentCrossrefs,
): Promise<void> {
  try {
    const { items, error } = await readReferences(workspace, bibPath);
    if (!isEditorViewLive(view)) return;
    const tr = view.state.tr.setMeta(citationPluginKey, { type: "SET_ITEMS", items, error });
    dispatchToView(view, tr);
    if (error) return;
    if (!isEditorViewLive(view)) return;
    setTimeout(() => rebuildDecorations(view, items, getCrossrefs), 0);
  } catch (err) {
    if (err instanceof DOMException && err.name === "InvalidStateError") return;
    throw err;
  }
}
