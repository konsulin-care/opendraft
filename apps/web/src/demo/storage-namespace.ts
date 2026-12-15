/**
 * Storage isolation for the in-browser demo (`/@demo/<scenarioId>`).
 *
 * A demo scenario must never see, overwrite or wipe real drafts. Installing a
 * namespace prefixes every IndexedDB database name and every localStorage key
 * with `od-demo-<scenarioId>-`, so idb, raw `indexedDB` and LightningFS all end
 * up in their own sandbox without knowing about it. Restarting a scenario only
 * clears that one prefix.
 */

/** Symbol under which a wrapped factory keeps the untouched IDBFactory. */
const RAW_FACTORY = Symbol('opendraft.rawIndexedDb');

/** Symbol under which a wrapped factory keeps its active prefix. */
const FACTORY_PREFIX = Symbol('opendraft.indexedDbPrefix');

/** Symbol under which the storage proxy keeps the untouched Storage. */
const RAW_STORAGE = Symbol('opendraft.rawLocalStorage');

/** Window subset the namespace needs. */
export interface StorageNamespaceWindow {
  /** IndexedDB factory used by the app (wrapped in place). */
  indexedDB: IDBFactory;
  /** Local storage used by the app (replaced by a namespaced proxy). */
  localStorage: Storage;
}

/** IndexedDB factory carrying the bookkeeping symbols. */
interface WrappedFactory extends IDBFactory {
  [RAW_FACTORY]?: IDBFactory;
  [FACTORY_PREFIX]?: string;
}

/** Storage proxy carrying the untouched backing store. */
interface WrappedStorage extends Storage {
  [RAW_STORAGE]?: Storage;
}

/** Method names the storage proxy answers itself. */
const STORAGE_METHODS = new Set(['getItem', 'setItem', 'removeItem', 'key', 'clear']);

/** Storage methods the namespaced proxy answers itself. */
type StorageMethods = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'clear'>;

/** Collect raw (prefixed) keys of one namespace in storage order. */
function prefixedKeys(backing: Storage, prefix: string): string[] {
  const keys: string[] = [];
  for (let index = 0; index < backing.length; index += 1) {
    const raw = backing.key(index);
    if (raw !== null && raw.startsWith(prefix)) keys.push(raw);
  }
  return keys;
}

/** Build the Storage method implementations scoped to one prefix. */
function storageMethods(backing: Storage, prefix: string): StorageMethods {
  return {
    getItem: (key) => backing.getItem(prefix + key),
    setItem: (key, value) => backing.setItem(prefix + key, String(value)),
    removeItem: (key) => backing.removeItem(prefix + key),
    key: (index) => {
      const raw = prefixedKeys(backing, prefix)[index];
      return raw === undefined ? null : raw.slice(prefix.length);
    },
    clear: () => {
      for (const raw of prefixedKeys(backing, prefix)) backing.removeItem(raw);
    },
  };
}

/** Everything a storage proxy trap needs to stay inside one prefix. */
interface StorageScope {
  /** Real storage the data lives in. */
  backing: Storage;
  /** Prefix owned by this namespace. */
  prefix: string;
  /** Method implementations scoped to the prefix. */
  methods: StorageMethods;
  /** Receiver of the current property read. */
  receiver: unknown;
}

/** Resolve one property read on a namespaced storage. */
function readStorageProperty(
  target: Storage,
  property: string | symbol,
  scope: StorageScope,
): unknown {
  const { backing, prefix, methods, receiver } = scope;
  if (property === 'length') return prefixedKeys(backing, prefix).length;
  if (typeof property === 'string' && STORAGE_METHODS.has(property)) {
    return methods[property as keyof StorageMethods];
  }
  if (typeof property === 'string') {
    const value = backing.getItem(prefix + property);
    if (value !== null) return value;
  }
  return Reflect.get(target, property, receiver);
}

/** Build the Proxy traps that scope a Storage to one prefix. */
function createStorageHandler(
  backing: Storage,
  prefix: string,
  methods: StorageMethods,
): ProxyHandler<Storage> {
  return {
    get(target, property, receiver) {
      return readStorageProperty(target, property, { backing, prefix, methods, receiver });
    },
    has(target, property) {
      if (property === 'length') return true;
      if (typeof property === 'string') {
        return STORAGE_METHODS.has(property) || backing.getItem(prefix + property) !== null;
      }
      return Reflect.has(target, property);
    },
    set(target, property, value) {
      if (typeof property === 'string' && !STORAGE_METHODS.has(property)) {
        backing.setItem(prefix + property, String(value));
        return true;
      }
      return Reflect.set(target, property, value);
    },
    deleteProperty(target, property) {
      if (typeof property === 'string' && !STORAGE_METHODS.has(property)) {
        backing.removeItem(prefix + property);
        return true;
      }
      return Reflect.deleteProperty(target, property);
    },
    ownKeys() {
      return prefixedKeys(backing, prefix).map((raw) => raw.slice(prefix.length));
    },
    getOwnPropertyDescriptor(target, property) {
      if (typeof property === 'string') {
        const value = backing.getItem(prefix + property);
        if (value !== null) {
          return { value, writable: true, enumerable: true, configurable: true };
        }
      }
      return Reflect.getOwnPropertyDescriptor(target, property);
    },
  };
}

