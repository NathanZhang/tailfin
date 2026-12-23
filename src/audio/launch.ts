import { ease } from '@engine/core/math';
import type { LaunchSound } from '@/gameplay/aircraft-action';
import { HANDOFF, IGNITION, RELEASE, RESEAT, thrust } from '@/gameplay/launch';
import { createActionBus, proximity, pulse } from './action-bus';
import type { AudioGraph } from './engine-synth';
import { SPEED_OF_SOUND_MPS } from './thunder';

export function launchLevels(input: LaunchSound, cabin: boolean) {
  const { time, restoring, rangeM, distanceM } = input;
  const close = proximity(distanceM, 49) * (cabin ? 0.38 : 1);
  const latch = restoring
    ? pulse(time - RESEAT, 0.096) * 0.53 + pulse(time - RESEAT - 0.26, 0.078) * 0.28
    : pulse(time - RELEASE + 0.29, 0.074) + pulse(time - RELEASE, 0.131);
  const release = restoring ? 0 : pulse(time - RELEASE + 0.03, 0.274);
  const burn = time - IGNITION - Math.min(0.39, rangeM / SPEED_OF_SOUND_MPS);
  const level = restoring ? 0 : (1 - ease(HANDOFF - 1.75, HANDOFF, time)) * (cabin ? 0.24 : 1);
  const attack = pulse(burn, 0.318) * level;
  const running = Math.sqrt(thrust(IGNITION + burn)) * level;
  const grit = 0.89 + 0.068 * Math.sin(49 * burn) + 0.041 * Math.sin(31.26 * burn);
  const near = proximity(rangeM, 139);
  const low = proximity(rangeM, 378);
  return {
    latch: close * latch,
    release: close * release,
    surge: low * attack,
    rumble: low * running * (0.87 + 0.13 * grit),
    exhaust: near * (running + 0.39 * attack) * grit * (cabin ? 0.27 : 1),
    pan: input.pan * 0.87,
  };
}

export function createLaunchSound(graph: AudioGraph) {
  const { pinkBuffer, brownBuffer, whiteBuffer } = graph;
  const { layer, image, send, setPaused, dispose } = createActionBus(graph);
  const catches = layer(pinkBuffer, 819, 8.5);
  const steel = layer(whiteBuffer, 2240, 17);
  const impulse = layer(brownBuffer, 143, 1.14);
  const pressure = layer(pinkBuffer, 1729, 0.95);
  const body = layer(brownBuffer, 67, 0.64, image);
  const combustion = layer(brownBuffer, 154, 0.78, image);
  const rasp = layer(pinkBuffer, 651, 0.54, image);
  const air = layer(pinkBuffer, 2650, 0.86, image);
  return {
    update(input: LaunchSound, cabin: boolean, paused: boolean) {
      const p = launchLevels(input, cabin);
      setPaused(paused);
      send(catches.gain, 4.38 * p.latch, 0.006);
      send(steel.gain, 4.16 * p.latch, 0.005);
      send(impulse.gain, 4.03 * p.latch + 1.21 * p.release, 0.009);
      send(pressure.gain, 1.23 * p.release, 0.026);
      send(body.gain, 1.77 * p.rumble + 2.43 * p.surge, 0.029);
      send(body.pitch, 54 + 14 * p.rumble + 24 * p.surge, 0.072);
      send(combustion.gain, 1.41 * p.rumble + 1.22 * p.surge, 0.027);
      send(combustion.pitch, 129 + 82 * p.exhaust + 54 * p.surge, 0.056);
      send(rasp.gain, 0.97 * p.exhaust + 1.16 * p.surge, 0.021);
      send(air.gain, 0.49 * p.exhaust + 0.71 * p.surge, 0.014);
      send(image.pan, p.pan, 0.061);
    },
    dispose,
  };
}
