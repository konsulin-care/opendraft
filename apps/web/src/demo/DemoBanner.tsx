/**
 * Always-visible demo bar.
 *
 * Every scenario page shows which scenario is running, that nothing reaches
 * GitHub, a persona switcher (the fake GitHub account the app acts as),
 * Restart (reload with `?restart=1`, which clears only this scenario's storage
 * namespace) and Exit back to the `/@demo` index.
 */

import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { Gitstub } from '../gitstub';
import { DEFAULT_PERSONAS } from '../gitstub/state';

/** Persona keys offered by the switcher, without the `demo-` prefix. */
export const DEMO_PERSONA_KEYS = ['maintainer', 'contributor', 'outsider'] as const;

/** One persona key such as `maintainer`. */
export type DemoPersonaKey = (typeof DEMO_PERSONA_KEYS)[number];

/** Display label of each persona key. */
const PERSONA_LABELS: Record<DemoPersonaKey, string> = {
  maintainer: 'Maintainer',
  contributor: 'Contributor',
  outsider: 'Outsider',
};

/**
 * Turn a persona key into the gitstub login it switches to.
 * @param key - Persona key, e.g. `contributor`.
 * @returns Login such as `demo-contributor`.
 */
export function personaLogin(key: DemoPersonaKey): string {
  return `demo-${key}`;
}

/** Props accepted by {@link DemoBanner}. */
export interface DemoBannerProps {
  /** Scenario title shown in the bar. */
  title: string;
  /** Gitstub whose persona state the switcher reads and writes. */
  gitstub: Pick<Gitstub, 'state'>;
  /** Reload the page after switching persona; defaults to `location.reload()`. */
  reload?: () => void;
  /** Optional ref to the persona select, focused when a login link is clicked. */
  switcherRef?: RefObject<HTMLSelectElement | null>;
  /** Initial persona login; defaults to the persisted gitstub state. */
  initialPersona?: string;
}

/** Default reload of the current window. */
function defaultReload(): void {
  window.location.reload();
}

/** Props accepted by the persona switcher. */
interface PersonaSwitcherProps {
  /** Selected persona login. */
  persona: string;
  /** Called with the newly chosen login. */
  onChange: (login: string) => void;
  /** Optional ref focused when a login link is clicked. */
  switcherRef?: RefObject<HTMLSelectElement | null>;
}

/**
 * Render the persona dropdown of the demo bar.
 * @param props - Selected login, change handler and optional select ref.
 * @returns The labelled persona select.
 */
function PersonaSwitcher({ persona, onChange, switcherRef }: PersonaSwitcherProps) {
  return (
    <label className="demo-banner-persona">
      Persona
      <select
        ref={switcherRef}
        aria-label="Persona"
        value={persona}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Choose a persona</option>
        {DEMO_PERSONA_KEYS.map((key) => {
          const login = personaLogin(key);
          return (
            <option key={login} value={login}>
              {PERSONA_LABELS[key]} ({DEFAULT_PERSONAS[login]?.name ?? login})
            </option>
          );
        })}
      </select>
    </label>
  );
}

/**
 * Track the selected persona and persist changes in the gitstub state.
 * @param gitstub - Gitstub whose persona state is read and written.
 * @param reload - Called after the new persona is persisted.
 * @param initialPersona - Login shown before the persisted state loads.
 * @returns The selected login and a handler that switches persona.
 */
function useActivePersona(
  gitstub: Pick<Gitstub, 'state'>,
  reload: () => void,
  initialPersona?: string,
): { persona: string; choosePersona: (login: string) => void } {
  const [persona, setPersona] = useState(initialPersona ?? '');

  useEffect(() => {
    let active = true;
    void gitstub.state.load().then((state) => {
      if (active) setPersona(state.activePersona ?? '');
    });
    return () => {
      active = false;
    };
  }, [gitstub]);

  const choosePersona = (login: string): void => {
    setPersona(login);
    void gitstub.state
      .update((state) => {
        state.activePersona = login;
      })
      .then(reload, reload);
  };

  return { persona, choosePersona };
}

/**
 * Render the demo bar with title, persona switcher, Restart and Exit.
 *
 * Switching persona persists the login in the gitstub state document and then
 * reloads, so the app boots as the newly selected account and
 * `/@api/auth/session` answers with that persona.
 *
 * @param props - Scenario title, gitstub, reload hook and switcher ref.
 * @returns The demo bar.
 */
export function DemoBanner({
  title,
  gitstub,
  reload = defaultReload,
  switcherRef,
  initialPersona,
}: DemoBannerProps) {
  const { persona, choosePersona } = useActivePersona(gitstub, reload, initialPersona);

  return (
    <div
      className="demo-banner"
      data-testid="demo-banner"
      role="region"
      aria-label="Demo controls"
    >
      <span className="demo-banner-title">
        Demo: {title} — nothing is saved to GitHub
      </span>
      <PersonaSwitcher
        persona={persona}
        onChange={choosePersona}
        switcherRef={switcherRef}
      />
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
