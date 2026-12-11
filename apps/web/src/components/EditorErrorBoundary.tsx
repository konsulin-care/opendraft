/**
 * Error boundary for the editor region.
 *
 * A throw inside the block editor used to escape React's commit and unmount
 * the whole root, leaving a blank page until the user reloaded. This boundary
 * keeps the failure local: the region shows a notice with a retry, and moving
 * to another file (a new `resetKey`) clears it automatically.
 */
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

/** Props for {@link EditorErrorBoundary}. */
export interface EditorErrorBoundaryProps {
  /** Region content that may throw while rendering. */
  children: ReactNode;
  /** Value whose change clears a caught error, e.g. the active path. */
  resetKey: string;
}

/** State of {@link EditorErrorBoundary}. */
interface EditorErrorBoundaryState {
  /** Caught error, or null while children render normally. */
  error: Error | null;
}

/** Notice rendered in place of children after a caught error. */
const NOTICE_CLASS = 'px-8 py-6 text-sm leading-relaxed text-gray-700';

/** Retry action of the notice. */
const BUTTON_CLASS =
  'mt-3 rounded-md border border-gray-300 bg-white px-3.5 py-1.5 text-sm text-gray-700 hover:bg-gray-50';

/** Keeps an editor render failure inside the editor region. */
export class EditorErrorBoundary extends Component<
  EditorErrorBoundaryProps,
  EditorErrorBoundaryState
> {
  /** Start healthy; errors arrive through `getDerivedStateFromError`. */
  state: EditorErrorBoundaryState = { error: null };

  /**
   * Turn a thrown child error into region state.
   *
   * @param error - Error thrown while rendering the children.
   * @returns The state holding the caught error.
   */
  static getDerivedStateFromError(error: Error): EditorErrorBoundaryState {
    return { error };
  }

  /**
   * Report the caught error so it stays visible to developers.
   *
   * @param error - Error thrown while rendering the children.
   * @param info - React error info, including the component stack.
   */
  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('editor region failed:', error, info.componentStack);
  }

  /**
   * Clear a caught error once the region moves to another file.
   *
   * @param previous - Props of the previous render.
   */
  componentDidUpdate(previous: EditorErrorBoundaryProps): void {
    if (previous.resetKey === this.props.resetKey || this.state.error === null) return;
    this.setState({ error: null });
  }

  /** Drop the caught error so the children render again. */
  private readonly retry = (): void => {
    this.setState({ error: null });
  };

  /**
   * Render the children, or the notice once a child threw.
   *
   * @returns The region content or the error notice.
   */
  render(): ReactNode {
    if (this.state.error === null) return this.props.children;
    return (
      <div role="alert" className={NOTICE_CLASS}>
        <p>The editor could not load this file.</p>
        <p>Your files are unchanged. Retry, or open another file.</p>
        <button type="button" onClick={this.retry} className={BUTTON_CLASS}>
          Retry
        </button>
      </div>
    );
  }
}
