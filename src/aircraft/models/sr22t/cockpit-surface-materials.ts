import { proceduralBumpNormal } from '@engine/three/procedural-bump';
import {
  abs,
  clamp,
  color,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  mix,
  mod,
  mx_noise_float,
  mx_worley_noise_float,
  normalLocal,
  normalMap,
  normalView,
  positionLocal,
  select,
  sin,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
  vertexColor,
} from 'three/tsl';
import * as THREE from 'three/webgpu';

export type CockpitSurfaceKind =
  | 'hull-leather'
  | 'interior-leather'
  | 'trim-leather'
  | 'carbon'
  | 'metal';

export interface CockpitAtlasHandle {
  readonly colorNode: THREE.TextureNode;
  readonly normalNode: THREE.TextureNode;
  readonly armNode: THREE.TextureNode;
  update: (
    cockpitColor: THREE.Texture,
    cockpitNormal: THREE.Texture,
    cockpitArm: THREE.Texture,
  ) => void;
  dispose: () => void;
}

export interface CockpitSurfaceMaterialOptions {
  readonly hasVertexColor: boolean;
  readonly scale?: THREE.Vector3;
  readonly name?: string;
}

function createPlaceholderDataTexture(
  rgba: readonly [number, number, number, number],
  colorSpace: THREE.ColorSpace,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = colorSpace;
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createCockpitAtlasHandle(initial?: {
  cockpitColor?: THREE.Texture | null;
  cockpitNormal?: THREE.Texture | null;
  cockpitArm?: THREE.Texture | null;
}): CockpitAtlasHandle {
  const placeholders: THREE.DataTexture[] = [];
  const makeOrUse = (
    tex: THREE.Texture | null | undefined,
    rgba: readonly [number, number, number, number],
    colorSpace: THREE.ColorSpace,
  ): THREE.Texture => {
    if (tex) return tex;
    const placeholder = createPlaceholderDataTexture(rgba, colorSpace);
    placeholders.push(placeholder);
    return placeholder;
  };

  const colorTex = makeOrUse(initial?.cockpitColor, [176, 116, 72, 255], THREE.SRGBColorSpace);
  const normalTex = makeOrUse(initial?.cockpitNormal, [128, 128, 255, 255], THREE.NoColorSpace);
  const armTex = makeOrUse(initial?.cockpitArm, [235, 138, 6, 255], THREE.NoColorSpace);

  const colorNode = texture(colorTex);
  const normalNode = texture(normalTex);
  const armNode = texture(armTex);

  const disposePlaceholders = () => {
    for (const tex of placeholders) {
      tex.dispose();
    }
    placeholders.length = 0;
  };

  return {
    colorNode,
    normalNode,
    armNode,
    update(cockpitColor, cockpitNormal, cockpitArm) {
      colorNode.value = cockpitColor;
      normalNode.value = cockpitNormal;
      armNode.value = cockpitArm;
      disposePlaceholders();
    },
    dispose() {
      disposePlaceholders();
    },
  };
}

export function ensureBrushedMetalTangents(geometry: THREE.BufferGeometry): void {
  if (geometry.getAttribute('tangent')) return;
  const normalAttr = geometry.getAttribute('normal');
  if (!normalAttr) return;

  const count = normalAttr.count;
  const tangents = new Float32Array(count * 4);
  const n = new THREE.Vector3();
  const ref = new THREE.Vector3();
  const t = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    n.fromBufferAttribute(normalAttr, i).normalize();
    if (Math.abs(n.x) < 0.9) {
      ref.set(1, 0, 0);
    } else {
      ref.set(0, 0, 1);
    }
    t.crossVectors(n, ref);
    if (t.lengthSq() < 1e-6) {
      t.set(0, 1, 0);
    } else {
      t.normalize();
    }
    const o = i * 4;
    tangents[o] = t.x;
    tangents[o + 1] = t.y;
    tangents[o + 2] = t.z;
    tangents[o + 3] = 1.0;
  }

  geometry.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4));
}

function metricLocalPosition(scale?: THREE.Vector3) {
  if (!scale || (scale.x === 1 && scale.y === 1 && scale.z === 1)) {
    return positionLocal;
  }
  return positionLocal.mul(vec3(scale.x, scale.y, scale.z));
}

function aaFade(cellMeters: number, footprint: THREE.Node<'float'>) {
  return smoothstep(float(cellMeters * 0.3), float(cellMeters * 0.8), footprint).oneMinus();
}

