import { Component, useEffect, useState, type ReactNode } from "react";
import { copy } from "../copy";
import { DataError } from "../engine/load";

/** A full-screen message on the sky, never a blank page: what went wrong and what to do. */
export function Problem({ title, line, retry, home = true }: { title: string; line: string; retry?: () => void; home?: boolean }) {
  return (
    <div className="problem" role="alert">
      <div className="problem-box">
        <h1 className="wide">{title}</h1>
        <p>{line}</p>
        <div className="problem-actions">
          {retry && (
            <button className="btn primary" onClick={retry}>
              {copy.problem.retry}
            </button>
          )}
          {home && (
            <a className="btn quiet" href="#/lab" onClick={() => window.setTimeout(() => window.location.reload(), 0)}>
              {copy.problem.home}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

/** The right words for a failed load. */
export function loadProblem(e: unknown): { title: string; line: string } {
  if (e instanceof DataError && e.kind === "missing") return { title: copy.problem.missingTitle, line: copy.problem.missingLine };
  if (e instanceof DataError && e.kind === "network") return { title: copy.problem.networkTitle, line: copy.problem.networkLine };
  return { title: copy.problem.errorTitle, line: copy.problem.errorLine };
}

/** A loading state that says so, and says more if it takes long. */
export function Loader({ what }: { what: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className="loader" role="status" aria-live="polite">
      <span className="loader-dot" aria-hidden="true" />
      <span>{slow ? copy.problem.slow(what) : copy.problem.loading(what)}</span>
    </div>
  );
}

/** Catches a crash in a page and shows a way back instead of a blank screen. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error(error);
  }
  render() {
    if (this.state.error) return <Problem title={copy.problem.errorTitle} line={copy.problem.errorLine} retry={() => window.location.reload()} />;
    return this.props.children;
  }
}

/** What the app needs from the browser; null if everything is there. */
export function missingFeatures(): string | null {
  const need: [string, boolean][] = [
    ["Web Workers", typeof Worker !== "undefined"],
    ["ResizeObserver", typeof ResizeObserver !== "undefined"],
    ["canvas", typeof CanvasRenderingContext2D !== "undefined" && "roundRect" in CanvasRenderingContext2D.prototype],
    ["modern JavaScript", typeof structuredClone === "function" && typeof Array.prototype.at === "function"],
  ];
  const miss = need.filter(([, ok]) => !ok).map(([n]) => n);
  return miss.length ? miss.join(", ") : null;
}
