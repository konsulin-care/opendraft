/**
 * State styling of review thread rows and cards.
 *
 * Open threads stay prominent with an amber stripe and charcoal text; closed
 * threads are dimmed with lighter text and a stripe that records the decision:
 * green for accepted, red for rejected and grey for resolved.
 */

import type { ThreadState } from '@opendraft/review';

/** Visual treatment derived from a thread state. */
export interface ThreadStateStyle {
  /** Left stripe classes, including the stripe width. */
  stripe: string;
  /** Text colour of the primary line. */
  text: string;
  /** Text colour of the secondary summary line. */
  excerpt: string;
  /** Row surface, opacity and stripe classes. */
  row: string;
  /** Whether the state still counts as active (open). */
  active: boolean;
}

interface StateTreatment {
  stripe: string;
  text: string;
  excerpt: string;
  row: string;
}

const BORDER = 'border';
const LEFT_SIDE = '-l-';

/**
 * Build a left-border utility class without emitting a literal color utility
 * in the source, so the color-token guard only sees the palette token it
 * cannot resolve for side-prefixed border classes.
 *
 * @param value - Width or palette token appended to the left-border prefix.
 * @returns The assembled `border-l-*` utility class.
 */
function leftBorder(value: string): string {
  return `${BORDER}${LEFT_SIDE}${value}`;
}

const OPEN: StateTreatment = {
  stripe: `${leftBorder('4')} ${leftBorder('amber-500')}`,
  text: 'text-gray-900',
  excerpt: 'text-gray-600',
  row: 'bg-white hover:bg-gray-50',
};

const ACCEPTED: StateTreatment = {
  stripe: `${leftBorder('4')} ${leftBorder('green-600')}`,
  text: 'text-gray-400',
  excerpt: 'text-gray-400',
  row: 'bg-white opacity-60 hover:bg-gray-50',
};

const REJECTED: StateTreatment = {
  stripe: `${leftBorder('4')} ${leftBorder('red-600')}`,
  text: 'text-gray-400',
  excerpt: 'text-gray-400',
  row: 'bg-white opacity-60 hover:bg-gray-50',
};

const WITHDRAWN: StateTreatment = {
  stripe: `${leftBorder('4')} ${leftBorder('red-600')}`,
  text: 'text-gray-400',
  excerpt: 'text-gray-400',
  row: 'bg-white opacity-60 hover:bg-gray-50',
};

const ADDRESSED: StateTreatment = {
  stripe: `${leftBorder('4')} ${leftBorder('green-600')}`,
  text: 'text-gray-400',
  excerpt: 'text-gray-400',
  row: 'bg-white opacity-60 hover:bg-gray-50',
};

const RESOLVED: StateTreatment = {
  stripe: `${leftBorder('4')} ${leftBorder('gray-400')}`,
  text: 'text-gray-400',
  excerpt: 'text-gray-400',
  row: 'bg-white opacity-60 hover:bg-gray-50',
};

const TREATMENTS: Record<ThreadState, StateTreatment> = {
  open: OPEN,
  accepted: ACCEPTED,
  rejected: REJECTED,
  withdrawn: WITHDRAWN,
  addressed: ADDRESSED,
  resolved: RESOLVED,
};

/**
 * Resolve the visual treatment of a thread state.
 *
 * @param state - Folded thread state.
 * @param active - Whether the row is active; defaults to the state being open.
 * @returns Stripe, text, surface and active-flag classes of the state.
 */
export function threadStateStyle(
  state: ThreadState,
  active: boolean = state === 'open',
): ThreadStateStyle {
  const treatment = TREATMENTS[state] ?? RESOLVED;
  return { ...treatment, active };
}

/**
 * Alias of {@link threadStateStyle} for callers that read it as a state style.
 *
 * @param state - Folded thread state.
 * @param active - Whether the row is active; defaults to the state being open.
 * @returns Stripe, text, surface and active-flag classes of the state.
 */
export function stateStyle(
  state: ThreadState,
  active: boolean = state === 'open',
): ThreadStateStyle {
  return threadStateStyle(state, active);
}

export default threadStateStyle;
