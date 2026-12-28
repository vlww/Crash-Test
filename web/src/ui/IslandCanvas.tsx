import { useEffect, useRef } from "react";
import { drawIsland, type IslandLayer } from "../render/island";
import { mapBounds, View } from "../render/view";
import type { MapData } from "../engine/types";
import { fz } from "../ui/scale";

export interface IslandDraw {
  (ctx: CanvasRenderingContext2D, view: View, t: number): void;
}

/**
 * A map island with an overlay drawn every frame. `draw` receives the view so callers can
 * project world coordinates. Pass `animate` to redraw continuously.
 */
export function IslandCanvas({ map, draw, animate = true, labels = true, className, onClickWorld, ariaLabel }: {
  map: MapData;
  draw?: IslandDraw;
  animate?: boolean;
  labels?: boolean | "sites";
  className?: string;
  onClickWorld?: (x: number, y: number, px: number, py: number) => void;
  ariaLabel: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const viewRef = useRef<View | null>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    let island: IslandLayer | null = null;
    let view: View | null = null;
    let raf = 0;
    let t = 0;
    let last = 0;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const size = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = c.clientWidth;
      h = c.clientHeight;
      if (!w || !h) return;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      // leave room below and to the right for the island's cliff and soft shadow, so the canvas
      // edge never cuts it in a straight line
      const fit = (room: number) => new View(map.transform, { x: 0, y: 0, w: w - room * 0.55, h: h - room }, mapBounds(map), 0.04);
      const depth = Math.max(10, Math.min(26, 2400 * fit(22).scale));
      view = fit(Math.round(depth * 4.6));
      viewRef.current = view;
      island = drawIsland(map, view, w, h, dpr);
    };
    const paint = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      if (!island || !view) return;
      ctx.drawImage(island.canvas as HTMLCanvasElement, 0, 0, w, h);
      if (labels) {
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `600 ${fz(10.5)}px "Archivo Variable", sans-serif`;
        for (const co of labels === "sites" ? [] : map.callouts) {
          if (co.region === "Site") continue;
          const [x, y] = view.toScreen(co.x, co.y);
          const label = co.super === "Attacker Side" ? "Attacker spawn" : co.super === "Defender Side" ? "Defender spawn" : co.region;
          ctx.strokeStyle = "rgba(251,248,241,0.9)";
          ctx.lineWidth = 3;
          ctx.strokeText(label, x, y);
          ctx.fillStyle = "rgba(22,40,84,0.7)";
          ctx.fillText(label, x, y);
        }
      }
      drawRef.current?.(ctx, view, t);
      // site letters last, so markers never hide them
      if (labels) {
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `900 ${Math.round(Math.max(16, view.scale * 900))}px "Archivo Variable", sans-serif`;
        ctx.lineJoin = "round";
        for (const s of map.sites) {
          const [x, y] = view.toScreen(s.center[0], s.center[1]);
          ctx.strokeStyle = "rgba(251, 248, 241, 0.85)";
          ctx.lineWidth = 4;
          ctx.strokeText(s.letter, x, y);
          ctx.fillStyle = "rgba(226, 85, 43, 0.9)";
          ctx.fillText(s.letter, x, y);
        }
      }
    };
    const frame = (now: number) => {
      t += Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      paint();
      if (animate) raf = requestAnimationFrame(frame);
    };
    size();
    raf = requestAnimationFrame(frame);
    const ro = new ResizeObserver(() => {
      size();
      paint();
    });
    ro.observe(c);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [map, animate, labels]);
  return (
    <canvas
      ref={ref}
      className={className}
      role="img"
      aria-label={ariaLabel}
      onClick={(e) => {
        const v = viewRef.current;
        if (!v || !onClickWorld) return;
        const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
        const px = e.clientX - r.left;
        const py = e.clientY - r.top;
        const [x, y] = v.toWorld(px, py);
        onClickWorld(x, y, px, py);
      }}
    />
  );
}
