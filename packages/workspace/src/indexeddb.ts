import { openDB, type IDBPDatabase } from 'idb';
import type { WorkspaceAdapter } from './adapter.js';
import { workspaceDbName } from './db-names.js';

const STORE_NAME = 'files';

/**
 * IndexedDB-backed workspace adapter for browser persistence.
 *
 * Stores files as key-value pairs in an IndexedDB object store.
 * Each instance uses a unique database name based on the workspace ID.
 */
export class IndexedDBWorkspace implements WorkspaceAdapter {
  /** Cached connection promise, or null when there is no live connection. */
  private dbPromise: Promise<IDBPDatabase> | null = null;
  /** The connection the cached promise resolves to, or null. */
  private connection: IDBPDatabase | null = null;
  private workspaceId: string;

  /**
   * Create an IndexedDB workspace.
   * @param workspaceId - Unique identifier for this workspace (used as DB name suffix).
   */
  constructor(workspaceId: string) {
    this.workspaceId = workspaceId;
    this.dbPromise = this.openConnection();
  }

  /** Initialize the IndexedDB database. */
  private async initDB(): Promise<IDBPDatabase> {
    const db = await openDB(workspaceDbName(this.workspaceId), 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
    });
    this.connection = db;
    db.addEventListener('close', () => this.invalidate(db));
    db.addEventListener('versionchange', () => {
      db.close();
      this.invalidate(db);
    });
    return db;
  }

  /**
   * Open a connection and cache it, clearing the cache when the open fails.
   * @returns The resolved database connection.
   */
  private openConnection(): Promise<IDBPDatabase> {
    const promise = this.initDB();
    this.dbPromise = promise;
    promise.catch(() => {
      if (this.dbPromise === promise) this.dbPromise = null;
    });
    return promise;
  }

  /**
   * Forget a connection that was closed, so the next call reopens it.
   * @param db - The connection reported as closed.
   */
  private invalidate(db: IDBPDatabase): void {
    if (this.connection !== db) return;
    this.connection = null;
    this.dbPromise = null;
  }

  /**
   * Get a live database connection, reopening it when the previous one closed.
   * @returns The open database connection.
   */
  private async getDB(): Promise<IDBPDatabase> {
    const cached = this.dbPromise;
    return cached ?? this.openConnection();
  }

  /**
   * Wait for the database to be ready.
   * Resolves when the database connection is established, reopening it when
   * a previous connection was closed. Rejects if the database fails to open.
   */
  async ready(): Promise<void> {
    await this.getDB();
  }

  /** Normalize path by removing leading ./ and ensuring consistent separators. */
  private normalize(path: string): string {
    return path.replace(/^\.\//, '').replace(/\\/g, '/');
  }

  /**
   * Read file contents.
   * @param path - Relative path to the file.
   * @returns File contents as string, or null if file does not exist.
   */
  async readFile(path: string): Promise<string | null> {
    const db = await this.getDB();
    const content = await db.get(STORE_NAME, this.normalize(path));
    return content ?? null;
  }

  /**
   * Write file contents. Creates the file if it does not exist.
   * @param path - Relative path to the file.
   * @param content - File contents to write.
   */
  async writeFile(path: string, content: string): Promise<void> {
    const db = await this.getDB();
    await db.put(STORE_NAME, content, this.normalize(path));
  }

  /**
   * Delete a file. Does not throw if file does not exist.
   * @param path - Relative path to the file.
   */
  async deleteFile(path: string): Promise<void> {
    const db = await this.getDB();
    await db.delete(STORE_NAME, this.normalize(path));
  }

  /**
   * Close the underlying IndexedDB connection.
   *
   * Call when the workspace is no longer needed (e.g. navigation or teardown)
   * so the connection does not block database deletion or upgrade. Later reads
   * reopen the connection on demand, so a closed workspace stays usable.
   */
  async close(): Promise<void> {
    const pending = this.dbPromise;
    this.dbPromise = null;
    this.connection = null;
    if (pending === null) return;
    console.debug('[workspace] closing', workspaceDbName(this.workspaceId), new Error().stack);
    const db = await pending.catch(() => null);
    db?.close();
  }

  /**
   * List files in a directory.
   * @param dir - Relative path to the directory.
   * @returns Array of filenames (not full paths) in the directory.
   */
  async listFiles(dir: string): Promise<string[]> {
    const db = await this.getDB();
    const normalizedDir = this.normalize(dir);
    const prefix = normalizedDir.endsWith('/') ? normalizedDir : `${normalizedDir}/`;

    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const keys = await store.getAllKeys();

    const files: string[] = [];
    for (const key of keys) {
      const keyStr = String(key);
      if (keyStr.startsWith(prefix)) {
        const relative = keyStr.slice(prefix.length);
        // Only include direct children (no subdirectory nesting)
        if (!relative.includes('/')) {
          files.push(relative);
        }
      }
    }
    return files;
  }

  /**
   * List every stored file in the workspace.
   * @returns Sorted array of all stored file paths, repo-relative.
   */
  async listAll(): Promise<string[]> {
    const db = await this.getDB();
    const keys = await db.getAllKeys(STORE_NAME);
    return keys.map((key) => String(key)).sort();
  }
}
