// @vitest-environment jsdom
/**
 * Demo shell and banner tests.
 *
 * The shell resolves a scenario, boots it, then renders the demo bar plus the
 * shared route switch for the inner app path: repository paths reach the
 * reader, every other inner path reaches the editor. The bar always names the
 * scenario, states that nothing is saved and locks the persona to the
 * scenario's player with the goal and friction badge.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryFS } from '@opendraft/git';
import { createGitstub } from '../gitstub';
import { DemoShell } from './DemoShell';
import type { DemoBootFn } from './DemoShell';
import { getScenario } from './scenarios';
import { FRICTION_LABELS } from './scenarios/types';
import { seedScenario } from './scenarios/seed-scenario';
import { TOUR_SEEN_KEY } from './tour-state';

vi.mock('../App.js', () => ({
  default: () => <div data-testid="app" />,
}));

vi.mock('../reader/ReaderPage.js', () => ({
  ReaderPage: (props: { route: { owner: string; repo: string } }) => (
    <div
      data-testid="reader-page"
      data-owner={props.route.owner}
      data-repo={props.route.repo}
    >
      <div data-testid="reader-shell" />
    </div>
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
 * Build a boot function over a memory gitstub and seed the scenario.
 * @param scenarioId - Scenario to seed into the gitstub.
 * @returns The injected boot function and its gitstub.
 */
function makeBoot(scenarioId = SCENARIO_ID): TestBoot {
  const gitstub = createGitstub({ fs: new MemoryFS() });
  const scenario = getScenario(scenarioId);
  if (!scenario) throw new Error(`missing ${scenarioId} scenario`);
  const seeded = seedScenario(gitstub, scenario);

  const boot: DemoBootFn = async () => {
    await seeded;
    return { gitstub, uninstall: () => undefined };
  };
  return { boot, gitstub };
}

/**
 * Render the shell for one inner path of a scenario.
 * @param boot - Boot implementation handed to the shell.
 * @param inner - App path inside the scenario.
 * @param scenarioId - Scenario id the URL names.
 * @param search - Query string of the demo URL.
 * @returns The testing-library render result.
 */
function renderShell(
  boot: DemoBootFn,
  inner = '',
  scenarioId = SCENARIO_ID,
  search = '',
) {
  return render(
    <DemoShell pathname={`/@demo/${scenarioId}${inner}`} search={search} boot={boot} />,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
});

describe('DemoShell routing', () => {
  it('renders the reader for an inner repository path after boot', async () => {
    const { boot } = makeBoot();
    renderShell(boot, '/demo-lab/paper');

    const page = await screen.findByTestId('reader-page');
    expect(page).toHaveAttribute('data-owner', 'demo-lab');
    expect(page).toHaveAttribute('data-repo', 'paper');
    expect(screen.queryByTestId('app')).toBeNull();
  });

  it('renders the editor for any other inner path after boot', async () => {
    const { boot } = makeBoot();
    renderShell(boot, '/editor-only');

    expect(await screen.findByTestId('app')).toBeInTheDocument();
    expect(screen.queryByTestId('reader-page')).toBeNull();
  });
});

describe('DemoShell startPath redirect', () => {
  it('replaces the history entry with the scenario startPath for a bare URL', async () => {
    const { boot } = makeBoot('contributor-submit');
    const spyBoot = vi.fn<DemoBootFn>(boot);
    const replace = vi.spyOn(window.history, 'replaceState');
    const push = vi.spyOn(window.history, 'pushState');

    renderShell(spyBoot, '', 'contributor-submit', '?manuscript=paper');

    const page = await screen.findByTestId('reader-page');
    expect(page).toHaveAttribute('data-owner', 'demo-lab');
    expect(page).toHaveAttribute('data-repo', 'paper');
    expect(window.location.pathname).toBe('/@demo/contributor-submit/demo-lab/paper');
    expect(window.location.search).toBe('?manuscript=paper');
    expect(replace).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(spyBoot).toHaveBeenCalledTimes(1);
  });

  it('renders an explicit inner path without replacing history', async () => {
    const { boot } = makeBoot('contributor-submit');
    const replace = vi.spyOn(window.history, 'replaceState');

    renderShell(boot, '/demo-lab/paper', 'contributor-submit');

    const page = await screen.findByTestId('reader-page');
    expect(page).toHaveAttribute('data-repo', 'paper');
    expect(replace).not.toHaveBeenCalled();
  });

  it('keeps the editor at the bare URL when the namespace holds an active project', async () => {
    const { boot } = makeBoot('contributor-submit');
    window.localStorage.setItem(
      'od-demo-contributor-submit-opendraft:active-project',
      'suggestion-project',
    );
    const replace = vi.spyOn(window.history, 'replaceState');

    renderShell(boot, '', 'contributor-submit');

    expect(await screen.findByTestId('app')).toBeInTheDocument();
    expect(screen.queryByTestId('reader-page')).toBeNull();
    expect(replace).not.toHaveBeenCalled();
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

    render(<DemoShell pathname="/@demo/nope/" search="" boot={boot} />);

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
    renderShell(boot, '/demo-lab/paper');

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

  it('shows the goal, friction badge and locked persona instead of a switcher', async () => {
    const scenario = getScenario(SCENARIO_ID);
    if (!scenario) throw new Error('missing reader-public scenario');
    const { boot } = makeBoot();
    renderShell(boot, '/demo-lab/paper');

    const banner = await screen.findByTestId('demo-banner');
    expect(within(banner).getByText(scenario.goal)).toBeInTheDocument();
    expect(within(banner).getByText(FRICTION_LABELS[scenario.friction])).toBeInTheDocument();
    expect(within(banner).getByText('Outsider')).toBeInTheDocument();
    expect(within(banner).queryByRole('combobox')).toBeNull();
    expect(await screen.findByTestId('reader-page')).toBeInTheDocument();
  });
});

describe('Demo tour', () => {
  const firstNote = getScenario(SCENARIO_ID)?.steps[0]?.note as string;

  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());

  it('auto-opens on the first visit showing the first step note', async () => {
    const { boot } = makeBoot();
    renderShell(boot, '/demo-lab/paper');

    const tour = await screen.findByTestId('demo-tour');
    expect(tour).toHaveTextContent(firstNote);
    expect(within(tour).getByTestId('demo-tour-card')).toHaveTextContent('1 of');
  });

  it('closes on Skip, marks the tour seen and does not auto-open on remount', async () => {
    const { boot } = makeBoot();
    const { unmount } = renderShell(boot, '/demo-lab/paper');
    await screen.findByTestId('demo-tour');

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByTestId('demo-tour')).toBeNull();
    expect(window.localStorage.getItem(TOUR_SEEN_KEY)).toBe('1');

    unmount();
    renderShell(boot, '/demo-lab/paper');
    await screen.findByTestId('reader-page');
    expect(screen.queryByTestId('demo-tour')).toBeNull();
  });

  it('reopens the tour at step 1 from the Guide button', async () => {
    window.localStorage.setItem(TOUR_SEEN_KEY, '1');
    const { boot } = makeBoot();
    renderShell(boot, '/demo-lab/paper');
    await screen.findByTestId('reader-page');
    expect(screen.queryByTestId('demo-tour')).toBeNull();

    const banner = screen.getByTestId('demo-banner');
    fireEvent.click(within(banner).getByRole('button', { name: /guide/i }));

    const tour = await screen.findByTestId('demo-tour');
    expect(tour).toHaveTextContent(firstNote);
    expect(within(tour).getByTestId('demo-tour-card')).toHaveTextContent('1 of');
  });
});
