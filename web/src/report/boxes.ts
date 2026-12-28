/** US Letter. Margins of 40 pt keep everything inside A4's printable area when scaled to fit (97%). */
export const W = 612;
export const H = 792;
export const M = 40;

/** A piece of text on the page, top-left based, for the overlap check. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  s: string;
}

/** Every pair of text boxes that overlap, and every box outside the margins. */
export function overlaps(boxes: Box[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    if (a.x < M - 0.5 || a.x + a.w > W - M + 0.5 || a.y < 8 || a.y + a.h > H - 8) out.push(`"${a.s}" outside the margins`);
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 0.4 && oy > 0.4) out.push(`"${a.s}" overlaps "${b.s}"`);
    }
  }
  return out;
}
