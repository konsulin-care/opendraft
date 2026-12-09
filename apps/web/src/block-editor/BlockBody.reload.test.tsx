// @vitest-environment jsdom
/**
 * BlockBody reload tests: accepting a suggestion splices the raw file and
 * bumps its review revision, so the mounted block editor rebuilds from the
 * rewritten text without scheduling an autosave back to the workspace.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { captureAnchor, serializeSession, toCodePoints } from '@opendraft/review';

import { createMemoryDraftStorage } from '../review/draft-store';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import type { UseReviewResult } from '../review/use-review';
import { BlockBody } from './BlockBody';
import {
  DIR,
  SAVE_WINDOW_MS,
  installBlockBodyHarness,
  uninstallBlockBodyHarness,
} from './block-body-harness';

/** Block file of the fixture body. */
const FILE = 'methods.qmd';

/** Review file reference used as the revision key. */
const REVIEW_FILE = `blocks/${FILE}`;

/** Raw block file text the fixture seeds. */
const RAW = '# Methods {#sec-methods .deo-section}\nBody text.\n';

/** Fixed base commit SHA of the fixture session. */
const BASE = 'a'.repeat(40);

/** Path of the fixture review session file. */
const SESSION_PATH = `${DIR}/_review/20261127-100000-sari.yml`;

/** Quoted word the fixture suggestion replaces. */
const QUOTE = 'Body';

/** Replacement text the accepted suggestion splices in. */
const REPLACE = 'Revised body';

/** Code-point offsets of the quoted word inside the raw file. */
const QUOTE_START = toCodePoints(RAW.slice(0, RAW.indexOf(QUOTE))).length;

/** Session file holding one suggestion anchored on the quoted word. */
const SESSION = serializeSession({
  schema: 'opendraft/review@1',
  base: BASE,
  items: [
    {
      id: 'sari-7k2h',
      file: REVIEW_FILE,
      ...captureAnchor(RAW, QUOTE_START, QUOTE_START + QUOTE.length),
      replace: REPLACE,
      comment: 'Use the fuller phrase.',
      at: '2026-11-27T10:00:00Z',
    },
  ],
});

beforeEach(installBlockBodyHarness);
afterEach(uninstallBlockBodyHarness);

/** How many upcoming Crepe destroys throw synchronously instead. */
const destroyState = vi.hoisted(() => ({ throwOnDestroy: 0 }));

vi.mock('../components/crepe-config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/crepe-config')>();
  return {
    ...actual,
    createCrepeConfig: (options: Parameters<typeof actual.createCrepeConfig>[0]) => {
      const crepe = actual.createCrepeConfig(options);
      const destroy = crepe.destroy.bind(crepe);
      crepe.destroy = () => {
        if (destroyState.throwOnDestroy > 0) {
          destroyState.throwOnDestroy -= 1;
          throw new Error('Context "editorState" not found');
        }
        return destroy();
      };
      return crepe;
    },
  };
});

/** Mounted fixture handles returned by {@link mountReviewBody}. */
interface MountedBody {
  /** Latest review state seen by the probe. */
  review(): UseReviewResult;
  /** Number of workspace writes since the fixture was seeded. */
  writes(): number;
}

/**
 * Render a block body inside a review provider seeded with the suggestion.
 *
 * @returns The review probe and the workspace write counter.
 */
async function mountReviewBody(): Promise<MountedBody> {
  const ws = new MemoryWorkspace();
  await ws.writeFile(`${DIR}/blocks/${FILE}`, RAW);
  await ws.writeFile(SESSION_PATH, SESSION);
  let writes = 0;
  const original = ws.writeFile.bind(ws);
  ws.writeFile = async (path, text) => {
    writes += 1;
    return original(path, text);
  };
  let review: UseReviewResult | null = null;
  function ReviewProbe(): null {
    review = useReviewContext();
    return null;
  }
  render(
    <ReviewProvider
      workspace={ws}
      manuscriptDir={DIR}
      login="budi"
      canPush={true}
      storage={createMemoryDraftStorage()}
      base={BASE}
      applyMode="immediate"
    >
      <ReviewProbe />
      <BlockBody ws={ws} dir={DIR} short="methods" file={FILE} title="Methods" collapsed={false} />
    </ReviewProvider>,
  );
  await waitFor(() => {
    expect(review).not.toBeNull();
    expect(review?.loading).toBe(false);
  });
  return {
    review: () => review as UseReviewResult,
    writes: () => writes,
  };
}

/**
 * Resolve the mounted editor surface, if any.
 *
 * @returns The ProseMirror element or null while the editor is rebuilding.
 */
function surface(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="block-body-editor"] .ProseMirror');
}

/**
 * Accept the fixture suggestion through the shared review state.
 *
 * @param mounted - Mounted fixture handles.
 */
async function acceptSuggestion(mounted: MountedBody): Promise<void> {
  await waitFor(() => expect(mounted.review().threads).toHaveLength(1));
  const threadId = mounted.review().threads[0]?.id;
  if (threadId === undefined) throw new Error('fixture thread missing');
  await act(async () => {
    await mounted.review().stageDecision(threadId, 'accepted');
  });
}

describe('BlockBody review reload', () => {
  it('shows the spliced text after the file revision bumps', async () => {
    const mounted = await mountReviewBody();
    await waitFor(() => expect(surface()).not.toBeNull(), { timeout: 10000 });
    expect(mounted.review().fileRevision(REVIEW_FILE)).toBe(0);

    await acceptSuggestion(mounted);

    expect(mounted.review().fileRevision(REVIEW_FILE)).toBe(1);
    await waitFor(() => {
      expect(surface()).not.toBeNull();
      expect(surface()).toHaveTextContent(REPLACE);
    }, { timeout: 10000 });
    // Let the recreated editor finish its async mounting work before the
    // test unmounts, so teardown does not race Milkdown's create pipeline.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  }, 20000);

  it('performs no workspace write when the editor reloads after a splice', async () => {
    const mounted = await mountReviewBody();
    await waitFor(() => expect(surface()).not.toBeNull(), { timeout: 10000 });

    await acceptSuggestion(mounted);
    await waitFor(() => {
      expect(surface()).not.toBeNull();
      expect(surface()).toHaveTextContent(REPLACE);
    }, { timeout: 10000 });

    const afterReload = mounted.writes();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, SAVE_WINDOW_MS + 200));
    });
    expect(mounted.writes()).toBe(afterReload);
  }, 20000);
});

describe('BlockBody teardown failures', () => {
  it('logs a crepe destroy that throws synchronously', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const mounted = await mountReviewBody();
      await waitFor(() => expect(surface()).not.toBeNull(), { timeout: 10000 });

      destroyState.throwOnDestroy = 1;
      await acceptSuggestion(mounted);

      await waitFor(() => expect(warn).toHaveBeenCalled(), { timeout: 10000 });
    } finally {
      destroyState.throwOnDestroy = 0;
      warn.mockRestore();
    }
  }, 20000);

  it('builds the next editor after a failed teardown', async () => {
    const mounted = await mountReviewBody();
    await waitFor(() => expect(surface()).not.toBeNull(), { timeout: 10000 });

    destroyState.throwOnDestroy = 1;
    await acceptSuggestion(mounted);

    await waitFor(() => {
      expect(surface()).not.toBeNull();
      expect(surface()).toHaveTextContent(REPLACE);
    }, { timeout: 10000 });
    destroyState.throwOnDestroy = 0;
  }, 20000);
});
