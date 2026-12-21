import type { DisposableBag } from '@engine/core/disposable';
import type { AircraftActionSound } from '@/gameplay/aircraft-action';
import type { WeaponSound } from '@/aircraft/runtime';
import { createMissileSound } from './missiles';
import { createCannonSound } from './cannon';
import { createAirdropSound } from './airdrop';
import { listenerMix } from './listener-mix';
import type { SoundscapeLike } from '@engine/core/viewport-controls';
import type {
  AircraftId,
  CameraMode,
  FlightTelemetry,
  RadioStationId,
  RadioStatus,
} from '@/contracts';
import { createCabinRadio, type CabinRadioController } from './cabin-radio';
import {
  createAudioGraph,
  disposeAudioGraph,
  prepareEngineAudio,
  MASTER_VOLUME,
  PARAM_UPDATE_INTERVAL_SEC,
  updateAudioGraphParams,
  type AudioGraph,
} from './engine-synth';

import { playThunderBurst, SPEED_OF_SOUND_MPS } from './thunder';
import { createStudio } from './studio';
export type { CabinRadioController };

export interface FlightAudioHandle {
  readonly isUnlocked: boolean;
  readonly muted: boolean;
  setMuted(muted: boolean): void;
  unlock(): void;
  triggerThunder(distanceMeters?: number, pan?: number): void;
  clearThunder(): void;
  setRadioStation?(id: RadioStationId): void;
  setRadioVolume?(volume: number): void;
  getRadioState?(): RadioStatus;
  update(
    dt: number,
    telemetry: FlightTelemetry,
    cameraMode: CameraMode,
    rainIntensity: number,
    aircraft: AircraftId | null,
    front: number,
    selectedFlaps: number,
    action?: AircraftActionSound,
    distanceM?: number,
    weapons?: WeaponSound,
  ): void;
  dispose(): void;
}

