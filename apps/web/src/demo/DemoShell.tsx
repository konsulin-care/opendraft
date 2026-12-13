/**
 * Shell for one in-browser demo scenario (`/@demo/<scenarioId>/<inner path>`).
 *
 * Booting happens before any app module loads: the shell resolves the scenario,
 * optionally restarts it (`?restart=1`, then the flag is stripped from the URL),
 * runs {@link bootDemo} to install the storage namespace, gitstub and fetch
 * interceptor, and installs the navigation adapter so history and anchors stay
 * under the scenario prefix. Only then does it render the demo bar and the
 * shared route switch with the inner app path.
 */

import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { Gitstub } from '../gitstub';
import type { BootedDemo, BootDemoOptions, DemoBootWindow } from './boot';
import { bootDemo } from './boot';
import { parseDemoPath } from './base-path';
import type { DemoPath } from './base-path';
import type { DemoNavigationWindow } from './navigation';
import { installDemoNavigation } from './navigation';
import { getScenario } from './scenarios';
import type { Scenario } from './scenarios/types';
import { DemoBanner } from './DemoBanner';
import { RouteLoading, RouteSwitch } from '../route-switch';

/** History method signature the demo window has to expose. */
type HistoryMethod = (data: unknown, unused: string, url?: string | URL | null) => void;

/** Window subset the demo shell needs. */
export interface DemoShellWindow extends DemoBootWindow {
  /** Location of the demo page, including search and a reload hook. */
  location: {
    /** Absolute page URL. */
    href: string;
    /** Origin of the page. */
    origin?: string;
    /** Current pathname. */
    pathname: string;
    /** Current query string. */
    search?: string;
    /** Reload the page. */
    reload(): void;
  };
  /** History whose calls the navigation adapter rewrites. */
  history: { pushState: HistoryMethod; replaceState: HistoryMethod };
  /** Document the navigation adapter attaches its click listener to. */
  document: Pick<Document, 'addEventListener' | 'removeEventListener'>;
}

/** Boot implementation injected by tests; defaults to {@link bootDemo}. */
export type DemoBootFn = (
  scenarioId: string,
  win: DemoBootWindow,
  options?: BootDemoOptions,
) => Promise<BootedDemo>;

/** Props accepted by {@link DemoShell}. */
export interface DemoShellProps {
  /** Pathname to boot; defaults to the current browser location. */
  pathname?: string;
  /** Query string to inspect; defaults to the current browser location. */
  search?: string;
  /** Boot implementation; defaults to {@link bootDemo}. */
  boot?: DemoBootFn;
  /** Window the scenario runs in; defaults to the global window. */
  win?: DemoShellWindow;
  /** Reload hook handed to the demo bar; defaults to `location.reload()`. */
  reload?: () => void;
}

/** Read the demo window behind the global one. */
function currentWindow(): DemoShellWindow {
  return window as unknown as DemoShellWindow;
}

/**
 * Check whether the query string asks for a restart.
 * @param search - Query string, with or without the leading `?`.
 * @returns True when `restart=1` is present.
 */
export function isRestart(search: string): boolean {
  return new URLSearchParams(search).get('restart') === '1';
}

/**
 * Remove the `restart` flag from a query string, keeping the other parameters.
 * @param search - Query string, with or without the leading `?`.
 * @returns The query string without `restart`, prefixed with `?` when non-empty.
 */
export function stripRestart(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('restart');
  const next = params.toString();
  return next === '' ? '' : `?${next}`;
}

/**
 * Rewrite the current history entry without the restart flag.
 * @param win - Demo window whose URL is cleaned.
 * @param pathname - Current pathname.
 * @param search - Current query string.
 */
function clearRestart(win: DemoShellWindow, pathname: string, search: string): void {
  const cleaned = stripRestart(search);
  if (cleaned === search) return;
  win.history.replaceState(null, '', `${pathname}${cleaned}`);
}

/** Notice shown for a scenario id that is not in the registry. */
function NotFound({ scenarioId }: { scenarioId: string }) {
  return (
    <main className="demo-not-found">
      <h1>Scenario not found</h1>
      <p>The demo scenario “{scenarioId}” does not exist.</p>
      <a href="/@demo">Back to the demo scenarios</a>
    </main>
  );
}

/** Scenario-related values derived from one parsed demo path. */
interface ResolvedScenario {
  /** Registered scenario, or undefined when the id is unknown. */
  scenario?: Scenario;
  /** Scenario id from the URL, empty outside a scenario. */
  scenarioId: string;
  /** App path inside the scenario. */
  innerPath: string;
  /** URL prefix of the scenario. */
  base: string;
}