function buildNappaLeatherFields(p: THREE.Node<'vec3'>, fp: THREE.Node<'float'>) {
  const grainAA = aaFade(0.0009, fp);
  const wrinkleAA = aaFade(0.022, fp);
  const f1 = mx_worley_noise_float(p.mul(1100.0));
  const crease = smoothstep(float(0.0), float(0.35), f1).oneMinus();
  const wrinkle = mx_noise_float(p.mul(45.0)).mul(0.18);
  const pebble = mx_noise_float(p.mul(216)).mul(aaFade(0.0046, fp));

  const baseColor = color(0x353330).mul(
    float(1.0)
      .sub(crease.mul(grainAA).mul(0.075))
      .add(wrinkle.mul(wrinkleAA).mul(0.08))
      .add(pebble.mul(0.135)),
  );
  const roughness = float(0.51)
    .add(mix(float(0.22), crease, grainAA).mul(0.14))
    .add(pebble.mul(0.085));
  const height = crease.negate().mul(grainAA).add(wrinkle.mul(wrinkleAA)).add(pebble.mul(0.22));
  const sheen = color(0x888d96).mul(0.25);
  return { baseColor, roughness, height, sheen };
}

function buildAlcantaraSuedeFields(p: THREE.Node<'vec3'>, fp: THREE.Node<'float'>) {
  const fibreAA = aaFade(0.00025, fp);
  const napAA = aaFade(0.016, fp);
  const fibre = mx_noise_float(p.mul(4000.0)).mul(fibreAA);
  const nap = mx_noise_float(p.mul(60.0)).mul(napAA);

  const baseColor = color(0x827566).mul(float(1.0).add(nap.mul(0.075)));
  const roughness = clamp(float(0.925).add(nap.mul(0.025)), float(0.9), float(0.95));
  const height = fibre.mul(0.75).add(nap.mul(0.25));
  const sheen = color(0xb2a698).mul(0.44);
  return { baseColor, roughness, height, sheen };
}

function buildLoopCarpetFields(p: THREE.Node<'vec3'>, fp: THREE.Node<'float'>) {
  const loopAA = aaFade(0.0025, fp);
  const tuftAA = aaFade(0.008, fp);
  const loopF1 = mx_worley_noise_float(p.mul(400.0));
  const tuft = mx_noise_float(p.mul(125.0));

  const baseColor = color(0x1a1b1e).mul(
    float(1.0).sub(loopF1.mul(loopAA).mul(0.14)).add(tuft.mul(tuftAA).mul(0.08)),
  );
  const height = loopF1.oneMinus().mul(0.65).mul(loopAA).add(tuft.mul(0.35).mul(tuftAA));
  const sheen = color(0x5c6068).mul(0.35);
  return { baseColor, height, sheen };
}

