/**
 * Interface scale. The layout is designed at 1512x827; on bigger windows the panels,
 * header, toolbar and map labels grow with the window (never shrink below 1, cap 1.6)
 * so a 2560 screen looks like a 1512 one, only sharper.
 */
export function uiScale(w = window.innerWidth, h = window.innerHeight): number {
  return Math.max(1, Math.min(1.6, w / 1512, h / 827));
}

/** Font size in CSS px, scaled. */
export const fz = (px: number) => Math.round(px * uiScale() * 10) / 10;

export function installScale() {
  const set = () => document.documentElement.style.setProperty("--z", String(uiScale()));
  set();
  window.addEventListener("resize", set);
}
