import type { ReactNode } from "react";

export type Page = "lab" | "blackbox" | "scout" | "how";

const LINKS: [Page, string][] = [
  ["lab", "Lab"],
  ["blackbox", "Black Box"],
  ["scout", "Scout"],
  ["how", "How it works"],
];

export function Header({ page, right }: { page: Page; right?: ReactNode }) {
  return (
    <header className="header">
      <a className="wordmark wide" href="#/lab" aria-label="Crash Test, go to the Lab">
        <Mark /> CRASH TEST
      </a>
      <nav className="nav" aria-label="Sections">
        {LINKS.map(([p, label]) => (
          <a key={p} href={`#/${p}`} aria-current={p === page ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>
      {right}
    </header>
  );
}

export function Mark() {
  return (
    <svg width="26" height="26" viewBox="0 0 13 13" aria-hidden="true">
      <path d="M1 9h2v2H1zM3 7h2v2H3zM5 5h2v2H5zM7 3h2v2H7zM9 1h2v2H9z" fill="#fff" />
      <path d="M9 9h2v2H9zM7 7h2v2H7z" fill="#FF4B2B" />
    </svg>
  );
}
