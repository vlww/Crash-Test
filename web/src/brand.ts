/** Shapes from src/assets/brand/crash-test-plane.svg (pointing straight up, nose at y = -48). */
export const PLANE_LEFT: [number, number][] = [
  [0, -48], [-5, -44], [-8, -36], [-8, -14], [-45, 15], [-45, 25], [-8, 14], [-6.2, 31], [-20, 41], [-20, 47.5], [-4, 43.5], [0, 49],
];
export const PLANE_RIGHT: [number, number][] = PLANE_LEFT.map(([x, y]) => [-x, y]);
export const PLANE_COLORS = { left: "#FFFFFF", right: "#C4DCFF" };
export const SPOTTED_COLORS = { left: "#FF8A3D", right: "#E8611C" };

/**
 * Draw the plane centred at (x, y), `size` px tall, heading in radians (0 = up the screen,
 * clockwise). `alpha` fades it. `shadow` draws its shadow on the ground below (not part of the mark).
 */
export function drawPlane(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  size: number,
  colors = PLANE_COLORS,
  alpha = 1,
  shadow = true,
) {
  const k = size / 97;
  ctx.save();
  ctx.globalAlpha *= alpha;
  if (shadow) {
    ctx.save();
    ctx.translate(x + size * 0.2, y + size * 0.36);
    ctx.rotate(heading);
    ctx.scale(k, k);
    ctx.fillStyle = "rgba(11, 31, 75, 0.34)";
    poly(ctx, PLANE_LEFT);
    poly(ctx, PLANE_RIGHT);
    ctx.restore();
  }
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(k, k);
  ctx.fillStyle = colors.left;
  poly(ctx, PLANE_LEFT);
  ctx.fillStyle = colors.right;
  poly(ctx, PLANE_RIGHT);
  ctx.restore();
}

function poly(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.fill();
}
