import { DisposableBag } from '@engine/core/disposable';
import { useFlightContext } from '@engine/core/FlightContext';
import type { TelemetryFrameStats } from '@engine/core/telemetry';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three/webgpu';
import { disposeObject3D } from './dispose';
import { WebGPUInitializationError } from './webgpu-error';

export function computeResponsiveFov(baseFov: number, aspect: number): number {
  const refAspect = 1.15;
  if (!Number.isFinite(aspect) || aspect <= 0 || aspect >= refAspect) return baseFov;
  const baseRad = THREE.MathUtils.degToRad(baseFov);
  const scale = (refAspect / Math.max(aspect, 0.38)) ** 0.72;
  const compensated = 2 * Math.atan(Math.tan(baseRad * 0.5) * scale);
  return Math.min(THREE.MathUtils.radToDeg(compensated), Math.max(baseFov + 22, 46));
}

export function createCappedHdrRenderTarget(
  width: number,
  height: number,
  maxLongEdge = 1280,
  options: THREE.RenderTargetOptions = {},
): THREE.RenderTarget {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const longEdge = Math.max(safeW, safeH);
  const scale = longEdge > maxLongEdge ? maxLongEdge / longEdge : 1;
  return new THREE.RenderTarget(
    Math.max(1, Math.round(safeW * scale)),
    Math.max(1, Math.round(safeH * scale)),
    {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      ...options,
    },
  );
}

export interface ThreeWebGPUContext {
  readonly container: HTMLDivElement;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGPURenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly disposables: DisposableBag;
  readonly isWebGPU: boolean;
  readonly setTelemetryExtra: (
    extra: Pick<TelemetryFrameStats, 'entities' | 'entityLabel'>,
  ) => void;
  getSize: () => { width: number; height: number; dpr: number };
}

export interface ThreeWebGPUController {
  observeFrameTime?(milliseconds: number): void;
  update?: (dt: number, elapsed: number) => void;
  render?: (dt: number, elapsed: number) => void;
  resize?: (width: number, height: number, dpr: number) => void;
  reset?: () => void;
  dispose?: () => void;
}

export type ThreeWebGPUFactory = (
  ctx: ThreeWebGPUContext,
) => ThreeWebGPUController | Promise<ThreeWebGPUController>;

export interface ThreeWebGPUViewportProps {
  setup: ThreeWebGPUFactory;
  maxDpr?: number;
  antialias?: boolean;
  alpha?: boolean;
  toneMapping?: THREE.ToneMapping;
  toneMappingExposure?: number;
  cameraFov?: number;
  cameraNear?: number;
  cameraFar?: number;
  pauseWhenHidden?: boolean;
  className?: string;
}

