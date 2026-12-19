import { loadCompressedGLB } from '@engine/three/asset-loader';
import type { DisposableBag } from '@engine/core/disposable';
import type * as THREE from 'three/webgpu';
import { ASSET_BASE } from '@/config/constants';
import { FLEET } from '@/config/fleet.catalog';
import type { AircraftId } from '@/contracts';
import { bindAirbusControls } from './models/a350/animation';
import { bindTransportControls } from './models/c17/animation';
import { bindFighterControls } from './models/f35/animation';
import { bindF35BControls } from './models/f35b/animation';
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

/** Keep assembly, avionics and texture code out of the startup bundle. */
export const AIRCRAFT_MODULES: { readonly [Id in AircraftId]: AircraftModule<Id> } = {
  'c-17': {
    load: () => import('./models/c17/assemble'),
    bindControls: bindTransportControls,
  },
  sr22t: {
    load: () => import('./models/sr22t/assemble'),
    bindControls: bindCirrusControls,
  },
  'f-35b': {
    load: () => import('./models/f35b/assemble'),
    bindControls: bindF35BControls,
  },
  'f-35c': {
    load: () => import('./models/f35/assemble'),
    bindControls: bindFighterControls,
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
  return { id, frame };
}