function resolveScenario(parsed: DemoPath | null): ResolvedScenario {
  if (parsed?.kind !== 'scenario') {
    return { scenarioId: '', innerPath: '/', base: '' };
  }
  return {
    scenario: getScenario(parsed.scenarioId),
    scenarioId: parsed.scenarioId,
    innerPath: parsed.innerPath,
    base: parsed.base,
  };
}

/** Inputs of the scenario boot hook. */
interface BootArgs {
  /** Scenario to boot, or undefined for unknown ids. */
  scenario?: Scenario;
  /** Scenario URL base. */
  base: string;
  /** Current pathname. */
  pathname: string;
  /** Current query string. */
  search: string;
  /** Demo window the scenario runs in. */
  win: DemoShellWindow;
  /** Boot implementation. */
  boot: DemoBootFn;
}

/** State the boot hook exposes to the shell. */
interface ScenarioBootState {
  /** Booted demo, null while booting. */
  booted: BootedDemo | null;
  /** True when the boot rejected. */
  failed: boolean;
  /** Ref to the persona select opened by auth links. */
  switcherRef: RefObject<HTMLSelectElement | null>;
}

/** State setters and ref the scenario bootstrap needs. */
interface ScenarioBootHooks {
  /** Setter for the booted demo. */
  setBooted: (demo: BootedDemo | null) => void;
  /** Setter for the failure flag. */
  setFailed: (failed: boolean) => void;
  /** Ref to the persona select opened by auth links. */
  switcherRef: RefObject<HTMLSelectElement | null>;
}

function runScenarioBoot(
  { scenario, base, pathname, search, win, boot }: BootArgs,
  { setBooted, setFailed, switcherRef }: ScenarioBootHooks,
): () => void {
  if (!scenario) return () => undefined;

  let cancelled = false;
  let demo: BootedDemo | undefined;
  let uninstallNavigation: (() => void) | undefined;
  const restart = isRestart(search);
  setBooted(null);
  setFailed(false);
  if (restart) clearRestart(win, pathname, search);

  void boot(scenario.id, win, { restart }).then(
    (result) => {
      if (cancelled) {
        result.uninstall();
        return;
      }
      demo = result;
      uninstallNavigation = installDemoNavigation(
        base,
        win as unknown as DemoNavigationWindow,
        { onAuthLink: () => switcherRef.current?.focus() },
      );
      setBooted(result);
    },
    (error: unknown) => {
      console.error('demo boot failed:', error);
      if (!cancelled) setFailed(true);
    },
  );

  return () => {
    cancelled = true;
    uninstallNavigation?.();
    demo?.uninstall();
  };
}

/**
 * Boot the scenario and install demo navigation for as long as it is active.
 * @param args - Scenario, URL parts, window and boot implementation.
 * @returns The booted demo, failure flag and persona switcher ref.
 */
function useScenarioBoot({
  scenario,
  base,
  pathname,
  search,
  win,
  boot,
}: BootArgs): ScenarioBootState {
  const [booted, setBooted] = useState<BootedDemo | null>(null);
  const [failed, setFailed] = useState(false);
  const switcherRef = useRef<HTMLSelectElement | null>(null);

  useEffect(
    () =>
      runScenarioBoot(
        { scenario, base, pathname, search, win, boot },
        { setBooted, setFailed, switcherRef },
      ),
    [base, boot, pathname, scenario, search, win],
  );

  return { booted, failed, switcherRef };
}

/**
 * Render one demo scenario behind its boot sequence.
 *
 * @param props - Pathname, query string and optional boot/window overrides.
 * @returns The booting indicator, a not-found notice, or the demo bar plus the
 *          app route for the inner path.
 */
export function DemoShell({
  pathname,
  search,
  boot = bootDemo,
  win,
  reload,
}: DemoShellProps): ReactNode {
  const shell = win ?? currentWindow();
  const currentPath = pathname ?? shell.location.pathname;
  const currentSearch = search ?? shell.location.search ?? '';
  const parsed = parseDemoPath(currentPath);
  const resolved = resolveScenario(parsed);
  const { booted, failed, switcherRef } = useScenarioBoot({
    scenario: resolved.scenario,
    base: resolved.base,
    pathname: currentPath,
    search: currentSearch,
    win: shell,
    boot,
  });

  if (parsed === null || parsed.kind === 'index') return null;
  if (!resolved.scenario) return <NotFound scenarioId={resolved.scenarioId} />;
  if (failed) return <NotFound scenarioId={resolved.scenarioId} />;
  if (!booted) return <RouteLoading />;

  return (
    <>
      <DemoBanner
        title={resolved.scenario.title}
        gitstub={booted.gitstub as Pick<Gitstub, 'state'>}
        reload={reload}
        switcherRef={switcherRef}
      />
      <RouteSwitch pathname={resolved.innerPath} />
    </>
  );
}

export default DemoShell;
