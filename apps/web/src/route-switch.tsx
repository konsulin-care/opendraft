/**
 * Route switch shared by the plain app and the in-browser demo.
 *
 * The reader is a read-only page served from its own chunk, so a repository
 * URL renders `ReaderPage` and every other URL renders the editor `App`. Both
 * chunks load lazily behind a status indicator.
 */

import { lazy, Suspense } from 'react';
import { LoaderCircle } from 'lucide-react';
import { parseReaderRoute } from './reader/route.js';

const App = lazy(() => import('./App.js'));

const ReaderPage = lazy(() =>
  import('./reader/ReaderPage.js').then((module) => ({
    default: module.ReaderPage,
  })),
);

/**
 * Centered, accessible status indicator shown while a route chunk loads.
 * @returns The loading status element.
 */
export function RouteLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      data-testid="route-loading"
      className="flex min-h-screen items-center justify-center"
    >
      <LoaderCircle
        aria-hidden="true"
        className="h-6 w-6 animate-spin motion-reduce:animate-none"
      />
    </div>
  );
}

/** Props accepted by {@link RouteSwitch}. */
export interface RouteSwitchProps {
  /** Pathname to route on; defaults to the current browser location. */
  pathname?: string;
}

/**
 * Render the reader for reader URLs, otherwise the editor app.
 *
 * @param props - Optional pathname override, primarily for tests and demos.
 * @returns The reader page when the path parses as a repository route, else App.
 */
export function RouteSwitch({ pathname = window.location.pathname }: RouteSwitchProps) {
  const route = parseReaderRoute(pathname);
  return (
    <Suspense fallback={<RouteLoading />}>
      {route ? <ReaderPage route={route} /> : <App />}
    </Suspense>
  );
}

export default RouteSwitch;
