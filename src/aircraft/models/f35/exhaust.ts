import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { FIGHTER_CRUISE } from '@/config/flight-profiles';
import type { FlightTelemetry } from '@/contracts';
import type { AssemblyContext } from '../../runtime';
import { createPlume, createThroat } from './exhaust-shader';

const { clamp, smoothstep } = THREE.MathUtils;

// Inner lips measured on the two GLBs, in metres relative to their respective
// parents. The B's swivel origin is well below the centre of the duct.
const fixed = { parent: 'Airframe', y: -0.169, z: 6.245, radius: 0.369 };
const swivel = { parent: 'Pivot_NozzleSwivel', y: 0.219, z: 1.66, radius: 0.398 };

type EngineData = Pick<FlightTelemetry, 'throttle' | 'rpm' | 'iasKt' | 'tasKt'>;

export function exhaustState(f: EngineData, conversion: number) {
  const { base, throttleGain } = FIGHTER_CRUISE.rpm;
  const spool = clamp((f.rpm - base) / throttleGain, 0, 1);
  // The assisted flight model has no augmentor or nozzle pressure channel.
  // Reserve the last part of the lever for reheat and cut it before vectoring.
  const power = smoothstep(spool, 0.24, 1);
  const burn =
    smoothstep(f.throttle, 0.82, 1) *
    smoothstep(spool, 0.65, 0.94) *
    (1 - smoothstep(conversion, 0, 0.28));
  // IAS/TAS is sqrt(relative density) in this simulator. Use it as a
  // bounded proxy for expansion, independent of aircraft Mach number.
  const ratio = f.iasKt / f.tasKt;
  const expansion = Number.isFinite(ratio) && ratio > 0 ? 1 - clamp(ratio, 0.3, 1) : 0;
  const spacing = 2.25 + 0.86 * burn + 1.42 * expansion;
  return { power, burn, spacing };
}

export function installFighterExhaust(
  { params, bag }: Pick<AssemblyContext<'f-35b' | 'f-35c'>, 'bag' | 'params'>,
  nodes: ReadonlyMap<string, THREE.Object3D>,
  conversion?: () => number,
) {
  const lip = conversion ? swivel : fixed;
  const mount = new THREE.Group();
  mount.name = 'F135_Exhaust';
  mount.position.set(0, lip.y, lip.z);
  mount.scale.setScalar(lip.radius);
  nodes.get(lip.parent)!.add(mount);

  const engine = uniform(new THREE.Vector4());
  const spill = bag.track(new THREE.PointLight(0xff7632, 0, 3.5));
  spill.position.z = 1.1;
  const throat = createThroat(engine);
  const plume = createPlume(engine, bag);
  throat.visible = plume.visible = false;
  mount.add(throat, plume, spill);

  return (f: EngineData, elapsed: number) => {
    const { power, burn, spacing } = exhaustState(f, conversion?.() ?? 0);
    // Keep the light in the scene across view changes to reuse compiled pipelines.
    const visible =
      params.cameraMode !== 'cockpit' &&
      f.rpm > 0 &&
      f.throttle > 0 &&
      Number.isFinite(f.rpm + f.throttle + burn + elapsed);
    throat.visible = plume.visible = visible;
    // All flow speeds complete whole texture periods every 100 seconds.
    if (visible) engine.value.set(power, burn, spacing, elapsed % 100);
    spill.intensity = visible ? 0.08 * power + 4.6 * burn : 0;
  };
}
