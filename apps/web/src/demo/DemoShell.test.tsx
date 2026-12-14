// @vitest-environment jsdom
/**
 * Demo shell and banner tests.
 *
 * The shell resolves a scenario, boots it, then renders the demo bar plus the
 * shared route switch for the inner app path: repository paths reach the
 * reader, every other inner path reaches the editor. The bar always names the
 * scenario and the nothing-is-saved rule, and switching persona changes what
 * the fake `/@api/auth/session` answers.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryFS } from '@opendraft/git';
import { createGitstub } from '../gitstub';
import { installFetchInterceptor } from '../gitstub/interceptor';
import { DemoShell } from './DemoShell';
import type { DemoBootFn } from './DemoShell';
import { getScenario } from './scenarios';
import { seedScenario } from './scenarios/seed-scenario';

vi.mock('../App.js', () => ({
  default: () => <div data-testid="app" />,
}));

vi.mock('../reader/ReaderPage.js', () => ({
  ReaderPage: (props: { route: { owner: string; repo: string } }) => (
    <div
      data-testid="reader-page"
      data-owner={props.route.owner}
      data-repo={props.route.repo}
    />
  ),
}));

/** Scenario every shell test boots. */
const SCENARIO_ID = 'reader-public';

/** Boot result of one test, exposed for assertions. */
interface TestBoot {
  /** Injected boot function. */
  boot: DemoBootFn;
  /** Gitstub serving the scenario. */
  gitstub: ReturnType<typeof createGitstub>;
}

/**
 * Build a boot function over a memory gitstub, seed the scenario and install
 * the fetch interceptor so `/@api` requests reach the fake upstream.
 * @returns The injected boot function and its gitstub.
 */
function makeBoot(): TestBoot {
  const gitstub = createGitstub({ fs: new MemoryFS() });
  const scenario = getScenario(SCENARIO_ID);
  if (!scenario) throw new Error('missing reader-public scenario');
  const seeded = seedScenario(gitstub, scenario);
  const uninstall = installFetchInterceptor(window, gitstub);

  const boot: DemoBootFn = async () => {
    await seeded;
    return { gitstub, uninstall };
  };
  return { boot, gitstub };
}

/**
 * Render the shell for one inner path of the shared scenario.
 * @param boot - Boot implementation handed to the shell.
 * @param inner - App path inside the scenario.
 * @returns The testing-library render result.
 */
function renderShell(boot: DemoBootFn, inner = '') {
  return render(
    <DemoShell
      pathname={`/@demo/${SCENARIO_ID}${inner}`}
      search=""
      boot={boot}
      reload={() => undefined}
    />,
  );
}

/**
 * Read the login the fake `/@api/auth/session` currently answers with.
 * @returns The session login.
 */
async function authSessionLogin(): Promise<string> {
  const response = await fetch(new URL('/@api/auth/session', window.location.href));
  expect(response.status).toBe(200);
  const session = (await response.json()) as { login: string };
  return session.login;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DemoShell routing', () => {
  it('renders the reader for an inner repository path after boot', async () => {
    const { boot } = makeBoot();
    render(
      <DemoShell
        pathname={`/@demo/${SCENARIO_ID}/demo-lab/paper`}
        search=""
        boot={boot}
        reload={() => undefined}
      />,
    );

    const page = await screen.findByTestId('reader-page');
    expect(page).toHaveAttribute('data-owner', 'demo-lab');
    expect(page).toHaveAttribute('data-repo', 'paper');
    expect(screen.queryByTestId('app')).toBeNull();
  });

  it('renders the editor for any other inner path after boot', async () => {
    const { boot } = makeBoot();
    render(
      <DemoShell
        pathname={`/@demo/${SCENARIO_ID}/`}
        search=""
        boot={boot}
        reload={() => undefined}
      />,
    );

    expect(await screen.findByTestId('app')).toBeInTheDocument();
    expect(screen.queryByTestId('reader-page')).toBeNull();
  });
});

describe('DemoShell boot failures', () => {
  it('renders the boot-failed notice when boot rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const boot: DemoBootFn = () => Promise.reject(new Error('storage unavailable'));

    renderShell(boot);

    const notice = await screen.findByTestId('demo-boot-failed');
    expect(notice).toHaveTextContent(/could not start/i);
    expect(notice).toHaveTextContent(/reload/i);
    expect(within(notice).getByRole('link', { name: /back to the demo scenarios/i })).toHaveAttribute(
      'href',
      '/@demo',
    );
    expect(screen.queryByText('Scenario not found')).toBeNull();
  });

  it('renders the not-found notice for an id missing from the registry', () => {
    const boot = vi.fn<DemoBootFn>();

    render(
      <DemoShell
        pathname="/@demo/nope/"
        search=""
        boot={boot}
        reload={() => undefined}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Scenario not found' })).toBeInTheDocument();
    expect(screen.getByText(/“nope” does not exist/)).toBeInTheDocument();
    expect(screen.queryByTestId('demo-boot-failed')).toBeNull();
    expect(boot).not.toHaveBeenCalled();
  });
});

describe('DemoBanner', () => {
  it('always shows the scenario title and the nothing-is-saved notice', async () => {
    const scenario = getScenario(SCENARIO_ID);
    if (!scenario) throw new Error('missing reader-public scenario');
    const { boot } = makeBoot();
    render(
      <DemoShell
        pathname={`/@demo/${SCENARIO_ID}/demo-lab/paper`}
        search=""
        boot={boot}
        reload={() => undefined}
      />,
    );

    const banner = await screen.findByTestId('demo-banner');
    expect(within(banner).getByText(/nothing is saved to GitHub/i)).toBeInTheDocument();
    expect(banner.textContent).toContain(scenario.title);
    expect(within(banner).getByRole('link', { name: /restart/i })).toHaveAttribute(
      'href',
      '?restart=1',
    );
    expect(within(banner).getByRole('link', { name: /exit/i })).toHaveAttribute(
      'href',
      '/@demo',
    );
  });

  it('answers /@api/auth/session with the persona chosen in the switcher', async () => {
    const { boot, gitstub } = makeBoot();
    renderShell(boot);

    const select = (await screen.findByLabelText('Persona')) as HTMLSelectElement;
    await waitFor(() => {
      expect(select.value).toBe('demo-outsider');
    });

    fireEvent.change(select, { target: { value: 'demo-contributor' } });

    await waitFor(async () => {
      expect((await gitstub.state.load()).activePersona).toBe('demo-contributor');
    });

    expect(await authSessionLogin()).toBe('demo-contributor');
  });
});
