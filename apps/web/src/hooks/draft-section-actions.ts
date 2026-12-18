/** Header draft action dispatch, split out of use-draft-section.ts. */
import type { UseDraftResult } from './use-draft';

/** Minimal context the action dispatcher needs. */
export interface ActionContext {
  session: unknown;
  owners: readonly unknown[];
  draft: UseDraftResult;
  openGate: (gate: 'sign-in' | 'install') => void;
  startPreview: (mode: 'send' | 'update') => void;
  startRound: () => void;
  openDialog: (mode: 'send' | 'update' | 'publish') => void;
  onUpdateFromMain?: () => unknown;
}

/**
 * Check sign-in and install access, opening the matching gate when missing.
 * @param context - Action context.
 * @returns True when the viewer may act.
 */
export function hasAccess(context: ActionContext): boolean {
  if (context.session === null) context.openGate('sign-in');
  else if (context.owners.length === 0) context.openGate('install');
  return context.session !== null && context.owners.length > 0;
}

/**
 * Run the draft action named by a menu or primary label.
 * @param context - Action context.
 * @param label - Action label.
 * @returns Nothing.
 */
export function runAction(context: ActionContext, label: string): void {
  if (label === 'View on GitHub') {
    const url = context.draft.status?.url;
    if (url !== undefined) window.open(url, '_blank', 'noopener');
    return;
  }
  if (label === 'Show my changes') return void context.draft.showChanges();
  if (!hasAccess(context)) return;
  GATED_ACTIONS[label]?.(context);
}

const GATED_ACTIONS: Record<string, (context: ActionContext) => void> = {
  'Update from main': (c) => void c.onUpdateFromMain?.(),
  Submit: (c) => c.startPreview('send'),
  'Send update': (c) => c.startPreview('update'),
  'Copy review link': (c) => c.startRound(),
  'Save to GitHub': (c) => void c.draft.save(),
  'Finish merge': (c) => void c.draft.finishMerge(),
  'Start a new draft': (c) => void c.draft.startNew(),
  'Publish to GitHub': (c) => c.openDialog('publish'),
  'Rename draft': (c) => c.openDialog('send'),
};
