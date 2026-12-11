/** Commit and manuscript-change summary for a compare route. */

import { useEffect, useState } from 'react';
import type { CompareResult } from './github-compare';
import { compareRefs } from './github-compare';
import type { ReaderRoute } from './route';

/** Props for {@link CompareSummary}. */
export interface CompareSummaryProps {
  route: ReaderRoute;
}

/** Count changed files that live below the `manuscripts/` directory. */
function manuscriptFileCount(result: CompareResult): number {
  return result.files.filter((file) => file.path.startsWith('manuscripts/')).length;
}

/** Format the summary line for a successful compare result. */
function summaryText(result: CompareResult): string {
  const commits = `${result.totalCommits} ${result.totalCommits === 1 ? 'commit' : 'commits'}`;
  const files = manuscriptFileCount(result);
  return `${commits}, ${files} manuscript ${files === 1 ? 'file' : 'files'} changed`;
}

/**
 * Load and render the commit and manuscript-change counts of a compare route.
 *
 * Renders nothing while loading, without a compare spec, or when the compare
 * request fails.
 *
 * @param props - Route whose compare spec selects the base and head refs.
 * @returns The summary paragraph or null.
 */
export function CompareSummary({ route }: CompareSummaryProps) {
  const spec = route.compare;
  const base = spec?.base;
  const head = spec?.head;
  const [result, setResult] = useState<CompareResult | null>(null);

  useEffect(() => {
    if (base === undefined) {
      setResult(null);
      return;
    }
    let active = true;
    setResult(null);
    compareRefs(route.owner, route.repo, base, head ?? 'HEAD').then(
      (value) => {
        if (active) setResult(value);
      },
      () => {
        if (active) setResult(null);
      },
    );
    return () => {
      active = false;
    };
  }, [route.owner, route.repo, base, head]);

  if (result === null) return null;
  return <p className="text-sm text-black">{summaryText(result)}</p>;
}

export default CompareSummary;
