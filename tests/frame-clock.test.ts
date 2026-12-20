import { expect, it } from 'vitest';
import { FrameClock } from '@engine/core/frame-clock';

it.each([0.25, 1, 2])('keeps visible stalls in the simulation at %sx', (scale) => {
  const clock = new FrameClock();
  clock.reset(100);
  let total = 0;
  for (const now of [116, 283, 299, 499, 550, 1740, 1800, 1850, 1900, 1950, 2000]) {
    const { dt } = clock.tick(now, scale);
    expect(dt).toBeLessThanOrEqual(0.5);
    clock.advance(dt, (h, elapsed) => {
      expect(h).toBeLessThanOrEqual(0.1);
      total += h;
      expect(elapsed).toBeCloseTo(total, 10);
    });
  }
  expect(total).toBeCloseTo(1.9 * scale, 10);
});

it('redraws a paused frame without running catch-up across visibility or manual loop changes', () => {
  const clock = new FrameClock();
  clock.reset(100);
  clock.advance(clock.tick(950, 1).dt);
  clock.advance(clock.tick(975, 0).dt, (dt, elapsed) => {
    expect(dt).toBe(0);
    expect(elapsed).toBe(0.5);
  });
  clock.advance(clock.tick(995, 1).dt);
  clock.reset(9000);
  clock.advance(clock.tick(9020, 1).dt);
  expect(clock.elapsed).toBeCloseTo(0.54, 10);
});
