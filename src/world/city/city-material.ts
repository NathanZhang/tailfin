import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  color,
  dot,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  max,
  mix,
  mod,
  normalWorld,
  normalize,
  positionGeometry,
  positionWorld,
  pow,
  reflect,
  round,
  smoothstep,
  texture,
  vec2,
  vec3,
} from 'three/tsl';
import type { AerialPerspectiveApplyFn, CloudShadowSampleFn } from '@/contracts';
import type { CityShadows } from './city-shadows';
import type { TerrainImagery } from '../terrain/terrain-imagery';
import { hash21TSL, vnoise2TSL } from '../terrain/terrain-geometry';

export interface CityLighting extends TerrainImagery {
  applyAerialPerspective: AerialPerspectiveApplyFn;
  sampleCloudShadow: CloudShadowSampleFn;
}

export function createCityMaterial(params: CityLighting, shadows: CityShadows) {
  const u = params.uniforms;
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  material.positionNode = shadows.position;
  material.colorNode = Fn(() => {
    const wp = positionWorld;
    const view = normalize(cameraPosition.sub(wp));
    const normal = normalize(normalWorld);
    const site = attribute('aSite', 'vec4');
    const custom = site.w.greaterThan(1);
    const tagged = site.w.lessThan(0);
    const equipment = tagged.and(positionGeometry.y.greaterThan(site.z.add(0.13)));
    const rgb = tagged.select(site.w.negate().sub(1), site.w);
    const paint = mod(floor(round(rgb).div(vec3(65536, 256, 1))), vec3(256))
      .div(255)
      .toVar();
    const accented = site.z.lessThan(-1.5);
    const patina = pow(paint, vec3(2.2))
      .mul(accented.select(float(0.38), float(1)))
      .mul(vnoise2TSL(positionGeometry.xz.mul(0.24)).mul(0.29).add(0.86));
    const seed = custom
      .select(float(0.273), tagged.select(hash21TSL(floor(site.xy)), fract(site.w)))
      .toVar();
    const height = max(site.z, float(1));
    const roof = max(float(0), normal.y);
    const relative = clamp(positionGeometry.y.div(height), float(0), float(1));
    const glazing = custom.select(
      smoothstep(float(0.025), float(0.21), paint.b.sub(paint.r)),
      smoothstep(float(20), float(130), height)
        .mul(seed.mul(0.75).add(0.24))
        .mul(tagged.select(float(0.39), float(1))),
    );
    const blocks = fract(seed.mul(719.63));
    const masonry = mix(color('#624637'), color('#e9d5b4'), blocks);
    const concrete = mix(masonry, color('#aaa598'), fract(seed.mul(5.9)));
    const stone = tagged.select(mix(concrete, patina, float(0.79)), concrete);
    const glass = mix(color('#101e24'), color('#638297'), fract(seed.mul(2.52)));
    const coord = vec2(
      dot(positionGeometry.xz, vec2(normal.z, normal.x.negate())),
      positionGeometry.y,
    );
    const cadence = fract(seed.mul(83.51));
    const moduleWidth = mix(float(3.5), float(6.85), cadence);
    const floorHeight = mix(float(3.18), float(4.46), fract(seed.mul(19.83)));
    const rooms = coord
      .div(vec2(moduleWidth, floorHeight))
      .add(vec2(seed.mul(29), 0))
      .toVar();
    const facade = vnoise2TSL(coord.mul(vec2(0.13, 0.036)).add(seed.mul(21)));
    const lampGrid = hash21TSL(floor(rooms));
    const visibility = smoothstep(
      float(0.6),
      float(2.5),
      max(fwidth(rooms.x), fwidth(rooms.y)),
    ).oneMinus();
    const bevel = abs(fract(rooms).sub(0.5));
    const trim = smoothstep(float(0.33), float(0.47), max(bevel.x, bevel.y));
    const apron = smoothstep(float(0.235), float(0.38), bevel.y);
    const frame = mix(max(trim, apron), trim, glazing);
    const blind = mix(float(0.17), float(0.61), lampGrid);
    const panes = mix(blind, float(1.28), frame);
    const light = mix(float(0.77), panes, visibility);
    const rhythm = fract(rooms.y.div(8)).sub(0.5).abs();
    const transfer = smoothstep(float(0.396), float(0.482), rhythm)
      .mul(smoothstep(float(52), float(155), height))
      .mul(smoothstep(float(0.9), float(3), fwidth(rooms.y)).oneMinus())
      .mul(cadence);
    const coping = smoothstep(float(-2.1), float(-0.48), positionGeometry.y.sub(height));
    const albedo = mix(stone, glass, glazing)
      .mul(light)
      .mul(facade.mul(0.31).add(0.845))
      .mul(transfer.mul(-0.52).add(1))
      .add(coping.mul(0.098));
    const midUV = wp.xz.sub(u.uMidBounds.xy).mul(u.uMidBounds.z);
    const nearUV = wp.xz.sub(u.uDetailBounds.xy).mul(u.uDetailBounds.z);
    const photo = mix(
      texture(params.midColorTex, midUV).level(float(0)).rgb,
      texture(params.detailColorTex, nearUV).level(float(0.4)).rgb,
      params.samplers.computeDetailWeightTSL(wp.xz),
    );
    const parapet = vnoise2TSL(positionGeometry.xz.mul(0.11).add(seed.mul(34)));
    const membrane = mix(color('#686663'), color('#c1bfb5'), fract(seed.mul(54.9)));
    const roofTone = mix(stone, membrane, float(0.75)).mul(parapet.mul(0.68).add(0.66));
    const top = mix(photo, roofTone, mix(float(0.36), float(0.68), glazing));
    const curtain = patina.mul(mix(float(1), light.mul(facade.mul(0.55).add(0.7)), glazing));
    const face = custom
      .select(curtain, equipment.select(patina.mul(0.79), mix(albedo, top, roof)))
      .toVar();
    const sun = clamp(params.sampleCloudShadow(wp.xz, wp.y), float(0.2), float(1)).mul(
      shadows.sample(wp),
    );
    const direct = max(dot(normal, u.uSunDir), float(0)).mul(sun);
    const bounce = custom.select(
      mix(
        float(0.85),
        smoothstep(float(-125), float(795), positionGeometry.y).mul(0.73).add(0.32),
        glazing,
      ),
      mix(float(0.21), float(0.96), relative),
    );
    const sky = mix(u.uHorizonColor, u.uSkyColor, float(0.61))
      .mul(bounce)
      .mul(roof.mul(0.36).add(0.5));
    const lit = face.mul(sky.add(u.uSunColor.mul(direct))).toVar();
    const pane = reflect(view.negate(), normal);
    const alignment = max(float(0), dot(pane, u.uSunDir));
    const glint = pow(alignment, float(156)).mul(sun).mul(1.5);
    const fringe = pow(abs(dot(normal, view)).oneMinus(), float(4));
    const streets = wp.xz.add(
      pane.xz.mul(
        clamp(positionGeometry.y.div(max(float(0.12), pane.y.negate())), float(3), float(380)),
      ),
    );
    const roadUV = streets.sub(u.uDetailBounds.xy).mul(u.uDetailBounds.z);
    const road = texture(params.detailColorTex, roadUV).level(float(1.6)).rgb;
    const streetLight = mix(
      mix(stone, glass, float(0.68)),
      road,
      params.samplers.computeDetailWeightTSL(streets).mul(0.81),
    );
    const urban = streetLight.mul(sky.add(u.uSunColor.mul(0.27))).mul(1.41);
    const reflected = mix(
      urban,
      mix(u.uHorizonColor, u.uSkyColor, max(pane.y, float(0))),
      smoothstep(float(-0.72), float(-0.03), pane.y).mul(0.53).add(0.065),
    )
      .mul(fringe.mul(0.38).add(0.19))
      .mul(bounce);
    lit.addAssign(
      reflected
        .add(u.uSunColor.mul(glint))
        .mul(equipment.select(float(0), glazing))
        .mul(roof.oneMinus())
        .mul(facade.mul(0.73).add(0.58))
        .mul(mix(float(0.74), frame.mul(0.82).oneMinus(), visibility)),
    );
    const dusk = smoothstep(float(-0.126), float(0.03), u.uSunDir.y).oneMinus();
    const brightness = mix(
      facade.mul(0.19),
      smoothstep(float(0.63), float(0.99), lampGrid).mul(0.54).add(0.016),
      visibility,
    );
    const lamps = mix(vec3(1, 0.56, 0.26), vec3(0.71, 0.85, 1), blocks)
      .mul(brightness)
      .mul(roof.oneMinus())
      .mul(bounce);
    const interior = equipment.select(
      vec3(0),
      lamps.mul(mix(float(0.91), frame.mul(0.72).oneMinus(), visibility)),
    );
    const flood = accented.select(float(3.2), float(0.095));
    lit.addAssign(custom.select(patina.mul(flood).add(interior.mul(glazing)), interior).mul(dusk));
    lit.addAssign(face.mul(u.uLightningFlash).mul(0.34));
    return params.applyAerialPerspective(lit, wp);
  })();
  return material;
}
