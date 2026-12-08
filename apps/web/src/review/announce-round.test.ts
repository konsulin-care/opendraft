/**
 * Announce plan tests: a round announces only on a pull route with a staged
 * request, and only `@login` reviewers survive as GitHub logins.
 */
import { describe, expect, it } from 'vitest';

import { planRoundAnnouncement } from './announce-round';
import type { ReaderRoute } from '../reader/route';

const PULL: ReaderRoute = {
  owner: 'konsulin-care',
  repo: 'citizen-science',
  pull: 7,
};

describe('planRoundAnnouncement route and request', () => {
  it('returns null without a pull route', () => {
    expect(
      planRoundAnnouncement({ reviewers: ['@sari'] }, { owner: 'a', repo: 'b' }, 'brief'),
    ).toBeNull();
    expect(planRoundAnnouncement({ reviewers: ['@sari'] }, null, 'brief')).toBeNull();
  });

  it('returns null without a request', () => {
    expect(planRoundAnnouncement(undefined, PULL, 'brief')).toBeNull();
    expect(planRoundAnnouncement(null, PULL, 'brief')).toBeNull();
  });
});

describe('planRoundAnnouncement reviewers', () => {
  it('keeps `sari` from `@sari` and drops the display name', () => {
    expect(
      planRoundAnnouncement(
        { reviewers: ['@sari', 'Dr. Sari Wulandari'] },
        PULL,
        'Round 1 brief',
      ),
    ).toEqual({ number: 7, reviewers: ['sari'], body: 'Round 1 brief' });
  });
});
