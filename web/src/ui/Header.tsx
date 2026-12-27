import { useEffect, useState, type ReactNode } from "react";
import { minimapOn, minimapsAvailable, onMinimapChange, setMinimap } from "../render/minimap";
import markLight from "../assets/brand/crash-test-mark-light.svg";
import { copy } from "../copy";
import { Icon } from "./Icon";

export type Page = "lab" | "blackbox" | "scout" | "how";

const LINKS: Page[] = ["lab", "blackbox", "scout"];

export function Header({ page, right }: { page: Page; right?: ReactNode }) {
  return (
    <header className="header">
      <a className="wordmark wide" href="#/lab" aria-label="Crash Test">
        <img src={markLight} width={30} height={30} alt="" />
        {copy.brand}
      </a>
      <nav className="nav" aria-label="Sections">
        {LINKS.map((p) => (
          <a key={p} href={`#/${p}`} aria-current={p === page ? "page" : undefined}>
            {copy.nav[p]}
          </a>
        ))}
      </nav>
      <div className="header-right">
        {right}
        {page !== "how" && <MinimapToggle />}
        <a className="help" href="#/how" aria-label={copy.nav.how} title={copy.nav.how} aria-current={page === "how" ? "page" : undefined}>
          <Icon name="help" size={22} />
        </a>
      </div>
    </header>
  );
}

function MinimapToggle() {
  const [ok, setOk] = useState(false);
  const [on, setOn] = useState(minimapOn());
  useEffect(() => {
    minimapsAvailable().then((m) => setOk(m.length > 0));
    return onMinimapChange(() => setOn(minimapOn()));
  }, []);
  if (!ok) return null;
  return (
    <button className="help" aria-pressed={on} aria-label={copy.minimap} title={copy.minimap} onClick={() => setMinimap(!on)}>
      <Icon name="layers" size={22} />
    </button>
  );
}
