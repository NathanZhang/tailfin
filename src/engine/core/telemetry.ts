import { useSyncExternalStore } from 'react';

export interface TelemetryFrameStats {
  backend?: string;
  drawCalls?: number | null;
  triangles?: number | null;
  geometries?: number | null;
  textures?: number | null;
  entities?: number | null;
  entityLabel?: string;
}

export interface TelemetrySnapshot {
  readonly fps: number;
  readonly frameTimeMs: number;
  readonly p95FrameTimeMs: number;
  readonly backend: string;
  readonly drawCalls: number | null;
  readonly triangles: number | null;
  readonly geometries: number | null;
  readonly textures: number | null;
  readonly entities: number | null;
  readonly entityLabel: string;
  readonly memoryMb: number | null;
  readonly frameHistory: readonly number[];
}

const HISTORY_SIZE = 60;

const INITIAL_SNAPSHOT: TelemetrySnapshot = {
  fps: 0,
  frameTimeMs: 0,
  p95FrameTimeMs: 0,
  backend: 'Initializing',
  drawCalls: null,
  triangles: null,
  geometries: null,
  textures: null,
  entities: null,
  entityLabel: 'objects',
  memoryMb: null,
  frameHistory: [],
};

interface PerformanceWithMemory extends Performance {
  memory?: {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
}

export class TelemetryStore {
  private readonly samples = new Float64Array(HISTORY_SIZE);
  private readonly sortedScratch = new Float64Array(HISTORY_SIZE);
  private sampleIndex = 0;
  private sampleCount = 0;
  private lastPublishAt = 0;
  private readonly publishIntervalMs = 220;

  private snapshot: TelemetrySnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Set<() => void>();

  private latestBackend = 'Initializing';
  private latestDrawCalls: number | null = null;
  private latestTriangles: number | null = null;
  private latestGeometries: number | null = null;
  private latestTextures: number | null = null;
  private latestEntities: number | null = null;
  private latestEntityLabel = 'objects';

  setBackend(backend: string): void {
    if (this.latestBackend === backend) return;
    this.latestBackend = backend;
    this.publishNow();
  }

  recordFrame(deltaMs: number, stats?: TelemetryFrameStats): void {
    const clamped = deltaMs > 0 && deltaMs < 1000 ? deltaMs : 16.67;
    this.samples[this.sampleIndex] = clamped;
    this.sampleIndex = (this.sampleIndex + 1) % HISTORY_SIZE;
    if (this.sampleCount < HISTORY_SIZE) {
      this.sampleCount += 1;
    }

    if (stats) {
      if (stats.backend !== undefined) this.latestBackend = stats.backend;
      if (stats.drawCalls !== undefined) this.latestDrawCalls = stats.drawCalls;
      if (stats.triangles !== undefined) this.latestTriangles = stats.triangles;
      if (stats.geometries !== undefined) this.latestGeometries = stats.geometries;
      if (stats.textures !== undefined) this.latestTextures = stats.textures;
      if (stats.entities !== undefined) this.latestEntities = stats.entities;
      if (stats.entityLabel !== undefined) this.latestEntityLabel = stats.entityLabel;
    }

    const now = performance.now();
    if (now - this.lastPublishAt >= this.publishIntervalMs) {
      this.lastPublishAt = now;
      this.publishNow();
    }
  }

  reset(): void {
    this.sampleIndex = 0;
    this.sampleCount = 0;
    this.lastPublishAt = 0;
    this.latestBackend = 'Initializing';
    this.latestDrawCalls = null;
    this.latestTriangles = null;
    this.latestGeometries = null;
    this.latestTextures = null;
    this.latestEntities = null;
    this.latestEntityLabel = 'objects';
    this.snapshot = INITIAL_SNAPSHOT;
    this.emit();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): TelemetrySnapshot => this.snapshot;

  private publishNow(): void {
    let sum = 0;
    const count = this.sampleCount;
    const ordered: number[] = Array.from({ length: count });

    const start = count === HISTORY_SIZE ? this.sampleIndex : 0;
    for (let i = 0; i < count; i += 1) {
      const v = this.samples[(start + i) % HISTORY_SIZE] ?? 0;
      sum += v;
      this.sortedScratch[i] = v;
      ordered[i] = v;
    }

    let avgMs = 0;
    let p95Ms = 0;
    if (count > 0) {
      avgMs = sum / count;
      const view = this.sortedScratch.subarray(0, count);
      view.sort();
      const p95Idx = Math.min(count - 1, Math.floor(count * 0.95));
      p95Ms = view[p95Idx] ?? avgMs;
    }

    const perf = performance as PerformanceWithMemory;
    const memoryMb = perf.memory
      ? Math.round((perf.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10
      : null;

    this.snapshot = {
      fps: avgMs > 0 ? Math.round(1000 / avgMs) : 0,
      frameTimeMs: Math.round(avgMs * 10) / 10,
      p95FrameTimeMs: Math.round(p95Ms * 10) / 10,
      backend: this.latestBackend,
      drawCalls: this.latestDrawCalls,
      triangles: this.latestTriangles,
      geometries: this.latestGeometries,
      textures: this.latestTextures,
      entities: this.latestEntities,
      entityLabel: this.latestEntityLabel,
      memoryMb,
      frameHistory: ordered,
    };

    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function useTelemetrySnapshot(store: TelemetryStore): TelemetrySnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
