import {
  isPolarLatitude,
  isValidTileY,
  tileToWorldBounds,
  worldToTileFrac,
  wrapTileX,
  type GeoTransform,
} from '../geo-math';
import type { RealEarthTileLoader } from './tile-streamer';
import type { TileLayout } from './tile-layout';
import { FAR_PRIORITY_RADIUS_M, FAR_WINDOW_METERS, MID_WINDOW_METERS } from '../world-constants';

type TileCache = Pick<RealEarthTileLoader, 'peekDemCached' | 'peekColorCached' | 'retryAt'>;

export interface GlobalTileJob {
  readonly geo: GeoTransform;
  readonly z: number;
  readonly x: number;
  readonly y: number;
  readonly needDem: boolean;
  readonly needColor: boolean;
  readonly retryAt: number;
  readonly distSq: number;
  readonly cascade: 'far' | 'mid' | 'detail';
}

function viewWeightedDistSq(
  tileX: number,
  tileZ: number,
  centerX: number,
  centerZ: number,
  viewDirX: number,
  viewDirZ: number,
): number {
  const dx = tileX - centerX;
  const dz = tileZ - centerZ;
  const dSq = dx * dx + dz * dz;
  const dist = Math.sqrt(dSq);
  if (dist < 1e-3) return 0;
  const cosAngle = (dx * viewDirX + dz * viewDirZ) / dist;
  const weight = 0.885 - 0.565 * cosAngle;
  return dSq * weight;
}

export function visitTileRect(
  geo: GeoTransform,
  z: number,
  centerX: number,
  centerZ: number,
  halfMeters: number,
  visit: (tx: number, ty: number, wrappedX: number) => void,
): void {
  const tl = worldToTileFrac(geo, centerX - halfMeters, centerZ - halfMeters, z);
  const br = worldToTileFrac(geo, centerX + halfMeters, centerZ + halfMeters, z);
  const minTx = Math.floor(Math.min(tl.tx, br.tx));
  const maxTx = Math.floor(Math.max(tl.tx, br.tx));
  const minTy = Math.floor(Math.min(tl.ty, br.ty));
  const maxTy = Math.floor(Math.max(tl.ty, br.ty));

  for (let ty = minTy; ty <= maxTy; ty++) {
    if (!isValidTileY(ty, z)) continue;
    for (let tx = minTx; tx <= maxTx; tx++) {
      const wrappedX = wrapTileX(tx, z);
      visit(tx, ty, wrappedX);
    }
  }
}

function pushRectZoomJobs(params: {
  geo: GeoTransform;
  z: number;
  centerX: number;
  centerZ: number;
  halfMeters: number;
  fwdX: number;
  fwdZ: number;
  wantDem: boolean;
  wantColor: boolean;
  sortBias: number;
  cascade: GlobalTileJob['cascade'];
  loader: TileCache;
  seen: Set<string>;
  out: GlobalTileJob[];
}): void {
  const {
    geo,
    z,
    centerX,
    centerZ,
    halfMeters,
    fwdX,
    fwdZ,
    wantDem,
    wantColor,
    sortBias,
    cascade,
    loader,
    seen,
    out,
  } = params;

  const now = performance.now();
  visitTileRect(geo, z, centerX, centerZ, halfMeters, (tx, ty, wrappedX) => {
    const key = `${z}/${wrappedX}/${ty}`;
    if (seen.has(key)) return;

    const demAt =
      wantDem && !loader.peekDemCached(z, wrappedX, ty) ? loader.retryAt('dem', key) : Infinity;
    const colorAt =
      wantColor && !loader.peekColorCached(z, wrappedX, ty)
        ? loader.retryAt('color', key)
        : Infinity;
    const needDem = demAt <= now;
    const needColor = colorAt <= now;
    if (!needDem && !needColor) return;

    seen.add(key);
    const tb = tileToWorldBounds(geo, z, tx, ty);
    const midX = (tb.minX + tb.maxX) * 0.5;
    const midZ = (tb.minZ + tb.maxZ) * 0.5;
    const distSq = viewWeightedDistSq(midX, midZ, centerX, centerZ, fwdX, fwdZ) + sortBias;

    out.push({
      geo,
      z,
      x: wrappedX,
      y: ty,
      needDem,
      needColor,
      retryAt: Math.min(demAt, colorAt),
      distSq,
      cascade,
    });
  });
}

