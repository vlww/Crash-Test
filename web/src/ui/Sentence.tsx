import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { loadMapCached } from "../engine/load";
import type { MapData } from "../engine/types";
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
  // keep the menu inside the window: shift it left or right, and cap its height
  useLayoutEffect(() => {
    const m = menu.current;
    if (!open || !m) return;
    keepInside(m);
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

/** Moves a popup that opened off the window's edge back inside it (12 px margin). */
export function keepInside(m: HTMLElement, pad = 12) {
  m.style.transform = "";
  m.style.maxHeight = "";
  const r = m.getBoundingClientRect();
  const W = document.documentElement.clientWidth;
  const H = document.documentElement.clientHeight;
  // on big screens the interface is zoomed: the box is measured in screen pixels, styles are in CSS pixels
  const zoom = m.offsetHeight ? r.height / m.offsetHeight : 1;
  let dx = 0;
  if (r.right > W - pad) dx = W - pad - r.right;
  if (r.left + dx < pad) dx = pad - r.left;
  if (dx) m.style.transform = `translateX(${Math.round(dx / zoom)}px)`;
  if (r.bottom > H - pad) m.style.maxHeight = `${Math.max(160, (H - pad - r.top) / zoom)}px`;
}

/** Keyboard-friendly list: arrows move, Enter picks. */
function useListKeys(n: number, pick: (i: number) => void) {
  const [active, setActive] = useState(0);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(n - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (n) pick(active);
    }
  };
  return { active, setActive, onKeyDown };
}

export function MapMenu({ current, onPick, close }: { current: string; onPick: (m: string) => void; close: () => void }) {
  const [maps, setMaps] = useState<Record<string, MapData | null>>({});
  useEffect(() => {
    for (const m of MAPS) loadMapCached(m).then((d) => setMaps((x) => ({ ...x, [m]: d }))).catch(() => undefined);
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

export function RouteMenu({ choices, current, onPick, close }: { choices: RouteChoice[]; current: string | null; onPick: (id: string) => void; close: () => void }) {
  const keys = useListKeys(choices.length, (i) => {
    if (choices[i].disabled) return;
    close();
    onPick(choices[i].id);
  });
  return (
    <ul className="dd-list" role="listbox" aria-label="Route" tabIndex={0} autoFocus onKeyDown={keys.onKeyDown} ref={(el) => el?.focus()}>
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
  const keys = useListKeys(list.length, (i) => {
    close();
    onPick(list[i].id);
  });
  useEffect(() => keys.setActive(0), [q]);
  return (
    <span className="dd-team" onKeyDown={keys.onKeyDown}>
      <label className="picker2-search">
        <Icon name="search" size={18} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={copy.picker.search} aria-label={copy.picker.search} />
      </label>
      <ul className="dd-list" role="listbox" aria-label="Teams">
        {list.length === 0 && <li className="dim">{copy.picker.none}</li>}
        {list.map((t, i) => (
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
            <span>{t.label}</span>
            <span className="dim">{"gc" in t && t.gc ? copy.picker.gcRounds(t.rounds) : copy.picker.rounds(t.rounds)}</span>
          </li>
        ))}
      </ul>
    </span>
  );
}

export { cap };
