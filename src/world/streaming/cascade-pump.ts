import type { AtlasBackingBuffers } from './atlas-buffers';
import { rebuildCascadeSynchronously, type CascadeSlot } from './cascade-state';
import type { TileLayout } from './tile-layout';
import { isPolarLatitude, worldToTileFrac, type GeoTransform } from '../geo-math';
import {
  collectDetailTileJobs,
  collectFarTileJobs,
  collectMidTileJobs,
  type GlobalTileJob,
} from './tile-scheduler';
import type { RealEarthTileLoader } from './tile-streamer';
import {
  BASE_FETCH_TIMEOUT_MS,
  DETAIL_FETCH_TIMEOUT_MS,
  READY_RACE_TIMEOUT_MS,
} from '../world-constants';

export interface CascadePumperDeps {
  readonly tileLoader: RealEarthTileLoader;
  readonly buffers: AtlasBackingBuffers;
  readonly farSlot: CascadeSlot;
  readonly midSlot: CascadeSlot;
  readonly detailSlot: CascadeSlot;
  readonly getGeo: () => GeoTransform;
  readonly getActiveEpoch: () => number;
  readonly isDisposed: () => boolean;
  readonly getLayout: () => TileLayout;
  readonly cancelStagingForSlot: (slot: CascadeSlot) => void;
}

export interface CascadePumper {
  readonly stats: {
    baseTilesTotal: number;
    baseTilesLoaded: number;
    farTilesPending: number;
    detailTilesLoaded: number;
    detailTilesPending: number;
  };
  resetForOrigin(): void;
  pumpCascade(
    slot: CascadeSlot,
    focusX: number,
    focusZ: number,
    fwdX: number,
    fwdZ: number,
    snapStep: number,
    forceRecenter: boolean,
  ): void;
  preloadOriginAsync(epoch: number, fwdX: number, fwdZ: number): Promise<void>;
  dispose(): void;
}

export function snapCoord(v: number, step: number): number {
  return Math.round(v / step) * step;
}

function overlapsTile(slot: CascadeSlot, geo: GeoTransform, job: GlobalTileJob): boolean {
  const { tx, ty } = worldToTileFrac(geo, slot.targetCenterX, slot.targetCenterZ, job.z);
  const n = 2 ** job.z;
  const half = 0.5 * (1 + slot.windowMeters * geo.normPerMeter * n);
  const dx = Math.abs(tx - job.x - 0.5);
  return Math.min(dx, n - dx) <= half && Math.abs(ty - job.y - 0.5) <= half;
}

