// @vitest-environment jsdom
/**
 * Demo boot guards: one scenario owns one storage namespace, seeds once,
 * keeps its state across reloads and only clears its own data on restart.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { BootedDemo } from './boot';
import { bootDemo, storagePrefixFor } from './boot';
import { resumeScenarioDraft } from './resume-draft';
import { getScenario } from './scenarios';

vi.mock('./resume-draft', () => ({
  resumeScenarioDraft: vi.fn(async () => null),
}));

const resumeMock = vi.mocked(resumeScenarioDraft);

const SCENARIO_ID = 'reader-public';
const OTHER_PREFIX = 'od-demo-reader-tag-';

/** Untouched localStorage captured before any boot patches it. */
let backing: Storage;

/** Untouched IndexedDB factory captured before any boot patches it. */
let rawFactory: IDBFactory;

/** Put a fresh database factory and a clean storage behind the window. */
function resetWindow(): void {
  rawFactory = new IDBFactory();
  Object.defineProperty(window, 'indexedDB', {
    value: rawFactory,
    configurable: true,
    writable: true,
  });
}

/** List the raw (still prefixed) database names behind the window. */
async function rawDatabaseNames(): Promise<string[]> {
  const databases = await rawFactory.databases();
  return databases.map((database) => database.name ?? '');
}

beforeEach(() => {
  backing = window.localStorage;
  resetWindow();
  resumeMock.mockReset();
  resumeMock.mockResolvedValue(null);
});

afterEach(() => {
  Object.defineProperty(window, 'localStorage', {
    value: backing,
    configurable: true,
    writable: true,
  });
  backing.clear();
});

describe('bootDemo seeding', () => {
  it('seeds on the first boot and reuses the persisted state on the next', async () => {
    const scenario = getScenario(SCENARIO_ID);
    expect(scenario).toBeDefined();

    const first: BootedDemo = await bootDemo(SCENARIO_ID, window);
    first.uninstall();
    expect(await first.gitstub.repos.has('demo-lab', 'paper')).toBe(true);
    expect((await first.gitstub.state.load()).activePersona).toBe(scenario?.persona);

    // A reload must not overwrite what the user did in the scenario.
    await first.gitstub.state.update((state) => {
      state.flags = { ...state.flags, visited: true };
    });

    const second: BootedDemo = await bootDemo(SCENARIO_ID, window);
    second.uninstall();
    expect((await second.gitstub.state.load()).flags).toEqual({
      ...(scenario?.flags ?? {}),
      visited: true,
    });
  });
});

describe('bootDemo restart isolation', () => {
  it('clears only its own namespace and reseeds on restart', async () => {
    const scenario = getScenario(SCENARIO_ID);
    const prefix = storagePrefixFor(SCENARIO_ID);

    const first: BootedDemo = await bootDemo(SCENARIO_ID, window);
    first.uninstall();
    window.localStorage.setItem('scenario-key', 'value');
    backing.setItem(`${OTHER_PREFIX}other-key`, 'other');
    backing.setItem('real-key', 'real');
    await first.gitstub.state.update((state) => {
      state.flags = { ...state.flags, visited: true };
    });
    expect(await rawDatabaseNames()).toEqual(
      expect.arrayContaining([`${prefix}od-git-gitstub`]),
    );

    const restarted: BootedDemo = await bootDemo(SCENARIO_ID, window, { restart: true });
    restarted.uninstall();

    expect((await restarted.gitstub.state.load()).flags).toEqual(scenario?.flags ?? {});
    expect(window.localStorage.getItem('scenario-key')).toBeNull();
    expect(backing.getItem(`${OTHER_PREFIX}other-key`)).toBe('other');
    expect(backing.getItem('real-key')).toBe('real');
    expect(await rawDatabaseNames()).toEqual(
      expect.arrayContaining([`${prefix}od-git-gitstub`]),
    );
  });
});

describe('bootDemo resume draft flag', () => {
  it('skips resuming when the scenario has no resumeDraft flag', async () => {
    const booted = await bootDemo(SCENARIO_ID, window);
    booted.uninstall();
    expect(resumeMock).not.toHaveBeenCalled();
  });

  it('resumes the scenario draft when flags.resumeDraft is true', async () => {
    const scenario = getScenario('update-conflict');
    const booted = await bootDemo('update-conflict', window);
    booted.uninstall();
    expect(resumeMock).toHaveBeenCalledTimes(1);
    expect(resumeMock).toHaveBeenCalledWith(scenario, { storage: window.localStorage });
  });
});

describe('bootDemo session', () => {
  it('answers /@api/auth/session with the scenario persona after boot', async () => {
    const scenario = getScenario(SCENARIO_ID);
    const booted = await bootDemo(SCENARIO_ID, window);
    try {
      const response = await window.fetch('/@api/auth/session');
      expect(response.status).toBe(200);
      const session = (await response.json()) as { login: string };
      expect(session.login).toBe(scenario?.persona);
    } finally {
      booted.uninstall();
    }
  });
});
