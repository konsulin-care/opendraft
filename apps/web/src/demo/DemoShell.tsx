/**
 * Shell for one in-browser demo scenario (`/@demo/<scenarioId>/<inner path>`).
 *
 * Boot happens before any app module loads: resolve the scenario, optionally
 * restart it (`?restart=1`, then the flag is stripped from the URL), run
 * {@link bootDemo} to install the storage namespace, gitstub and fetch
 * interceptor, then install the navigation adapter so history and anchors stay
 * under the scenario prefix. Only then does the demo bar and route switch render.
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

/**
 * Render the notice shown instead of a demo that cannot run: an unknown id, or
 * a registered scenario whose boot rejected. The error stays in the console.
 * @param props - Variant and, for an unknown id, the id from the URL.
 * @returns The notice page.
 */
function DemoNotice({ kind, id }: { kind: 'not-found' | 'boot-failed'; id?: string }) {
  const bootFailed = kind === 'boot-failed';
  const heading = bootFailed ? 'The demo could not start' : 'Scenario not found';
  const detail = bootFailed
    ? 'Reloading the page usually fixes this.'
    : `The demo scenario “${id}” does not exist.`;
  return (
    <main className={`demo-${kind}`} data-testid={`demo-${kind}`}>
      <h1>{heading}</h1>
      <p>{detail}</p>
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

/** Inputs of one scenario boot. */
interface ScenarioBoot {
  /** Scenario to boot, or undefined for unknown ids. */
  scenario?: Scenario;
  /** Scenario URL base, current pathname and current query string. */
  route: { base: string; pathname: string; search: string };
  /** Demo window the scenario runs in. */
  win: DemoShellWindow;
  /** Boot implementation. */
  boot: DemoBootFn;
}

/** State setters and persona ref owned by the hook that runs the boot. */
interface ScenarioBootSetters {
  /** Setter for the booted demo. */
  setBooted: (demo: BootedDemo | null) => void;
  /** Setter for the failure flag. */
  setFailed: (failed: boolean) => void;
  /** Ref to the persona select opened by auth links. */
  switcherRef: RefObject<HTMLSelectElement | null>;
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

/**
 * Run the boot sequence of one scenario.
 * @param boot - Scenario, route, window, boot implementation and setters.
 * @returns Cleanup that cancels the boot and uninstalls navigation.
 */
function runScenarioBoot(args: ScenarioBoot & ScenarioBootSetters): () => void {
  const { scenario, route, boot, win, setBooted, setFailed, switcherRef } = args;
  const { base, pathname, search } = route;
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
 * Boot the scenario and install demo navigation while it is active.
 * @param args - Scenario, route, window, boot implementation and setters.
 * @returns The booted demo, failure flag and persona switcher ref.
 */
function useScenarioBoot(args: ScenarioBoot): ScenarioBootState {
  const { base, pathname, search } = args.route;
  const { boot, scenario, win } = args;
  const [booted, setBooted] = useState<BootedDemo | null>(null);
  const [failed, setFailed] = useState(false);
  const switcherRef = useRef<HTMLSelectElement | null>(null);

  // Deps stay scalar: `route` is a fresh object on every render.
  useEffect(
    () => runScenarioBoot({ ...args, setBooted, setFailed, switcherRef }),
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
    route: { base: resolved.base, pathname: currentPath, search: currentSearch },
    win: shell,
    boot,
  });

  if (parsed === null || parsed.kind === 'index') return null;
  if (!resolved.scenario) {
    return <DemoNotice kind="not-found" id={resolved.scenarioId} />;
  }
  if (failed) return <DemoNotice kind="boot-failed" />;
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
