import {
  SkinnedMesh,
  MeshStandardNodeMaterial,
  Mesh,
  MeshStandardMaterial,
  PhysicalLightingModel,
  type Node,
  type Object3D,
} from 'three/webgpu';
import {
  attribute,
  uniform,
  convert,
  materialColor,
  vertexColor,
  uint,
  varying,
  select,
  positionView,
  dot,
  normalWorld,
  positionWorld,
  reflect,
  uv,
  vec3,
  vec4,
  cameraPosition,
  normalize,
} from 'three/tsl';
import type { RiderContext } from './index';

type Direct = Parameters<PhysicalLightingModel['direct']>;
type Response = (towardsLight: Node<'vec3'>) => Node<'vec3'>;

interface Layers {
  skyFill?: Node<'vec3'> | undefined;
  scatter?: Response | undefined;
  transfer?: boolean;
  sky?: number;
}

class ScatteringModel extends PhysicalLightingModel {
  constructor(
    private readonly response?: Response,
    private readonly bounce?: Node<'vec3'>,
    private readonly sky = 1,
    private readonly skyFill?: Node<'vec3'>,
  ) {
    super();
  }

  override direct(...args: Direct) {
    super.direct(...args);
    if (!this.response) return;
    const { lightColor, lightDirection, reflectedLight } = args[0];
    const lobe = this.response(lightDirection as Node<'vec3'>);
    const diffuse = reflectedLight.directDiffuse as Node<'vec3'>;
    diffuse.addAssign(lobe.mul(lightColor as Node<'vec3'>));
  }

  override ambientOcclusion(builder: Parameters<PhysicalLightingModel['ambientOcclusion']>[0]) {
    const { reflectedLight } = builder.context as { reflectedLight: Direct[0]['reflectedLight'] };
    const diffuse = reflectedLight.indirectDiffuse as Node<'vec3'>;
    const returned = this.bounce && diffuse.mul(this.bounce).toVar();
    super.ambientOcclusion(builder);
    if (returned) diffuse.addAssign(returned);
    if (this.sky !== 1) {
      diffuse.mulAssign(this.sky);
      const specular = reflectedLight.indirectSpecular as Node<'vec3'>;
      specular.mulAssign(Math.sqrt(this.sky));
    }
    if (this.skyFill) {
      const direct = reflectedLight.directDiffuse as Node<'vec3'>;
      const level = dot(diffuse.add(direct), vec3(0.2126, 0.7152, 0.0722));
      diffuse.mulAssign(this.skyFill.div(level.mul(33).pow(2).add(1)).add(1));
    }
  }
}

function isMesh(node: Object3D): node is Mesh {
  return node instanceof Mesh;
}

export function dressSurfaces(
  root: Object3D,
  adapt: (source: MeshStandardMaterial, transfer: boolean) => MeshStandardNodeMaterial | undefined,
) {
  const baked = new Map<MeshStandardMaterial, MeshStandardNodeMaterial>();
  const plain = new Map<MeshStandardMaterial, MeshStandardNodeMaterial>();
  const retained = new Set<MeshStandardMaterial>();
  root.traverse((node) => {
    if (!isMesh(node) || !(node.material instanceof MeshStandardMaterial)) return;
    const source = node.material;
    const transfer = node.geometry.hasAttribute('uv1') && node.geometry.hasAttribute('uv2');
    const shared = transfer ? baked : plain;
    const material = shared.get(source) ?? adapt(source, transfer);
    if (!material) {
      retained.add(source);
      return;
    }
    shared.set(source, material);
    node.material = material;
  });
  for (const source of new Set([...baked.keys(), ...plain.keys()])) {
    if (!retained.has(source)) source.dispose();
  }
}

function coveredColor(value: Node<'vec4'>) {
  return varying(value).setInterpolation('perspective', 'centroid').clamp();
}

export const paintedColor = coveredColor(vertexColor());

export function surface(
  source: MeshStandardMaterial,
  { scatter, transfer, sky = 1, skyFill }: Layers = {},
) {
  const material = new MeshStandardNodeMaterial({
    name: source.name,
    color: source.color,
    side: source.side,
    map: source.map,
    normalMap: source.normalMap,
    normalScale: source.normalScale,
    roughness: source.roughness,
    roughnessMap: source.roughnessMap,
    metalness: source.metalness,
    metalnessMap: source.metalnessMap,
  });
  if (source.vertexColors) {
    const albedo = convert(materialColor, 'vec4') as Node<'vec4'>;
    material.colorNode = albedo.mul(paintedColor);
  }
  if (transfer) {
    const bake = coveredColor(vec4(uv(1), uv(2)));
    const bounce = bake.yzw.mul(bake.yzw);
    material.aoNode = bake.x;
    material.setupLightingModel = () => new ScatteringModel(scatter, bounce, sky, skyFill);
  } else if (scatter || sky !== 1 || skyFill)
    material.setupLightingModel = () => new ScatteringModel(scatter, undefined, sky, skyFill);
  return material;
}

export function reflection(
  reflectSky: RiderContext['reflectSky'],
  tint: readonly [number, number, number],
) {
  if (!reflectSky) return vec3(0);
  const view = normalize(cameraPosition.sub(positionWorld));
  const normal = normalize(normalWorld);
  const ray = reflect(view.negate(), normal);
  const radiance = reflectSky(positionWorld, ray).max(0).min(8);
  const grazing = dot(normal, view).clamp().oneMinus().pow(5);
  const f0 = vec3(...tint);
  return radiance.mul(f0.add(f0.oneMinus().mul(grazing)));
}

function hideHeadgear(node: Object3D) {
  if (!(node instanceof SkinnedMesh) || !(node.material instanceof MeshStandardNodeMaterial))
    return;
  const bone = attribute('skinIndex', 'uvec4').x;
  const gear = node.skeleton.bones.flatMap((joint, i) =>
    /^(Chest|Helmet|Nape|Hose\d+)$/.test(joint.name) ? [bone.equal(uint(i))] : [],
  );
  if (!gear.length) return;
  const head = varying(
    select(
      gear.reduce((a, b) => a.or(b)),
      1,
      0,
    ),
  );
  const portrait = uniform(0).onRenderUpdate(({ camera }) =>
    camera?.userData['crewPortrait'] ? 1 : 0,
  );
  node.material.maskNode = portrait
    .greaterThan(0)
    .or(positionView.z.lessThan(-0.74))
    .or(head.lessThan(0.5));
}

export function dressCrew(
  { model, reflectSky }: Pick<RiderContext, 'model' | 'reflectSky'>,
  tint: readonly [number, number, number],
) {
  dressSurfaces(model.scene, (source, transfer) => {
    const visor = source.name === 'Visor';
    if (!visor && !transfer && !source.emissive.getHex()) return;
    const material = surface(source, {
      transfer,
      skyFill: visor ? undefined : vec3(3.16, 2.95, 2.36),
    });
    if (visor) material.emissiveNode = reflection(reflectSky, tint);
    return material;
  });
  model.scene.traverse(hideHeadgear);
}
