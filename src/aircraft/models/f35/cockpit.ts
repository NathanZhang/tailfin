import * as THREE from 'three/webgpu';
import { deckCoating } from '@/avionics/deck-panels';
import { createFighterDisplays } from '@/avionics/fighter-displays';
import { createFighterVisor } from '@/avionics/fighter-visor';
import { isMesh } from '../../mesh';
import type { Airframe, AssemblyContext } from '../../runtime';

export function installFighterCockpit(
  { params, bag }: Pick<AssemblyContext<'f-35b' | 'f-35c'>, 'bag' | 'params'>,
  nodes: ReadonlyMap<string, THREE.Object3D>,
  conversion?: () => number,
): NonNullable<Airframe['update']> {
  nodes.get('Airframe')!.traverse((node) => {
    if (!isMesh(node)) return;
    node.castShadow = node.receiveShadow = true;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!(material instanceof THREE.MeshStandardMaterial)) continue;
      material.envMapIntensity = conversion ? 0.85 : 0.8;
      if (material.transparent) {
        node.castShadow = false;
        material.depthWrite = false;
      }
    }
  });

  const canopy = nodes.get('Canopy')!;
  const cockpit = nodes.get('Cockpit')!;
  const coatings = new Map<THREE.Material, THREE.MeshPhysicalNodeMaterial>();
  cockpit.traverse((node) => {
    if (!isMesh(node) || !(node.material instanceof THREE.MeshStandardMaterial)) return;
    const source = node.material;
    if (source.name === 'Lettering') {
      source.emissive.set(0xa4b7a3);
      source.emissiveIntensity = 0.4;
      node.castShadow = false;
    }
    if (!['Grip', 'Console', 'Seat', 'Glare', 'Casting'].includes(source.name)) return;
    let coating = coatings.get(source);
    if (!coating) {
      coating = deckCoating(bag.track(source), bag);
      coating.vertexColors = source.vertexColors;
      coating.metalness = source.metalness;
      coatings.set(source, coating);
    }
    node.material = coating;
  });
  const displays = createFighterDisplays(bag);
  function bind(name: string, map: THREE.CanvasTexture) {
    const screen = nodes.get(name);
    if (!(screen instanceof THREE.Mesh) || !(screen.material instanceof THREE.MeshStandardMaterial))
      throw new Error('Invalid F-35 display ' + name);
    screen.castShadow = screen.receiveShadow = false;
    // Keep a shallow reflection from the canopy without a specular hot spot
    // from the local light that washes out the attitude and heading scales.
    bag.track(screen.material);
    const material = new THREE.MeshPhysicalMaterial({
      name,
      color: 0x030410,
      emissive: 0xffffff,
      emissiveMap: map,
      envMapIntensity: 0.25,
      specularIntensity: 0.04,
      roughness: 0.49,
    });
    screen.material = material;
    return material;
  }
  const main = bind('PCD', displays.primary);
  const standby = bind('SFD', displays.standby);
  const bounce = bag.track(new THREE.PointLight(0xfff0db, 0, 1.4));
  bounce.position.set(0, -0.065, -0.085);
  const visor = createFighterVisor(bag);
  cockpit.add(bounce, visor.mesh);
  let inside = false;
  let previousRounds: number | undefined;
  return (f, _dt, elapsed) => {
    const entering = !inside;
    inside = params.cameraMode === 'cockpit';
    canopy.visible = !inside;
    visor.mesh.visible = inside;
    if (!inside) {
      bounce.intensity = 0;
      return;
    }
    const daylight = THREE.MathUtils.smoothstep(params.sunElevation, -6, 18);
    bounce.intensity = 0.11 + 1.34 * daylight;
    main.emissiveIntensity = standby.emissiveIntensity = 0.34 + 0.76 * daylight;
    const updated = displays.update(f, elapsed, params.autopilot, conversion?.() ?? null, entering);
    if (updated || f.cannon?.rounds !== previousRounds) {
      previousRounds = f.cannon?.rounds;
      visor.update(f, daylight);
    }
  };
}

export function prepareFighterPreview(model: THREE.Object3D) {
  const canopy = model.getObjectByName('Canopy');
  if (canopy) canopy.visible = true;
  model.getObjectByName('F35_Visor')?.removeFromParent();
  model.getObjectByName('F135_Exhaust')?.removeFromParent();
}
