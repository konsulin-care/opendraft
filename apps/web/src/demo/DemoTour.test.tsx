// @vitest-environment jsdom
/**
 * DemoTour tests: the spotlight tour shows one step's note at a time, moves
 * with Next/Back, finishes on the last step, positions the spotlight over the
 * step's target without blocking clicks on it, skips a step whose target is
 * missing, polls for a late target while waitFor is set, times out a target
 * that never appears, runs an action click before advancing, closes on Skip,
 * resumes at a stored step, persists step changes and clears progress on
 * finish, skip or close.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { DemoTour } from './DemoTour';
import type { DemoTourStep } from './scenarios/types';
import { readTourStep, writeTourStep } from './tour-state';

/** Rectangles the stubbed `getBoundingClientRect` returns per testid. */
const RECTS: Record<string, DOMRect> = {
  first: rect(20, 10, 100, 30),
  second: rect(40, 80, 120, 40),
  late: rect(50, 60, 80, 20),
};

/**
 * Build a DOMRect-shaped box for the layout stub.
 * @param left - Left offset in px.
 * @param top - Top offset in px.
 * @param width - Width in px.
 * @param height - Height in px.
 * @returns A DOMRect with the given box.
 */
function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left, top, width, height,
    right: left + width, bottom: top + height, x: left, y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

/** Steps whose targets all exist on the fake page below. */
const STEPS: DemoTourStep[] = [
  { target: 'first', note: 'Step one note.', expect: 'Step one expectation.' },
  { target: 'second', note: 'Step two note.' },
  { target: 'first', note: 'Step three note.' },
];

/** Props captured by the latest render of the tour. */
interface PageOptions {
  steps?: DemoTourStep[];
  onClose?: () => void;
  onTargetClick?: () => void;
}

/**
 * Render a fake page with the tour's target elements plus the tour itself.
 * @param options - Steps, close handler and target click handler.
 * @returns The render result and the close spy.
 */
function renderPage(options: PageOptions = {}) {
  const onClose = options.onClose ?? vi.fn();
  render(
    <>
      <button data-testid="first" onClick={options.onTargetClick}>
        First target
      </button>
      <div data-testid="second" />
      <DemoTour steps={options.steps ?? STEPS} onClose={onClose} />
    </>,
  );
  return { onClose };
}

/**
 * Read the tour card element.
 * @returns The tour card.
 */
function card(): HTMLElement {
  return screen.getByTestId('demo-tour-card');
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return RECTS[this.dataset.testid ?? ''] ?? rect(0, 0, 0, 0);
    },
  );
});

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('DemoTour steps', () => {
  it('shows the note and progress, moves with Next and Back, and finishes on the last step', () => {
    const { onClose } = renderPage();

    expect(card()).toHaveTextContent('Step one note.');
    expect(card()).toHaveTextContent('Step one expectation.');
    expect(card()).toHaveTextContent('1 of 3');
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(card()).toHaveTextContent('Step two note.');
    expect(card()).toHaveTextContent('2 of 3');

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(card()).toHaveTextContent('Step one note.');

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(card()).toHaveTextContent('Step three note.');
    expect(card()).toHaveTextContent('3 of 3');

    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('clicks a declared action target when Next is pressed before moving on', () => {
    const onTargetClick = vi.fn();
    renderPage({
      steps: [
        { target: 'first', note: 'Action note.', action: { click: 'first' } },
        { target: 'second', note: 'After action note.' },
      ],
      onTargetClick,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(onTargetClick).toHaveBeenCalledTimes(1);
    expect(card()).toHaveTextContent('After action note.');
  });
});

describe('DemoTour progress persistence', () => {
  it('resumes at the stored step index and persists each step change', () => {
    writeTourStep(1);
    renderPage();

    expect(card()).toHaveTextContent('Step two note.');
    expect(card()).toHaveTextContent('2 of 3');
    expect(readTourStep()).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(card()).toHaveTextContent('Step three note.');
    expect(readTourStep()).toBe(2);
  });

  it('clears progress on finish, skip and close so the next mount starts at the first step', () => {
    writeTourStep(1);
    const first = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(readTourStep()).toBe(0);
    expect(first.onClose).toHaveBeenCalledTimes(1);
    cleanup();

    writeTourStep(1);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(readTourStep()).toBe(0);
    cleanup();

    renderPage();
    expect(card()).toHaveTextContent('Step one note.');
    expect(card()).toHaveTextContent('1 of 3');
  });

  it('opens at the first step when the stored index is beyond the step list', () => {
    writeTourStep(9);
    renderPage();

    expect(card()).toHaveTextContent('Step one note.');
    expect(card()).toHaveTextContent('1 of 3');
  });
});

describe('DemoTour spotlight', () => {
  it('positions the spotlight over the target and lets clicks reach the page', () => {
    const onTargetClick = vi.fn();
    renderPage({ onTargetClick });

    const spotlight = screen.getByTestId('demo-tour-spotlight');
    expect(spotlight).toHaveStyle({
      left: '20px',
      top: '10px',
      width: '100px',
      height: '30px',
    });
    expect(spotlight).toHaveStyle({ pointerEvents: 'none' });
    expect(screen.getByTestId('demo-tour')).toHaveStyle({ pointerEvents: 'none' });
    expect(card()).toHaveStyle({ pointerEvents: 'auto' });

    fireEvent.click(screen.getByRole('button', { name: 'First target' }));
    expect(onTargetClick).toHaveBeenCalledTimes(1);
    expect(card()).toBeInTheDocument();
  });

  it('skips a step whose target is missing and closes on Skip', () => {
    const { onClose } = renderPage({
      steps: [
        { target: 'not-in-the-page', note: 'Missing target note.' },
        { target: 'second', note: 'Reachable note.' },
      ],
    });

    expect(card()).toHaveTextContent('Reachable note.');
    expect(card()).not.toHaveTextContent('Missing target note.');

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('DemoTour waitFor', () => {
  it('shows its note and spotlight once a late target appears while waitFor is set', async () => {
    renderPage({
      steps: [{ target: 'late', note: 'Late target note.', waitFor: 500 }],
    });

    const late = document.createElement('div');
    late.dataset.testid = 'late';
    document.body.appendChild(late);

    try {
      await waitFor(() => {
        expect(screen.getByTestId('demo-tour-spotlight')).toHaveStyle({
          left: '50px',
          top: '60px',
          width: '80px',
          height: '20px',
        });
      });
      expect(card()).toHaveTextContent('Late target note.');
    } finally {
      late.remove();
    }
  });

  it('skips a step after its waitFor timeout when the target never appears', async () => {
    renderPage({
      steps: [
        { target: 'never-appears', note: 'Never note.', waitFor: 60 },
        { target: 'second', note: 'Reachable note.' },
      ],
    });

    await waitFor(
      () => {
        expect(card()).toHaveTextContent('Reachable note.');
      },
      { timeout: 1000 },
    );
    expect(card()).not.toHaveTextContent('Never note.');
  });
});
