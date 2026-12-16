/**
 * Spotlight tour overlay for a demo scenario.
 *
 * One step at a time: finds the element whose `data-testid` matches the step's
 * `target`, positions a spotlight rectangle over its bounding box and shows a
 * card with the step note, an optional expectation, progress text and
 * Back/Next/Finish/Skip controls. The backdrop and spotlight keep
 * `pointer-events: none` so the visitor can click the highlighted control while
 * the card stays visible. A step whose target is missing from the document is
 * skipped automatically instead of throwing.
 */

import { useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { DemoTourStep } from './scenarios/types';

/** Props accepted by {@link DemoTour}. */
export interface DemoTourProps {
  /** Steps to walk through, in order. */
  steps: DemoTourStep[];
  /** Called when the tour finishes or is skipped. */
  onClose: () => void;
}

/** Box of the highlighted element in viewport pixels. */
interface SpotlightRect {
  /** Top edge in px. */
  top: number;
  /** Left edge in px. */
  left: number;
  /** Width in px. */
  width: number;
  /** Height in px. */
  height: number;
}

/**
 * Measure the element a step points at.
 * @param target - `data-testid` value of the element to highlight.
 * @returns The element's box, or null when no such element exists yet.
 */
function measure(target: string): SpotlightRect | null {
  const element = document.querySelector(`[data-testid="${target}"]`);
  if (!element) return null;
  const box = element.getBoundingClientRect();
  return { top: box.top, left: box.left, width: box.width, height: box.height };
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

/** Inputs of the spotlight measuring hook. */
interface SpotlightInput {
  /** Current step, or undefined when spent. */
  step: DemoTourStep | undefined;
  /** Zero-based index of the current step. */
  index: number;
  /** Total number of steps. */
  total: number;
  /** Setter that advances past a step with a missing target. */
  setIndex: Dispatch<SetStateAction<number>>;
  /** Called when the tour ends or a step cannot be found. */
  onClose: () => void;
}

/**
 * Track the highlighted element's box for the current step, skipping steps
 * whose target is missing and closing once none remain.
 * @param input - Step, position, index setter and close handler.
 * @returns The current box, or null before the target is measured.
 */
function useSpotlightRect({ step, index, total, setIndex, onClose }: SpotlightInput): SpotlightRect | null {
  const [rect, setRect] = useState<SpotlightRect | null>(null);

  useEffect(() => {
    if (!step) {
      onClose();
      return;
    }
    const update = (): void => {
      const next = measure(step.target);
      if (next) {
        setRect(next);
        return;
      }
      if (index + 1 < total) setIndex(index + 1);
      else onClose();
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [index, setIndex, step, total, onClose]);

  return rect;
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
  const [index, setIndex] = useState(0);
  const step: DemoTourStep | undefined = steps[index];
  const rect = useSpotlightRect({ step, index, total: steps.length, setIndex, onClose });
  if (!step) return null;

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
        onNext={() => (index === steps.length - 1 ? onClose() : setIndex(index + 1))}
        onClose={onClose}
      />
    </div>
  );
}

export default DemoTour;
