/**
 * Shared block collapse store: module-level state keyed by project, read
 * through `useSyncExternalStore` and persisted under
 * `opendraft:block-collapse:<projectKey>` as `{ [blockShort]: boolean }`
 * where `true` means collapsed. Every hook instance of the same project
 * shares one map, so toggles propagate immediately.
 *
 * A companion file registry maps block shorts to manuscript file names,
 * letting the review sidebar read the editor's collapse state by file.
 */
import { useCallback, useSyncExternalStore } from 'react';

/** localStorage key prefix for the per-project block collapse state. */
const STORAGE_PREFIX = 'opendraft:block-collapse';

/** Collapsed flag per block short name; a missing block starts expanded. */
type CollapsedMap = Record<string, boolean>;

/** One project's cached collapse map plus the raw storage value it mirrors. */
interface ProjectStore {
  map: CollapsedMap;
  raw: string | null;
}

/** Registered file name per block short, with a monotonic change version. */
interface FileRegistryState {
  files: Record<string, string>;
  version: number;
}

/** Per-project collapse stores, created lazily from localStorage. */
const stores = new Map<string, ProjectStore>();
/** Change listeners per project for collapse state. */
const collapseListeners = new Map<string, Set<() => void>>();
/** Registered block files per project. */
const fileStates = new Map<string, FileRegistryState>();
/** Change listeners per project for the file registry. */
const filesListeners = new Map<string, Set<() => void>>();

/** Empty file registry shared until a project registers blocks. */
const EMPTY_FILES: FileRegistryState = { files: {}, version: 0 };

/**
 * localStorage key holding the collapsed state of one project's blocks.
 *
 * @param projectKey - Project identifier (registry id).
 * @returns The storage key for the project.
 */
export function blockCollapseStorageKey(projectKey: string): string {
  return `${STORAGE_PREFIX}:${projectKey}`;
}

function readRaw(projectKey: string): string | null {
  try {
    return localStorage.getItem(blockCollapseStorageKey(projectKey));
  } catch {
    return null;
  }
}

function parseCollapsed(raw: string | null): CollapsedMap {
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const map: CollapsedMap = {};
    for (const [short, flag] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof flag === 'boolean') map[short] = flag;
    }
    return map;
  } catch {
    return {};
  }
}

function writeRaw(projectKey: string, raw: string): void {
  try {
    localStorage.setItem(blockCollapseStorageKey(projectKey), raw);
  } catch {
    // Storage unavailable: the state stays session-only.
  }
}

function projectStore(projectKey: string): ProjectStore {
  let store = stores.get(projectKey);
  const raw = readRaw(projectKey);
  if (store === undefined) {
    store = { map: parseCollapsed(raw), raw };
    stores.set(projectKey, store);
  } else if (raw !== store.raw) {
    store.map = parseCollapsed(raw);
    store.raw = raw;
  }
  return store;
}

