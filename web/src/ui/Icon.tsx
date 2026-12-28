export type IconName = "draw" | "smoke" | "timing" | "team" | "filters" | "report" | "help" | "search" | "chevron" | "play" | "pause";

/** Simple line icons drawn for this app (24 px grid, 2 px strokes). */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {name === "draw" && <path {...p} d="M4 20c3-1 5-4 7-8s4-6 9-7M16 4l4 1-1 4" />}
      {name === "smoke" && <path {...p} d="M6 17a4 4 0 1 1 1-7.9A5 5 0 0 1 17 8a4 4 0 1 1 1 8H6z" />}
      {name === "timing" && (
        <>
          <circle {...p} cx="12" cy="13" r="8" />
          <path {...p} d="M12 9v4l3 2M9 2h6" />
        </>
      )}
      {name === "team" && (
        <>
          <circle {...p} cx="9" cy="8" r="3.5" />
          <path {...p} d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.5a6.5 6.5 0 0 1 3 5.5" />
        </>
      )}
      {name === "filters" && <path {...p} d="M4 6h16M7 12h10M10 18h4" />}
      {name === "report" && <path {...p} d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5" />}
      {name === "help" && (
        <>
          <circle {...p} cx="12" cy="12" r="9" />
          <path {...p} d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" />
        </>
      )}
      {name === "search" && (
        <>
          <circle {...p} cx="11" cy="11" r="6.5" />
          <path {...p} d="M16 16l4.5 4.5" />
        </>
      )}
      {name === "chevron" && <path {...p} d="M6 9l6 6 6-6" />}
      {name === "play" && <path {...p} fill="currentColor" d="M8 5l11 7-11 7z" />}
      {name === "pause" && <path {...p} d="M9 5v14M15 5v14" />}
    </svg>
  );
}
