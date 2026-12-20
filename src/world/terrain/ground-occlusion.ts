import {
  abs,
  float,
  Fn,
  length,
  min,
  positionGeometry,
  positionWorld,
  shadow,
  smoothstep,
  uniform,
  vec2,
  vec4,
  varying,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { GROUND_SHADOW_RANGE_M } from '@/config/constants';
import { F35B_GEAR } from '@/config/flight-profiles';
import type { TerrainWorldUpdateInput } from '@/contracts';
import { CLIPMAP_BASE_CELL } from '../world-constants';
import type { TerrainDemSamplers } from './terrain-dem-sampler';

// Diffuse skylight is occluded directly under the aircraft even when the
// directional shadow falls off to one side. Distances are in airframe metres.
function groundOcclusion(local: THREE.Node<'vec3'>, clearance: THREE.Node<'float'>) {
  const side = abs(local.x);
  const aft = local.z;
  const gap = abs(local.y.add(F35B_GEAR.height));
  const softness = gap.mul(0.45);
  const taper = smoothstep(0, 8, aft.negate());
  const body = length(vec2(side.div(float(3.6).sub(taper.mul(1.8)).add(softness)), aft.div(9)));
  const wing = length(vec2(side.div(6.6), aft.sub(side.mul(0.47)).div(3.9)));
  const tail = length(vec2(side.div(4.5), aft.sub(5.5).div(2.8)));
  const airframe = smoothstep(0, 1, body)
    .oneMinus()
    .mul(0.44)
    .add(smoothstep(0, 1, wing).oneMinus().mul(0.21))
    .add(smoothstep(0, 1, tail).oneMinus().mul(0.16));
  const main = vec2(side.sub(F35B_GEAR.halfTrack), aft.sub(F35B_GEAR.mainAft));
  const nose = vec2(side, aft.add(F35B_GEAR.noseForward));
  const distance = min(length(main.mul(vec2(1.55, 1))), length(nose.mul(vec2(1.8, 1.3))));
  const rubber = smoothstep(0.04, 0.52, distance.add(gap)).oneMinus().mul(0.83);
  const cover = smoothstep(0, 10, clearance).oneMinus();
  return airframe.mul(cover).oneMinus().mul(rubber.mul(cover).oneMinus());
}

// A small receiver keeps the depth sampler out of the terrain's 16-texture
// fragment stage. Its grid and diagonal must match the inner clipmap exactly.
export function createAircraftShadow(
  light: THREE.DirectionalLight,
  terrain: TerrainDemSamplers,
  sunDirection: THREE.UniformNode<'vec3'>,
) {
  const cells = 12;
  const span = cells * CLIPMAP_BASE_CELL;
  const geometry = new THREE.PlaneGeometry(span, span, cells, cells).rotateX(Math.PI / 2);
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    color: 0x000000,
    side: THREE.BackSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const center = uniform(new THREE.Vector2());
  const worldToAircraft = uniform(new THREE.Matrix4());
  const clearance = uniform(0);
  const strength = uniform(0);
  // Use the same depth pass as the airframe's self-shadowing. With PCF
  // and opaque casters the result is scalar visibility.
  const existing = light.shadow.shadowNode;
  const visibility: THREE.Node = existing ?? shadow(light);
  light.shadow.shadowNode = visibility;
  const xz = positionGeometry.xz.add(center);
  material.positionNode = terrain.terrainVertex(xz);
  // A ridge can already be shading the landing site. Sample the same horizon
  // as the terrain at grid vertices, keeping the fragment cost low.
  const sunlight = varying(
    terrain.sampleTerrainSunTSL(xz, sunDirection, terrain.computeMidWeightTSL(xz)),
  );
  material.opacityNode = Fn(() => {
    const local = worldToAircraft.mul(vec4(positionWorld, 1)).xyz.toVar();
    const ambient = groundOcclusion(local, clearance);
    const distanceFade = smoothstep(30, 40, length(local)).oneMinus();
    const direct = float(1)
      .sub(visibility as THREE.Node<'float'>)
      .mul(strength)
      .mul(sunlight)
      .mul(distanceFade);
    return direct.oneMinus().mul(ambient).oneMinus();
  })();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'AircraftGroundShadow';
  mesh.frustumCulled = false;
  mesh.visible = false;
  return {
    mesh,
    update(input: TerrainWorldUpdateInput, landVisible: boolean) {
      const { gearClearanceM, aircraftPos, attitude } = input;
      mesh.visible = landVisible && gearClearanceM !== undefined;
      if (!landVisible || gearClearanceM === undefined) return;
      center.value.set(
        Math.round(aircraftPos.x / CLIPMAP_BASE_CELL) * CLIPMAP_BASE_CELL,
        Math.round(aircraftPos.z / CLIPMAP_BASE_CELL) * CLIPMAP_BASE_CELL,
      );
      worldToAircraft.value.makeRotationFromQuaternion(attitude).setPosition(aircraftPos).invert();
      clearance.value = gearClearanceM;
      strength.value =
        0.64 *
        THREE.MathUtils.smoothstep(light.intensity, 0, 2.4) *
        THREE.MathUtils.smoothstep(input.sunDirection.y, 0, 0.2) *
        (1 - THREE.MathUtils.smoothstep(gearClearanceM, 15, GROUND_SHADOW_RANGE_M));
    },
    dispose() {
      if (!existing && light.shadow.shadowNode === visibility) delete light.shadow.shadowNode;
      geometry.dispose();
      material.dispose();
    },
  };
}
