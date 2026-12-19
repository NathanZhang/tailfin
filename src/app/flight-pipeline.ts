import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { HUD_LAYER } from '@/config/constants';
import type { AtmosphereCloudsHandle } from '@/contracts';
import * as THREE from 'three/webgpu';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import {
  convert,
  convertToTexture,
  max,
  mix,
  pass,
  renderOutput,
  screenSize,
  screenUV,
  texture,
  vec2,
  vec4,
} from 'three/tsl';

export function createFlightPipeline(ctx: ThreeWebGPUContext, atmosphere: AtmosphereCloudsHandle) {
  const { renderer, scene, camera, disposables } = ctx;
  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const cloudComposite = atmosphere.createVolumetricCloudCompositeNode(
    scenePass.getTextureNode('output'),
    scenePass.getTextureNode('depth'),
    camera,
  );
  const cloudTex = convertToTexture(cloudComposite);
  const bloomPass = bloom(cloudTex, 0.14, 0.4, 1.55);
  // Depth-gated cloud compositing happens after MSAA. Only smooth airframe
  // edges here so the map, instrument text and ground retain their resolution.
  renderPipeline.outputColorTransform = false;
  const output = renderOutput(
    vec4(cloudTex.rgb.add(bloomPass.rgb), 1),
    renderer.toneMapping,
    renderer.outputColorSpace,
  );
  const display = convertToTexture(vec4(output.rgb, cloudTex.a));
  const antialiased = convert(fxaa(display), 'vec4') as THREE.Node<'vec4'>;
  const mask = (x: number, y: number) => display.sample(screenUV.add(vec2(x, y).div(screenSize))).a;
  const silhouette = max(
    max(mask(-0.8, -0.8), mask(0.8, -0.8)),
    max(mask(-0.8, 0.8), mask(0.8, 0.8)),
  );
  const hudTarget = new THREE.RenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const hudSize = new THREE.Vector2();
  const prevClearColor = new THREE.Color();
  const hudSample = texture(hudTarget.texture, screenUV);
  const hudSrgb = renderOutput(
    vec4(hudSample.rgb.div(max(hudSample.a, 0.0001)), 1),
    THREE.NoToneMapping,
    renderer.outputColorSpace,
  );
  const baseRgb = mix(display.rgb, antialiased.rgb, max(display.a, silhouette));
  renderPipeline.outputNode = vec4(mix(baseRgb, hudSrgb.rgb, hudSample.a), 1);

  disposables.add(() => {
    hudTarget.dispose();
    display.dispose();
    bloomPass.dispose();
    cloudTex.dispose();
    scenePass.dispose();
    renderPipeline.dispose();
  });

  function renderHudOverlay() {
    renderer.getDrawingBufferSize(hudSize);
    const width = Math.max(1, hudSize.x);
    const height = Math.max(1, hudSize.y);
    if (hudTarget.width !== width || hudTarget.height !== height) {
      hudTarget.setSize(width, height);
    }
    const prevTarget = renderer.getRenderTarget();
    const prevMask = camera.layers.mask;
    const prevBackground = scene.background;
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(prevClearColor);
    camera.layers.set(HUD_LAYER);
    scene.background = null;
    renderer.setRenderTarget(hudTarget);
    renderer.setClearColor(0x000000, 0);
    try {
      renderer.render(scene, camera);
    } finally {
      renderer.setClearColor(prevClearColor, prevClearAlpha);
      renderer.setRenderTarget(prevTarget);
      scene.background = prevBackground;
      camera.layers.mask = prevMask;
    }
  }

  // Match the live sample count, lights and depth format while compiling
  // transient materials, without presenting the preparation frame.
  function drawOffscreen() {
    const target = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(scenePass.renderTarget);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(target);
    }
    renderHudOverlay();
  }
  return {
    drawOffscreen,
    render: () => {
      renderHudOverlay();
      renderPipeline.render();
    },
  };
}
