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
const NOTICE_STYLE = {
  padding: '2rem',
  color: '#374151',
  fontSize: '0.95rem',
  lineHeight: 1.5,
} as const;

/** Button style of the retry action. */
const BUTTON_STYLE = {
  marginTop: '0.75rem',
  padding: '0.375rem 0.875rem',
  border: '1px solid #d1d5db',
  borderRadius: '0.375rem',
  background: '#ffffff',
  cursor: 'pointer',
} as const;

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
      <div role="alert" style={NOTICE_STYLE}>
        <p>The editor could not load this file.</p>
        <p>Your files are unchanged. Retry, or open another file.</p>
        <button type="button" onClick={this.retry} style={BUTTON_STYLE}>
          Retry
        </button>
      </div>
    );
  }
}
