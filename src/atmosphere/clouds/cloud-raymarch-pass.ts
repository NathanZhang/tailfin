import { context, passTexture, texture } from 'three/tsl';
import * as THREE from 'three/webgpu';
import {
  CLOUD_RT_SCALE,
  IMC_NEAR_ONLY,
  MAX_CLOUD_RT_LONG_EDGE,
  MAX_CLOUD_RESOLVE_EDGE,
  type AtmosphereUniforms,
  type SkyRadianceEvalFn,
} from '../atmosphere-uniforms';
import { buildCloudRaymarchMaterial } from './cloud-raymarch-shader';
import { buildCloudResolveMaterial } from './cloud-resolve-shader';
import { createCloudSamplingTexture, setCloudSampling } from './cloud-sampling';
import type { CloudBudget } from '@engine/core/flight-quality';
import type { CloudVolume } from './cloud-volume';

const _cloudRtSize = new THREE.Vector2();

interface NodeWithUpstream {
  readonly isPassTextureNode?: boolean;
  readonly isTextureNode?: boolean;
  readonly passNode?: THREE.Node;
  readonly node?: NodeWithUpstream;
}

function findUpstreamPassNode(node: unknown): THREE.Node | null {
  let cur = node as NodeWithUpstream | undefined;
  for (let i = 0; i < 4 && cur; i += 1) {
    if (cur.isPassTextureNode && cur.passNode) {
      return cur.passNode;
    }
    cur = cur.node;
  }
  return null;
}

export function computeCappedCloudRTSize(
  drawW: number,
  drawH: number,
  budget?: CloudBudget,
): readonly [number, number] {
  const safeW = Math.max(64, drawW);
  const safeH = Math.max(64, drawH);
  const factor = budget?.scale ?? CLOUD_RT_SCALE;
  const edge = budget?.raw ?? MAX_CLOUD_RT_LONG_EDGE;
  let w = Math.max(64, Math.round(safeW * factor));
  let h = Math.max(64, Math.round(safeH * factor));
  const longEdge = Math.max(w, h);
  if (longEdge > edge) {
    const scale = edge / longEdge;
    w = Math.max(64, Math.round(w * scale));
    h = Math.max(64, Math.round(h * scale));
  }
  return [w, h] as const;
}

export function cloudResolveSize(
  drawW: number,
  drawH: number,
  edge = MAX_CLOUD_RESOLVE_EDGE,
): readonly [number, number] {
  const scale = Math.min(1, edge / Math.max(1, drawW, drawH));
  return [Math.max(1, Math.round(drawW * scale)), Math.max(1, Math.round(drawH * scale))];
}

interface NodeBuilderWithSharedContext extends THREE.NodeBuilder {
  getSharedContext(): Record<string, unknown>;
}

type SavedRendererState = ReturnType<typeof THREE.RendererUtils.saveRendererState>;

export class VolumetricCloudTemporalNode extends THREE.Node<'vec4'> {
  budget?: CloudBudget;
  private readonly _uniforms: AtmosphereUniforms;
  private readonly _sceneDepthNode: THREE.TextureNode;
  private readonly _upstreamPassNode: THREE.Node | null;
  private readonly _evalSkyRadiance: SkyRadianceEvalFn;

  private readonly _samplingTexture = createCloudSamplingTexture();
  private readonly _rawRT: THREE.RenderTarget;
  private _accumReadRT: THREE.RenderTarget;
  private _accumWriteRT: THREE.RenderTarget;

  private readonly _rawMaterial: THREE.NodeMaterial;
  private readonly _resolveMaterial: THREE.NodeMaterial;
  private readonly _quadMesh: THREE.QuadMesh;

  private readonly _rawCloudTexNode: THREE.TextureNode;
  private readonly _rawMetaTexNode: THREE.TextureNode;
  private readonly _prevAccumTexNode: THREE.TextureNode;
  private readonly _prevDistanceTexNode: THREE.TextureNode;
  private readonly _resolvedTexNode: THREE.TextureNode;

