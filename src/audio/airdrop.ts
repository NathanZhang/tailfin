import { ease } from '@engine/core/math';
import {
  doorTravel,
  LAST_RELEASE,
  RAMP_OPEN,
  UNLATCH,
  DOOR_CLOSED,
  rampTravel,
  ROLLER_START,
  ROLLER_ACCELERATION_TIME,
} from '@/gameplay/airdrop';
import type { AirdropSound } from '@/gameplay/aircraft-action';
import type { AudioGraph } from './engine-synth';
import { SPEED_OF_SOUND_MPS } from './thunder';
import { createActionBus, proximity, pulse } from './action-bus';

export function airdropLevels(input: AirdropSound, cabin: boolean) {
  const t = input.time;
  const near = proximity(input.distanceM, 34) * (cabin ? 0.18 : 1);
  const open = rampTravel(t);
  const door = doorTravel(t);
  const motor = Math.max(4 * door * (1 - door), 4 * open * (1 - open));
  const rolling =
    ease(ROLLER_START, ROLLER_START + ROLLER_ACCELERATION_TIME, t) -
    ease(LAST_RELEASE, LAST_RELEASE + 0.17, t);
  let impact =
    pulse(t - UNLATCH, 0.119) + 0.6 * pulse(t - RAMP_OPEN, 0.12) + pulse(t - DOOR_CLOSED, 0.118);
  let flutter = 0,
    billow = 0,
    lateral = 0;
  for (const load of input.loads) {
    if (load.age < 0) continue;
    impact += pulse(load.age, 0.071);
    const age = load.age - load.distanceM / SPEED_OF_SOUND_MPS;
    const volume = proximity(load.distanceM, 29) * (cabin ? 0.09 : 1);
    const extract = pulse(age - 0.438, 0.236);
    const fill = pulse(age - 1.288, 0.311) + 0.52 * pulse(age - 1.727, 0.17);
    const fabric = volume * (extract + fill);
    flutter += fabric;
    billow += volume * fill;
    lateral += fabric * load.pan;
  }
  return {
    wind: near * open,
    motor: near * motor,
    rollers: near * rolling * (0.79 + 0.21 * Math.sin(t * 53)),
    impact: near * impact,
    flutter: Math.min(1, flutter),
    billow: Math.min(1, billow),
    pan: flutter > 0 ? (0.76 * lateral) / flutter : 0,
  };
}

export function createAirdropSound(graph: AudioGraph) {
  const { pinkBuffer, brownBuffer } = graph;
  const { layer, image, setPaused, send, dispose } = createActionBus(graph);
  const roar = layer(brownBuffer, 147, 0.67);
  const hydraulic = layer(pinkBuffer, 383, 13);
  const rollers = layer(pinkBuffer, 651, 2.53);
  const latch = layer(brownBuffer, 125, 1.32);
  const flutter = layer(pinkBuffer, 1627, 0.74, image);
  const pressure = layer(brownBuffer, 79, 0.82, image);
  return {
    update(input: AirdropSound, cabin: boolean, paused: boolean) {
      const level = airdropLevels(input, cabin);
      setPaused(paused);
      send(roar.gain, level.wind * 0.85, 0.13);
      send(hydraulic.gain, level.motor * 0.73);
      send(hydraulic.pitch, 348 + level.motor * 147, 0.09);
      send(rollers.gain, level.rollers * 0.91 + level.impact * 0.93, 0.019);
      send(latch.gain, level.impact * 1.67, 0.012);
      send(flutter.gain, level.flutter * 0.94, 0.021);
      send(flutter.pitch, 885 + level.flutter * 1080, 0.12);
      send(pressure.gain, level.billow * 1.74, 0.019);
      send(image.pan, level.pan, 0.065);
    },
    dispose,
  };
}
