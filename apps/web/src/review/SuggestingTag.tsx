/**
 * Mobile-friendly indicator for a suggestion-tracking mode.
 *
 * The tag sits at the bottom-left of the manuscript surface so a tap always
 * offers a direct way back to Editing. It renders while the shared mode store
 * reports a mode whose edits become suggestions, Suggesting and Transcribing.
 */

import { isSuggestionMode, useEditorMode } from './editor-mode';

/** Classes for the fixed bottom-left tag. */
const TAG =
  'fixed bottom-4 left-4 z-20 rounded-full border border-green-700 bg-white px-3 py-1 text-sm font-medium text-green-700 shadow-sm hover:bg-gray-100';

/**
 * Render the `Suggesting · Tap to stop` tag while a suggestion mode is active.
 *
 * @returns The tag button in Suggesting or Transcribing mode, otherwise null.
 */
export function SuggestingTag() {
  const { mode, requestMode } = useEditorMode();

  if (!isSuggestionMode(mode)) {
    return null;
  }

  return (
    <button
      type="button"
      data-testid="suggesting-tag"
      className={TAG}
      onClick={() => void requestMode('editing')}
    >
      Suggesting · Tap to stop
    </button>
  );
}

export default SuggestingTag;
