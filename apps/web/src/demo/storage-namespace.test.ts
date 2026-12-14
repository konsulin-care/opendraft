// @vitest-environment jsdom
/**
 * Storage namespace guards: a demo scenario may only ever see its own
 * IndexedDB databases and localStorage keys.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { StorageNamespaceWindow } from './storage-namespace';
import { installStorageNamespace, resetNamespace } from './storage-namespace';

const PREFIX = 'od-demo-reader-public-';
const OTHER_PREFIX = 'od-demo-reader-tag-';

/** Minimal window stub backed by a real jsdom localStorage. */
function makeWindow(factory: IDBFactory = new IDBFactory()): StorageNamespaceWindow {
  return { indexedDB: factory, localStorage: window.localStorage };
}

/**
 * Build a window stub shaped like a real browser: `indexedDB` is a getter-only
 * accessor on the prototype, so a strict-mode assignment to it throws. Module
 * code runs strict, which is why a plain stub never caught the bug.
 * @param raw - Untouched factory the accessor returns.
 * @returns Window stub whose `indexedDB` cannot be assigned.
 */
function makeBrowserShapedWindow(raw: IDBFactory): StorageNamespaceWindow {
  const prototype = {
    get indexedDB(): IDBFactory {
      return raw;
    },
  };
  const win = Object.create(prototype) as StorageNamespaceWindow;
  win.localStorage = window.localStorage;
  return win;
}

/** Wait for an open/delete request to settle. */
function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Create a database through an unwrapped factory and close it again. */
async function createRawDatabase(factory: IDBFactory, name: string): Promise<void> {
  const database = await settle(factory.open(name));
  database.close();
}

/** List raw database names, unfiltered. */
async function rawDatabaseNames(factory: IDBFactory): Promise<string[]> {
  const databases = await factory.databases();
  return databases.map((database) => database.name ?? '');
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
});

describe('installStorageNamespace indexedDB', () => {
  it('prefixes open and deleteDatabase and strips the prefix from databases()', async () => {
    const raw = new IDBFactory();
    const win = makeWindow(raw);
    installStorageNamespace(PREFIX, win);

    const opened = await settle(win.indexedDB.open('drafts'));
    opened.close();
    await createRawDatabase(raw, 'unrelated');

    expect(await rawDatabaseNames(raw)).toEqual(
      expect.arrayContaining([`${PREFIX}drafts`, 'unrelated']),
    );
    expect(await rawDatabaseNames(raw)).not.toContain('drafts');

    const listed = await win.indexedDB.databases();
    expect(listed.map((database) => database.name)).toEqual(['drafts']);

    await settle(win.indexedDB.deleteDatabase('drafts'));
    expect(await rawDatabaseNames(raw)).not.toContain(`${PREFIX}drafts`);
    // Unprefixed `drafts` was never created nor deleted.
    expect(await rawDatabaseNames(raw)).toContain('unrelated');

    await settle(win.indexedDB.deleteDatabase('unrelated'));
    expect(await rawDatabaseNames(raw)).toContain('unrelated');
  });

  it('lists only databases under the installed prefix', async () => {
    const raw = new IDBFactory();
    await createRawDatabase(raw, `${PREFIX}one`);
    await createRawDatabase(raw, `${PREFIX}two`);
    await createRawDatabase(raw, `${OTHER_PREFIX}three`);
    await createRawDatabase(raw, 'opendraft');

    const win = makeWindow(raw);
    installStorageNamespace(PREFIX, win);

    const names = (await win.indexedDB.databases()).map((database) => database.name);
    expect(names.sort()).toEqual(['one', 'two']);
  });
});

describe('installStorageNamespace browser-shaped window', () => {
  it('replaces a getter-only indexedDB accessor without throwing', () => {
    const raw = new IDBFactory();
    const win = makeBrowserShapedWindow(raw);

    expect(() => installStorageNamespace(PREFIX, win)).not.toThrow();
  });

  it('prefixes open and deleteDatabase through the replaced accessor', async () => {
    const raw = new IDBFactory();
    const win = makeBrowserShapedWindow(raw);
    installStorageNamespace(PREFIX, win);

    const opened = await settle(win.indexedDB.open('drafts'));
    opened.close();
    expect(await rawDatabaseNames(raw)).toContain(`${PREFIX}drafts`);
    expect(await rawDatabaseNames(raw)).not.toContain('drafts');

    await settle(win.indexedDB.deleteDatabase('drafts'));
    expect(await rawDatabaseNames(raw)).not.toContain(`${PREFIX}drafts`);
  });
});

describe('installStorageNamespace localStorage', () => {
  it('reads and writes only prefixed keys', () => {
    const win = makeWindow();
    window.localStorage.setItem('draft', 'real');
    window.localStorage.setItem('theme', 'dark');

    installStorageNamespace(PREFIX, win);

    win.localStorage.setItem('draft', 'demo');
    expect(win.localStorage.getItem('draft')).toBe('demo');
    expect(window.localStorage.getItem('draft')).toBe('real');
    expect(window.localStorage.getItem(`${PREFIX}draft`)).toBe('demo');

    expect(win.localStorage.length).toBe(1);
    expect(win.localStorage.key(0)).toBe('draft');
    expect(win.localStorage.key(1)).toBeNull();

    win.localStorage.removeItem('draft');
    expect(win.localStorage.getItem('draft')).toBeNull();
    expect(window.localStorage.getItem('draft')).toBe('real');
    expect(window.localStorage.getItem(`${PREFIX}draft`)).toBeNull();

    win.localStorage.setItem('one', '1');
    win.localStorage.setItem('two', '2');
    win.localStorage.clear();
    expect(win.localStorage.length).toBe(0);
    expect(window.localStorage.getItem('draft')).toBe('real');
    expect(window.localStorage.getItem('theme')).toBe('dark');
  });
});

describe('resetNamespace', () => {
  it('deletes only that prefix databases and keys', async () => {
    const raw = new IDBFactory();
    await createRawDatabase(raw, `${PREFIX}mine`);
    await createRawDatabase(raw, `${OTHER_PREFIX}theirs`);
    await createRawDatabase(raw, 'opendraft');
    window.localStorage.setItem(`${PREFIX}mine`, '1');
    window.localStorage.setItem(`${OTHER_PREFIX}theirs`, '2');
    window.localStorage.setItem('draft', 'real');

    const win = makeWindow(raw);
    installStorageNamespace(PREFIX, win);
    await resetNamespace(PREFIX, win);

    const names = await rawDatabaseNames(raw);
    expect(names).not.toContain(`${PREFIX}mine`);
    expect(names).toContain(`${OTHER_PREFIX}theirs`);
    expect(names).toContain('opendraft');

    expect(window.localStorage.getItem(`${PREFIX}mine`)).toBeNull();
    expect(window.localStorage.getItem(`${OTHER_PREFIX}theirs`)).toBe('2');
    expect(window.localStorage.getItem('draft')).toBe('real');
  });

  it('works without a prior install', async () => {
    const raw = new IDBFactory();
    await createRawDatabase(raw, `${PREFIX}mine`);
    window.localStorage.setItem(`${PREFIX}mine`, '1');
    window.localStorage.setItem('draft', 'real');

    await resetNamespace(PREFIX, makeWindow(raw));

    expect(await rawDatabaseNames(raw)).not.toContain(`${PREFIX}mine`);
    expect(window.localStorage.getItem(`${PREFIX}mine`)).toBeNull();
    expect(window.localStorage.getItem('draft')).toBe('real');
  });
});