export function ThreeWebGPUViewport({
  setup,
  maxDpr = 2,
  antialias = true,
  alpha = false,
  toneMapping = THREE.ACESFilmicToneMapping,
  toneMappingExposure = 1.0,
  cameraFov = 46,
  cameraNear = 0.1,
  cameraFar = 500,
  pauseWhenHidden = true,
  className = 'h-full w-full',
}: ThreeWebGPUViewportProps) {
  const [failure, setFailure] = useState<Error | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const setupRef = useRef(setup);
  setupRef.current = setup;

  const { telemetry, viewportControls } = useFlightContext();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let initialized = false;
    let rafId = 0;
    let controller: ThreeWebGPUController | null = null;
    let extraTelemetry: Pick<TelemetryFrameStats, 'entities' | 'entityLabel'> = {};

    const disposables = new DisposableBag();

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    const getDpr = (w = currentWidth, h = currentHeight) =>
      viewportControls.resolveDpr(maxDpr, w, h);

    let currentWidth = width;
    let currentHeight = height;
    let currentDpr = getDpr(width, height);

    const renderer = new THREE.WebGPURenderer({
      antialias,
      alpha,
      powerPreference: 'high-performance',
    });

    renderer.setPixelRatio(currentDpr);
    renderer.setSize(width, height, false);
    renderer.toneMapping = toneMapping;
    renderer.toneMappingExposure = toneMappingExposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.style.userSelect = 'none';

    const scene = new THREE.Scene();
    const initialAspect = width / height;
    const camera = new THREE.PerspectiveCamera(
      computeResponsiveFov(cameraFov, initialAspect),
      initialAspect,
      cameraNear,
      cameraFar,
    );
    camera.position.set(0, 2.5, 9);

    telemetry.reset();

    const applyResize = (force = false) => {
      if (cancelled || !initialized) return;
      const nextW = Math.max(container.clientWidth, 1);
      const nextH = Math.max(container.clientHeight, 1);
      const dpr = getDpr(nextW, nextH);
      if (!force && nextW === currentWidth && nextH === currentHeight && dpr === currentDpr) {
        return;
      }
      currentWidth = nextW;
      currentHeight = nextH;
      currentDpr = dpr;

      const nextAspect = nextW / nextH;
      camera.aspect = nextAspect;
      camera.fov = computeResponsiveFov(cameraFov, nextAspect);
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(dpr);
      renderer.setSize(nextW, nextH, false);
      controller?.resize?.(nextW, nextH, dpr);
    };

    const initPromise = renderer
      .init()
      .then(async () => {
        initialized = true;
        if (cancelled) return;

        container.appendChild(canvas);

        const backendObj = renderer.backend as { isWebGPUBackend?: boolean } | undefined;
        const isWebGPU = Boolean(backendObj?.isWebGPUBackend);
        const backendLabel = isWebGPU ? 'WebGPU (TSL)' : 'WebGL2 (TSL)';
        if (!isWebGPU) throw new WebGPUInitializationError('A WebGPU adapter is required');
        renderer.onDeviceLost = (details) => {
          if (!cancelled) {
            cancelAnimationFrame(rafId);
            setFailure(new Error(details.message || 'Graphics device lost'));
          }
        };
        telemetry.setBackend(backendLabel);

        const resizeObserver = new ResizeObserver(() => applyResize(false));
        resizeObserver.observe(container);
        disposables.add(() => resizeObserver.disconnect());

        let lastDprMode = viewportControls.state.dprMode;
        let lastBudget = viewportControls.state.renderBudget;
        disposables.add(
          viewportControls.subscribe(() => {
            if (
              viewportControls.state.dprMode !== lastDprMode ||
              viewportControls.state.renderBudget !== lastBudget
            ) {
              lastBudget = viewportControls.state.renderBudget;
              lastDprMode = viewportControls.state.dprMode;
              applyResize(true);
            }
          }),
        );

        const ctx: ThreeWebGPUContext = {
          container,
          canvas,
          renderer,
          scene,
          camera,
          disposables,
          isWebGPU,
          setTelemetryExtra: (extra) => {
            extraTelemetry = extra;
          },
          getSize: () => ({ width: currentWidth, height: currentHeight, dpr: getDpr() }),
        };

        const ctrl = await setupRef.current(ctx);
        if (cancelled) {
          ctrl?.dispose?.();
          return;
        }
        controller = ctrl;
        applyResize(false);

        if (import.meta.env.DEV) {
          scene.traverse((obj) => {
            if (obj instanceof THREE.PointLight && obj.castShadow) {
              console.error(
                `[ThreeWebGPUViewport] PointLight "${obj.name || 'unnamed'}" has castShadow=true (6 cube-face passes/frame in WebGPU). Disable shadow casting or use a directional/spot light.`,
              );
            }
          });
        }

        if (controller.reset) {
          const resetFn = controller.reset;
          disposables.add(viewportControls.registerResetHandler(resetFn));
        }

        disposables.add(viewportControls.registerCanvasProvider(() => canvas));
        disposables.add(viewportControls.registerRendererProvider(() => renderer));

        disposables.add(
          viewportControls.registerCaptureHandler(() => {
            if (cancelled || !initialized) return null;
            if (controller?.render) {
              controller.render(0, elapsed);
            } else {
              renderer.render(scene, camera);
            }
            return canvas.toDataURL('image/png');
          }),
        );

        let lastTime = performance.now();
        let elapsed = 0;
        let manualLoop = false;

        const renderStep = (dt: number, rawDeltaMs: number) => {
          elapsed += dt;

          controller?.update?.(dt, elapsed);

          if (controller?.render) {
            controller.render(dt, elapsed);
          } else {
            renderer.render(scene, camera);
          }

          telemetry.recordFrame(rawDeltaMs, {
            ...extraTelemetry,
            backend: backendLabel,
            drawCalls: renderer.info.render.drawCalls ?? renderer.info.render.calls ?? null,
            triangles: renderer.info.render.triangles ?? null,
            geometries: renderer.info.memory.geometries ?? null,
            textures: renderer.info.memory.textures ?? null,
          });
        };

        const tick = (now: number) => {
          if (cancelled || manualLoop) return;
          rafId = requestAnimationFrame(tick);

          const rawDeltaMs = now - lastTime;
          lastTime = now;
          if (pauseWhenHidden && document.hidden) return;

          const vp = viewportControls.state;
          if (!vp.paused) controller?.observeFrameTime?.(rawDeltaMs);
          const dt = vp.paused ? 0 : Math.min(rawDeltaMs / 1000, 0.1) * vp.timeScale;
          renderStep(dt, rawDeltaMs);
        };

        disposables.add(
          viewportControls.registerFrameStepper(
            async (dtSeconds: number) => {
              if (cancelled || !initialized) return;
              const safeDt =
                Math.max(0, Math.min(dtSeconds, 0.1)) * viewportControls.state.timeScale;
              renderStep(safeDt, safeDt * 1000);
              await new Promise<void>((resolveFrame) => {
                requestAnimationFrame(() => resolveFrame());
              });
            },
            (enabled: boolean) => {
              if (cancelled || manualLoop === enabled) return;
              manualLoop = enabled;
              if (enabled) {
                cancelAnimationFrame(rafId);
                rafId = 0;
              } else {
                lastTime = performance.now();
                rafId = requestAnimationFrame(tick);
              }
            },
          ),
        );

        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
      })
      .catch((error) => {
        if (!cancelled) {
          const cause = error instanceof Error ? error : new Error(String(error));
          setFailure(
            initialized
              ? cause
              : new WebGPUInitializationError('Could not initialize WebGPU', { cause }),
          );
        }
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);

      const teardown = () => {
        try {
          controller?.dispose?.();
        } catch (error) {
          console.error('[ThreeWebGPUViewport] Controller dispose error:', error);
        }
        disposables.dispose();
        disposeObject3D(scene);
        scene.clear();
        if (initialized) {
          void renderer.dispose().catch((error: unknown) => {
            console.error('[ThreeWebGPUViewport] Renderer disposal failed', error);
          });
        }
        if (canvas.parentElement === container) {
          container.removeChild(canvas);
        }
      };

      void initPromise.finally(teardown);
    };
  }, [
    alpha,
    antialias,
    cameraFar,
    cameraFov,
    cameraNear,
    maxDpr,
    pauseWhenHidden,
    telemetry,
    toneMapping,
    toneMappingExposure,
    viewportControls,
  ]);

  if (failure) throw failure;
  return <div ref={containerRef} className={`relative overflow-hidden ${className}`} />;
}
