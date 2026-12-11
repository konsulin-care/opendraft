// @vitest-environment node
/**
 * Approval tag message tests: the round and PR line, one line per verdict, and
 * the transcription marker for entries attributed to a `from` name.
 */
import { describe, expect, it } from 'vitest';

import { approvalTagMessage } from './approval-message';

describe('approvalTagMessage', () => {
  it('names the approved round and pull request', () => {
    const message = approvalTagMessage({
      version: 'v1.3.0',
      roundIndex: 3,
      pull: 12,
      verdicts: {},
    });

    expect(message).toContain('Round 3 approved via PR #12');
    expect(message).toContain('v1.3.0');
  });

  it('lists one line per verdict and marks transcribed entries', () => {
    const message = approvalTagMessage({
      version: 'v1.3.0',
      roundIndex: 3,
      pull: 12,
      verdicts: { 'Dr. Sari': 'approve', '@ada': 'comment' },
      transcribers: { 'Dr. Sari': 'budi' },
    });

    expect(message).toContain('Dr. Sari: approve (transcribed by budi)');
    expect(message).toContain('@ada: comment');
    expect(message).not.toContain('@ada: comment (transcribed by');
  });
});
