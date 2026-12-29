import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { copy } from "../copy";
import { Icon } from "../ui/Icon";
import { keepInside } from "../ui/Sentence";
import { abilityLabel, agentName, FEW_ROUNDS, filterOptions, isPicked, NO_PICK, type CoachData, type Pick, type Side } from "./model";

const gun = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/**
 * One tidy panel for every filter: when, players, agents, composition, patch, weapon and ability.
 * The button says how many rounds are left and warns when that's few.
 */
export function FilterPanel({
  coach,
  side,
  pick,
  onChange,
  left,
  extra,
  align = "right",
}: {
  coach: CoachData | null;
  side: Side;
  pick: Pick;
  onChange: (p: Pick) => void;
  /** rounds left after every filter */
  left: number;
  /** other active filters to show and clear (from Scout or Black Box) */
  extra?: ReactNode;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const opts = useMemo(() => (coach ? filterOptions(coach, side) : null), [coach, side]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (open && panel.current) keepInside(panel.current);
  }, [open, pick]);
  const total = opts?.rounds ?? 0;
  const few = left < FEW_ROUNDS;
  const on = isPicked(pick) || !!extra;
  return (
    <div className={`fp${align === "left" ? " fp-left" : ""}`} ref={box}>
      <button type="button" className={`fp-btn${on ? " on" : ""}${few ? " few" : ""}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        <Icon name="filters" size={16} />
        {copy.filters.button}
        <span className="fp-n">{on ? copy.filters.leftShort(left, total) : copy.filters.all(total)}</span>
      </button>
      {open && opts && (
        <div className="fp-panel" role="dialog" aria-label={copy.filters.button} ref={panel}>
          <FilterBody coach={coach} side={side} pick={pick} onChange={onChange} left={left} extra={extra} done={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

/** The filter sections themselves, for the Scout popup and the Lab's Filters tool. */
export function FilterBody({
  coach,
  side,
  pick,
  onChange,
  left,
  extra,
  done,
}: {
  coach: CoachData | null;
  side: Side;
  pick: Pick;
  onChange: (p: Pick) => void;
  left: number;
  extra?: ReactNode;
  /** the popup's own close button (it can sit over the Filters button when it moves up to fit) */
  done?: () => void;
}) {
  const opts = useMemo(() => (coach ? filterOptions(coach, side) : null), [coach, side]);
  if (!opts) return null;
  const total = opts.rounds;
  const few = left < FEW_ROUNDS;
  const on = isPicked(pick) || !!extra;
  const isLineup = !!opts.lineup && pick.players.length === opts.lineup.names.length && opts.lineup.names.every((n) => pick.players.includes(n));
  const toggle = (k: "players" | "agents" | "patches" | "weapons" | "abilities", v: string) => {
    const cur = pick[k];
    onChange({ ...pick, [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  const chips = (k: "players" | "agents" | "patches" | "weapons" | "abilities", list: [string, number][], label: (v: string) => string, max = 10) =>
    list.slice(0, max).map(([v, n]) => (
      <button key={v} type="button" className="fchip" aria-pressed={pick[k].includes(v)} onClick={() => toggle(k, v)}>
        {label(v)} <small>{n}</small>
      </button>
    ));
  return (
    <>

      <div className="fp-head">
        <b className={few ? "few" : undefined}>{copy.filters.left(left, total)}</b>
        {few && <span className="fp-warn">{copy.filters.few}</span>}
        {(on || extra) && (
          <button type="button" className="linkish" onClick={() => onChange({ ...NO_PICK, side })}>
            {copy.filters.clear}
          </button>
        )}
        {done && (
          <button type="button" className="fp-done" onClick={done}>
            {copy.filters.done}
          </button>
        )}
      </div>
      {extra && <div className="fp-row">{extra}</div>}
      {opts.lineup && (
        <div className="fp-row">
          <span className="fp-k">{copy.filters.lineup}</span>
          <button
            type="button"
            className="fchip"
            aria-pressed={isLineup}
            onClick={() => onChange({ ...pick, players: isLineup ? [] : opts.lineup!.names })}
          >
            {copy.filters.latestLineup} <small>{opts.lineup.rounds}</small>
          </button>
          <span className={`fp-names${opts.lineup.rounds < FEW_ROUNDS ? " few" : ""}`}>
            {opts.lineup.names.join(", ")}
            {opts.lineup.rounds < FEW_ROUNDS ? `. ${copy.filters.smallLineup(opts.lineup.rounds)}` : ""}
          </span>
        </div>
      )}
      <div className="fp-row">
        <span className="fp-k">{copy.filters.when}</span>
        <button type="button" className="fchip" aria-pressed={pick.recent} onClick={() => onChange({ ...pick, recent: !pick.recent })}>
          {copy.filters.recent}
        </button>
      </div>
      <div className="fp-row">
        <span className="fp-k">{copy.filters.buy}</span>
        {opts.buys.map(([b, n]) => (
          <button key={b} type="button" className="fchip" aria-pressed={pick.buy === b} onClick={() => onChange({ ...pick, buy: pick.buy === b ? null : b })}>
            {copy.filters.buys[b]} <small>{n}</small>
          </button>
        ))}
      </div>
      <div className="fp-row">
        <span className="fp-k">{copy.filters.players}</span>
        {chips("players", opts.players, (v) => v, 7)}
      </div>
      <div className="fp-row">
        <span className="fp-k">{copy.filters.agents}</span>
        {chips("agents", opts.agents, agentName, 10)}
      </div>
      {opts.comps.length > 1 && (
        <div className="fp-row">
          <span className="fp-k">{copy.filters.comp}</span>
          {opts.comps.slice(0, 4).map(([v, n]) => (
            <button key={v} type="button" className="fchip" aria-pressed={pick.comp === v} onClick={() => onChange({ ...pick, comp: pick.comp === v ? null : v })}>
              {v.split(",").map(agentName).join(", ")} <small>{n}</small>
            </button>
          ))}
        </div>
      )}
      <div className="fp-row">
        <span className="fp-k">{copy.filters.patch}</span>
        {chips("patches", opts.patches, (v) => v, 8)}
      </div>
      {opts.weapons.length > 0 && (
        <div className="fp-row">
          <span className="fp-k">{copy.filters.weapon}</span>
          {chips("weapons", opts.weapons, gun, 6)}
        </div>
      )}
      <div className="fp-row">
        <span className="fp-k">{copy.filters.ability}</span>
        {chips("abilities", opts.abilities, abilityLabel, 8)}
      </div>
      <p className="fp-note">{copy.scout.ults}</p>
    </>
  );
}
