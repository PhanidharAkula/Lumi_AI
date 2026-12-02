import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@ui/Button";
import { isLoadFailure } from "./recover";

interface Props {
  children: ReactNode;
  /** When this changes (a new address), a caught error is cleared. */
  resetKey: string;
  /** Sits inside the app frame, so the navigation stays usable around it. */
  inPage?: boolean;
  /** Padding for the in-page message, matching the page it replaces. */
  fallbackClassName?: string;
}

interface State {
  error: Error | null;
}

/**
 * Catches a screen that fails to render, or whose code fails to load, and
 * says what to do about it instead of leaving a blank page.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("A screen failed to render:", error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const offline = !navigator.onLine;
    // The screen's code never arrived. (When that is because a newer version
    // is out, the page has already reloaded itself onto it: see recover.ts.
    // What reaches here is a connection that failed for a moment, or a
    // reload that did not help.)
    const notLoaded = !offline && isLoadFailure(error);

    const body = (
      <div className="max-w-xl">
        <h1 className="text-heading font-bold lg:text-display">
          {offline
            ? "You're offline"
            : notLoaded
              ? "This screen didn't load"
              : "This screen hit a problem"}
        </h1>
        <p className="mt-3 text-lead text-pencil">
          {offline
            ? "Reconnect, then try again. Your cards and progress are safe."
            : notLoaded
              ? "Check your connection, then reload. Your cards and progress are safe."
              : "Reloading usually fixes it. Your cards and progress are safe."}
        </p>
        <div className="mt-7 flex flex-wrap gap-2">
          <Button onClick={() => window.location.reload()}>
            {offline ? "Try again" : "Reload"}
          </Button>
          {!this.props.inPage && (
            <Button variant="quiet" onClick={() => window.location.assign("/")}>
              Go to the start
            </Button>
          )}
        </div>
      </div>
    );

    if (this.props.inPage) {
      return <main className={this.props.fallbackClassName}>{body}</main>;
    }
    return (
      <main className="safe-gutter mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center py-16">
        {body}
      </main>
    );
  }
}
