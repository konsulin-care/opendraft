/**
 * Seeded maintainer review session fixture for the demo scenarios.
 *
 * Builds a valid `opendraft/review@1` session file with one open comment
 * thread anchored to the introduction sentence of the base manuscript. The
 * file lives on the default branch so the read-only reader renders the
 * maintainer's thread and a review count of one.
 */

import { REVIEW_SCHEMA_ID, serializeSession, sessionFilePath } from '@opendraft/review';
import type { ReviewSession } from '@opendraft/review';
import { BASE_INTRODUCTION } from './fixtures';

/** Login of the seeded maintainer reviewer. */
export const MAINTAINER_REVIEW_LOGIN = 'demo-maintainer';

/** Comment the maintainer leaves on the introduction block. */
export const MAINTAINER_REVIEW_COMMENT =
  'Please revise this sentence to reflect the local adaptation evidence.';

/** Timestamp of the seeded maintainer review item. */
export const MAINTAINER_REVIEW_AT = '2023-11-14T22:30:00Z';

/** Base commit SHA recorded in the seeded session, a valid 40-hex sha. */
const SESSION_BASE = 'a'.repeat(40);

/** Manuscript directory of the seeded maintainer session. */
const MANUSCRIPT_DIR = 'manuscripts/paper';

/** Manuscript-relative block file the maintainer comments on. */
const REVIEW_FILE = 'blocks/_001-introduction.qmd';

/** Opening sentence of the base introduction block. */
const INTRODUCTION_SENTENCE = (BASE_INTRODUCTION.split('\n\n')[1] ?? '').trim();

/** A seeded review session file, ready to add to a commit's files. */
export interface SeededReviewSessionFile {
  /** Repository-relative path of the session file. */
  path: string;
  /** YAML content of the session file. */
  content: string;
}

/**
 * Build the seeded maintainer review session file.
 *
 * The single item anchors to the base introduction sentence using code-point
 * offsets within the raw introduction block file.
 *
 * @returns Session file path and serialized YAML content.
 */
export function buildMaintainerReviewSession(): SeededReviewSessionFile {
  const prefix = BASE_INTRODUCTION.slice(0, BASE_INTRODUCTION.indexOf(INTRODUCTION_SENTENCE));
  const start = Array.from(prefix).length;
  const end = start + Array.from(INTRODUCTION_SENTENCE).length;
  const session: ReviewSession = {
    schema: REVIEW_SCHEMA_ID,
    base: SESSION_BASE,
    items: [
      {
        id: `${MAINTAINER_REVIEW_LOGIN}-7k2f`,
        file: REVIEW_FILE,
        start,
        end,
        exact: INTRODUCTION_SENTENCE,
        comment: MAINTAINER_REVIEW_COMMENT,
        at: MAINTAINER_REVIEW_AT,
      },
    ],
  };
  return {
    path: sessionFilePath(MANUSCRIPT_DIR, new Date(MAINTAINER_REVIEW_AT), MAINTAINER_REVIEW_LOGIN),
    content: serializeSession(session),
  };
}
