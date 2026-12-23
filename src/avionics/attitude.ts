import type { FlightTelemetry } from '@/contracts';

type Attitude = Pick<FlightTelemetry, 'rollDeg' | 'pitchDeg'>;

export function drawHorizonBackground(
  ctx: CanvasRenderingContext2D,
  pitchOffset: number,
  radius: number,
  sky: string | CanvasGradient,
  ground: string | CanvasGradient,
) {
  ctx.translate(0, pitchOffset);
  const extent = radius + Math.abs(pitchOffset);
  ctx.fillStyle = sky;
  ctx.fillRect(-radius, -extent, radius * 2, extent);
  ctx.fillStyle = ground;
  ctx.fillRect(-radius, 0, radius * 2, extent);
}

export function panelScaleY(mmWidth: number, mmHeight: number, pxWidth: number, pxHeight: number) {
  return (mmWidth * pxHeight) / (mmHeight * pxWidth);
}

export function trackAttitude() {
  let roll = NaN;
  let pitch = NaN;
  return (frame: Attitude) => {
    const changed = frame.rollDeg !== roll || frame.pitchDeg !== pitch;
    roll = frame.rollDeg;
    pitch = frame.pitchDeg;
    return changed;
  };
}