export function createCascadePumper(deps: CascadePumperDeps): CascadePumper {
  const { tileLoader, buffers, farSlot, midSlot, detailSlot } = deps;
  const queuedKeys = new Set<string>();
  const stats = {
    baseTilesTotal: 0,
    baseTilesLoaded: 0,
    farTilesPending: 0,
    detailTilesLoaded: 0,
    detailTilesPending: 0,
  };

  const enqueueJobs = (
    jobs: readonly GlobalTileJob[],
    epoch: number,
    timeoutMs: number,
    allowFallback: boolean,
  ): Promise<unknown>[] => {
    const promises: Promise<unknown>[] = [];
    for (const job of jobs) {
      const baseKey = `${job.z}/${job.x}/${job.y}`;

      const launch = (kind: 'dem' | 'col') => {
        const key = `${kind}:${baseKey}`;
        if (queuedKeys.has(key)) return;
        queuedKeys.add(key);
        if (job.cascade === 'far') {
          stats.farTilesPending += 1;
          stats.baseTilesTotal += 1;
        } else stats.detailTilesPending += 1;

        const req =
          kind === 'dem'
            ? tileLoader.loadDemTile(job.geo, job.z, job.x, job.y, timeoutMs, allowFallback)
            : tileLoader.loadColorTile(job.geo, job.z, job.x, job.y, timeoutMs, allowFallback);

        promises.push(
          req
            .then((res) => {
              if (deps.isDisposed() || epoch !== deps.getActiveEpoch() || res === null) return;
              if (job.cascade === 'far') stats.baseTilesLoaded += 1;
              else stats.detailTilesLoaded += 1;
              const layout = deps.getLayout();
              const geo = deps.getGeo();
              const invalidate = (slot: CascadeSlot, zooms: readonly number[]) => {
                if (!zooms.includes(job.z) || !overlapsTile(slot, geo, job)) return;
                if (kind === 'dem') slot.dirty = true;
                else slot.colorDirty = true;
              };
              invalidate(detailSlot, kind === 'dem' ? layout.detailDem : layout.detailColors);
              invalidate(midSlot, kind === 'dem' ? layout.midDem : layout.midColors);
              invalidate(farSlot, kind === 'dem' ? layout.farDem : layout.farColors);
            })
            .finally(() => {
              if (epoch !== deps.getActiveEpoch()) return;
              if (job.cascade === 'far') {
                stats.farTilesPending = Math.max(0, stats.farTilesPending - 1);
              } else {
                stats.detailTilesPending = Math.max(0, stats.detailTilesPending - 1);
              }
              queuedKeys.delete(key);
            }),
        );
      };

      if (job.needDem) launch('dem');
      if (job.needColor) launch('col');
    }
    return promises;
  };

  const stream = (
    jobs: readonly GlobalTileJob[],
    epoch: number,
    timeout: number,
    fallback: boolean,
  ) => {
    if (!jobs.length) return;
    void Promise.all(enqueueJobs(jobs, epoch, timeout, fallback)).catch((error: unknown) => {
      if (!deps.isDisposed() && epoch === deps.getActiveEpoch()) {
        console.error('Terrain tile batch failed', error);
      }
    });
  };

  const pumpCascade = (
    slot: CascadeSlot,
    focusX: number,
    focusZ: number,
    fwdX: number,
    fwdZ: number,
    snapStep: number,
    forceRecenter: boolean,
  ): void => {
    if (deps.isDisposed()) return;
    const snappedX = snapCoord(focusX, snapStep);
    const snappedZ = snapCoord(focusZ, snapStep);

    if (forceRecenter) {
      if (
        Math.hypot(snappedX - slot.activeCenterX, snappedZ - slot.activeCenterZ) >
        slot.windowMeters * 0.85
      ) {
        slot.ready = false;
        slot.uBounds.value.w = 0.0;
      }
      slot.targetCenterX = snappedX;
      slot.targetCenterZ = snappedZ;
      slot.generation += 1;
      slot.stagingRequested = true;
      deps.cancelStagingForSlot(slot);
    }

    const geo = deps.getGeo();
    const jobs =
      slot.id === 'far'
        ? collectFarTileJobs(
            geo,
            slot.targetCenterX,
            slot.targetCenterZ,
            fwdX,
            fwdZ,
            tileLoader,
            deps.getLayout(),
            false,
          )
        : slot.id === 'mid'
          ? collectMidTileJobs(
              geo,
              slot.targetCenterX,
              slot.targetCenterZ,
              fwdX,
              fwdZ,
              tileLoader,
              deps.getLayout(),
            )
          : collectDetailTileJobs(
              geo,
              slot.targetCenterX,
              slot.targetCenterZ,
              fwdX,
              fwdZ,
              slot.windowMeters,
              tileLoader,
              deps.getLayout(),
            );

    stream(
      jobs,
      deps.getActiveEpoch(),
      slot.id === 'far' ? BASE_FETCH_TIMEOUT_MS : DETAIL_FETCH_TIMEOUT_MS,
      slot.id === 'far',
    );
  };

  const preloadOriginAsync = async (epoch: number, fwdX: number, fwdZ: number): Promise<void> => {
    if (deps.isDisposed() || epoch !== deps.getActiveEpoch()) return;
    const geo = deps.getGeo();

    const layout = deps.getLayout();
    if (isPolarLatitude(geo.latDeg)) {
      rebuildCascadeSynchronously(
        farSlot,
        buffers,
        geo,
        tileLoader,
        layout.farDem,
        layout.farColors,
      );
      rebuildCascadeSynchronously(
        midSlot,
        buffers,
        geo,
        tileLoader,
        layout.midDem,
        layout.midColors,
      );
      rebuildCascadeSynchronously(
        detailSlot,
        buffers,
        geo,
        tileLoader,
        layout.detailDem,
        layout.detailColors,
      );
      return;
    }

    const priorityFarJobs = collectFarTileJobs(
      geo,
      farSlot.targetCenterX,
      farSlot.targetCenterZ,
      fwdX,
      fwdZ,
      tileLoader,
      layout,
      true,
    );

    const priorityPromises = enqueueJobs(
      priorityFarJobs.slice(0, 8),
      epoch,
      BASE_FETCH_TIMEOUT_MS,
      true,
    );
    const near = collectDetailTileJobs(
      geo,
      detailSlot.targetCenterX,
      detailSlot.targetCenterZ,
      fwdX,
      fwdZ,
      detailSlot.windowMeters,
      tileLoader,
      layout,
    );
    const middle = collectMidTileJobs(
      geo,
      midSlot.targetCenterX,
      midSlot.targetCenterZ,
      fwdX,
      fwdZ,
      tileLoader,
      layout,
    );
    const midCount = layout.detailColor <= 14 ? 16 : 8;
    const nearCount = layout.detailColor <= 14 ? 12 : 20;
    priorityPromises.push(
      ...enqueueJobs(
        [...middle.slice(0, midCount), ...near.slice(0, nearCount)],
        epoch,
        DETAIL_FETCH_TIMEOUT_MS,
        false,
      ),
    );
    priorityPromises.push(
      ...enqueueJobs(priorityFarJobs.slice(8), epoch, BASE_FETCH_TIMEOUT_MS, true),
    );
    stream(
      [...near.slice(nearCount), ...middle.slice(midCount)],
      epoch,
      DETAIL_FETCH_TIMEOUT_MS,
      false,
    );
    if (priorityPromises.length > 0) {
      const raceTimeout = new Promise<void>((resolve) => {
        window.setTimeout(resolve, READY_RACE_TIMEOUT_MS);
      });
      await Promise.race([Promise.allSettled(priorityPromises), raceTimeout]);
    }
    if (deps.isDisposed() || epoch !== deps.getActiveEpoch()) return;

    rebuildCascadeSynchronously(farSlot, buffers, geo, tileLoader, layout.farDem, layout.farColors);

    const warm = priorityFarJobs.length === 0 || stats.farTilesPending === 0;
    if (warm && (midSlot.colorDirty || middle.length === 0)) {
      rebuildCascadeSynchronously(
        midSlot,
        buffers,
        geo,
        tileLoader,
        layout.midDem,
        layout.midColors,
      );
    } else {
      midSlot.stagingRequested = true;
    }
    detailSlot.stagingRequested = true;

    const outerFarJobs = collectFarTileJobs(
      geo,
      farSlot.targetCenterX,
      farSlot.targetCenterZ,
      fwdX,
      fwdZ,
      tileLoader,
      layout,
      false,
    );
    stream(outerFarJobs, epoch, BASE_FETCH_TIMEOUT_MS, true);
  };

  return {
    stats,
    resetForOrigin: () => {
      queuedKeys.clear();
      stats.baseTilesTotal = 0;
      stats.baseTilesLoaded = 0;
      stats.farTilesPending = 0;
      stats.detailTilesPending = 0;
      stats.detailTilesLoaded = 0;
    },
    pumpCascade,
    preloadOriginAsync,
    dispose: () => {
      queuedKeys.clear();
    },
  };
}
