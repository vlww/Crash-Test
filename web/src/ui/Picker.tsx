import { useEffect, useMemo, useRef, useState } from "react";
import { loadMapJsonCached } from "../engine/load";
import type { MapData, MapJson } from "../engine/types";
import { classifyRings } from "../render/island";
import { copy } from "../copy";
import { Icon } from "./Icon";
import { mainList, pickerTeams, shortName } from "./teams";

export const MAPS = ["haven", "lotus", "pearl", "split", "ascent"];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A small drawing of a map's island from its learned outline. */
export function MapThumb({ map, size = 44 }: { map: Pick<MapJson, "transform" | "outline"> | null; size?: number }) {
  const d = useMemo(() => {
    if (!map) return "";
    const t = map.transform;
    const { outer } = classifyRings(map);
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    const rings = outer.map((i) =>
      map.outline[i].map(([x, y]) => {
        const u = y * t.xMultiplier + t.xScalarToAdd;
        const v = x * t.yMultiplier + t.yScalarToAdd;
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
        return [u, v];
      }),
    );
    const s = 22 / Math.max(u1 - u0, v1 - v0);
    return rings.map((r) => r.map(([u, v], i) => `${i ? "L" : "M"}${(1 + (u - u0) * s).toFixed(1)} ${(1 + (v - v0) * s).toFixed(1)}`).join("") + "Z").join("");
  }, [map]);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="#FFFDF8" stroke="#0B1F4B" strokeWidth="0.6" />
    </svg>
  );
}

export function Picker({ mapName, map, teamId, onPick }: { mapName: string; map: MapData; teamId: string; onPick: (map: string, team: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pickMap, setPickMap] = useState(mapName);
  const [maps, setMaps] = useState<Record<string, MapData | MapJson | null>>({ [mapName]: map });
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const current = maps[pickMap] ?? (pickMap === mapName ? map : null);
  const all = useMemo(() => (current ? pickerTeams(current.teams) : []), [current]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? all.filter((t) => t.label.toLowerCase().includes(s) || t.name.toLowerCase().includes(s)).slice(0, 14) : mainList(all);
  }, [all, q]);
  const info = map.teams.find((t) => t.id === teamId);

  useEffect(() => {
    if (!open) return;
    for (const m of MAPS) if (!maps[m]) loadMapJsonCached(m).then((d) => setMaps((x) => ({ ...x, [m]: d }))).catch(() => undefined);
    window.setTimeout(() => input.current?.focus(), 0);
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  useEffect(() => setActive(0), [q, pickMap]);

  const choose = (id: string) => {
    setOpen(false);
    setQ("");
    onPick(pickMap, id);
  };

  return (
    <div className="picker2" ref={box}>
      <button className="pill" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setPickMap(mapName); setOpen(!open); }} title={copy.picker.label}>
        <MapThumb map={map} size={26} />
        <span>
          <b>{info ? shortName(info) : ""}</b> on {cap(mapName)}
        </span>
        <Icon name="chevron" size={16} />
      </button>
      {open && (
        <div
          className="picker2-panel"
          role="dialog"
          aria-label={copy.picker.label}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(list.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter" && list[active]) {
              e.preventDefault();
              choose(list[active].id);
            }
          }}
        >
          <div className="picker2-maps" role="radiogroup" aria-label="Map">
            {MAPS.map((m) => (
              <button key={m} role="radio" aria-checked={pickMap === m} className="map-choice" onClick={() => setPickMap(m)}>
                <MapThumb map={maps[m] ?? null} size={52} />
                <span>{cap(m)}</span>
              </button>
            ))}
          </div>
          <label className="picker2-search">
            <Icon name="search" size={18} />
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={copy.picker.search} aria-label={copy.picker.search} />
          </label>
          <ul className="picker2-list" role="listbox" aria-label="Teams">
            {!current && <li className="dim">Loading</li>}
            {current && list.length === 0 && <li className="dim">{copy.picker.none}</li>}
            {list.map((t, i) => (
              <li key={t.id} role="option" aria-selected={i === active} className={t.id === teamId && pickMap === mapName ? "current" : undefined}
                onMouseEnter={() => setActive(i)} onClick={() => choose(t.id)}>
                <span>{t.label}</span>
                <span className="mono dim">{copy.picker.rounds(t.rounds)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
