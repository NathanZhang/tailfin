import { bindStation } from './stations';
import { pluginModules } from './plugin-modules';
import { loadCompressedGLB } from '@engine/three/asset-loader';
import type { DisposableBag } from '@engine/core/disposable';
import type * as THREE from 'three/webgpu';
import { ASSET_BASE } from '@/config/constants';
import { FLEET } from '@/config/fleet.catalog';
import type { AircraftId } from '@/contracts';
import { bindAirbusControls } from './models/a350/animation';
import { bindTransportControls } from './transport-controls';
import { bindCirrusControls } from './models/sr22t/animation';
import type {
  AircraftRigUpdateInput,
  AircraftEnvironment,
  Airframe,
  AssemblyContext,
} from './runtime';

interface AircraftModule<Id extends AircraftId> {
  load(): Promise<{ assemble(context: AssemblyContext<Id>): Promise<Airframe> }>;
  bindControls(root: THREE.Object3D): (input: AircraftRigUpdateInput) => void;
}

export const AIRCRAFT_MODULES: { readonly [Id in AircraftId]: AircraftModule<Id> } = {
  ...pluginModules,
  'c-17': {
    load: () => import('./models/c17/assemble'),
    bindControls: bindTransportControls,
  },
  'an-225': {
    load: () => import('./models/an225/assemble'),
    bindControls: bindTransportControls,
  },
  sr22t: {
    load: () => import('./models/sr22t/assemble'),
    bindControls: bindCirrusControls,
  },
  'a350-1000': {
    load: () => import('./models/a350/assemble'),
    bindControls: bindAirbusControls,
  },
};

export async function loadAirframe<Id extends AircraftId>(
  id: Id,
  bag: DisposableBag,
  environment: AircraftEnvironment,
  onProgress?: (ratio: number) => void,
): Promise<{ id: Id; frame: Airframe }> {
  if (!Object.hasOwn(AIRCRAFT_MODULES, id)) throw new Error('Unknown aircraft');
  const card = FLEET[id];
  const module = await AIRCRAFT_MODULES[id].load();
  if (bag.isDisposed) throw new Error('Flight closed during aircraft import');
  const frame = await module.assemble({
    ...environment,
    bag,
    card,
    async loadModel() {
      const glb = await loadCompressedGLB(ASSET_BASE + '/' + card.assets.model, bag, (ratio) => {
        if (!bag.isDisposed) onProgress?.(ratio);
      });
      if (bag.isDisposed) throw new Error('Flight closed while loading aircraft');
      for (const name of card.assets.requiredNodes) {
        if (!glb.byName.has(name)) throw new Error(card.model + ' is missing ' + name);
      }
      return glb;
    },
  });
  if ((frame.action?.id ?? null) !== card.action)
    throw new Error(card.model + ' action does not match the fleet catalog');
  if (!card.markings && !!card.liveries.length !== !!frame.bindLivery)
    throw new Error(card.model + ' livery binding does not match the fleet catalog');
  return { id, frame: bindStation(id, frame, bag, environment.reflectSky) };
}
