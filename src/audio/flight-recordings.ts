import { withBaseUrl } from '@engine/core/asset-url';
import { RECORDINGS } from '@/config/audio-profiles';
import { ASSET_BASE } from '@/config/constants';
import { fighterLevels, ignitionDetector } from './fighter-engine';
import type { AirframeMix } from './listener-mix';

function overlapLoop(ctx: AudioContext, clip: AudioBuffer, seconds: number) {
  const overlap = Math.min(Math.round(seconds * clip.sampleRate), Math.floor(clip.length * 0.25));
  const length = clip.length - overlap;
  const loop = ctx.createBuffer(clip.numberOfChannels, length, clip.sampleRate);
  for (let c = 0; c < clip.numberOfChannels; c++) {
    const data = clip.getChannelData(c);
    const out = loop.getChannelData(c);
    out.set(data.subarray(0, length));
    for (let i = 0; i < overlap; i++) {
      const phase = (i * Math.PI * 0.5) / overlap;
      out[i] = Math.cos(phase) * data[length + i]! + Math.sin(phase) * data[i]!;
    }
  }
  return loop;
}

export function flightRecordings(
  ctx: AudioContext,
  external: AudioNode,
  internal: AudioNode,
  sources: AudioScheduledSourceNode[],
) {
  const abort = new AbortController();
  async function load(name: keyof typeof RECORDINGS) {
    try {
      const r = await fetch(withBaseUrl(ASSET_BASE + '/' + RECORDINGS[name]), {
        signal: abort.signal,
      });
      if (!r.ok) return;
      return await ctx.decodeAudioData(await r.arrayBuffer());
    } catch {
      return;
    }
  }

  function texture(name: keyof typeof RECORDINGS, output: AudioNode, overlap: number, tau = 0.163) {
    const volume = ctx.createGain();
    volume.gain.value = 0;
    volume.connect(output);
    const track = ctx.createBufferSource();
    track.loop = true;
    track.connect(volume);
    let active = false;
    void load(name).then((clip) => {
      if (!clip || abort.signal.aborted) return;
      track.buffer = overlapLoop(ctx, clip, overlap);
      track.start();
      sources.push(track);
      active = true;
    });
    return (now: number, level: number, ratio: number) => {
      if (!active) return;
      volume.gain.setTargetAtTime(level, now, tau);
      track.playbackRate.setTargetAtTime(ratio, now, Math.min(0.134, tau));
    };
  }

  function createFighterLayers() {
    const intake = texture('intake', external, 0.53, 0.059);
    const exhaust = texture('exhaust', external, 0.44, 0.056);
    const reheat = texture('reheat', external, 0.32, 0.028);
    const ignition = ctx.createGain();
    ignition.gain.value = 0;
    ignition.connect(external);
    const lights = ignitionDetector();
    let pulse: AudioBuffer | undefined;
    let playing: AudioBufferSourceNode | undefined;
    void load('ignition').then((clip) => {
      if (!abort.signal.aborted) pulse = clip;
    });
    return {
      update(now: number, mix: AirframeMix) {
        const levels = fighterLevels(mix);
        intake(now, levels.intake, levels.intakeRate);
        exhaust(now, levels.exhaust, levels.exhaustRate);
        reheat(now, levels.reheat, levels.shockRate);
        ignition.gain.setTargetAtTime(levels.ignition, now, 0.016);
        if (!lights(now, mix) || !pulse) return;
        playing?.stop();
        const hit = ctx.createBufferSource();
        hit.buffer = pulse;
        const tail = ctx.createGain();
        tail.gain.setTargetAtTime(0, now + 0.46, 0.14);
        hit.connect(tail).connect(ignition);
        hit.addEventListener(
          'ended',
          () => {
            hit.disconnect();
            tail.disconnect();
            if (playing === hit) playing = undefined;
          },
          { once: true },
        );
        playing = hit;
        hit.start(now, 0, 1.5);
      },
      dispose() {
        playing?.stop();
        ignition.disconnect();
      },
    };
  }
  let fighter: ReturnType<typeof createFighterLayers> | undefined;
  const piston = texture('piston', external, 0.59);
  const cabin = texture('cabin', internal, 1.12);
  const highLift = load('flaps');
  let last: number | undefined;
  let vehicle: AirframeMix['aircraft'] = null;
  let revision = 0;
  let flapMotor: AudioBufferSourceNode | undefined;
  let motorGain: GainNode | undefined;
  function fadeMotor(now: number) {
    if (!motorGain || !flapMotor) return;
    motorGain.gain.setTargetAtTime(0, now, 0.036);
    flapMotor.stop(now + 0.18);
  }
  function moveFlaps(level: number) {
    const requested = ++revision;
    void highLift.then((clip) => {
      if (!clip || abort.signal.aborted || requested !== revision) return;
      fadeMotor(ctx.currentTime);
      const motor = ctx.createBufferSource();
      const volume = ctx.createGain();
      motor.buffer = clip;
      motor.addEventListener(
        'ended',
        () => {
          motor.disconnect();
          volume.disconnect();
          if (flapMotor === motor) {
            flapMotor = undefined;
            motorGain = undefined;
          }
        },
        { once: true },
      );
      volume.gain.value = level;
      motor.connect(volume).connect(internal);
      motor.start();
      flapMotor = motor;
      motorGain = volume;
    });
  }
  return {
    update(now: number, mix: AirframeMix, flaps: number) {
      if (mix.jet) fighter ??= createFighterLayers();
      fighter?.update(now, mix);
      if (vehicle !== mix.aircraft) {
        vehicle = mix.aircraft;
        last = undefined;
        revision++;
        fadeMotor(now);
      }
      const exterior = mix.mode === 'valley' ? 0.67 : mix.mode === 'wing' ? 0.93 : 1;
      piston(
        now,
        (mix.profile?.pistonGain ?? 0) *
          (0.38 + 0.53 * mix.throttle) *
          (mix.cabin ? 0.87 : exterior),
        Math.min(1.39, Math.max(0.57, mix.rpm / 2016)),
      );
      cabin(now, (mix.profile?.cabinGain ?? 0) * (mix.cabin ? 0.69 : 0.09), 1);
      if (mix.profile?.flapMotor && last !== undefined && last !== flaps)
        moveFlaps(mix.cabin && mix.mode === 'wing' ? 1.37 : mix.cabin ? 0.91 : 0.47);
      last = mix.profile?.flapMotor ? flaps : undefined;
    },
    dispose() {
      abort.abort();
      fighter?.dispose();
      flapMotor?.disconnect();
      motorGain?.disconnect();
    },
  };
}
