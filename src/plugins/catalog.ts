import type { VehicleSpec } from './sdk';
import wyverns from './builtin/wyverns/manifest';
import astronaut from './builtin/astronaut/manifest';
import { extensions } from './extensions';
import { registerPlugins } from './registry';

export const { vehicles, riders } = registerPlugins(wyverns, astronaut, ...extensions);
export type PluginVehicleId = keyof typeof vehicles;
export type { VehicleSpec } from './sdk';

export function mapVehicles<T>(select: (id: PluginVehicleId, spec: VehicleSpec) => T) {
  const ids = Object.keys(vehicles) as PluginVehicleId[];
  return Object.fromEntries(ids.map((id) => [id, select(id, vehicles[id])])) as Record<
    PluginVehicleId,
    T
  >;
}
