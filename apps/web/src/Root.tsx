import { lazy, Suspense } from 'react';
import { parseDemoPath } from './demo/base-path';
import { RouteLoading, RouteSwitch } from './route-switch';
import { isShowcaseEnabled } from './showcase';

const DemoIndex = lazy(() =>
  import('./demo/DemoIndex.js').then((module) => ({
    default: module.DemoIndex,
  })),
);

const DemoShell = lazy(() =>
  import('./demo/DemoShell.js').then((module) => ({
    default: module.DemoShell,
  })),
);

/** Notice rendered for `/@demo` when the showcase build flag is `off`. */
function ShowcaseDisabled() {
  return (
    <main className="showcase-disabled" data-testid="showcase-disabled">
      <h1>Not found</h1>
      <p>This page is not available.</p>
    </main>
  );
}

/** Props for {@link Root}. */
export interface RootProps {
  /** Pathname to route on; defaults to the current browser location. */
  pathname?: string;
}

/**
 * Root dispatcher: render a demo page for `/@demo` URLs when the showcase is
 * enabled, otherwise delegate the reader/editor dispatch unchanged.
 *
 * @param props - Optional pathname override, primarily for tests.
 * @returns The demo index, a demo scenario, a not-found notice, or RouteSwitch.
 */
export function Root({ pathname = window.location.pathname }: RootProps) {
  const demo = parseDemoPath(pathname);

  if (demo !== null) {
    if (!isShowcaseEnabled()) return <ShowcaseDisabled />;
    return (
      <Suspense fallback={<RouteLoading />}>
        {demo.kind === 'index' ? <DemoIndex /> : <DemoShell pathname={pathname} />}
      </Suspense>
    );
  }

  return <RouteSwitch pathname={pathname} />;
}

export default Root;
