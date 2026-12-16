/**
 * Shell for one in-browser demo scenario (`/@demo/<scenarioId>/<inner path>`).
 *
 * Boot happens before any app module loads: run {@link bootDemo} to install the
 * storage namespace, gitstub and fetch interceptor, install the navigation
 * adapter under the scenario prefix, then render the demo bar, the inner route
 * and, on the first visit of a scenario, the spotlight tour.
 */

import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { BootedDemo, BootDemoOptions, DemoBootWindow } from './boot';
import { bootDemo, storagePrefixFor } from './boot';
import { parseDemoPath } from './base-path';
import type { DemoPath } from './base-path';
import type { DemoNavigationWindow } from './navigation';
import { installDemoNavigation } from './navigation';
import { getScenario, SCENARIOS } from './scenarios';
import type { Scenario } from './scenarios/types';
import { DemoBanner } from './DemoBanner';
import { DemoTour } from './DemoTour';
import { isTourSeen, markTourSeen } from './tour-state';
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

/** localStorage key under which the editor stores the active project id. */
const ACTIVE_PROJECT_KEY = 'opendraft:active-project';

/**
 * Resolve the inner app path a scenario entry renders.
 * @param win - Window providing the demo's namespaced localStorage.
 * @param scenarioId - Scenario id whose active project is checked for a bare root.
 * @param scenario - Resolved scenario, or undefined when unknown.
 * @param innerPath - Inner path parsed from the scenario URL.
 * @returns The scenario startPath for a bare root without an active project.
 */
function effectiveInnerPath(
  win: DemoShellWindow,
  scenarioId: string,
  scenario: Scenario | undefined,
  innerPath: string,
): string {
  if (!scenario || scenario.startPath === '/' || innerPath !== '/') return innerPath;
  try {
    const key = `${storagePrefixFor(scenarioId)}${ACTIVE_PROJECT_KEY}`;
    if (win.localStorage.getItem(key) !== null) return innerPath;
  } catch {
    return scenario.startPath;
  }
  return scenario.startPath;
}

/** Render the notice shown instead of a demo that cannot run. */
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
  scenario?: Scenario;
  scenarioId: string;
  innerPath: string;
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
  scenario?: Scenario;
  route: { base: string; pathname: string; search: string; redirect?: string };
  win: DemoShellWindow;
  boot: DemoBootFn;
}

/** State setters and persona ref owned by the hook that runs the boot. */
interface ScenarioBootSetters {
  setBooted: (demo: BootedDemo | null) => void;
  setFailed: (failed: boolean) => void;
  switcherRef: RefObject<HTMLElement | null>;
}

/** Run the boot sequence of one scenario, returning its cleanup. */
function runScenarioBoot(args: ScenarioBoot & ScenarioBootSetters): () => void {
  const { scenario, route, boot, win, setBooted, setFailed, switcherRef } = args;
  const { base, pathname, search, redirect } = route;
  if (!scenario) return () => undefined;

  let cancelled = false;
  let demo: BootedDemo | undefined;
  let uninstallNavigation: (() => void) | undefined;
  const restart = isRestart(search);
  setBooted(null);
  setFailed(false);
  const cleaned = stripRestart(search);
  if (redirect !== undefined || cleaned !== search) {
    win.history.replaceState(null, '', `${redirect ?? pathname}${cleaned}`);
  }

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
    (error: unknown) => { console.error('demo boot failed:', error); if (!cancelled) setFailed(true); },
  );

  return () => {
    cancelled = true;
    uninstallNavigation?.();
    demo?.uninstall();
  };
}

/** Boot the scenario and install demo navigation while it is active. */
function useScenarioBoot(args: ScenarioBoot): {
  booted: BootedDemo | null;
  failed: boolean;
  switcherRef: RefObject<HTMLElement | null>;
} {
  const { base, pathname, search, redirect } = args.route;
  const { boot, scenario, win } = args;
  const [booted, setBooted] = useState<BootedDemo | null>(null);
  const [failed, setFailed] = useState(false);
  const switcherRef = useRef<HTMLElement | null>(null);

  // Deps stay scalar: `route` is a fresh object on every render.
  useEffect(
    () => runScenarioBoot({ ...args, setBooted, setFailed, switcherRef }),
    [base, boot, pathname, redirect, scenario, search, win],
  );

  return { booted, failed, switcherRef };
}

/** Track the tour overlay and auto-open it once per scenario. */
function useTour(
  booted: BootedDemo | null,
  scenario: Scenario | undefined,
): { tourOpen: boolean; setTourOpen: (open: boolean) => void } {
  const [tourOpen, setTourOpen] = useState(false);

  useEffect(() => {
    if (!booted || !scenario) return;
    if (!isTourSeen()) setTourOpen(true);
  }, [booted, scenario]);

  return { tourOpen, setTourOpen };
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
}: DemoShellProps): ReactNode {
  const shell = win ?? (window as unknown as DemoShellWindow);
  const currentPath = pathname ?? shell.location.pathname;
  const currentSearch = search ?? shell.location.search ?? '';
  const parsed = parseDemoPath(currentPath);
  const resolved = resolveScenario(parsed);
  const innerPath = effectiveInnerPath(shell, resolved.scenarioId, resolved.scenario, resolved.innerPath);
  const redirect = innerPath === resolved.innerPath ? undefined : `${resolved.base}${innerPath}`;
  const { booted, failed, switcherRef } = useScenarioBoot({
    scenario: resolved.scenario,
    route: { base: resolved.base, pathname: currentPath, search: currentSearch, redirect },
    win: shell,
    boot,
  });
  const { tourOpen, setTourOpen } = useTour(booted, resolved.scenario);

  if (parsed === null || parsed.kind === 'index') return null;
  if (!resolved.scenario) return <DemoNotice kind="not-found" id={resolved.scenarioId} />;
  if (failed) return <DemoNotice kind="boot-failed" />;
  if (!booted) return <RouteLoading />;

  const scenario = resolved.scenario;
  const siblings = SCENARIOS.filter(
    (candidate) => candidate.group === scenario.group && candidate.id !== scenario.id,
  );
  const closeTour = (): void => { markTourSeen(); setTourOpen(false); };

  return (
    <>
      <DemoBanner
        scenario={scenario}
        siblings={siblings}
        personaRef={switcherRef}
        onShowGuide={() => setTourOpen(true)}
      />
      <RouteSwitch pathname={innerPath} />
      {tourOpen ? <DemoTour steps={scenario.steps} onClose={closeTour} /> : null}
    </>
  );
}

export default DemoShell;
