import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import * as THREE from 'three/webgpu';
import { DisposableBag } from '@engine/core/disposable';
import { createPaint } from '@engine/three/canvas-texture';
import type { AircraftId, FinishPreview, InspectionView } from '@/contracts';
import type { VehicleFinish } from '@/config/liveries.catalog';
import { FLEET } from '@/config/fleet.catalog';
import { bindPaint } from './flight-livery';
import type { Airframe } from './runtime';

function lightStage(scene: THREE.Scene, size: number, bag: DisposableBag, portrait: boolean) {
  const { ctx, texture } = createPaint(1024, 768, bag, false);
  const sky = ctx.createLinearGradient(0, 0, 130, 768);
  sky.addColorStop(0, '#0a182a');
  sky.addColorStop(0.47, '#35536e');
  sky.addColorStop(0.68, '#52697b');
  sky.addColorStop(1, '#111e2d');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 768);
  const glow = ctx.createRadialGradient(130, 286, 0, 130, 286, 680);
  glow.addColorStop(0, '#ffe0b340');
  glow.addColorStop(1, '#ffce9100');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1024, 768);
  texture.flipY = true;
  scene.background = texture;
  const key = new THREE.DirectionalLight(0xffefd8, 2.5);
  key.position.set(-1, 1.5, -1.1).multiplyScalar(size);
  key.castShadow = true;
  const bounds = size * 0.72;
  Object.assign(key.shadow.camera, {
    left: -bounds,
    right: bounds,
    top: bounds,
    bottom: -bounds,
    near: 0.1,
    far: 4 * size,
  });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.mapSize.set(1536, 1536);
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = size * 0.0004;
  key.shadow.radius = 3;
  bag.add(() => key.shadow.dispose());
  const edge = new THREE.DirectionalLight(0xc6e6ff, portrait ? 1.47 : 3.3);
  edge.position.set(0.9, 0.54, 1.4);
  const rim = new THREE.DirectionalLight(0xffcc8d, portrait ? 0.912 : 1.5);
  rim.position.set(-0.22, 0.1, 1);
  scene.add(new THREE.HemisphereLight(0xe1eeff, 0x8fa1c1, 1.38), key, edge, rim);
}

