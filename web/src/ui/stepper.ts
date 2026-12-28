/**
 * Turns a stream of wheel events into whole steps: one gesture, one step.
 *
 * The first clear wheel input moves one step and locks. The lock opens only when the step's
 * animation has finished AND no wheel event has arrived for `quiet` ms; every wheel event during
 * the lock, of any size or direction, restarts that wait. Nothing about the deltas themselves
 * (rising, changing, adding up) ever opens it, so a long, slow, uneven or hard scroll is one step,
 * and trackpad momentum can't become a second one.
 */
export class WheelSteps {
  private lastWheel = -Infinity;
  private animEnd = -Infinity;

  /**
   * @param quiet ms without a wheel event before a new gesture can start
   * @param clear the smallest delta (px) that counts as a wheel input when unlocked
   */
  constructor(
    private quiet = 250,
    private clear = 1,
  ) {}

  /** True when the next clear wheel input would move. */
  ready(t: number): boolean {
    return t >= this.animEnd && t - this.lastWheel >= this.quiet;
  }

  /**
   * Feed one wheel event (vertical delta in pixels, time in ms) and the length of the animation
   * a step would play. Returns the step to take.
   */
  feed(dy: number, t: number, anim = 0): -1 | 0 | 1 {
    if (!this.ready(t)) {
      this.lastWheel = t;
      return 0;
    }
    if (Math.abs(dy) < this.clear) return 0;
    this.lastWheel = t;
    this.animEnd = t + anim;
    return dy > 0 ? 1 : -1;
  }

  /** Another input (a key, a swipe, a dot) started an animation: the wheel waits for it too. */
  moved(t: number, anim: number) {
    this.animEnd = Math.max(this.animEnd, t + anim);
  }
}

/** One step's animation, in ms. Short enough that two gestures 600 ms apart are two steps. */
export const STEP_MS = 520;

/** The animation for a move of `far` steps (dots and Home/End can jump several). */
export function stepMs(far: number, reduced: boolean): number {
  if (reduced || far <= 0) return 0;
  return Math.min(1100, STEP_MS + 180 * (far - 1));
}

/** Normalises a WheelEvent's vertical delta to pixels; horizontal-dominant events give 0. */
export function wheelDelta(e: { deltaX: number; deltaY: number; deltaMode: number }, page: number): number {
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return 0;
  return e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * page : e.deltaY;
}