  private _rendererState: SavedRendererState | null = null;
  private _historyResetRequested = true;
  private _needsClearWhenDisabled = true;
  private _rtWidth = 0;
  private _rtHeight = 0;

  constructor(
    uniforms: AtmosphereUniforms,
    sceneDepthNode: THREE.TextureNode,
    evalSkyRadiance: SkyRadianceEvalFn,
    private readonly volume: CloudVolume,
  ) {
    super('vec4');

    this._uniforms = uniforms;
    this._sceneDepthNode = sceneDepthNode;
    this._upstreamPassNode = findUpstreamPassNode(sceneDepthNode);
    this._evalSkyRadiance = evalSkyRadiance;
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;

    const rtOpts: THREE.RenderTargetOptions = {
      depthBuffer: false,
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    };

    this._rawRT = new THREE.RenderTarget(1, 1, { ...rtOpts, count: 2 });
    this._rawRT.textures[0]!.name = 'VolumetricClouds.rawColor';
    this._rawRT.textures[1]!.name = 'VolumetricClouds.rawMeta';
    this._rawRT.textures[1]!.format = THREE.RGFormat;

    const historyTarget = (key: string) => {
      const rt = new THREE.RenderTarget(1, 1, { ...rtOpts, count: 2 });
      rt.texture.name = 'VolumetricClouds.accum' + key;
      const distance = rt.textures[1]!;
      distance.name = 'VolumetricClouds.distance' + key;
      distance.format = THREE.RGFormat;
      distance.type = THREE.UnsignedByteType;
      distance.minFilter = distance.magFilter = THREE.NearestFilter;
      return rt;
    };
    this._accumReadRT = historyTarget('A');
    this._accumWriteRT = historyTarget('B');

    this._rawMaterial = new THREE.NodeMaterial();
    this._rawMaterial.name = 'VolumetricClouds.RaymarchPass';

    this._resolveMaterial = new THREE.NodeMaterial();
    this._resolveMaterial.name = 'VolumetricClouds.TemporalResolvePass';

    this._quadMesh = new THREE.QuadMesh(this._rawMaterial);

    this._rawCloudTexNode = texture(this._rawRT.textures[0]);
    this._rawMetaTexNode = texture(this._rawRT.textures[1]);
    this._prevAccumTexNode = texture(this._accumReadRT.texture);
    this._prevDistanceTexNode = texture(this._accumReadRT.textures[1]);

    this._resolvedTexNode = passTexture(
      this as unknown as THREE.PassNode,
      this._accumWriteRT.texture,
    );
  }

  getResolvedTextureNode(): THREE.TextureNode {
    return this._resolvedTexNode;
  }

  requestHistoryReset(): void {
    this._historyResetRequested = true;
  }

  override setup(builder: THREE.NodeBuilder): THREE.Node {
    this._sceneDepthNode.build(builder);

    const sharedContext = context((builder as NodeBuilderWithSharedContext).getSharedContext());

    buildCloudRaymarchMaterial(
      this._rawMaterial,
      sharedContext,
      this._uniforms,
      this._sceneDepthNode,
      this._evalSkyRadiance,
      this._samplingTexture,
      this.volume,
    );

    buildCloudResolveMaterial(
      this._resolveMaterial,
      sharedContext,
      this._uniforms,
      this._rawCloudTexNode,
      this._rawMetaTexNode,
      this._prevAccumTexNode,
      this._prevDistanceTexNode,
      this._sceneDepthNode.r,
    );

    return this._resolvedTexNode;
  }

