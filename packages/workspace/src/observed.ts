import type { WorkspaceAdapter } from './adapter.js';

/** Listener notified after a write (content) or delete (null). */
export type WorkspaceListener = (path: string, content: string | null) => void;

/** Workspace adapter that notifies subscribers about writes and deletes. */
export interface ObservedWorkspace extends WorkspaceAdapter {
  /**
   * Subscribe to write/delete events.
   * @param listener - Called with (path, content) or (path, null) on delete.
   * @returns Unsubscribe function.
   */
  subscribe(listener: WorkspaceListener): () => void;
}

/**
 * Check whether a value is an observed workspace.
 * @param value - Value to test.
 * @returns True when the value exposes subscribe plus the adapter API.
 */
export function isObservedWorkspace(value: unknown): value is ObservedWorkspace {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.subscribe === 'function' && typeof v.writeFile === 'function';
}

/**
 * Wrap a workspace adapter so writes and deletes notify subscribers after
 * the inner call resolves. Other members forward to the inner adapter.
 * @param inner - Adapter to forward every call to.
 * @returns The inner adapter's API plus `subscribe`.
 */
export function observeWorkspace<T extends WorkspaceAdapter>(inner: T): T & ObservedWorkspace {
  const listeners = new Set<WorkspaceListener>();
  const notify = (path: string, content: string | null): void => {
    for (const l of [...listeners]) l(path, content);
  };
  const overrides: Record<string | symbol, unknown> = {
    writeFile: async (path: string, content: string): Promise<void> => {
      await inner.writeFile(path, content);
      notify(path, content);
    },
    deleteFile: async (path: string): Promise<void> => {
      await inner.deleteFile(path);
      notify(path, null);
    },
    subscribe: (listener: WorkspaceListener): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return new Proxy(inner, {
    get(target, prop) {
      if (Object.prototype.hasOwnProperty.call(overrides, prop)) return overrides[prop];
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as T & ObservedWorkspace;
}
