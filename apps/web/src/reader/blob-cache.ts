/**
 * Content-addressed blob cache for the anonymous public reader.
 *
 * Git blob SHAs identify file contents independently of path and commit, so a
 * cached blob can be reused across commits and branches. Only public blobs are
 * stored here; private snapshots go through the authenticated relay instead.
 */

/** Default IndexedDB database name used by {@link BlobCache}. */
export const BLOB_CACHE_DB = 'opendraft-reader-blobs';

/** Object store that maps git blob SHA to text. */
const STORE = 'blobs';

/** Database schema version. */
const DB_VERSION = 1;

/** Content-addressed cache of downloaded git blobs. */
export interface BlobCacheAdapter {
  /**
   * Read one blob by its git blob SHA.
   *
   * @param sha - Git blob SHA.
   * @returns The cached text, or null when the blob is not stored.
   */
  get(sha: string): Promise<string | null>;

  /**
   * Store one blob under its git blob SHA.
   *
   * @param sha - Git blob SHA.
   * @param text - Decoded blob contents.
   * @returns Resolves when the blob is persisted.
   */
  set(sha: string, text: string): Promise<void>;
}

/**
 * Open the cache database, creating the object store on first use.
 *
 * @param name - IndexedDB database name.
 * @returns The open database, or null when IndexedDB is unavailable.
 */
function openDatabase(name: string): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error(`Failed to open blob cache ${name}`));
  });
}

/** IndexedDB-backed {@link BlobCacheAdapter}. */
export class BlobCache implements BlobCacheAdapter {
  /** IndexedDB database holding this cache. */
  private readonly dbName: string;

  /**
   * @param dbName - Database name; tests pass a unique name per case.
   */
  constructor(dbName: string = BLOB_CACHE_DB) {
    this.dbName = dbName;
  }

  /**
   * Read one blob by its git blob SHA.
   *
   * @param sha - Git blob SHA.
   * @returns The cached text, or null when the blob is not stored.
   */
  async get(sha: string): Promise<string | null> {
    const db = await openDatabase(this.dbName);
    if (db === null) return null;

    try {
      return await new Promise<string | null>((resolve, reject) => {
        const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(sha);
        request.onsuccess = () =>
          resolve(typeof request.result === 'string' ? request.result : null);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }

  /**
   * Store one blob under its git blob SHA.
   *
   * @param sha - Git blob SHA.
   * @param text - Decoded blob contents.
   * @returns Resolves when the blob is persisted.
   */
  async set(sha: string, text: string): Promise<void> {
    const db = await openDatabase(this.dbName);
    if (db === null) return;

    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(text, sha);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
}

/** Shared cache used by the public reader. */
export const defaultBlobCache: BlobCacheAdapter = new BlobCache();
