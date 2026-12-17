/**
 * Spotlight tour overlay for a demo scenario.
 *
 * One step at a time: finds the element whose `data-testid` matches the step's
 * `target`, positions a spotlight rectangle over its bounding box and shows a
 * card with the step note, an optional expectation, progress text and
 * Back/Next/Finish/Skip controls. The backdrop and spotlight keep
 * `pointer-events: none` so the visitor can click the highlighted control while
 * the card stays visible. A step whose target is missing from the document is
 * skipped automatically, or polled for up to `waitFor` milliseconds when set.
 * Pressing Next or Finish runs the step's declared `action.click` first.
 *
 * Progress is persisted across navigation: the tour resumes at the stored step
 * (or the first step when the stored index is out of range) and clears the
 * stored index on finish, skip or close.
 */

import { useCallback, useEffect, useState } from 'react';
import type { DemoTourStep } from './scenarios/types';
import { useSpotlightRect } from './tour-spotlight';
import type { SpotlightRect } from './tour-spotlight';
import { clearTourStep, readTourStep, writeTourStep } from './tour-state';

/** Props accepted by {@link DemoTour}. */
export interface DemoTourProps {
  /** Steps to walk through, in order. */
  steps: DemoTourStep[];
  /** Called when the tour finishes or is skipped. */
  onClose: () => void;
}

/** Props of the tour's step card. */
interface TourCardProps {
  /** Step the card describes. */
  step: DemoTourStep;
  /** Zero-based index of the current step. */
  index: number;
  /** Total number of steps. */
  total: number;
  /** Whether the current step is the last one. */
  last: boolean;
  /** Move back one step. */
  onBack: () => void;
  /** Move forward one step. */
  onNext: () => void;
  /** Finish or skip the tour. */
  onClose: () => void;
}

/**
 * Resolve the valid starting step index from persisted progress.
 * @param total - Number of available steps.
 * @returns The stored index when in range, otherwise 0.
 */
function initialIndex(total: number): number {
  const stored = readTourStep();
  return Number.isInteger(stored) && stored >= 0 && stored < total ? stored : 0;
}

/**
 * Render the tour's step card with note, expectation and controls.
 * @param props - Step, position and navigation handlers.
 * @returns The interactive card.
 */
function TourCard({ step, index, total, last, onBack, onNext, onClose }: TourCardProps) {
  return (
    <div
      className="demo-tour-card"
      data-testid="demo-tour-card"
      role="dialog"
      aria-label="Demo tour"
      style={{ pointerEvents: 'auto' }}
    >
      <p className="demo-tour-note">{step.note}</p>
      {step.expect ? <p className="demo-tour-expect">{step.expect}</p> : null}
      <p className="demo-tour-progress" data-testid="demo-tour-progress">
        {`${index + 1} of ${total}`}
      </p>
      <div className="demo-tour-actions">
        <button
          type="button"
          className="demo-tour-button"
          onClick={onBack}
          disabled={index === 0}
        >
          Back
        </button>
        <button type="button" className="demo-tour-button" onClick={onNext}>
          {last ? 'Finish' : 'Next'}
        </button>
        <button type="button" className="demo-tour-skip" onClick={onClose}>
          Skip
        </button>
      </div>
    </div>
  );
}

/**
 * Render the spotlight rectangle over the current target.
 * @param props - Box of the highlighted element.
 * @returns The non-interactive spotlight.
 */
function Spotlight({ rect }: { rect: SpotlightRect | null }) {
  return (
    <div
      className="demo-tour-spotlight"
      data-testid="demo-tour-spotlight"
      style={{
        pointerEvents: 'none',
        left: `${rect?.left ?? 0}px`,
        top: `${rect?.top ?? 0}px`,
        width: `${rect?.width ?? 0}px`,
        height: `${rect?.height ?? 0}px`,
      }}
    />
  );
}

/**
 * Render the spotlight tour at the current step.
 * @param props - Steps and the close handler.
 * @returns The tour overlay, or null when there are no steps.
 */
export function DemoTour({ steps, onClose }: DemoTourProps) {
  const [index, setIndex] = useState(() => initialIndex(steps.length));

  useEffect(() => {
    if (index < steps.length) writeTourStep(index);
  }, [index, steps.length]);

  const close = useCallback((): void => {
    clearTourStep();
    onClose();
  }, [onClose]);

  const step: DemoTourStep | undefined = steps[index];
  const rect = useSpotlightRect({ step, index, total: steps.length, setIndex, onClose: close });
  if (!step) return null;

  const advance = (): void => {
    const last = index === steps.length - 1;
    if (step.action) {
      const element = document.querySelector(`[data-testid="${step.action.click}"]`);
      if (last) clearTourStep();
      else writeTourStep(index + 1);
      if (element instanceof HTMLElement) element.click();
    }
    if (last) close();
    else setIndex(index + 1);
  };

  return (
    <div
      className="demo-tour"
      data-testid="demo-tour"
      style={{ pointerEvents: 'none' }}
    >
      <div className="demo-tour-backdrop" style={{ pointerEvents: 'none' }} />
      <Spotlight rect={rect} />
      <TourCard
        step={step}
        index={index}
        total={steps.length}
        last={index === steps.length - 1}
        onBack={() => setIndex(index - 1)}
        onNext={advance}
        onClose={close}
      />
    </div>
  );
}

export default DemoTour;
