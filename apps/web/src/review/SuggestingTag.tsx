/**
 * Mobile-friendly indicator for Suggesting mode.
 *
 * The tag sits at the bottom-left of the manuscript surface so a tap always
 * offers a direct way back to Editing. It renders only while the shared mode
 * store reports `suggesting`.
 */

import { useEditorMode } from './editor-mode';

/** Classes for the fixed bottom-left tag. */
const TAG =
  'fixed bottom-4 left-4 z-20 rounded-full border border-green-600 bg-green-50 px-3 py-1 text-sm font-medium text-green-800 shadow-sm hover:bg-green-100';

/**
 * Render the `Suggesting · Tap to stop` tag while Suggesting mode is active.
 *
 * @returns The tag button in Suggesting mode, otherwise null.
 */
export function SuggestingTag() {
  const { mode, setMode } = useEditorMode();

  if (mode !== 'suggesting') {
    return null;
  }

  return (
    <button
      type="button"
      data-testid="suggesting-tag"
      className={TAG}
      onClick={() => setMode('editing')}
    >
      Suggesting · Tap to stop
    </button>
  );
}

export default SuggestingTag;
