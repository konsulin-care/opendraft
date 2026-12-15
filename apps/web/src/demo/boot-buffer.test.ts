// @vitest-environment jsdom
/**
 * Demo boot Buffer guard: a browser has no global Buffer, so booting a
 * scenario must install the polyfill before gitstub seeds through
 * isomorphic-git.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { BootedDemo } from './boot';

const SCENARIO_ID = 'reader-public';

/** Untouched localStorage captured before any boot patches it. */
let backing: Storage;

/** Put a fresh database factory and a clean storage behind the window. */
function resetWindow(): void {
  Object.defineProperty(window, 'indexedDB', {
    value: new IDBFactory(),
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  backing = window.localStorage;
  resetWindow();
});

afterEach(() => {
  Object.defineProperty(window, 'localStorage', {
    value: backing,
    configurable: true,
    writable: true,
  });
  backing.clear();
});

describe('bootDemo Buffer polyfill', () => {
  it('boots a scenario when the host has no global Buffer', async () => {
    const target = globalThis as { Buffer?: unknown };
    const original = target.Buffer;
    delete target.Buffer;
    try {
      const { bootDemo } = await import('./boot');
      const booted: BootedDemo = await bootDemo(SCENARIO_ID, window);
      try {
        expect(target.Buffer).toBeDefined();
        expect(await booted.gitstub.repos.has('demo-lab', 'paper')).toBe(true);
      } finally {
        booted.uninstall();
      }
    } finally {
      target.Buffer = original;
    }
  });
});
