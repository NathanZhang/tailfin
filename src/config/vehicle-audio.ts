export interface VehicleAudioBus {
  readonly ctx: AudioContext;
  readonly output: AudioNode;
  readonly pinkBuffer: AudioBuffer;
  readonly brownBuffer: AudioBuffer;
  readonly whiteBuffer: AudioBuffer;
}

export interface VehicleSound {
  readonly kind: 'plugin';
  readonly distanceM: number;
  connect(bus: VehicleAudioBus): {
    update(paused: boolean): void;
    dispose(): void;
  };
}
