/**
 * Always-visible demo bar.
 *
 * States which scenario is running, what it is for (goal), which friction it
 * demonstrates and that nothing reaches GitHub. The persona is locked to the
 * scenario's player: the bar names it with a one-line permission legend instead
 * of offering a switcher. A disclosure lists the scenario's same-group siblings
 * so a reviewer can jump between related demos, the Guide button reopens the
 * spotlight tour, and Restart (`?restart=1`, clearing only this scenario's
 * storage namespace) and Exit (back to the `/@demo` index) stay available.
 */

import type { RefObject } from 'react';
import { FRICTION_LABELS } from './scenarios/types';
import type { Scenario } from './scenarios/types';

/** Display label and permission line of each locked demo persona. */
const PERSONA_ROLES: Record<string, { label: string; permission: string }> = {
  'demo-maintainer': { label: 'Maintainer', permission: 'Maintainer can merge and tag.' },
  'demo-contributor': {
    label: 'Contributor',
    permission: 'Contributor can open a pull request.',
  },
  'demo-outsider': { label: 'Outsider', permission: 'Outsider is read-only and must fork.' },
};

/** Props accepted by {@link DemoBanner}. */
export interface DemoBannerProps {
  /** Scenario the bar describes. */
  scenario: Scenario;
  /** Sibling scenarios of the same group offered by the switcher. */
  siblings: Scenario[];
  /** Ref to the locked persona indicator, focused when an auth link is clicked. */
  personaRef?: RefObject<HTMLElement | null>;
  /** Called by the Guide button to reopen the spotlight tour. */
  onShowGuide?: () => void;
}

/** Props of the sibling scenario disclosure. */
interface SiblingLinksProps {
  /** Scenarios to link to. */
  siblings: Scenario[];
}

/**
 * Render the disclosure listing the scenario's same-group siblings.
 * @param props - Sibling scenarios to link to.
 * @returns The details element, or null when there are no siblings.
 */
function SiblingLinks({ siblings }: SiblingLinksProps) {
  if (siblings.length === 0) return null;
  return (
    <details className="demo-banner-siblings">
      <summary>Switch scenario</summary>
      <ul className="demo-banner-sibling-list">
        {siblings.map((sibling) => (
          <li key={sibling.id}>
            <a className="demo-banner-sibling" href={`/@demo/${sibling.id}${sibling.startPath}`}>
              {sibling.title}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Props of the locked persona indicator. */
interface PersonaIndicatorProps {
  /** Login of the scenario's player. */
  persona: string;
  /** Ref focused when an auth link is clicked. */
  personaRef?: RefObject<HTMLElement | null>;
}

/**
 * Render the locked persona with its one-line permission legend.
 * @param props - Persona login and the ref auth links focus.
 * @returns The non-interactive persona indicator.
 */
function PersonaIndicator({ persona, personaRef }: PersonaIndicatorProps) {
  const role = PERSONA_ROLES[persona] ?? { label: persona, permission: '' };
  return (
    <span
      className="demo-banner-persona"
      tabIndex={-1}
      ref={(node) => {
        if (personaRef) personaRef.current = node;
      }}
    >
      <span className="demo-banner-persona-label">{role.label}</span>
      <span className="demo-banner-persona-permission">{role.permission}</span>
    </span>
  );
}

/**
 * Render the demo bar with goal, friction badge, locked persona, Guide,
 * sibling scenario links, Restart and Exit.
 * @param props - Scenario, siblings, persona ref and show-guide handler.
 * @returns The demo bar.
 */
export function DemoBanner({
  scenario,
  siblings,
  personaRef,
  onShowGuide,
}: DemoBannerProps) {
  return (
    <div
      className="demo-banner"
      data-testid="demo-banner"
      role="region"
      aria-label="Demo controls"
    >
      <span className="demo-banner-title">
        Demo: {scenario.title} — nothing is saved to GitHub
      </span>
      <span className="demo-banner-goal">{scenario.goal}</span>
      <span className={`demo-friction demo-friction-${scenario.friction}`}>
        {FRICTION_LABELS[scenario.friction]}
      </span>
      <PersonaIndicator persona={scenario.persona} personaRef={personaRef} />
      <button type="button" className="demo-banner-guide" onClick={() => onShowGuide?.()}>
        Guide
      </button>
      <SiblingLinks siblings={siblings} />
      <a className="demo-banner-restart" href="?restart=1">
        Restart
      </a>
      <a className="demo-banner-exit" href="/@demo">
        Exit
      </a>
    </div>
  );
}

export default DemoBanner;
