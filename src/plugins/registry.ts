import { validateMotion } from '@/config/flight-profiles';
import type { FlightPhotos, RiderSpec, TailfinPlugin, VehicleSpec } from './sdk';

const identifier = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export function isPluginIdentifier(id: unknown): boolean {
  return typeof id === 'string' && identifier.test(id) && !Object.hasOwn(Object.prototype, id);
}

function validateId(id: string, scope: string) {
  if (!isPluginIdentifier(id)) throw new Error('Invalid ' + scope + ' identifier ' + id);
}

type EntryIds<P extends TailfinPlugin, K extends 'vehicles' | 'riders'> = P extends TailfinPlugin
  ? keyof P[K] & string
  : never;

function checkAsset(plugin: string, path: string, kind: 'art' | 'model') {
  if (
    typeof path !== 'string' ||
    !path.startsWith('plugins/' + plugin + '/') ||
    !/^[a-z0-9-]+(?:\/[a-z0-9-]+)*(?:\.glb)?$/.test(path) ||
    path.endsWith('.glb') !== (kind === 'model')
  )
    throw new Error(kind + ' must be packaged within ' + plugin + ': ' + path);
}

function checkPhotos(plugin: string, photos: FlightPhotos) {
  checkAsset(plugin, photos.exterior, 'art');
  checkAsset(plugin, photos.cockpit, 'art');
}

function checkCovers(plugin: string, scope: 'rider' | 'vehicle', covers: RiderSpec['covers']) {
  for (const [id, art] of Object.entries(covers ?? {})) {
    validateId(id, scope);
    if (typeof art === 'string') checkAsset(plugin, art, 'art');
    else {
      checkPhotos(plugin, art);
      for (const [livery, photos] of Object.entries(art.liveries ?? {})) {
        validateId(livery, 'livery');
        checkPhotos(plugin, photos);
      }
    }
  }
}

export function registerPlugins<const P extends readonly TailfinPlugin[]>(...plugins: P) {
  type Vehicles = EntryIds<P[number], 'vehicles'>;
  type Riders = EntryIds<P[number], 'riders'>;
  const vehicles: Record<string, VehicleSpec> = {};
  const riders: Record<string, RiderSpec> = {};
  const seen = new Set<string>();
  for (const plugin of plugins) {
    validateId(plugin.id, 'plugin');
    if (plugin.apiVersion !== 1) throw new Error('Unsupported plugin API for ' + plugin.id);
    if (seen.has(plugin.id)) throw new Error('Duplicate plugin ' + plugin.id);
    seen.add(plugin.id);
    for (const [id, spec] of Object.entries(plugin.vehicles)) {
      validateId(id, 'vehicle');
      if (Object.hasOwn(vehicles, id)) throw new Error('Duplicate vehicle ' + id);
      checkAsset(plugin.id, spec.assets.model, 'model');
      checkAsset(plugin.id, spec.art, 'art');
      checkCovers(plugin.id, 'rider', spec.covers);
      if (spec.seat !== undefined) validateId(spec.seat, 'seat');
      if (spec.ridersEnabled && !spec.seat) throw new Error('Missing seat for ' + id);
      const liveries = new Set<string>();
      for (const livery of spec.liveries ?? []) {
        validateId(livery.id, 'livery');
        if (liveries.has(livery.id)) throw new Error('Duplicate livery ' + livery.id + ' on ' + id);
        if (
          !livery.name.en.trim() ||
          livery.colors.length !== 2 ||
          !livery.colors.every((color) => /^#[0-9a-f]{6}$/i.test(color))
        )
          throw new Error('Invalid livery on ' + id);
        if (livery.photos) checkPhotos(plugin.id, livery.photos);
        liveries.add(livery.id);
      }
      validateMotion(spec.motion);
      if (spec.retractableGear !== undefined && typeof spec.retractableGear !== 'boolean')
        throw new Error('Invalid landing gear on ' + id);
      if (!(
        spec.shadowHalfExtentM > 0 &&
        Number.isFinite(spec.shadowHalfExtentM) &&
        spec.span > 0 &&
        Number.isFinite(spec.span)
      ))
        throw new Error('Invalid vehicle envelope ' + id);
      vehicles[id] = spec;
    }
    for (const [id, spec] of Object.entries(plugin.riders)) {
      validateId(id, 'rider');
      if (Object.hasOwn(riders, id)) throw new Error('Duplicate rider ' + id);
      checkAsset(plugin.id, spec.assets.model, 'model');
      checkCovers(plugin.id, 'vehicle', spec.covers);
      if (!spec.seats.length) throw new Error('No compatible seat for ' + id);
      for (const seat of spec.seats) validateId(seat, 'seat');
      riders[id] = spec;
    }
  }
  return {
    vehicles: Object.freeze(vehicles) as Readonly<Record<Vehicles, VehicleSpec>>,
    riders: Object.freeze(riders) as Readonly<Record<Riders, RiderSpec>>,
  };
}
