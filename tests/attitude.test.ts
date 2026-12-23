import { afterEach, describe, expect, it, vi } from 'vitest';
import { DisposableBag } from '@engine/core/disposable';
import { computeActiveNavSolution } from '@/avionics/canvas-primitives';
import { createG1000Avionics } from '@/avionics/g1000-system';
import { horizon } from '@/avionics/jet-displays';
import { renderPfd } from '@/avionics/pfd-renderer';
import { PITCH_PX_PER_DEGREE } from '@/avionics/synthetic-vision';
import { createAirbusDisplays } from '@/avionics/widebody-displays';
import { createTransportDisplays } from '@/avionics/transport-displays';
import { LOAD_COUNT, releaseTime } from '@/gameplay/airdrop';
import { createInitialTelemetry } from '@/simulation/flight-atmosphere';

afterEach(() => vi.unstubAllGlobals());

function traceInstruments(labels?: string[]) {
  const angles: number[] = [];
  const noop = () => {};
  vi.stubGlobal('document', {
    createElement() {
      const canvas = { width: 0, height: 0, getContext: () => ctx };
      const scales: number[] = [];
      let scaleY = 1;
      const ctx = new Proxy(
        {
          fillText(value: string) {
            if (
              (canvas.width === 3072 && canvas.height === 384) ||
              (canvas.width === 1024 && canvas.height === 640)
            )
              labels?.push(value);
          },
          save() {
            scales.push(scaleY);
          },
          restore() {
            scaleY = scales.pop() ?? 1;
          },
          scale(x: number, y: number) {
            scaleY *= y / x;
          },
          rotate(a: number) {
            const aspect =
              canvas.width === 3072
                ? 273 / 384 / (279 / 512)
                : canvas.width === 2560
                  ? 302 / 384 / (419 / 512)
                  : canvas.width === 1024
                    ? 202 / 640 / (310 / 1024)
                    : 26 / 59 / (61 / 140);
            if (scaleY !== 1)
              angles.push(
                (-Math.atan2(Math.sin(a) * scaleY * aspect, Math.cos(a)) * 180) / Math.PI,
              );
          },
          createLinearGradient: () => ({ addColorStop: noop }),
          createRadialGradient: () => ({ addColorStop: noop }),
        },
        { get: (target, prop): unknown => Reflect.get(target, prop) ?? noop },
      );
      return canvas;
    },
  });
  return angles;
}

