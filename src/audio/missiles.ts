import type { WeaponSound } from '@/aircraft/runtime';
import type { WeaponTelemetry } from '@/simulation/weapon-bay';
import type { AudioGraph } from './engine-synth';

// Drive the filters from the moving weapon and actuators on the simulation
// clock. No delayed Web Audio starts can fire after a pause or a teleport.
export function createMissileSound({ ctx, pinkBuffer, brownBuffer, compressor }: AudioGraph) {
  const output = ctx.createGain();
  output.gain.value = 0;
  output.connect(compressor);
  const image = ctx.createStereoPanner();
  image.connect(output);
  const sources: AudioBufferSourceNode[] = [];
  function layer(buffer: AudioBuffer, hz: number, q: number, to: AudioNode) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(to);
    source.start(0, 0.33 * sources.length);
    sources.push(source);
    return { volume: gain.gain, pitch: filter.frequency };
  }
  const servo = layer(pinkBuffer, 420, 8, output);
  const latch = layer(brownBuffer, 130, 1.2, output);
  const rush = layer(pinkBuffer, 1510, 0.6, image);
  const roar = layer(brownBuffer, 108, 0.65, image);
  let lastDoor = 0;
  return {
    update(
      bay: WeaponTelemetry,
      sound: WeaponSound,
      cabin: boolean,
      distance: number,
      paused: boolean,
    ) {
      const now = ctx.currentTime;
      const near = 1 / Math.hypot(1, distance / 45);
      const motion = 4 * (bay.door * (1 - bay.door) + bay.rack * (1 - bay.rack));
      const hit = bay.releaseAge !== null ? 1 : !bay.door && lastDoor > 0 ? 0.48 : 0;
      lastDoor = bay.door;
      output.gain.setTargetAtTime(paused ? 0 : cabin ? 0.41 : 1, now, 0.012);
      servo.volume.setTargetAtTime(near * motion * 0.72, now, 0.026);
      servo.pitch.setTargetAtTime(330 + motion * 184, now, 0.052);
      latch.volume.setTargetAtTime(hit * near * 2.1, now, hit ? 0.005 : 0.058);
      image.pan.setTargetAtTime(sound.pan, now, 0.046);
      rush.volume.setTargetAtTime(sound.motor * 0.87, now, 0.024);
      rush.pitch.setTargetAtTime((cabin ? 460 : 1050) + 740 * sound.motor, now, 0.043);
      roar.volume.setTargetAtTime(sound.motor * 1.65 + sound.impact * 2.4, now, 0.03);
    },
    dispose() {
      for (const source of sources) source.stop();
      output.disconnect();
    },
  };
}