function subscribe(
  registry: Map<string, Set<() => void>>,
  projectKey: string,
  listener: () => void,
): () => void {
  let set = registry.get(projectKey);
  if (set === undefined) {
    set = new Set();
    registry.set(projectKey, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

function emit(registry: Map<string, Set<() => void>>, projectKey: string): void {
  for (const listener of registry.get(projectKey) ?? []) listener();
}

function commit(projectKey: string, next: CollapsedMap): void {
  const store = projectStore(projectKey);
  const raw = JSON.stringify(next);
  store.map = next;
  store.raw = raw;
  writeRaw(projectKey, raw);
  emit(collapseListeners, projectKey);
}

function mapAll(blocks: readonly string[], flag: boolean): CollapsedMap {
  const map: CollapsedMap = {};
  for (const short of blocks) map[short] = flag;
  return map;
}

function shortForFile(file: string, files: Record<string, string>): string | null {
  const base = file.slice(file.lastIndexOf('/') + 1);
  for (const [short, value] of Object.entries(files)) {
    if (value === file || value === base) return short;
  }
  return null;
}

/** Value returned by {@link useCollapseState}. */
export interface UseCollapseStateResult {
  /** Whether the block is collapsed; blocks absent from the map are expanded. */
  isCollapsed: (short: string) => boolean;
  /** Flip one block's collapsed flag and persist the change. */
  toggle: (short: string) => void;
  /** Mark every known block collapsed and persist the change. */
  collapseAll: () => void;
  /** Mark every known block expanded and persist the change. */
  expandAll: () => void;
  /** Expand one block and persist the change. */
  expand: (short: string) => void;
  /**
   * Move a block's collapsed flag from `oldShort` to `newShort` and
   * persist the change; blocks with no stored flag stay expanded.
   *
   * @param oldShort - Current short name of the block.
   * @param newShort - New short name of the block.
   */
  rename: (oldShort: string, newShort: string) => void;
}

/** Value returned by {@link useBlockCollapseByFile}. */
export interface UseBlockCollapseByFileResult {
  /** Whether the block owning `file` is collapsed. */
  isCollapsedFile: (file: string) => boolean;
  /** Expand the block owning `file`. */
  expandFile: (file: string) => void;
  /** Monotonic version bumped whenever the file registry changes. */
  version: number;
}

/**
 * Track and persist the per-block collapse state of one project.
 *
 * All instances with the same `projectKey` share one module-level store,
 * restored from localStorage on first access; every change is written back.
 *
 * @param projectKey - Project identifier (registry id) scoping the storage key.
 * @param blocks - Block short names known to the editor.
 * @returns See {@link UseCollapseStateResult}.
 */
export function useCollapseState(
  projectKey: string,
  blocks: readonly string[],
): UseCollapseStateResult {
  const collapsed = useSyncExternalStore(
    useCallback((cb) => subscribe(collapseListeners, projectKey, cb), [projectKey]),
    useCallback(() => projectStore(projectKey).map, [projectKey]),
    useCallback(() => projectStore(projectKey).map, [projectKey]),
  );
  const toggle = useCallback(
    (short: string): void => {
      commit(projectKey, { ...collapsed, [short]: !collapsed[short] });
    },
    [collapsed, projectKey],
  );
  const expand = useCallback(
    (short: string): void => {
      if (collapsed[short] !== true) return;
      commit(projectKey, { ...collapsed, [short]: false });
    },
    [collapsed, projectKey],
  );
  const rename = useCallback(
    (oldShort: string, newShort: string): void => {
      if (oldShort === newShort) return;
      const next: CollapsedMap = { ...collapsed };
      const flag = next[oldShort];
      delete next[oldShort];
      if (flag !== undefined) next[newShort] = flag;
      commit(projectKey, next);
    },
    [collapsed, projectKey],
  );
  return {
    isCollapsed: useCallback((short: string): boolean => collapsed[short] === true, [collapsed]),
    toggle,
    collapseAll: useCallback((): void => commit(projectKey, mapAll(blocks, true)), [blocks, projectKey]),
    expandAll: useCallback((): void => commit(projectKey, mapAll(blocks, false)), [blocks, projectKey]),
    expand,
    rename,
  };
}

/**
 * Register the resolved block file names of one project.
 *
 * Merges into the existing registry; the version bumps only on a change.
 *
 * @param projectKey - Project identifier.
 * @param files - Block short name → manuscript file name.
 */
export function registerBlockFiles(projectKey: string, files: Record<string, string>): void {
  const prev = fileStates.get(projectKey) ?? EMPTY_FILES;
  let changed = false;
  for (const [short, file] of Object.entries(files)) {
    if (prev.files[short] !== file) {
      changed = true;
      break;
    }
  }
  if (!changed) return;
  fileStates.set(projectKey, { files: { ...prev.files, ...files }, version: prev.version + 1 });
  emit(filesListeners, projectKey);
}

/**
 * Read the shared collapse state by manuscript-relative block file.
 *
 * @param projectKey - Project identifier.
 * @returns The file-based collapse accessors and registry version.
 */
export function useBlockCollapseByFile(projectKey: string): UseBlockCollapseByFileResult {
  const fileState = useSyncExternalStore(
    useCallback((cb) => subscribe(filesListeners, projectKey, cb), [projectKey]),
    useCallback(() => fileStates.get(projectKey) ?? EMPTY_FILES, [projectKey]),
    useCallback(() => fileStates.get(projectKey) ?? EMPTY_FILES, [projectKey]),
  );
  const collapsed = useSyncExternalStore(
    useCallback((cb) => subscribe(collapseListeners, projectKey, cb), [projectKey]),
    useCallback(() => projectStore(projectKey).map, [projectKey]),
    useCallback(() => projectStore(projectKey).map, [projectKey]),
  );
  const isCollapsedFile = useCallback(
    (file: string): boolean => {
      const short = shortForFile(file, fileState.files);
      return short !== null && collapsed[short] === true;
    },
    [collapsed, fileState.files],
  );
  const expandFile = useCallback(
    (file: string): void => {
      const short = shortForFile(file, fileState.files);
      if (short === null || collapsed[short] !== true) return;
      commit(projectKey, { ...collapsed, [short]: false });
    },
    [collapsed, fileState.files, projectKey],
  );
  return { isCollapsedFile, expandFile, version: fileState.version };
}

/**
 * Reset every module-level store; intended for test isolation only.
 */
export function resetCollapseStore(): void {
  stores.clear();
  collapseListeners.clear();
  fileStates.clear();
  filesListeners.clear();
}
