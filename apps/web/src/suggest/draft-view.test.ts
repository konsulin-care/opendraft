/**
 * Draft view tests: the header main action, split-button menu and status chip
 * derived from the project source, remote state and pending saves.
 */
import { describe, expect, it } from 'vitest';
import type { ProjectSource } from '@opendraft/workspace';
import { draftView } from './draft-view';
import type { SuggestionState } from './status';

const LOCAL: ProjectSource = { kind: 'local' };

const SAVE = { id: 'save', label: 'Save to GitHub' };
const RENAME = { id: 'rename', label: 'Rename draft' };
const VIEW = { id: 'view', label: 'View on GitHub' };
const COPY = { id: 'copy-review-link', label: 'Copy review link' };
const COPY_DISABLED = { ...COPY, disabled: true };
const CHANGES = { id: 'show-changes', label: 'Show my changes' };

/** Build a GitHub project source for the draft view tests. */
function github(pushed = true, forkBase?: string): ProjectSource {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: 'od-octocat/my-draft',
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed,
    syncedSha: 'sync-sha',
    forkBase,
    digest: {},
    pullNumber: null,
  };
}

/** Build a view for a GitHub state without pending saves. */
function view(state: SuggestionState, pendingSaves = 0) {
  return draftView({ source: github(), state, pendingSaves });
}

/** Build a view with a pending conflict session and its undecided hunks. */
function conflictView(state: SuggestionState, pendingConflict: number) {
  return draftView({ source: github(), state, pendingSaves: 0, pendingConflict });
}

describe('draftView actions', () => {
  it('publishes a local project with no menu entries', () => {
    expect(draftView({ source: LOCAL, state: 'local-only', pendingSaves: 0 })).toEqual({
      primary: 'Publish to GitHub',
      menu: [],
      chip: 'Draft',
      kind: 'publish',
    });
  });

  it('submits an unsent draft', () => {
    expect(view('local-only')).toMatchObject({
      primary: 'Submit',
      menu: [SAVE, RENAME, COPY],
      kind: 'submit',
    });
    expect(view('draft')).toMatchObject({
      primary: 'Submit',
      menu: [SAVE, RENAME, COPY],
      kind: 'submit',
    });
  });

  it('adds Show my changes to a GitHub draft with a fork base', () => {
    expect(draftView({
      source: github(true, 'fork-sha'),
      state: 'draft',
      pendingSaves: 0,
    })).toMatchObject({
      primary: 'Submit',
      menu: [SAVE, RENAME, COPY, CHANGES],
      kind: 'submit',
    });
  });

  it('keeps the menu without a fork base', () => {
    expect(view('draft').menu).toEqual([SAVE, RENAME, COPY]);
  });

});

describe('draftView remote actions', () => {
  it('sends an update for an open or revision-needed draft', () => {
    expect(view('open')).toMatchObject({
      primary: 'Send update',
      menu: [SAVE, VIEW, COPY],
      kind: 'update',
    });
    expect(view('revision-needed')).toMatchObject({
      primary: 'Send update',
      menu: [SAVE, VIEW, COPY],
      kind: 'update',
    });
  });

  it('starts a new draft after an accepted or closed draft', () => {
    for (const state of ['merged', 'branch-deleted', 'closed'] as const) {
      expect(view(state)).toMatchObject({
        primary: 'Start a new draft',
        menu: [VIEW, COPY_DISABLED],
        kind: 'new',
      });
    }
  });

  it('offers an update when the remote branch moved', () => {
    expect(view('remote-moved')).toMatchObject({
      primary: 'Send update',
      menu: [SAVE, VIEW, COPY],
      kind: 'update',
    });
  });
});

describe('draftView copy review link', () => {
  it('lists Copy review link in the menu of a GitHub source', () => {
    for (const state of [
      'local-only',
      'draft',
      'open',
      'revision-needed',
      'remote-moved',
      'merged',
      'closed',
      'branch-deleted',
    ] as const) {
      expect(view(state).menu.map((entry) => entry.label)).toContain('Copy review link');
    }
  });

  it('disables Copy review link once the round is over', () => {
    for (const state of ['merged', 'closed', 'branch-deleted'] as const) {
      const entry = view(state).menu.find((item) => item.label === 'Copy review link');
      expect(entry?.disabled).toBe(true);
    }
  });

  it('enables Copy review link while a revision still lies ahead', () => {
    for (const state of [
      'local-only',
      'draft',
      'open',
      'revision-needed',
      'remote-moved',
    ] as const) {
      const entry = view(state).menu.find((item) => item.label === 'Copy review link');
      expect(entry?.disabled).not.toBe(true);
    }
  });
});

