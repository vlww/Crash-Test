import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { loadMapJsonCached } from "../engine/load";
import type { MapData, MapJson } from "../engine/types";
import { copy } from "../copy";
import { Icon } from "./Icon";
import { MapThumb, MAPS } from "./Picker";
import { mainList, pickerTeams } from "./teams";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A big inline dropdown: a button that reads as part of a sentence, with a menu below it. */
export function Dropdown({ label, value, children, size }: { label: string; value: ReactNode; children: (close: () => void) => ReactNode; size: "big" | "small" }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLSpanElement>(null);
  // keep the menu inside the window (again whenever its content changes size, such as a team list
  // settling on the rows that fit)
  useLayoutEffect(() => {
    const m = menu.current;
    if (!open || !m) return;
    keepInside(m);
    const c = m.firstElementChild;
    if (!c || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => keepInside(m));
    ro.observe(c);
    return () => ro.disconnect();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <span className={`dd dd-${size}`} ref={box}>
      <button className="dd-btn" aria-haspopup="dialog" aria-expanded={open} aria-label={typeof value === "string" ? `${label}: ${value}` : label} onClick={() => setOpen(!open)}>
        <span className="dd-val">{value}</span>
        <Icon name="chevron" size={size === "big" ? 22 : 16} />
      </button>
      {open && (
        <span className="dd-menu" role="dialog" aria-label={label} ref={menu}>
          {children(() => setOpen(false))}
        </span>
      )}
    </span>
  );
}

/** The highest a popup may move up to: just under the header. */
export function popupTop(pad = 12): number {
  const header = [...document.querySelectorAll(".header")].map((h) => h.getBoundingClientRect()).find((b) => b.height > 0);
  return Math.max(pad, (header?.bottom ?? 0) + 8);
}

/**
 * Moves a popup that opened off the window's edge back inside it (12 px margin). One that is too
 * tall for the space below moves up first (never over the header), so it shows whole without
 * scrolling; only what still doesn't fit is capped.
 */
export function keepInside(m: HTMLElement, pad = 12) {
  m.style.transform = "";
  m.style.marginTop = "";
  m.style.maxHeight = "";
  m.style.overflowY = "";
  m.style.top = "";
  m.style.bottom = "";
  let r = m.getBoundingClientRect();
  // one that opens upward with little room above (a scrolled narrow page): open it downward instead
  const H0 = document.documentElement.clientHeight;
  const anchor = m.parentElement?.getBoundingClientRect();
  const opensUp = !!anchor && r.bottom <= anchor.top + 1;
  const above = r.bottom - popupTop(pad);
  const below = H0 - pad - (anchor?.bottom ?? r.bottom);
  if (opensUp && r.top < popupTop(pad) && above < 160 && below > above) {
    m.style.top = "calc(100% + 8px)";
    m.style.bottom = "auto";
    r = m.getBoundingClientRect();
  }
  const W = document.documentElement.clientWidth;
  const H = document.documentElement.clientHeight;
  // on big screens the interface is zoomed: the box is measured in screen pixels, styles are in CSS pixels
  const zoom = m.offsetHeight ? r.height / m.offsetHeight : 1;
  let dx = 0;
  if (r.right > W - pad) dx = W - pad - r.right;
  if (r.left + dx < pad) dx = pad - r.left;
  const minTop = popupTop(pad);
  const dy = r.bottom > H - pad ? -Math.min(r.bottom - (H - pad), Math.max(0, r.top - minTop)) : 0;
  if (dx) m.style.transform = `translateX(${Math.round(dx / zoom)}px)`;
  // up with a margin, not a transform: a transform leaves the old box in the page's height (it would scroll)
  if (dy) m.style.marginTop = `${Math.round(dy / zoom)}px`;
  if (r.bottom + dy > H - pad) m.style.maxHeight = `${Math.max(160, (H - pad - r.top - dy) / zoom)}px`;
  // one that opens upward (a tool panel above the toolbar) and would run over the header: it keeps its
  // bottom, ends just under the header, and scrolls
  if (r.top < minTop && r.bottom > minTop + 120) {
    m.style.maxHeight = `${(r.bottom - minTop) / zoom}px`;
    m.style.overflowY = "auto";
  }
}

/** Keyboard-friendly list: arrows move, Enter or Space picks. Starts on `start` (the current choice). */
function useListKeys(n: number, pick: (i: number) => void, start = 0) {
  const [active, setActive] = useState(start);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(n - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (n) pick(active);
    }
  };
  return { active, setActive, onKeyDown };
}

export function MapMenu({ current, onPick, close }: { current: string; onPick: (m: string) => void; close: () => void }) {
  const [maps, setMaps] = useState<Record<string, MapJson | null>>({});
  useEffect(() => {
    // thumbnails need only each map's outline (map.json); a map's sightlines load when it's picked
    for (const m of MAPS) loadMapJsonCached(m).then((d) => setMaps((x) => ({ ...x, [m]: d }))).catch(() => undefined);
  }, []);
  return (
    <span className="dd-maps" role="radiogroup" aria-label="Map">
      {MAPS.map((m, i) => (
        <button
          key={m}
          role="radio"
          aria-checked={m === current}
          className="map-choice"
          autoFocus={m === current || (i === 0 && !MAPS.includes(current))}
          onClick={() => {
            close();
            onPick(m);
          }}
        >
          <MapThumb map={maps[m] ?? null} size={64} />
          <span>{cap(m)}</span>
        </button>
      ))}
    </span>
  );
}

