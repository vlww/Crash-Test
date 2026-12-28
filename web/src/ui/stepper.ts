/**
 * Turns a stream of wheel events into whole steps: one gesture, one step.
 *
 * A trackpad swipe sends a burst of events that rises, peaks and then decays for a second or
 * more of momentum. A mouse wheel sends one event per notch. Either way the first event of a
 * gesture moves one step and the rest of that gesture is ignored. A new gesture starts when:
 * - the stream has been quiet for `gap` ms, or
 * - it changes direction with a little force (a 1 px wobble at the end of a swipe doesn't count), or
 * - while momentum is decaying, the events surge again: a fresh swipe on top of the old one.
 */
export class WheelSteps {
  private last = -Infinity;
  private lastStep = -Infinity;
  private dir = 0;
  private peak = 0;
  private low = Infinity;
  private decaying = false;

  constructor(private gap = 200) {}

  /** Feed one wheel event (vertical delta in pixels, time in ms). Returns the step to take. */
  feed(dy: number, t: number): -1 | 0 | 1 {
    const a = Math.abs(dy);
    if (a < 1) return 0;
    const s = dy > 0 ? 1 : -1;
    const idle = t - this.last > this.gap;
    const flip = s !== this.dir && a >= 3;
    const surge = this.decaying && a > this.low * 2.5 + 8 && t - this.lastStep > 250;
    this.last = t;
    if (idle || flip || surge) {
      this.dir = s;
      this.peak = a;
      this.low = Infinity;
      this.decaying = false;
      this.lastStep = t;
      return s;
    }
    if (s !== this.dir) return 0;
    if (a > this.peak && !this.decaying) this.peak = a;
    if (!this.decaying && a < this.peak * 0.5) this.decaying = true;
    if (this.decaying) this.low = Math.min(this.low, a);
    return 0;
  }
}

/** Normalises a WheelEvent's vertical delta to pixels; horizontal-dominant events give 0. */
export function wheelDelta(e: { deltaX: number; deltaY: number; deltaMode: number }, page: number): number {
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return 0;
  return e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * page : e.deltaY;
}