export function collectFarTileJobs(
  geo: GeoTransform,
  centerX: number,
  centerZ: number,
  viewDirX: number,
  viewDirZ: number,
  loader: TileCache,
  layout: TileLayout,
  innerPriorityOnly: boolean,
): GlobalTileJob[] {
  if (isPolarLatitude(geo.latDeg)) return [];
  const out: GlobalTileJob[] = [];
  const seen = new Set<string>();
  const fullHalfM = FAR_WINDOW_METERS * 0.5;

  pushRectZoomJobs({
    geo,
    z: layout.far - 1,
    centerX,
    centerZ,
    halfMeters: fullHalfM,
    fwdX: viewDirX,
    fwdZ: viewDirZ,
    wantDem: true,
    wantColor: true,
    sortBias: 0,
    cascade: 'far',
    loader,
    seen,
    out,
  });

  if (innerPriorityOnly) {
    out.sort((a, b) => a.distSq - b.distSq);
    return out;
  }

  pushRectZoomJobs({
    geo,
    z: layout.far,
    centerX,
    centerZ,
    halfMeters: FAR_PRIORITY_RADIUS_M,
    fwdX: viewDirX,
    fwdZ: viewDirZ,
    wantDem: true,
    wantColor: true,
    sortBias: 1.5e9,
    cascade: 'far',
    loader,
    seen,
    out,
  });
  pushRectZoomJobs({
    geo,
    z: layout.far,
    centerX,
    centerZ,
    halfMeters: fullHalfM,
    fwdX: viewDirX,
    fwdZ: viewDirZ,
    wantDem: true,
    wantColor: true,
    sortBias: 4.5e9,
    cascade: 'far',
    loader,
    seen,
    out,
  });

  out.sort((a, b) => a.distSq - b.distSq);
  return out.slice(0, 32);
}

function nextBatch(jobs: GlobalTileJob[], limit: number): GlobalTileJob[] {
  jobs.sort((a, b) => a.distSq - b.distSq);
  if (jobs.length <= limit || !jobs.some((job) => job.retryAt > 0)) return jobs.slice(0, limit);

  const retries = jobs.filter((job) => job.retryAt > 0).toSorted((a, b) => a.retryAt - b.retryAt);
  const reserved = Math.min(retries.length, Math.ceil(limit / 4));
  const fresh = jobs.filter((job) => job.retryAt === 0).slice(0, limit - reserved);
  return fresh.concat(retries.slice(0, limit - fresh.length));
}

export function collectMidTileJobs(
  geo: GeoTransform,
  centerX: number,
  centerZ: number,
  viewDirX: number,
  viewDirZ: number,
  loader: TileCache,
  layout: TileLayout,
): GlobalTileJob[] {
  if (isPolarLatitude(geo.latDeg)) return [];
  const out: GlobalTileJob[] = [];
  const seen = new Set<string>();
  const halfM = MID_WINDOW_METERS * 0.5;

  pushRectZoomJobs({
    geo,
    z: layout.mid,
    centerX,
    centerZ,
    halfMeters: halfM,
    fwdX: viewDirX,
    fwdZ: viewDirZ,
    wantDem: true,
    wantColor: true,
    sortBias: 0,
    cascade: 'mid',
    loader,
    seen,
    out,
  });

  pushRectZoomJobs({
    geo,
    z: layout.midColor,
    centerX,
    centerZ,
    halfMeters: halfM,
    fwdX: viewDirX,
    fwdZ: viewDirZ,
    wantDem: false,
    wantColor: true,
    sortBias: 1.1e8,
    cascade: 'mid',
    loader,
    seen,
    out,
  });

  return nextBatch(out, 40);
}

export function collectDetailTileJobs(
  geo: GeoTransform,
  centerX: number,
  centerZ: number,
  viewDirX: number,
  viewDirZ: number,
  windowMeters: number,
  loader: TileCache,
  layout: TileLayout,
): GlobalTileJob[] {
  if (isPolarLatitude(geo.latDeg)) return [];
  const out: GlobalTileJob[] = [];
  const seen = new Set<string>();
  const halfM = windowMeters * 0.5;

  for (let z = layout.detail; z <= layout.detailColor; z++) {
    pushRectZoomJobs({
      geo,
      z,
      centerX,
      centerZ,
      halfMeters: halfM,
      fwdX: viewDirX,
      fwdZ: viewDirZ,
      wantDem: z === layout.detail,
      wantColor: true,
      sortBias: (z - layout.detail) * halfM * halfM * 0.06,
      cascade: 'detail',
      loader,
      seen,
      out,
    });
  }

  return nextBatch(out, 44);
}