export function createInspection(
  renderer: THREE.WebGPURenderer,
  canvas: HTMLCanvasElement,
  { root, exterior, rig, preparePreview, riders, bindLivery }: Airframe,
  id: AircraftId,
  initial: VehicleFinish | undefined,
): FinishPreview {
  const bag = new DisposableBag();
  try {
    const target = bag.track(new THREE.CanvasTarget(canvas));
    const scene = new THREE.Scene();
    const model = cloneSkeleton(exterior);
    const skeletons = new Set<THREE.Skeleton>();
    let seatAnchor: THREE.Object3D | undefined;
    function trackSkin(node: THREE.Object3D) {
      if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
      if (node.userData['tailfinSeat']) seatAnchor = node;
    }
    model.traverse(trackSkin);
    const still = !canvas.isConnected;
    const cockpit = FLEET[id].seat?.type === 'cockpit' && !!riders;
    const sourceDeck =
      cockpit && !still && !seatAnchor ? root.getObjectByName('FlightDeck') : undefined;
    const deck = sourceDeck && cloneSkeleton(sourceDeck);
    if (deck) {
      deck.traverse(trackSkin);
      scene.add(deck);
      deck.visible = true;
      deck.updateMatrixWorld(true);
    }
    const saddle = seatAnchor;
    bag.add(() => skeletons.forEach((skeleton) => skeleton.dispose()));
    model.visible = true;
    model.position.set(0, 0, 0);
    model.quaternion.identity();
    preparePreview?.(model, bag);
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model, true);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const span = FLEET[id].span;
    const length = size.z;
    const scale = Math.max(length, span);
    const camera = new THREE.PerspectiveCamera(22, 1, scale * 0.005, scale * 14);
    const binding = rig ?? bindLivery;
    const paint = binding && bindPaint(model, binding, bag, true);
    scene.add(model);
    const boundsOfRider = new THREE.Box3();
    let occupant = saddle?.children.find((child) => child.userData['tailfinOccupant']);
    function measureRider() {
      boundsOfRider.makeEmpty();
      if (!occupant) return;
      occupant.updateMatrixWorld(true);
      boundsOfRider.setFromObject(occupant, true);
    }
    measureRider();
    lightStage(scene, scale, bag, !!saddle);
    let yaw = still ? 0.37 : 0.63,
      pitch = still ? 0.215 : 0.29,
      zoom = still ? 0.93 : 1;
    let pose: InspectionView = saddle && !still ? 'rider' : 'overview';
    if (pose === 'rider') {
      yaw = cockpit ? 1.258 : 0.902;
      pitch = cockpit ? 0.068 : 0.151;
    }
    let frame = 0;
    let finish = initial;
    const lookAt = new THREE.Vector3();
    function draw() {
      frame = 0;
      const width = still ? 640 : canvas.clientWidth,
        height = still ? 360 : canvas.clientHeight;
      if (bag.isDisposed || !width || !height) return;
      const ratio = Math.min(2, 2250 / Math.max(width, height));
      camera.aspect = width / height;
      const tail = pose === 'tail';
      const extent = tail
        ? length * 0.4
        : pose === 'profile'
          ? length
          : pose === 'overview'
            ? Math.max(length, 0.8 * span)
            : scale;
      const vertical =
        saddle && !cockpit
          ? Math.max(scale * 0.49, size.y * 1.23)
          : tail
            ? size.y * 1.25
            : pose === 'above'
              ? length * 1.18
              : scale * 0.48;
      const portrait = pose === 'rider' && saddle;
      const seated = !!portrait && cockpit;
      camera.userData['crewPortrait'] = seated;
      camera.fov = seated ? 60 : 22;
      camera.near = seated ? 0.025 : scale * 0.005;
      if (deck) {
        model.visible = !seated;
        deck.visible = seated;
      }
      let d = (Math.max(extent / camera.aspect, vertical) * 3.04) / zoom;
      lookAt.copy(center);
      if (portrait && cockpit) {
        portrait.getWorldPosition(lookAt);
        const stature = portrait.scale.x;
        lookAt.y += (0.739 + 0.113 * THREE.MathUtils.smoothstep(zoom, 1, 1.76)) * stature;
        lookAt.z -= 0.048;
        d = (stature * Math.min(0.79, Math.max(0.714, 0.642 / camera.aspect))) / zoom;
      } else if (portrait) {
        const reserve = Math.min(0.28, 68 / height);
        const angle = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
        const spanY = boundsOfRider.isEmpty() ? 1.6 : boundsOfRider.max.y - boundsOfRider.min.y;
        const focus = THREE.MathUtils.smoothstep(zoom, 1, 2.12);
        d =
          Math.max((spanY + 0.161) / (0.881 * (1 - reserve)), 1.39 / camera.aspect) /
          (angle * zoom);
        if (boundsOfRider.isEmpty()) {
          portrait.getWorldPosition(lookAt);
          lookAt.y += 0.155;
        } else boundsOfRider.getCenter(lookAt);
        lookAt.y += focus * 0.267 * spanY - 0.5 * reserve * d * angle;
      }
      if (tail) {
        lookAt.y += size.y * 0.14;
        lookAt.z += length * 0.386;
      }
      camera.position
        .set(-Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.sin(yaw) * Math.cos(pitch))
        .multiplyScalar(d)
        .add(lookAt);
      camera.lookAt(lookAt);
      camera.updateProjectionMatrix();
      if (finish) paint?.(finish);
      const original = renderer.getCanvasTarget();
      try {
        renderer.setCanvasTarget(target);
        if (
          canvas.width !== Math.floor(width * ratio) ||
          canvas.height !== Math.floor(height * ratio)
        )
          target.setDrawingBufferSize(width, height, ratio);
        renderer.render(scene, camera);
      } finally {
        renderer.setCanvasTarget(original);
      }
    }
    function schedule() {
      if (!frame && !bag.isDisposed) frame = requestAnimationFrame(draw);
    }
    if (saddle && riders) {
      bag.add(
        riders.watch((next) => {
          occupant?.removeFromParent();
          occupant?.traverse((node) => {
            if (node instanceof THREE.SkinnedMesh && skeletons.delete(node.skeleton))
              node.skeleton.dispose();
          });
          occupant = next && cloneSkeleton(next);
          if (occupant) {
            saddle.add(occupant);
            occupant.traverse(trackSkin);
          }
          measureRider();
          schedule();
        }),
      );
    }
    if (!still) {
      const observer = new ResizeObserver(schedule);
      observer.observe(canvas);
      bag.add(() => observer.disconnect());
    }
    bag.add(() => {
      cancelAnimationFrame(frame);
      scene.clear();
    });
    draw();
    return {
      dispose: () => bag.dispose(),
      paint(next) {
        finish = next;
        schedule();
      },
      orbit(dx, dy) {
        yaw += dx * 0.009;
        pitch = THREE.MathUtils.clamp(pitch + dy * 0.007, -1.56, 1.56);
        if (cockpit && pose === 'rider') {
          yaw = THREE.MathUtils.clamp(yaw, 0.56, 2.64);
          pitch = THREE.MathUtils.clamp(pitch, -0.193, 0.412);
        }
        schedule();
      },
      pose(view) {
        pose = view;
        zoom = 1;
        yaw =
          view === 'rider'
            ? cockpit
              ? 1.258
              : 0.902
            : view === 'overview'
              ? 0.63
              : view === 'tail'
                ? -0.23
                : view === 'above'
                  ? -Math.PI / 2
                  : 0;
        pitch =
          view === 'rider' && cockpit
            ? 0.068
            : view === 'overview'
              ? 0.29
              : view === 'above'
                ? 1.56
                : view === 'tail'
                  ? 0.13
                  : 0.156;
        schedule();
      },
      zoom(factor) {
        zoom =
          cockpit && pose === 'rider'
            ? THREE.MathUtils.clamp(zoom * factor, 0.934, 1.76)
            : THREE.MathUtils.clamp(zoom * factor, pose === 'rider' ? 0.25 : 0.62, 3.75);
        schedule();
      },
    };
  } catch (error) {
    bag.dispose();
    throw error;
  }
}
