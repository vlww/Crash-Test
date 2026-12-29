import { lazy, Suspense, useEffect, useState } from "react";
import { Lab } from "./lab/Lab";
import type { Page } from "./ui/Header";
import { isDemo, runDemo } from "./demo";
import { ErrorBoundary, Loader } from "./ui/Problem";

const How = lazy(() => import("./pages/How").then((m) => ({ default: m.How })));
const Scout = lazy(() => import("./pages/Scout").then((m) => ({ default: m.Scout })));
const BlackBox = lazy(() => import("./pages/BlackBox").then((m) => ({ default: m.BlackBox })));

function pageFromHash(): Page {
  const h = window.location.hash.replace(/^#\/?/, "").split("?")[0];
  return (["lab", "blackbox", "scout", "how"] as Page[]).includes(h as Page) ? (h as Page) : "lab";
}

export function App() {
  const [page, setPage] = useState<Page>(pageFromHash());
  useEffect(() => {
    const on = () => setPage(pageFromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const [caption, setCaption] = useState("");
  useEffect(() => {
    if (isDemo()) runDemo(setCaption);
  }, []);
  useEffect(() => {
    document.title = { lab: "Crash Test", blackbox: "Black Box | Crash Test", scout: "Scout | Crash Test", how: "How It Works | Crash Test" }[page];
  }, [page]);
  return (
    <ErrorBoundary>
    <Suspense fallback={<Loader what="the page" />}>
      {/* the Lab stays mounted so its state survives a trip to another page */}
      <div style={{ display: page === "lab" ? "contents" : "none" }}>
        <Lab visible={page === "lab"} />
      </div>
      {page === "how" && <How />}
      {page === "scout" && <Scout />}
      {page === "blackbox" && <BlackBox />}
      {caption && (
        <div className="demo-caption" role="status">
          <span>{caption}</span>
        </div>
      )}
    </Suspense>
    </ErrorBoundary>
  );
}