export function bindAudioUnlock(audio: FlightAudioHandle, disposables: DisposableBag) {
  const tryUnlockAudio = (event?: Event) => {
    const target = event?.target;
    if (
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (!audio.muted && !audio.isUnlocked) audio.unlock();
  };
  disposables.listen(window, 'pointerdown', tryUnlockAudio, { passive: true });
  disposables.listen(window, 'keydown', tryUnlockAudio, { passive: true });
}

export interface FlightAudioController extends FlightAudioHandle {
  readonly muted: boolean;
  setRadioStation(id: RadioStationId): void;
  setEffectsVolume(value: number): void;
  setRadioVolume(volume: number): void;
  getRadioState(): RadioStatus;
  toggleMute(): Promise<boolean>;
  subscribe(listener: () => void): () => void;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function createFlightAudio(): FlightAudioController {
  let prepared = prepareEngineAudio();
  let graph: AudioGraph | null = null;
  let airdrop: ReturnType<typeof createAirdropSound> | undefined;
  let missiles: ReturnType<typeof createMissileSound> | undefined;
  let cannon: ReturnType<typeof createCannonSound> | undefined;
  let _muted = false;
  let effectsVolume = 0.68;

  let paused = false;
  let mixTarget = -1;
  function updateMix() {
    if (!graph || disposed) return;
    const station = radio.getRadioState();
    const duck = station.state === 'playing' ? 1 - station.volume * 0.93 : 1;
    const goal = _muted ? 0 : MASTER_VOLUME * effectsVolume * duck * (paused ? 0.24 : 1);
    if (goal === mixTarget) return;
    mixTarget = goal;
    const gain = graph.masterGain.gain;
    const now = graph.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(goal, now, goal === 0 ? 0.032 : 0.128);
  }
  function setEffectsVolume(value: number) {
    if (Number.isFinite(value)) effectsVolume = clamp(value, 0, 1);
    updateMix();
  }
  let _unlocked = false;
  let disposed = false;
  let lastUpdate = -1;
  let lastAircraft: AircraftId | null = null;
  let stallPhase = 0;

  const listeners = new Set<() => void>();
  const pending: { delay: number; proximity: number; pan: number }[] = [];
  const clearThunder = () => {
    pending.length = 0;
  };

  function emit(): void {
    updateMix();
    for (const listener of listeners) {
      listener();
    }
  }

  const radio = createCabinRadio(
    () => _muted,
    emit,
    () => {
      const bus = ensureGraph();
      return bus ? createStudio(bus.ctx, bus.output, bus.pinkBuffer) : null;
    },
  );

  function ensureGraph(): AudioGraph | null {
    if (disposed) return null;
    if (graph) return graph;
    graph = createAudioGraph(prepared ?? prepareEngineAudio());
    prepared = null;
    return graph;
  }

  async function unlockInternal(): Promise<boolean> {
    if (disposed) return false;
    const g = ensureGraph();
    if (!g) return false;
    try {
      await g.ctx.resume();
      if (disposed) return false;
      const wasUnlocked = _unlocked;
      _unlocked = g.ctx.state === 'running';
      if (_unlocked && !wasUnlocked) {
        setEffectsVolume(effectsVolume);
        emit();
      }
      return _unlocked;
    } catch {
      return false;
    }
  }

  function unlock(): void {
    void unlockInternal();
  }

  function setMuted(muted: boolean): void {
    if (disposed || _muted === muted) return;
    _muted = muted;

    if (!muted) unlock();
    else {
      cannon?.stop();
      missiles?.dispose();
      missiles = undefined;
      clearThunder();
    }
    radio.syncMuteAndPlayback(_muted);
    emit();
  }

  async function toggleMute(): Promise<boolean> {
    if (disposed) return true;
    if (_muted && !(await unlockInternal())) return _muted;
    setMuted(!_muted);
    return _muted;
  }

  function triggerThunder(distanceMeters = 1200, pan = 0) {
    if (disposed || _muted || !graph || graph.ctx.state !== 'running') return;
    const distance = clamp(distanceMeters, 180, 5000);
    pending.push({
      delay: distance / SPEED_OF_SOUND_MPS,
      proximity: 1 / (1 + (distance / 2400) ** 2),
      pan,
    });
  }

  function update(
    dt: number,
    telemetry: FlightTelemetry,
    cameraMode: CameraMode,
    rainIntensity: number,
    aircraft: AircraftId | null,
    front: number,
    selectedFlaps: number,
    action?: AircraftActionSound,
    distanceM = 0,
    weapons?: WeaponSound,
  ): void {
    if (disposed || _muted || !graph || graph.ctx.state !== 'running') return;

    const proximity = action ? 1 / Math.hypot(1, Math.max(0, action.distanceM - 66) / 106) : 1;
    const mix = listenerMix(aircraft, cameraMode, telemetry, rainIntensity, front, proximity);
    if (aircraft !== 'f-35b' || !telemetry.cannon || dt === 0) cannon?.stop();
    else if (telemetry.cannon.shots || cannon) {
      cannon ??= createCannonSound(graph);
      cannon.update(telemetry.cannon.shots, mix.cabin, distanceM);
    }
    if (
      weapons &&
      telemetry.weapons &&
      (telemetry.weapons.door || weapons.motor || weapons.impact || missiles)
    ) {
      missiles ??= createMissileSound(graph);
      missiles.update(telemetry.weapons, weapons, mix.cabin, distanceM, dt === 0);
    } else if (missiles) {
      missiles.dispose();
      missiles = undefined;
    }
    if (action?.kind === 'airdrop') {
      airdrop ??= createAirdropSound(graph);
      airdrop.update(action, mix.cabin, dt === 0);
    } else if (airdrop) {
      airdrop.dispose();
      airdrop = undefined;
    }
    for (let i = pending.length - 1; i >= 0; i--) {
      const sound = pending[i]!;
      sound.delay -= dt;
      if (sound.delay <= 0) {
        playThunderBurst(graph, sound.proximity, sound.pan, mix.cabin);
        pending.splice(i, 1);
      }
    }
    stallPhase += Math.max(0, dt) * 4.5;
    const now = graph.ctx.currentTime;
    if (aircraft === lastAircraft && now - lastUpdate < PARAM_UPDATE_INTERVAL_SEC) return;
    lastAircraft = aircraft;
    lastUpdate = now;
    if (paused !== (dt === 0)) {
      paused = dt === 0;
      updateMix();
    }
    updateAudioGraphParams(graph, telemetry, mix, stallPhase, selectedFlaps);
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    clearThunder();
    listeners.clear();
    radio.dispose();
    if (prepared) {
      void prepared.ctx.close().catch(() => {});
      prepared = null;
    }

    if (graph) {
      cannon?.dispose();
      missiles?.dispose();
      airdrop?.dispose();
      disposeAudioGraph(graph);
      graph = null;
    }
    _unlocked = false;
  }

  const controller: FlightAudioController & SoundscapeLike = {
    get isUnlocked() {
      return _unlocked;
    },
    get muted() {
      return _muted;
    },
    setMuted,
    setEffectsVolume,
    toggleMute,
    subscribe,
    unlock,
    triggerThunder,
    clearThunder,
    setRadioStation: radio.setRadioStation,
    setRadioVolume: radio.setRadioVolume,
    getRadioState: radio.getRadioState,
    update,
    dispose,
  };

  return controller;
}
