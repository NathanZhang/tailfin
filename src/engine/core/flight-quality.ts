import type { RenderBudget } from '@engine/core/viewport-controls';

export const QUALITY_LEVELS = ['performance', 'balanced', 'high', 'ultra'] as const;
export type DetailLevel = (typeof QUALITY_LEVELS)[number];
export type QualityMode = DetailLevel | 'auto';

export interface CloudBudget {
  readonly scale: number;
  readonly raw: number;
  readonly resolve: number;
}
export interface FlightBudget {
  readonly screen: RenderBudget;
  readonly clouds: CloudBudget;
}
export interface QualityStatus {
  readonly mode: QualityMode;
  readonly level: DetailLevel;
  readonly measuredMs: number | null;
}

export const FLIGHT_BUDGETS: Record<DetailLevel, FlightBudget> = {
  performance: {
    screen: { pixels: 1_296_000, minDpr: 0.8, maxDpr: 1 },
    clouds: { scale: 0.49, raw: 720, resolve: 1440 },
  },
  balanced: {
    screen: { pixels: 2_332_800, minDpr: 1, maxDpr: 1.5 },
    clouds: { scale: 0.61, raw: 972, resolve: 1920 },
  },
  high: {
    screen: { pixels: 3_800_000, minDpr: 1, maxDpr: 2 },
    clouds: { scale: 0.74, raw: 1280, resolve: 2304 },
  },
  ultra: {
    screen: { pixels: 8_294_400, minDpr: 1.32, maxDpr: 2 },
    clouds: { scale: 0.89, raw: 1920, resolve: 3328 },
  },
};
export const isQualityMode = (q: unknown): q is QualityMode =>
  q === 'auto' || QUALITY_LEVELS.some((level) => q === level);

export function createFlightQuality(
  apply: (status: QualityStatus, budget: FlightBudget) => void,
  initial: QualityMode = 'auto',
) {
  let mode = initial;
  let level: DetailLevel = mode === 'auto' ? 'high' : mode;
  let measuredMs: number | null = null;
  const frames: number[] = [];
  let settleMs = 3800,
    headroom = 0,
    overload = 0,
    failedUpgrade: DetailLevel | undefined;
  const status = (): QualityStatus => ({ mode, level, measuredMs });
  const publish = () => apply(status(), FLIGHT_BUDGETS[level]);
  function select(next: QualityMode) {
    if (!isQualityMode(next)) throw new Error('Unknown graphics profile');
    mode = next;
    if (mode !== 'auto') level = mode;
    measuredMs = null;
    failedUpgrade = undefined;
    frames.length = headroom = overload = 0;
    settleMs = 1600;
    publish();
  }
  function observe(ms: number) {
    if (ms <= 0 || ms > 180 || !Number.isFinite(ms)) return;
    if (settleMs > 0) {
      settleMs -= ms;
      return;
    }
    frames.push(ms);
    if (frames.length < 90) return;
    frames.sort((a, b) => a - b);
    measuredMs = frames[67]!;
    frames.length = 0;
    if (mode === 'auto') {
      overload = measuredMs > 32 ? overload + 1 : 0;
      headroom = measuredMs < (level === 'high' ? 13.9 : 18.1) ? headroom + 1 : 0;
      const index = QUALITY_LEVELS.indexOf(level);
      const up = QUALITY_LEVELS[index + 1],
        down = QUALITY_LEVELS[index - 1];
      if (down && (overload >= 2 || measuredMs > 47)) {
        failedUpgrade = level;
        level = down;
        settleMs = 4600;
      } else if (up && headroom >= (up === failedUpgrade ? 18 : 6)) {
        level = up;
        settleMs = 5100;
      }
      if (settleMs > 0) headroom = overload = 0;
    }
    publish();
  }
  publish();
  return { select, observe, status };
}
