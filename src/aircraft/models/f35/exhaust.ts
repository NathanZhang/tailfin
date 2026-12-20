import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { sampleIsaAtmosphere } from '@/simulation/flight-atmosphere';
import type { FlightTelemetry } from '@/contracts';
import { EXHAUST_LAYER } from '@/config/constants';
import type { AssemblyContext } from '../../runtime';
import { createPlume, createThroat } from './exhaust-shader';

const { clamp, smoothstep } = THREE.MathUtils;

// Inner lips measured on the two GLBs, in metres relative to their respective
// parents. The B's swivel origin is well below the centre of the duct.
const fixed = { parent: 'Airframe', y: -0.169, z: 6.245, radius: 0.369 };
const swivel = { parent: 'Pivot_NozzleSwivel', y: 0.219, z: 1.66, radius: 0.398 };

type EngineData = Pick<FlightTelemetry, 'jet' | 'throttle' | 'rpm' | 'posY'>;

export function exhaustState(f: EngineData) {
  const power = smoothstep(f.jet?.spool ?? 0, 0, 1);
  const burn = clamp(f.jet?.afterburner ?? 0, 0, 1);
  // Pitot readings vary with Mach even at constant density.
  const ratio = Math.sqrt(sampleIsaAtmosphere(f.posY).sigma);
  const expansion = Number.isFinite(ratio) ? 1 - clamp(ratio, 0.3, 1) : 0;
  const spacing = 2.25 + 0.86 * burn + 1.42 * expansion;
  return { power, burn, spacing };
}

export function installFighterExhaust(
  {
    params,
    bag,
    cloudTransmission,
  }: Pick<AssemblyContext<'f-35b' | 'f-35c'>, 'bag' | 'params' | 'cloudTransmission'>,
  nodes: ReadonlyMap<string, THREE.Object3D>,
) {
  const lip = nodes.has(swivel.parent) ? swivel : fixed;
  const mount = new THREE.Group();
  mount.name = 'F135_Exhaust';
  mount.position.set(0, lip.y, lip.z);
  mount.scale.setScalar(lip.radius);
  nodes.get(lip.parent)!.add(mount);

  const engine = uniform(new THREE.Vector4());
  const spill = bag.track(new THREE.PointLight(0xff7632, 0, 3.5));
  spill.position.z = 1.1;
  const throat = createThroat(engine, cloudTransmission);
  const plume = createPlume(engine, bag, cloudTransmission);
  throat.layers.set(EXHAUST_LAYER);
  plume.layers.set(EXHAUST_LAYER);
  throat.visible = plume.visible = false;
  mount.add(throat, plume, spill);

  return (f: EngineData, elapsed: number) => {
    const { power, burn, spacing } = exhaustState(f);
    // Keep the light in the scene across view changes to reuse compiled pipelines.
    const visible =
      params.cameraMode !== 'cockpit' &&
      f.jet !== undefined &&
      f.rpm > 0 &&
      f.throttle > 0 &&
      Number.isFinite(f.rpm + f.throttle + power + burn + elapsed);
    throat.visible = plume.visible = visible;
    // All flow speeds complete whole texture periods every 100 seconds.
    if (visible) engine.value.set(power, burn, spacing, elapsed % 100);
    spill.intensity = visible ? 0.08 * power + 4.6 * burn : 0;
  };
}
