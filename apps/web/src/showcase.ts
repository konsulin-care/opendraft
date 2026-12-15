/**
 * Build-time showcase flag.
 *
 * The demo and Storybook showcases ship enabled by default so the production
 * image always carries them. Self-hosters can drop both by building with
 * `VITE_SHOWCASE=off`; `/@demo` then renders a not-found notice instead of
 * loading the demo chunks.
 */

/** Environment subset the flag reads. */
export interface ShowcaseEnv {
  /** Build-time value of `VITE_SHOWCASE`. */
  VITE_SHOWCASE?: string;
}

/**
 * Check whether the showcases are enabled.
 *
 * Only the exact value `off` disables them; an unset or any other value keeps
 * the showcases enabled.
 *
 * @param env - Environment to read; defaults to Vite's `import.meta.env`.
 * @returns True when the showcases are enabled.
 */
export function isShowcaseEnabled(env: ShowcaseEnv = import.meta.env): boolean {
  return env.VITE_SHOWCASE !== 'off';
}
