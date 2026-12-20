// Keep updates small enough for the flight solver and render only the final
// state. Carry unusually long stalls forward instead of dropping elapsed time
// or running an unbounded number of updates before the next input event.
const STEP_SECONDS = 0.1;
export const MAX_FRAME_SECONDS = 5 * STEP_SECONDS;

export class FrameClock {
  private lastMs = 0;
  private pending = 0;
  elapsed = 0;

  reset(nowMs: number) {
    this.lastMs = nowMs;
    this.pending = 0;
  }

  tick(nowMs: number, scale: number) {
    const rawMs = Math.max(0, nowMs - this.lastMs);
    this.lastMs += rawMs;
    this.pending = scale > 0 ? this.pending + rawMs * 0.001 * scale : 0;
    const dt = Math.min(this.pending, MAX_FRAME_SECONDS);
    this.pending -= dt;
    return { rawMs, dt };
  }

  advance(dt: number, update?: (step: number, elapsed: number) => void) {
    const count = Math.max(1, Math.ceil(dt / STEP_SECONDS));
    const step = dt / count;
    for (let i = 0; i < count; i++) {
      this.elapsed += step;
      update?.(step, this.elapsed);
    }
  }
}