/**
 * Wrap a storage with the prefix, exposing unprefixed keys to the app.
 * @param backing - Real storage the data is written to.
 * @param prefix - Prefix owned by this namespace.
 * @returns Storage-compatible proxy that only sees `prefix`-ed keys.
 */
function createNamespacedStorage(backing: Storage, prefix: string): WrappedStorage {
  const target =
    typeof Storage === 'undefined'
      ? ({} as Storage)
      : (Object.create(Storage.prototype) as Storage);
  const handler = createStorageHandler(backing, prefix, storageMethods(backing, prefix));
  const proxy = new Proxy(target, handler) as WrappedStorage;
  proxy[RAW_STORAGE] = backing;
  return proxy;
}

/**
 * Build an IDBFactory that prefixes every database name and strips the prefix
 * from `databases()` results.
 * @param raw - Untouched factory the requests are delegated to.
 * @param prefix - Prefix owned by this namespace.
 * @returns Wrapped factory with the same request semantics.
 */
function createNamespacedFactory(raw: IDBFactory, prefix: string): WrappedFactory {
  const wrapped = Object.create(raw) as WrappedFactory;
  wrapped.open = (name: string, version?: number): IDBOpenDBRequest =>
    version === undefined ? raw.open(prefix + name) : raw.open(prefix + name, version);
  wrapped.deleteDatabase = (name: string): IDBOpenDBRequest => raw.deleteDatabase(prefix + name);
  wrapped.cmp = (first: unknown, second: unknown): number => raw.cmp(first, second);
  if (typeof raw.databases === 'function') {
    wrapped.databases = async (): Promise<IDBDatabaseInfo[]> => {
      const databases = await raw.databases();
      return databases
        .filter(
          (database): database is IDBDatabaseInfo & { name: string } =>
            typeof database.name === 'string' && database.name.startsWith(prefix),
        )
        .map((database) => ({ ...database, name: database.name.slice(prefix.length) }));
    };
  }
  wrapped[RAW_FACTORY] = raw;
  wrapped[FACTORY_PREFIX] = prefix;
  return wrapped;
}

/**
 * Replace a window's indexedDB factory behind a namespaced wrapper.
 *
 * `indexedDB` is a WebIDL readonly attribute, so the browser exposes it as a
 * getter-only accessor on the prototype: module code runs strict, so a plain
 * assignment throws. Defining an own property shadows the accessor instead.
 * @param win - Window to patch in place.
 * @param factory - Namespaced factory to expose.
 */
function defineIndexedDb(win: StorageNamespaceWindow, factory: IDBFactory): void {
  Object.defineProperty(win, 'indexedDB', {
    value: factory,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/**
 * Isolate a window's storage under one demo namespace.
 *
 * Wraps `indexedDB.open` / `indexedDB.deleteDatabase` so every database name is
 * prefixed, rewrites `indexedDB.databases()` to list only this namespace with
 * the prefix stripped, and replaces `localStorage` with a proxy that reads and
 * writes only prefixed keys. Unprefixed data is never touched.
 * @param prefix - Namespace prefix, `od-demo-<scenarioId>-`.
 * @param win - Window (or window-like object) to patch in place.
 */
export function installStorageNamespace(prefix: string, win: StorageNamespaceWindow): void {
  const factory = win.indexedDB as WrappedFactory;
  if (factory?.[FACTORY_PREFIX] !== prefix) {
    const namespaced = createNamespacedFactory(factory?.[RAW_FACTORY] ?? win.indexedDB, prefix);
    defineIndexedDb(win, namespaced);
  }

  const storage = win.localStorage as WrappedStorage;
  const backing = storage?.[RAW_STORAGE] ?? storage;
  Object.defineProperty(win, 'localStorage', {
    value: createNamespacedStorage(backing, prefix),
    configurable: true,
  });
}

/**
 * Resolve the raw factory behind a possibly wrapped one.
 * @param factory - Factory taken from the window.
 * @returns The untouched factory.
 */
function rawFactory(factory: IDBFactory): IDBFactory {
  return (factory as WrappedFactory)[RAW_FACTORY] ?? factory;
}

/**
 * Resolve the raw storage behind a possibly wrapped one.
 * @param storage - Storage taken from the window.
 * @returns The untouched storage.
 */
function rawStorage(storage: Storage): Storage {
  return (storage as WrappedStorage)[RAW_STORAGE] ?? storage;
}

/**
 * Delete only the databases and localStorage keys under one prefix.
 *
 * Safe to call without a prior install and safe to call twice: everything
 * outside the prefix is left alone.
 * @param prefix - Namespace prefix, `od-demo-<scenarioId>-`.
 * @param win - Window (or window-like object) holding the storage.
 * @returns Resolves once every prefixed database has been deleted.
 */
export async function resetNamespace(
  prefix: string,
  win: StorageNamespaceWindow,
): Promise<void> {
  const storage = rawStorage(win.localStorage);
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const raw = storage.key(index);
    if (raw !== null && raw.startsWith(prefix)) keys.push(raw);
  }
  for (const key of keys) storage.removeItem(key);

  const factory = rawFactory(win.indexedDB);
  if (typeof factory.databases !== 'function') return;
  const databases = await factory.databases();
  for (const database of databases) {
    if (typeof database.name === 'string' && database.name.startsWith(prefix)) {
      await new Promise<void>((resolve, reject) => {
        const request = factory.deleteDatabase(database.name as string);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
        request.onblocked = () => resolve();
      });
    }
  }
}