describe('Attitude under motion', () => {
  it.each([-80, 80])('covers both primary displays at %i° pitch through a full roll', (pitch) => {
    traceInstruments();
    const frame = createInitialTelemetry('swiss-alps', 0.7);
    frame.pitchDeg = pitch;
    const ctx = document.createElement('canvas').getContext('2d')!;
    const bands: { top: number; bottom: number; width: number }[] = [];
    let offset = 0;
    ctx.translate = (x, y) => {
      if (x === 0) offset = y;
    };
    ctx.fillRect = (x, y, width, height) => {
      if (x < 0 && width > 200) bands.push({ top: y + offset, bottom: y + height + offset, width });
    };
    horizon(ctx, frame, false);
    expect(bands[0]!.top).toBeLessThanOrEqual(-124);
    expect(bands[0]!.bottom).toBeGreaterThanOrEqual(124);
    expect(bands[0]!.width).toBeGreaterThanOrEqual(248);

    bands.length = 0;
    renderPfd(ctx, 0, frame, computeActiveNavSolution(frame), false);
    const radius = Math.hypot(512, ((608 - 266) * (202 / 640)) / (310 / 1024));
    expect(bands[0]!.top).toBeLessThanOrEqual(-radius);
    expect(bands[1]!.bottom).toBeGreaterThanOrEqual(radius);
    expect(bands[0]!.bottom).toBeCloseTo(pitch * PITCH_PX_PER_DEGREE);
    expect(bands[1]!.top).toBeCloseTo(bands[0]!.bottom);
    expect(Math.min(bands[0]!.width, bands[1]!.width)).toBeGreaterThanOrEqual(2 * radius);
  });

  it('keeps ground speed distinct from true airspeed, even at zero horizontal velocity', () => {
    const labels: string[] = [];
    traceInstruments(labels);
    const frame = createInitialTelemetry('swiss-alps', 0.7);
    const bag = new DisposableBag();
    const deck = createTransportDisplays(bag, '00171');
    const system = createG1000Avionics();
    try {
      frame.groundSpeedKt = 137.7;
      frame.tasKt = 328;
      deck.update(frame, 0, false, { busy: false, following: false, elapsedSeconds: 0 });
      expect(labels).toContain('GS 138  TAS 328');
      frame.groundSpeedKt = 0;
      system.update(0, 0, frame);
      expect(labels.filter((text) => text.endsWith('GS 0 KT'))).toHaveLength(2);
      delete frame.groundSpeedKt;
      system.update(0.1, 0.1, frame);
      expect(labels.filter((text) => text.endsWith('GS 328 KT'))).toHaveLength(2);
    } finally {
      system.dispose();
      bag.dispose();
    }
  });

  it('tracks transport attitude and shows the exact cargo count on a paused release frame', () => {
    const labels: string[] = [];
    const angles = traceInstruments(labels);
    const frame = createInitialTelemetry('swiss-alps', 0.7);
    const bag = new DisposableBag();
    const deck = createTransportDisplays(bag, '00171');
    const last = releaseTime(LOAD_COUNT - 1);
    const render = (time: number, busy = true) => {
      labels.length = angles.length = 0;
      deck.update(frame, time, false, { busy, following: false, elapsedSeconds: time });
    };
    try {
      render(last - 0.01);
      expect(labels.slice(-2)).toEqual(['ON BOARD', '01']);
      render(last);
      expect(labels.slice(-2)).toEqual(['ON BOARD', '00']);
      const version = deck.screen.version;
      render(last);
      expect(deck.screen.version).toBe(version);
      frame.rollDeg = -16.5;
      render(last + 0.01);
      expect(angles).toHaveLength(2);
      for (const angle of angles) expect(angle).toBeCloseTo(frame.rollDeg, 6);
      render(last + 0.01, false);
      expect(labels).toContain('FLIGHT');
      expect(labels).not.toContain('AIRDROP');
    } finally {
      bag.dispose();
    }
  });
  it('updates standby and primary instruments between map frames and after re-entry', () => {
    const angles = traceInstruments();
    const system = createG1000Avionics();
    const frame = createInitialTelemetry('swiss-alps', 0.7);
    try {
      system.update(0, 0, frame);
      const map = system.mfdTexture.version;
      const primary = system.pfdTexture.version;
      for (const roll of [28.4, 0, -19.6, 179.9, -179.9]) {
        angles.length = 0;
        frame.rollDeg = roll;
        system.update(0.006, 0.03, frame);
        expect(angles).toHaveLength(3);
        for (const indicated of angles) expect(indicated).toBeCloseTo(roll, 6);
        expect(system.mfdTexture.version).toBe(map);
      }
      frame.pitchDeg += 3;
      system.update(0.01, 0.04, frame);
      expect(system.pfdTexture.version).toBe(primary + 6);
      system.update(0.011, 0.051, frame);
      expect(system.mfdTexture.version).toBe(map + 1);
      frame.rollDeg = -9;
      system.update(0.01, 0.061, frame, false);
      expect(system.pfdTexture.version).toBe(primary + 7);
      system.update(0.01, 0.071, frame);
      expect(system.pfdTexture.version).toBe(primary + 8);
    } finally {
      system.dispose();
    }
  });
  it('keeps both widebody horizons on the current bank without repainting the control unit', () => {
    const angles = traceInstruments();
    const frame = createInitialTelemetry('swiss-alps', 0.7);
    const bag = new DisposableBag();
    const system = createAirbusDisplays(bag);
    try {
      system.update(frame, 0, true);
      const controls = system.readout.version;
      let elapsed = 0;
      for (const roll of [-28.2, 12.04, 0]) {
        angles.length = 0;
        frame.rollDeg = roll;
        elapsed += 1 / 60;
        system.update(frame, elapsed, false);
        expect(angles).toHaveLength(2);
        for (const indicated of angles) expect(indicated).toBeCloseTo(roll, 6);
        expect(system.readout.version).toBe(controls);
      }
      system.update(frame, 0.07, false);
      expect(system.readout.version).toBe(controls + 1);
    } finally {
      bag.dispose();
    }
  });
});
