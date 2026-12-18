/**
 * Demo URL helpers.
 *
 * Every app route works relative to the SPA root, so a scenario hosted under
 * `/@demo/<scenarioId>/<inner path>` must be translated both ways: strip the
 * demo prefix to get the app path, and re-add it when the app navigates. The
 * parser also feeds the boot code that decides whether a page is a demo at all.
 */

/** URL prefix of the in-browser demo. */
const DEMO_PREFIX = '/@demo';

/** Shape every valid scenario id has to match. */
const SCENARIO_ID = /^[a-z0-9-]+$/;

/** Parsed `/@demo` location: the scenario index. */
export interface DemoIndexPath {
  /** Discriminates the index from a running scenario. */
  kind: 'index';
}

/** Parsed `/@demo/<scenarioId>/...` location. */
export interface DemoScenarioPath {
  /** Discriminates a scenario from the index. */
  kind: 'scenario';
  /** Scenario id taken from the URL. */
  scenarioId: string;
  /** URL prefix of the scenario, `/@demo/<scenarioId>`. */
  base: string;
  /** App path inside the scenario, always starting with `/`. */
  innerPath: string;
}

/** Result of parsing a pathname. */
export type DemoPath = DemoIndexPath | DemoScenarioPath;

/** Window subset the path helpers read. */
export interface AppLocationWindow {
  /** Document location whose pathname is translated. */
  location: { pathname: string };
}

/**
 * Check whether a path already belongs to the demo namespace.
 *
 * The demo index (`/@demo`, `/@demo/`) counts as the namespace, as does any
 * path below it. Paths already in the namespace must never be prefixed with a
 * scenario base again.
 *
 * @param path - Pathname to test.
 * @returns True when the path is the demo index or below it.
 */
export function isDemoPath(path: string): boolean {
  return path === DEMO_PREFIX || path.startsWith(`${DEMO_PREFIX}/`);
}

/**
 * Parse a pathname into the demo index, a scenario, or nothing.
 *
 * `/@demo` and `/@demo/` are the index. `/@demo/<scenarioId>` and
 * `/@demo/<scenarioId>/<inner>` are a scenario, with `innerPath` defaulting to
 * `/` when the URL stops at the id. Anything else, including a scenario id that
 * does not match `^[a-z0-9-]+$`, yields `null`.
 *
 * @param pathname - Pathname to parse.
 * @returns The parsed demo path or `null` when the pathname is not a demo URL.
 */
export function parseDemoPath(pathname: string): DemoPath | null {
  if (pathname === DEMO_PREFIX || pathname === `${DEMO_PREFIX}/`) {
    return { kind: 'index' };
  }
  if (!isDemoPath(pathname)) return null;

  const rest = pathname.slice(DEMO_PREFIX.length + 1);
  const slash = rest.indexOf('/');
  const scenarioId = slash === -1 ? rest : rest.slice(0, slash);
  if (!SCENARIO_ID.test(scenarioId)) return null;

  const innerPath = slash === -1 ? '/' : rest.slice(slash) || '/';
  return { kind: 'scenario', scenarioId, base: `${DEMO_PREFIX}/${scenarioId}`, innerPath };
}

/**
 * Resolve the app pathname the current page should render.
 *
 * Inside a scenario this is the path under `/@demo/<scenarioId>`; everywhere
 * else, including the demo index, it is the plain pathname.
 *
 * @param win - Window whose location is translated.
 * @returns The app pathname for the current location.
 */
export function appPathname(win: AppLocationWindow): string {
  const parsed = parseDemoPath(win.location.pathname);
  return parsed?.kind === 'scenario' ? parsed.innerPath : win.location.pathname;
}

/**
 * Re-add the scenario base to an app path.
 *
 * Inside a scenario every app path is prefixed with `/@demo/<scenarioId>` once,
 * so history and anchor navigation stay inside the demo. Paths that already
 * carry the base, and every path outside a scenario, are returned unchanged.
 *
 * @param path - App path to make absolute.
 * @param win - Window whose location identifies the scenario.
 * @returns The path to navigate to.
 */
export function withAppBase(path: string, win: AppLocationWindow): string {
  if (isDemoPath(path)) return path;
  const parsed = parseDemoPath(win.location.pathname);
  if (parsed?.kind !== 'scenario') return path;
  if (path === parsed.base || path.startsWith(`${parsed.base}/`)) return path;

  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${parsed.base}${suffix}`;
}
