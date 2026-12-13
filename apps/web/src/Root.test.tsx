// @vitest-environment jsdom
/**
 * Root dispatch tests: reader URLs render the reader page while `/` renders the
 * existing editor app, pending route chunks show the loading indicator, and
 * `/@demo` URLs render the demo pages only while the showcase is enabled.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { Root } from './Root';
import type { ReaderRoute } from './reader/route';

vi.mock('./App.js', () => ({
  default: () => <div data-testid="app" />,
}));

vi.mock('./demo/DemoIndex.js', () => ({
  DemoIndex: () => <div data-testid="demo-index" />,
}));

vi.mock('./demo/DemoShell.js', () => ({
  DemoShell: (props: { pathname?: string }) => (
    <div data-testid="demo-shell" data-pathname={props.pathname} />
  ),
}));

vi.mock('./reader/ReaderPage.js', () => ({
  ReaderPage: (props: { route: ReaderRoute }) => (
    <div
      data-testid="reader-page"
      data-owner={props.route.owner}
      data-repo={props.route.repo}
    />
  ),
}));

afterEach(() => {
  vi.resetModules();
  vi.doUnmock('./App.js');
  vi.unstubAllEnvs();
});

describe('Root routing', () => {
  it('renders the existing App at /', async () => {
    const { findByTestId, queryByTestId } = render(<Root pathname="/" />);
    expect(await findByTestId('app')).toBeDefined();
    expect(queryByTestId('reader-page')).toBeNull();
  });

  it('renders ReaderPage with owner and repo for /konsulin-care/citizen-science', async () => {
    const { findByTestId } = render(
      <Root pathname="/konsulin-care/citizen-science" />,
    );
    const page = await findByTestId('reader-page');
    expect(page.getAttribute('data-owner')).toBe('konsulin-care');
    expect(page.getAttribute('data-repo')).toBe('citizen-science');
  });

  it('shows the route loading status while a route chunk is pending', async () => {
    vi.resetModules();
    vi.doMock('./App.js', () => new Promise(() => undefined));

    const { Root: IsolatedRoot } = await import('./Root');
    const { findByTestId } = render(<IsolatedRoot pathname="/" />);

    const status = await findByTestId('route-loading');
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
  });
});

describe('Root demo showcase', () => {
  it('renders the demo index at /@demo when the showcase is enabled', async () => {
    const { findByTestId, queryByTestId } = render(<Root pathname="/@demo" />);
    expect(await findByTestId('demo-index')).toBeDefined();
    expect(queryByTestId('app')).toBeNull();
    expect(queryByTestId('reader-page')).toBeNull();
  });

  it('renders the demo shell for /@demo/<id>/... when the showcase is enabled', async () => {
    const pathname = '/@demo/reader-public/demo-lab/repo';
    const { findByTestId, queryByTestId } = render(<Root pathname={pathname} />);
    const shell = await findByTestId('demo-shell');
    expect(shell.getAttribute('data-pathname')).toBe(pathname);
    expect(queryByTestId('demo-index')).toBeNull();
    expect(queryByTestId('app')).toBeNull();
  });

  it('renders the not-found notice for /@demo when the showcase is off', async () => {
    vi.stubEnv('VITE_SHOWCASE', 'off');
    const { findByTestId, queryByTestId } = render(
      <Root pathname="/@demo/reader-public" />,
    );
    expect(await findByTestId('showcase-disabled')).toBeDefined();
    expect(queryByTestId('demo-index')).toBeNull();
    expect(queryByTestId('demo-shell')).toBeNull();
    expect(queryByTestId('app')).toBeNull();
  });
});
