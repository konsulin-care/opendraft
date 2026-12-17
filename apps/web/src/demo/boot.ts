/**
 * Boot one in-browser demo scenario.
 *
 * A demo page must not touch storage before the isolation patch is in place, so
 * the shell calls {@link bootDemo} first and only then loads the app modules.
 * The boot sequence is:
 *
 * 1. optionally clear the scenario namespace when `restart` is set;
 * 2. install the storage namespace (`od-demo-<scenarioId>-`);
 * 3. open the gitstub LightningFS, which now lands in that namespace;
 * 4. seed the scenario only when `state.json` is absent, so reloads keep the
 *    personas, pulls and repositories the user left behind;
 * 5. create gitstub and install the fetch interceptor.
 */

// isomorphic-git and lightning-fs read and write through a global `Buffer`,
// which browsers do not provide; the polyfill must run before git loads.
import '../github/buffer-polyfill';
import { openProjectFs } from '@opendraft/git';
import type { Gitstub } from '../gitstub';
import { createGitstub } from '../gitstub';
import type { GitstubRepoFs } from '../gitstub';
import { installFetchInterceptor } from '../gitstub/interceptor';
import { STATE_PATH } from '../gitstub/state';
import { getScenario } from './scenarios';
import { seedScenario } from './scenarios/seed-scenario';
import type { StorageNamespaceWindow } from './storage-namespace';
import { installStorageNamespace, resetNamespace } from './storage-namespace';

/** Prefix every demo namespace starts with. */
const PREFIX = 'od-demo-';

/** Database name the gitstub LightningFS is opened with. */
const GITSTUB_DB = 'gitstub';

/** Promise filesystem subset used to probe the state document. */
interface BootFs {
  /** LightningFS promise API. */
  promises: {
    /** Read a file as UTF-8 text. */
    readFile(path: string, encoding: 'utf8'): Promise<string>;
  };
}

/** Window subset the boot needs. */
export interface DemoBootWindow extends StorageNamespaceWindow {
  /** Fetch replaced by the gitstub interceptor. */
  fetch: typeof fetch;
  /** Location used to resolve intercepted request URLs. */
  location?: { href: string };
}

/** Options accepted by {@link bootDemo}. */
export interface BootDemoOptions {
  /** Clear the scenario namespace before booting, then seed again. */
  restart?: boolean;
}

/** Everything a booted demo exposes to the shell. */
export interface BootedDemo {
  /** Gitstub instance serving the scenario. */
  gitstub: Gitstub;
  /** Restore the original fetch; the rest of the window stays patched. */
  uninstall: () => void;
}

/**
 * Build the storage prefix of one scenario.
 * @param scenarioId - Scenario id from `/@demo/<id>`.
 * @returns Prefix such as `od-demo-reader-public-`.
 */
export function storagePrefixFor(scenarioId: string): string {
  return `${PREFIX}${scenarioId}-`;
}

/**
 * Check whether the gitstub state document already exists.
 * @param fs - LightningFS instance of the scenario.
 * @returns True when a previous boot persisted the state.
 */
async function hasState(fs: BootFs): Promise<boolean> {
  try {
    await fs.promises.readFile(STATE_PATH, 'utf8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Boot one demo scenario into a window.
 *
 * Installs the storage namespace, opens the gitstub LightningFS (through
 * `@opendraft/git`, the only package that depends on lightning-fs), seeds the
 * scenario only when no state document exists (or after a restart cleared the
 * namespace), creates gitstub and installs the fetch interceptor.
 *
 * @param scenarioId - Scenario id from `/@demo/<id>`.
 * @param win - Window the demo runs in.
 * @param options - Boot options, `restart` clears the namespace first.
 * @returns The gitstub serving the scenario and the fetch uninstall function.
 * @throws Error when no scenario has that id.
 */
export async function bootDemo(
  scenarioId: string,
  win: DemoBootWindow,
  options: BootDemoOptions = {},
): Promise<BootedDemo> {
  const scenario = getScenario(scenarioId);
  if (!scenario) throw new Error(`Unknown demo scenario: ${scenarioId}`);

  const prefix = storagePrefixFor(scenarioId);
  if (options.restart) await resetNamespace(prefix, win);
  installStorageNamespace(prefix, win);

  const fs = openProjectFs(GITSTUB_DB) as unknown as GitstubRepoFs;
  const gitstub = createGitstub({ fs });
  if (options.restart || !(await hasState(fs as unknown as BootFs))) {
    await seedScenario(gitstub, scenario);
  }

  const uninstall = installFetchInterceptor(win, gitstub);
  if (scenario.flags?.resumeDraft) {
    const { resumeScenarioDraft } = await import('./resume-draft');
    await resumeScenarioDraft(scenario, { storage: win.localStorage });
  }
  return { gitstub, uninstall };
}