describe('draftView pending conflict', () => {
  it('shows the conflict count in the chip of a pending session', () => {
    expect(conflictView('open', 2).chip).toBe('2 conflicts');
    expect(conflictView('open', 1).chip).toBe('1 conflict');
    expect(conflictView('draft', 0).chip).toBe('0 conflicts');
  });

  it('disables the submit action while a conflict session is pending', () => {
    expect(conflictView('local-only', 2)).toMatchObject({
      primary: 'Submit',
      primaryDisabled: true,
    });
    expect(conflictView('draft', 2)).toMatchObject({
      primary: 'Submit',
      primaryDisabled: true,
    });
  });

  it('disables the update action while a conflict session is pending', () => {
    for (const state of ['open', 'revision-needed', 'remote-moved'] as const) {
      expect(conflictView(state, 2)).toMatchObject({
        primary: 'Send update',
        primaryDisabled: true,
      });
    }
  });

  it('offers Finish merge once no hunk is undecided', () => {
    expect(conflictView('open', 0)).toMatchObject({
      primary: 'Finish merge',
      chip: '0 conflicts',
    });
    expect(conflictView('open', 0).primaryDisabled).toBeUndefined();
  });

  it('keeps the state chip and primary action when no conflict session is pending', () => {
    expect(view('open').chip).toBe('Sent for review');
    expect(view('open').primary).toBe('Send update');
    expect(view('open').primaryDisabled).toBeUndefined();
  });
});

describe('draftView change detection', () => {
  it('offers Update from main when nothing changed and upstream is ahead', () => {
    expect(draftView({ source: github(), state: 'draft', pendingSaves: 0, changes: { sinceBase: false, sinceSync: null }, upstreamAhead: true }).primary)
      .toBe('Update from main');
  });

  it('disables Submit when nothing changed', () => {
    expect(draftView({ source: github(), state: 'draft', pendingSaves: 0, changes: { sinceBase: false, sinceSync: null } }))
      .toMatchObject({ primary: 'Submit', primaryDisabled: true, chip: 'Draft · no changes' });
  });

  it('disables Send update when up to date', () => {
    expect(draftView({ source: github(), state: 'open', pendingSaves: 0, changes: { sinceBase: true, sinceSync: false } }))
      .toMatchObject({ primary: 'Send update', primaryDisabled: true, chip: 'Sent for review · up to date' });
  });

  it('enables Send update when only review items are pending', () => {
    expect(draftView({
      source: github(),
      state: 'open',
      pendingSaves: 0,
      pendingReview: 1,
      changes: { sinceBase: true, sinceSync: false },
    })).toMatchObject({
      primary: 'Send update',
      chip: 'Sent for review · 1 review item waiting to upload',
    });
    expect(draftView({
      source: github(),
      state: 'open',
      pendingSaves: 0,
      pendingReview: 1,
      changes: { sinceBase: true, sinceSync: false },
    }).primaryDisabled).not.toBe(true);
  });

  it('disables Send update when no saves and no review items are pending', () => {
    expect(draftView({
      source: github(),
      state: 'open',
      pendingSaves: 0,
      pendingReview: 0,
      changes: { sinceBase: true, sinceSync: false },
    })).toMatchObject({
      primary: 'Send update',
      primaryDisabled: true,
      chip: 'Sent for review · up to date',
    });
  });
});

describe('draftView chip', () => {
  it('uses the plain-language chip of each state', () => {
    expect(view('local-only').chip).toBe('Draft');
    expect(view('draft').chip).toBe('Draft');
    expect(view('open').chip).toBe('Sent for review');
    expect(view('revision-needed').chip).toBe('Revision needed');
    expect(view('merged').chip).toBe('Accepted');
    expect(view('branch-deleted').chip).toBe('Accepted');
    expect(view('closed').chip).toBe('Closed');
    expect(view('remote-moved').chip).toBe('⚠ Out of date');
  });

  it('adds the number of saves waiting to upload', () => {
    expect(view('open', 1).chip).toBe('Sent for review · 1 save waiting to upload');
    expect(view('open', 3).chip).toBe('Sent for review · 3 saves waiting to upload');
  });

  it('keeps the chip unchanged when no saves are pending', () => {
    expect(view('open', 0).chip).toBe('Sent for review');
  });

  it('adds the number of review items waiting to upload', () => {
    expect(draftView({ source: github(), state: 'open', pendingSaves: 0, pendingReview: 1 }).chip)
      .toBe('Sent for review · 1 review item waiting to upload');
    expect(draftView({ source: github(), state: 'open', pendingSaves: 0, pendingReview: 3 }).chip)
      .toBe('Sent for review · 3 review items waiting to upload');
  });

  it('keeps the chip unchanged when no review items are pending', () => {
    expect(draftView({ source: github(), state: 'open', pendingSaves: 0, pendingReview: 0 }).chip)
      .toBe('Sent for review');
  });

  it('combines pending saves and review items', () => {
    expect(draftView({ source: github(), state: 'open', pendingSaves: 1, pendingReview: 2 }).chip)
      .toBe('Sent for review · 1 save waiting to upload · 2 review items waiting to upload');
  });
});
