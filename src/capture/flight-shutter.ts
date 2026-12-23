import type { WebGPURenderer } from 'three/webgpu';
import type { FlightMapCoverage } from '@/contracts';
import type { GlobalTerrainWorldHandle } from '@/world/terrain-world';

type CaptureMap = Pick<
  GlobalTerrainWorldHandle,
  'readyPromise' | 'prepareCapture' | 'endCaptureTake'
>;

export function createFlightCapture(
  terrain: CaptureMap,
  renderer: Pick<WebGPURenderer, 'backend'>,
  draw: () => void,
) {
  let locked: FlightMapCoverage | undefined;
  let busy = false;
  let generation = 0;
  function endCaptureTake() {
    generation++;
    locked = undefined;
    terrain.endCaptureTake();
  }
  async function prepare(span?: number) {
    if (busy || (span !== undefined && locked))
      throw new Error('Flight capture already in progress');
    busy = true;
    const token = generation;
    const assertActive = () => {
      if (token !== generation) throw new Error('Flight capture cancelled');
    };
    try {
      await terrain.readyPromise;
      assertActive();
      const coverage = await terrain.prepareCapture(span);
      assertActive();
      if (locked) {
        for (const key of Object.keys(locked) as (keyof FlightMapCoverage)[]) {
          if (coverage[key] !== locked[key]) throw new Error('Map changed during take: ' + key);
        }
      }
      draw();
      if (span !== undefined) {
        const backend = renderer.backend as {
          device?: { queue: { onSubmittedWorkDone(): Promise<void> } };
        };
        if (!backend.device) throw new Error('WebGPU required for flight recording');
        await backend.device.queue.onSubmittedWorkDone();
        assertActive();
        locked = { ...coverage };
      }
      return coverage;
    } catch (error) {
      if (span !== undefined && token === generation) endCaptureTake();
      throw error;
    } finally {
      busy = false;
    }
  }
  return {
    beginCaptureTake(spanMeters: number) {
      if (!Number.isFinite(spanMeters)) return Promise.reject(new RangeError('Missing map span'));
      return prepare(spanMeters);
    },
    endCaptureTake,
    prepareCaptureFrame: () => prepare(),
  };
}

export function createFlightShutter(
  canvas: HTMLCanvasElement,
  draw: () => void,
  disposed: () => boolean,
) {
  let armed: (() => void) | null = null;
  let presenting = false;

  function onLightningFrame(trigger: () => void) {
    armed = trigger;
    return () => {
      if (armed === trigger) armed = null;
    };
  }
  function present(flash: number) {
    if (!armed || flash < 0.36 || disposed()) return;
    const capture = armed;
    armed = null;
    presenting = true;
    try {
      capture();
    } finally {
      presenting = false;
    }
  }
  function capturePhoto() {
    return new Promise<Blob>((resolve, reject) => {
      if (disposed()) throw new Error('Flight closed');
      if (!presenting) draw();
      canvas.toBlob(
        (photo) => (photo ? resolve(photo) : reject(new Error('Frame unavailable'))),
        'image/png',
      );
    });
  }
  return { present, onLightningFrame, capturePhoto };
}