export interface RouteChoice {
  id: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

/** A short list of choices in a dropdown, usable with the keyboard (the route, Scout's side). */
export function RouteMenu({
  choices,
  current,
  onPick,
  close,
  label = "Route",
}: {
  choices: RouteChoice[];
  current: string | null;
  onPick: (id: string) => void;
  close: () => void;
  label?: string;
}) {
  const keys = useListKeys(
    choices.length,
    (i) => {
      if (choices[i].disabled) return;
      close();
      onPick(choices[i].id);
    },
    Math.max(0, choices.findIndex((c) => c.id === current)),
  );
  // focus the list once, when it opens; a ref callback would pull focus back on every render
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => list.current?.focus(), []);
  return (
    <ul className="dd-list" role="listbox" aria-label={label} tabIndex={0} onKeyDown={keys.onKeyDown} ref={list}>
      {choices.map((c, i) => (
        <li
          key={c.id}
          role="option"
          aria-selected={i === keys.active}
          aria-disabled={c.disabled || undefined}
          className={[c.id === current ? "current" : "", c.disabled ? "off" : ""].join(" ").trim() || undefined}
          onMouseEnter={() => keys.setActive(i)}
          onClick={() => {
            if (c.disabled) return;
            close();
            onPick(c.id);
          }}
        >
          <span>{c.label}</span>
          {c.hint && <span className="dim">{c.hint}</span>}
        </li>
      ))}
    </ul>
  );
}

export function TeamMenu({
  map,
  current,
  onPick,
  close,
  include,
  extra,
}: {
  map: MapData;
  current: string;
  onPick: (id: string) => void;
  close: () => void;
  include?: (id: string) => boolean;
  /** An extra first choice, such as "Every team". */
  extra?: { id: string; label: string; rounds: number };
}) {
  const [q, setQ] = useState("");
  const all = useMemo(() => pickerTeams(map.teams.filter((t) => !include || include(t.id))), [map, include]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const found = s ? all.filter((t) => t.label.toLowerCase().includes(s) || t.name.toLowerCase().includes(s)).slice(0, 12) : mainList(all);
    const head = extra && (!s || extra.label.toLowerCase().includes(s)) ? [{ id: extra.id, label: extra.label, name: extra.label, rounds: extra.rounds }] : [];
    return [...head, ...found];
  }, [all, q, extra]);
  // show only the rows that fit in the window, whole; search finds the rest (no scrolling)
  const ul = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState<{ q: string; n: number } | null>(null);
  const shown = useMemo(() => {
    if (!fit || fit.q !== q || fit.n >= list.length) return list;
    // fewer rows than teams: keep about a third for Game Changers, so they never drop off the list
    const isGc = (t: (typeof list)[number]) => "gc" in t && !!t.gc;
    const gc = q ? [] : list.filter(isGc);
    const g = Math.min(gc.length, Math.max(2, Math.round(fit.n * 0.35)));
    return [...list.filter((t) => !gc.includes(t)).slice(0, fit.n - g), ...gc.slice(0, g)];
  }, [fit, q, list]);
  const keys = useListKeys(shown.length, (i) => {
    close();
    onPick(shown[i].id);
  });
  useEffect(() => keys.setActive(0), [q]);
  useLayoutEffect(() => {
    const el = ul.current;
    if (!el) return;
    // measured where the menu opens (not where an earlier fit may have moved it); the menu may move
    // up as far as just under the header, so a row fits if it ends within that much room
    const menu = el.closest<HTMLElement>(".dd-menu");
    const moved = menu ? [menu.style.transform, menu.style.marginTop] : ["", ""];
    if (menu) {
      menu.style.transform = "";
      menu.style.marginTop = "";
    }
    const pad = menu ? parseFloat(getComputedStyle(menu).paddingBottom) + 2 : 14;
    const top = menu ? menu.getBoundingClientRect().top : el.getBoundingClientRect().top;
    const limit = top + (document.documentElement.clientHeight - 12 - popupTop()) - pad;
    const rows = [...el.querySelectorAll("li")];
    // first pass, every row on the page: keep those that end above the window's bottom margin;
    // then, with the rows chosen (some wrap onto two lines), drop one while the last still doesn't fit
    const n = !fit || fit.q !== q ? rows.filter((li) => li.getBoundingClientRect().bottom <= limit).length : fit.n;
    const over = !!fit && fit.q === q && rows.length > 0 && rows[rows.length - 1].getBoundingClientRect().bottom > limit;
    if (menu) [menu.style.transform, menu.style.marginTop] = moved;
    if (!fit || fit.q !== q) setFit({ q, n: Math.max(4, n) });
    else if (over && fit.n > 4) setFit({ q, n: fit.n - 1 });
  }, [q, fit, shown]);
  return (
    <span className="dd-team" onKeyDown={keys.onKeyDown}>
      <label className="picker2-search">
        <Icon name="search" size={18} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={copy.picker.search} aria-label={copy.picker.search} />
      </label>
      <ul className="dd-list team-list" role="listbox" aria-label="Teams" ref={ul}>
        {list.length === 0 && <li className="dim">{copy.picker.none}</li>}
        {shown.map((t, i) => (
          <li
            key={t.id}
            role="option"
            aria-selected={i === keys.active}
            className={t.id === current ? "current" : undefined}
            onMouseEnter={() => keys.setActive(i)}
            onClick={() => {
              close();
              onPick(t.id);
            }}
          >
            <span className="team-name">
              {t.label}
              {"gc" in t && t.gc && !/Game Changers/.test(t.label) ? (
                <abbr className="gc-tag" title={copy.picker.gc}>
                  GC
                </abbr>
              ) : null}
            </span>
            <span className="dim">{copy.picker.rounds(t.rounds)}</span>
          </li>
        ))}
      </ul>
    </span>
  );
}

export { cap };
