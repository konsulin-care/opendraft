import { describe, expect, it } from 'vitest';

import { canDecide } from '../src/policy';

const pushActor = { login: 'owner', canPush: true };
const plainActor = { login: 'budi', canPush: false };
const suggestion = { author: 'budi', kind: 'suggestion' as const };
const comment = { author: 'budi', kind: 'comment' as const };

describe('canDecide', () => {
  it('allows accepted and rejected only for actors with push access', () => {
    expect(canDecide(pushActor, suggestion, 'accepted')).toBe(true);
    expect(canDecide(pushActor, suggestion, 'rejected')).toBe(true);
    expect(canDecide({ login: 'sari', canPush: false }, suggestion, 'accepted')).toBe(false);
    expect(canDecide({ login: 'sari', canPush: false }, suggestion, 'rejected')).toBe(false);
  });

  it('allows resolved and reopened for the thread author or a push user', () => {
    expect(canDecide(plainActor, comment, 'resolved')).toBe(true);
    expect(canDecide(plainActor, comment, 'reopened')).toBe(true);
    expect(canDecide(pushActor, comment, 'resolved')).toBe(true);
    expect(canDecide(pushActor, comment, 'reopened')).toBe(true);
    expect(canDecide({ login: 'sari', canPush: false }, comment, 'resolved')).toBe(false);
    expect(canDecide({ login: 'sari', canPush: false }, comment, 'reopened')).toBe(false);
  });

  it('allows a suggestion author without push access to record rejected (withdraw) but not accepted', () => {
    expect(canDecide(plainActor, suggestion, 'rejected')).toBe(true);
    expect(canDecide(plainActor, suggestion, 'accepted')).toBe(false);
  });

  it('does not allow resolve decisions on suggestions', () => {
    expect(canDecide(plainActor, suggestion, 'resolved')).toBe(false);
    expect(canDecide(pushActor, suggestion, 'resolved')).toBe(false);
    expect(canDecide(pushActor, suggestion, 'reopened')).toBe(false);
  });

  it('does not allow accept or reject decisions on comments', () => {
    expect(canDecide(pushActor, comment, 'accepted')).toBe(false);
    expect(canDecide(pushActor, comment, 'rejected')).toBe(false);
  });
});

describe('canDecide lifecycle decisions', () => {
  it('allows withdrawn only to the suggestion author and never on comments', () => {
    expect(canDecide(plainActor, suggestion, 'withdrawn')).toBe(true);
    expect(canDecide({ login: 'sari', canPush: false }, suggestion, 'withdrawn')).toBe(false);
    expect(canDecide(pushActor, suggestion, 'withdrawn')).toBe(false);
    expect(canDecide(plainActor, comment, 'withdrawn')).toBe(false);
    expect(canDecide(pushActor, comment, 'withdrawn')).toBe(false);
  });

  it('allows addressed on a suggestion only with push access', () => {
    expect(canDecide(pushActor, suggestion, 'addressed')).toBe(true);
    expect(canDecide(plainActor, suggestion, 'addressed')).toBe(false);
    expect(canDecide({ login: 'sari', canPush: false }, suggestion, 'addressed')).toBe(false);
    expect(canDecide(pushActor, comment, 'addressed')).toBe(false);
  });

  it('never decides retracted at the thread level', () => {
    expect(canDecide(plainActor, suggestion, 'retracted')).toBe(false);
    expect(canDecide(pushActor, suggestion, 'retracted')).toBe(false);
    expect(canDecide(plainActor, comment, 'retracted')).toBe(false);
  });

  it('compares logins case-insensitively', () => {
    expect(canDecide({ login: 'Budi', canPush: false }, suggestion, 'rejected')).toBe(true);
    expect(canDecide({ login: 'BUDI', canPush: false }, comment, 'resolved')).toBe(true);
    expect(canDecide({ login: 'owner', canPush: false }, { author: 'OWNER', kind: 'comment' }, 'reopened')).toBe(true);
  });
});
