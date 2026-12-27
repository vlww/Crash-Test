import { useEffect, useRef } from "react";
import { Sky } from "../render/sky";

/** The animated sky behind the non-Lab pages. */
export function SkyBackdrop({ altitude = 0.35, cloudsLeftOf = 1 }: { altitude?: number; cloudsLeftOf?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const alt = useRef(altitude);
  alt.current = altitude;
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    const sky = new Sky();
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let raf = 0;
    let t = 0;
    let last = 0;
    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(c.clientWidth * dpr);
      c.height = Math.round(c.clientHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sky.resize(c.clientWidth, c.clientHeight);
      // keep clouds off the text: left of the map column when there is one
      const mapCol = document.querySelector(".split-map")?.getBoundingClientRect();
      const right = cloudsLeftOf < 1 && mapCol && mapCol.width > 0 ? Math.min(mapCol.right, c.clientWidth * cloudsLeftOf) : c.clientWidth * cloudsLeftOf;
      sky.cloudArea = { top: 64, right, fade: Math.min(300, right * 0.35) };
    };
    size();
    requestAnimationFrame(size);
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      t += Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      sky.draw(ctx, alt.current, t, reduced);
    };
    raf = requestAnimationFrame(frame);
    window.addEventListener("resize", size);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
    };
  }, []);
  return <canvas ref={ref} className="backdrop" aria-hidden="true" />;
}