function createHullLeatherMaterial(
  options: CockpitSurfaceMaterialOptions,
): THREE.MeshPhysicalNodeMaterial {
  const p = metricLocalPosition(options.scale);
  const fp = length(fwidth(p));

  const suede = buildAlcantaraSuedeFields(p, fp);
  const nappa = buildNappaLeatherFields(p, fp);

  const upperMask = smoothstep(float(0.1985), float(0.2015), p.y);
  const seamDist = abs(p.y.sub(0.2));
  const seamAA = aaFade(0.003, fp);
  const seamGroove = smoothstep(float(0.0008), float(0.0018), seamDist).oneMinus().mul(seamAA);

  const mat = new THREE.MeshPhysicalNodeMaterial({
    name: options.name ?? 'Mat_CockpitLeather_Hull',
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  mat.colorNode = mix(nappa.baseColor, suede.baseColor, upperMask).mul(
    float(1.0).sub(seamGroove.mul(0.42)),
  );
  mat.roughnessNode = mix(nappa.roughness, suede.roughness, upperMask);
  mat.sheenNode = mix(nappa.sheen, suede.sheen, upperMask);
  mat.sheenRoughnessNode = mix(float(0.5), float(0.45), upperMask);
  mat.specularIntensityNode = mix(float(0.5), float(0.25), upperMask);

  const reliefMeters = mix(float(0.0006), float(0.00015), upperMask);
  const combinedHeight = mix(nappa.height, suede.height, upperMask).sub(seamGroove.mul(1.2));
  mat.normalNode = proceduralBumpNormal(combinedHeight, reliefMeters);

  if (options.hasVertexColor) {
    mat.aoNode = vertexColor().r;
  }
  return mat;
}

function createTrimOrInteriorLeatherMaterial(
  includeFloorCarpet: boolean,
  atlas: CockpitAtlasHandle,
  options: CockpitSurfaceMaterialOptions,
): THREE.MeshPhysicalNodeMaterial {
  const p = metricLocalPosition(options.scale);
  const fp = length(fwidth(p));
  const uvCoord = uv();
  const vb = float(1.0).sub(uvCoord.y);

  const isTanQuilt = uvCoord.x.lessThan(0.5).and(vb.lessThan(0.5));
  const isStitchStrip = uvCoord.x
    .greaterThanEqual(0.5)
    .and(vb.greaterThanEqual(0.43))
    .and(vb.lessThan(0.5));
  const useAtlasBool = isTanQuilt.or(isStitchStrip);
  const atlasMask = select(useAtlasBool, float(1.0), float(0.0));

  const nappa = buildNappaLeatherFields(p, fp);
  const atlasColor = atlas.colorNode.rgb;
  const atlasArm = atlas.armNode;
  const atlasRough = clamp(atlasArm.g, float(0.36), float(0.78));
  const atlasSheen = select(isTanQuilt, color(0xc99a74).mul(0.22), color(0x888d96).mul(0.18));
  const atlasNormalView = normalMap(atlas.normalNode, vec2(0.35, 0.35));

  let procColor: THREE.Node<'vec3'> = nappa.baseColor;
  let procRough: THREE.Node<'float'> = nappa.roughness;
  let procSheen: THREE.Node<'vec3'> = nappa.sheen;
  let procSheenRough: THREE.Node<'float'> = float(0.5);
  let procSpecIntensity: THREE.Node<'float'> = float(0.5);
  let procNormalView: THREE.Node<'vec3'> = proceduralBumpNormal(nappa.height, 0.0006);

  if (includeFloorCarpet) {
    const carpet = buildLoopCarpetFields(p, fp);
    const floorYMask = smoothstep(float(-0.24), float(-0.2), p.y).oneMinus();
    const floorNMask = smoothstep(float(0.55), float(0.68), normalLocal.y);
    const carpetMask = floorYMask.mul(floorNMask).mul(atlasMask.oneMinus());

    procColor = mix(nappa.baseColor, carpet.baseColor, carpetMask);
    procRough = mix(nappa.roughness, float(0.97), carpetMask);
    procSheen = mix(nappa.sheen, carpet.sheen, carpetMask);
    procSheenRough = mix(float(0.5), float(0.65), carpetMask);
    procSpecIntensity = mix(float(0.5), float(0.15), carpetMask);
    const combinedHeight = mix(nappa.height, carpet.height, carpetMask);
    const combinedRelief = mix(float(0.0006), float(0.0012), carpetMask);
    procNormalView = proceduralBumpNormal(combinedHeight, combinedRelief);
  }

  const mat = new THREE.MeshPhysicalNodeMaterial({
    name:
      options.name ??
      (includeFloorCarpet ? 'Mat_CockpitLeather_Interior' : 'Mat_CockpitLeather_Trim'),
    metalness: 0.0,
    envMapIntensity: 0.5,
  });

  mat.colorNode = mix(procColor, atlasColor, atlasMask);
  mat.roughnessNode = mix(procRough, atlasRough, atlasMask);
  mat.sheenNode = mix(procSheen, atlasSheen, atlasMask);
  mat.sheenRoughnessNode = mix(procSheenRough, float(0.48), atlasMask);
  mat.specularIntensityNode = mix(procSpecIntensity, float(0.5), atlasMask);
  mat.normalNode = select(useAtlasBool, atlasNormalView, procNormalView);

  if (options.hasVertexColor) {
    const atlasAo = mix(float(1.0), atlasArm.r, float(0.55));
    mat.aoNode = vertexColor().r.mul(mix(float(1.0), atlasAo, atlasMask));
  }
  return mat;
}

function createCarbonTwillMaterial(
  options: CockpitSurfaceMaterialOptions,
): THREE.MeshPhysicalNodeMaterial {
  const p = metricLocalPosition(options.scale);
  const fp = length(fwidth(p));
  const absN = abs(normalLocal);

  const isHoriz = absN.y.greaterThan(absN.z).and(absN.y.greaterThan(absN.x));
  const isSide = absN.x.greaterThan(absN.z).and(absN.x.greaterThanEqual(absN.y));
  const planeCoord = select(
    isHoriz,
    vec2(p.x, p.z),
    select(isSide, vec2(p.z, p.y), vec2(p.x, p.y)),
  );

  const towScale = planeCoord.div(0.003);
  const ix = floor(towScale.x);
  const iy = floor(towScale.y);
  const fx = fract(towScale.x);
  const fy = fract(towScale.y);

  const warpOver = mod(ix.add(iy), float(4.0)).lessThan(2.0);
  const fiberU = sin(fx.mul(Math.PI));
  const fiberV = sin(fy.mul(Math.PI));

  const warpCrown = fiberU.mul(float(0.76).add(fiberV.mul(0.24)));
  const weftCrown = fiberV.mul(float(0.76).add(fiberU.mul(0.24)));
  const weaveHeight = select(warpOver, warpCrown, weftCrown.mul(0.84));
  const towHighlight = select(warpOver, float(0.35).add(fiberU.mul(0.65)), fiberV.mul(0.48));

  const twillAA = aaFade(0.003, fp);
  const bezelXY = vec2(abs(p.x.add(0.05)).sub(0.205), p.y.sub(0.154));
  const edge = abs(bezelXY).sub(vec2(0.176, 0.122));
  const recess = smoothstep(float(0), float(0.026), length(max(edge, vec2(0))));
  const brow = smoothstep(float(0.25), float(0.34), p.y);
  const panelAo = mix(float(0.48), float(1), recess).mul(brow.mul(-0.52).add(1));

  const mat = new THREE.MeshPhysicalNodeMaterial({
    name: options.name ?? 'Mat_CockpitPanel_Carbon',
    metalness: 0.14,
    clearcoat: 0.37,
    clearcoatRoughness: 0.29,
    envMapIntensity: 0.9,
  });

  mat.colorNode = mix(color(0x1f2023), color(0x45464a), mix(float(0.42), towHighlight, twillAA));
  mat.roughnessNode = clamp(
    float(0.32).add(float(0.5).sub(weaveHeight).mul(twillAA).mul(0.08)),
    float(0.26),
    float(0.38),
  );
  mat.normalNode = proceduralBumpNormal(weaveHeight.mul(twillAA), 0.00018);
  mat.clearcoatNormalNode = normalView;

  mat.aoNode = options.hasVertexColor ? vertexColor().r.mul(panelAo) : panelAo;
  return mat;
}

function createBrushedGunmetalMaterial(
  options: CockpitSurfaceMaterialOptions,
): THREE.MeshPhysicalNodeMaterial {
  const p = metricLocalPosition(options.scale);
  const fp = length(fwidth(p));

  const fineBrush = mx_noise_float(vec3(p.x.mul(20.0), p.y.mul(4000.0), p.z.mul(4000.0))).mul(
    aaFade(0.00025, fp),
  );
  const midBrush = mx_noise_float(vec3(p.x.mul(14.0), p.y.mul(1200.0), p.z.mul(1200.0))).mul(
    aaFade(0.00083, fp),
  );
  const lines = fineBrush.mul(0.55).add(midBrush.mul(0.45));

  const mat = new THREE.MeshPhysicalNodeMaterial({
    name: options.name ?? 'Mat_CockpitMetal_Gunmetal',
    metalness: 0.72,
    anisotropy: 0.49,
    envMapIntensity: 0.9,
  });

  const bevel = float(1).sub(smoothstep(float(0.72), float(0.96), abs(normalLocal.z)));
  mat.colorNode = mix(color(0x505258), color(0x61636a), bevel).mul(float(1.0).add(lines.mul(0.08)));
  mat.roughnessNode = clamp(
    float(0.43).add(lines.mul(0.12)).sub(bevel.mul(0.08)),
    float(0.26),
    float(0.54),
  );
  mat.normalNode = proceduralBumpNormal(lines, 0.00008);

  if (options.hasVertexColor) {
    mat.aoNode = vertexColor().r;
  }
  return mat;
}

export function createCockpitSurfaceMaterial(
  kind: CockpitSurfaceKind,
  atlas: CockpitAtlasHandle,
  options: CockpitSurfaceMaterialOptions = { hasVertexColor: true },
): THREE.MeshPhysicalNodeMaterial {
  switch (kind) {
    case 'hull-leather':
      return createHullLeatherMaterial(options);
    case 'interior-leather':
      return createTrimOrInteriorLeatherMaterial(true, atlas, options);
    case 'trim-leather':
      return createTrimOrInteriorLeatherMaterial(false, atlas, options);
    case 'carbon':
      return createCarbonTwillMaterial(options);
    case 'metal':
      return createBrushedGunmetalMaterial(options);
  }
}