  override updateBefore(frame: THREE.NodeFrame): undefined {
    const renderer = frame.renderer as unknown as THREE.WebGPURenderer;

    if (this._upstreamPassNode !== null) {
      frame.updateBeforeNode(this._upstreamPassNode);
    }

    renderer.getDrawingBufferSize(_cloudRtSize);
    const [w, h] = computeCappedCloudRTSize(_cloudRtSize.x, _cloudRtSize.y, this.budget);
    const [fullW, fullH] = cloudResolveSize(_cloudRtSize.x, _cloudRtSize.y, this.budget?.resolve);
    if (
      w !== this._rtWidth ||
      h !== this._rtHeight ||
      fullW !== this._accumReadRT.width ||
      fullH !== this._accumReadRT.height
    ) {
      this._rtWidth = w;
      this._rtHeight = h;
      this._rawRT.setSize(w, h);
      this._accumReadRT.setSize(fullW, fullH);
      this._accumWriteRT.setSize(fullW, fullH);
      this._uniforms.uResolveResolution.value.set(fullW, fullH);
      this._uniforms.uCloudResolution.value.set(w, h);
      this._uniforms.uCloudInvResolution.value.set(1 / w, 1 / h);
      this._historyResetRequested = true;
      this._needsClearWhenDisabled = true;
    }

    if (this._uniforms.uCloudsEnabled.value < 0.5) {
      this._uniforms.uHistoryValid.value = 0.0;
      this._historyResetRequested = true;

      if (this._needsClearWhenDisabled) {
        const saved =
          this._rendererState === null
            ? THREE.RendererUtils.saveRendererState(renderer)
            : this._rendererState;
        this._rendererState = THREE.RendererUtils.resetRendererState(renderer, saved);

        renderer.setClearColor(0x000000, 1);
        this._rawRT.scissorTest = false;
        renderer.setRenderTarget(this._rawRT);
        renderer.clearColor();
        renderer.setRenderTarget(this._accumReadRT);
        renderer.clearColor();
        renderer.setRenderTarget(this._accumWriteRT);
        renderer.clearColor();
        renderer.setRenderTarget(null);

        this._resolvedTexNode.value = this._accumWriteRT.texture;
        this._needsClearWhenDisabled = false;

        THREE.RendererUtils.restoreRendererState(renderer, this._rendererState);
      }
      return;
    }

    const nearOnly = this._uniforms.uImcCoreStrength.value > IMC_NEAR_ONLY;
    this._uniforms.uHistoryValid.value = this._historyResetRequested || nearOnly ? 0.0 : 1.0;
    const columns = setCloudSampling(this._uniforms, w, h, nearOnly);
    this._rawRT.scissorTest = columns < w;
    this._rawRT.scissor.set(0, 0, columns, h);

    const saved =
      this._rendererState === null
        ? THREE.RendererUtils.saveRendererState(renderer)
        : this._rendererState;
    this._rendererState = THREE.RendererUtils.resetRendererState(renderer, saved);

    this._quadMesh.material = this._rawMaterial;
    this._quadMesh.name = 'VolumetricClouds.Raymarch';
    renderer.setRenderTarget(this._rawRT);
    this._quadMesh.render(renderer);

    if (nearOnly) {
      this._resolvedTexNode.value = this._rawRT.texture;
    } else {
      this._prevAccumTexNode.value = this._accumReadRT.texture;
      this._prevDistanceTexNode.value = this._accumReadRT.textures[1]!;
      this._quadMesh.material = this._resolveMaterial;
      this._quadMesh.name = 'VolumetricClouds.TemporalResolve';
      renderer.setRenderTarget(this._accumWriteRT);
      this._quadMesh.render(renderer);

      this._resolvedTexNode.value = this._accumWriteRT.texture;
      const temp = this._accumReadRT;
      this._accumReadRT = this._accumWriteRT;
      this._accumWriteRT = temp;
    }
    renderer.setRenderTarget(null);
    this._historyResetRequested = nearOnly;
    this._needsClearWhenDisabled = true;

    THREE.RendererUtils.restoreRendererState(renderer, this._rendererState);
  }

  override dispose(): void {
    super.dispose();
    this._samplingTexture.dispose();
    this._rawRT.dispose();
    this._accumReadRT.dispose();
    this._accumWriteRT.dispose();
    this._rawMaterial.dispose();
    this._resolveMaterial.dispose();
  }
}
