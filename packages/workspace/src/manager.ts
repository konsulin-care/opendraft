import { deleteDB } from 'idb';
import { IndexedDBWorkspace } from './indexeddb.js';
import { workspaceDbName } from './db-names.js';
import { observeWorkspace } from './observed.js';
import type { ObservedWorkspace } from './observed.js';

/** Observed IndexedDB workspace shared by every caller of one project id. */
export type ManagedWorkspace = IndexedDBWorkspace & ObservedWorkspace;

interface WorkspaceEntry {
  instance: IndexedDBWorkspace;
  observed: ManagedWorkspace;
  refCount: number;
}

/**
 * Manages IndexedDB workspace instances with reference counting.
 * Ensures a single connection per workspace ID and closes
 * the database only when the last reference is released.
 */
export class WorkspaceManager {
  private workspaces = new Map<string, WorkspaceEntry>();

  /**
   * Get or create a workspace instance.
   * Increments reference count. Concurrent calls for the same id share one
   * instance: the entry is registered before the connection opens.
   * @param workspaceId - Unique workspace identifier.
   * @returns The workspace instance (awaits DB ready).
   */
  async get(workspaceId: string): Promise<ManagedWorkspace> {
    const existing = this.workspaces.get(workspaceId);
    if (existing) {
      existing.refCount++;
      return existing.observed;
    }

    const instance = new IndexedDBWorkspace(workspaceId);
    const observed = observeWorkspace(instance);
    const entry: WorkspaceEntry = { instance, observed, refCount: 1 };
    this.workspaces.set(workspaceId, entry);
    try {
      await instance.ready();
    } catch (error) {
      if (this.workspaces.get(workspaceId) === entry) {
        this.workspaces.delete(workspaceId);
      }
      throw error;
    }
    return observed;
  }

  /**
   * Release a workspace reference.
   * Closes the database when reference count reaches zero. A release for an
   * unknown workspace is a no-op, so the count can never go negative.
   * @param workspaceId - Workspace to release.
   */
  release(workspaceId: string): void {
    const entry = this.workspaces.get(workspaceId);
    if (!entry) return;

    entry.refCount--;
    if (entry.refCount > 0) return;

    this.workspaces.delete(workspaceId);
    console.debug('[workspace] release closing', workspaceId, new Error().stack);
    void entry.instance.close();
  }

  /**
   * Force close all workspaces.
   * Use on app shutdown or logout.
   */
  async closeAll(): Promise<void> {
    for (const [, entry] of this.workspaces) {
      await entry.instance.close();
    }
    this.workspaces.clear();
  }

  /**
   * Destroy a workspace completely, whatever its ref count.
   * Drops the cached instance, closes its connection, then deletes
   * the backing `od-ws-<id>` database.
   * @param workspaceId - Workspace to destroy.
   */
  async destroy(workspaceId: string): Promise<void> {
    const entry = this.workspaces.get(workspaceId);
    if (entry) {
      this.workspaces.delete(workspaceId);
      await entry.instance.close();
    }
    console.debug('[workspace] destroy', workspaceId, new Error().stack);
    await deleteDB(workspaceDbName(workspaceId));
  }

  /**
   * Check if a workspace is currently tracked.
   * @param workspaceId - Workspace to check.
   * @returns True if workspace is managed.
   */
  has(workspaceId: string): boolean {
    return this.workspaces.has(workspaceId);
  }
}

/** Singleton instance for app-wide workspace management. */
export const workspaceManager = new WorkspaceManager();