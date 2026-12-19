import { proceduralBumpNormal } from '@engine/three/procedural-bump';
import {
  abs,
  cameraPosition,
  clamp,
  color,
  cos,
  Discard,
  dot,
  float,
  Fn,
  If,
  length,
  max,
  min,
  mix,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  sqrt,
  texture,
  vec2,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type {
  AerialPerspectiveApplyFn,
  CloudReflectionSampleFn,
  CloudShadowSampleFn,
} from '@/contracts';
import {
  createTerrainPositionNode,
  type TerrainDemSamplers,
  type TerrainShaderUniforms,
} from './terrain-dem-sampler';
import { nightEmission, nightWaterReflection, type NightLights } from './night-lights';
import type { SurfaceMap } from '../streaming/surface-map';
import type { HarborSample } from '../city/city-reflections';
import { shadeThermalBasin } from '../landmarks/hydrothermal';
import { classifyCoast, shadeWater } from './ocean-shader';
import { fbm3TSL, vnoise2TSL } from './terrain-geometry';
import { sampleTerrainImagery, type TerrainImagery } from './terrain-imagery';

export type { TerrainDemSamplers, TerrainShaderUniforms };

export function createTerrainMaterial(
  params: TerrainImagery & {
    nightLights: NightLights;
    surface: SurfaceMap;
    sampleHarbor: HarborSample;
    sampleCityShadow: (at: THREE.Node<'vec3'>) => THREE.Node<'float'>;
    applyAerialPerspective: AerialPerspectiveApplyFn;
    sampleCloudShadow: CloudShadowSampleFn;
    sampleCloudReflection: CloudReflectionSampleFn;
  },
): THREE.MeshBasicNodeMaterial {
  const {
    uniforms: {
      uLandVisible,
      uWaterVisible,
      uCamXZ,
      uSunDir,
      uSunColor,
      uSkyColor,
      uRainWetness,
      uLightningFlash,
      uMidBounds,
    },
    samplers: { sampleTerrainDemTSL, sampleTerrainSunTSL },
    midColorTex,
    applyAerialPerspective,
    sampleCloudShadow,
  } = params;

  const terrainMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.FrontSide,
  });

  terrainMat.positionNode = createTerrainPositionNode(uCamXZ, sampleTerrainDemTSL);

  const terrainColorNode = Fn(() => {
    const wp = positionWorld;
    const xz = vec2(wp.x, wp.z);
    const camVec = cameraPosition.sub(wp);
    const camDist = length(camVec).toVar();
    const viewDir = camVec.div(max(camDist, float(0.001))).toVar();

    const dem = sampleTerrainDemTSL(xz).toVar();
    const hC = dem.x.toVar();
    const nx = dem.y;
    const nz = dem.z;
    const ny = sqrt(max(float(1.0).sub(nx.mul(nx)).sub(nz.mul(nz)), float(0.02)));
    const macroN = normalize(vec3(nx, ny, nz)).toVar();
    const slopeUp = clamp(macroN.y, float(0.0), float(1.0)).toVar();

    const {
      rawSat,
      satAlbedo,
      satGradX,
      satGradZ,
      reference,
      footprint,
      inBaseColor,
      uvMid,
      wMid,
      lumaWeights,
    } = sampleTerrainImagery(params, xz, camDist);
    const { sea: spectralSea, waterEvidence } = classifyCoast(
      dem,
      rawSat,
      reference,
      inBaseColor,
      params.uniforms.uTropical,
    );

    const mapped = params.surface.sample(xz);
    const bridge = mapped.bridge.toVar();
    const nearSea = smoothstep(float(9), float(38), hC).oneMinus();
    const trust = mapped.weight;
    const marine = max(nearSea, spectralSea).toVar();
    const sea = mix(spectralSea, mapped.water.mul(marine), trust).toVar();

    const nearGeoFade = smoothstep(float(12_000.0), float(42_000.0), camDist).oneMinus().toVar();
    const midGeoFade = smoothstep(float(22_000.0), float(88_000.0), camDist).oneMinus().toVar();

    const detailNoiseA = fbm3TSL(xz.mul(0.0045).add(vec2(3.7, -5.1))).toVar();
    const detailNoiseB = vnoise2TSL(xz.mul(0.022).add(vec2(-8.2, 6.4))).toVar();
    const detailNoiseC = vnoise2TSL(xz.mul(0.068).add(vec2(11.3, -9.7))).toVar();

    const ridgeMacro = float(1.0)
      .sub(
        abs(
          vnoise2TSL(xz.mul(0.0092).add(vec2(4.1, -2.7)))
            .mul(2.0)
            .sub(1.0),
        ),
      )
      .toVar();
    const ridgeMed = float(1.0)
      .sub(
        abs(
          vnoise2TSL(xz.mul(0.026).add(vec2(-7.3, 5.9)))
            .mul(2.0)
            .sub(1.0),
        ),
      )
      .toVar();
    const ridgeFine = float(1.0)
      .sub(
        abs(
          vnoise2TSL(xz.mul(0.064).add(vec2(9.4, -6.2)))
            .mul(2.0)
            .sub(1.0),
        ),
      )
      .toVar();

    const strataWave = sin(hC.mul(0.115).add(ridgeMacro.mul(3.4)).add(detailNoiseA.mul(2.6)))
      .mul(0.5)
      .add(0.5);
    const rockStrata = smoothstep(float(0.24), float(0.76), strataWave).toVar();

    const satLuma = dot(satAlbedo, lumaWeights).toVar();
    const satMax = max(satAlbedo.x, max(satAlbedo.y, satAlbedo.z));
    const satMin = min(satAlbedo.x, min(satAlbedo.y, satAlbedo.z));
    const satChroma = satMax
      .sub(satMin)
      .div(max(satMax, float(0.005)))
      .toVar();

    const rawSnowMask = smoothstep(float(0.24), float(0.52), satLuma)
      .mul(smoothstep(float(0.14), float(0.36), satChroma).oneMinus())
      .mul(smoothstep(float(820.0), float(1_520.0), hC));
    const steepCliff = smoothstep(float(0.42), float(0.68), slopeUp).oneMinus();
    const exposedCliffRibs = steepCliff
      .mul(smoothstep(float(0.42), float(0.76), ridgeMed))
      .mul(midGeoFade);
    const snowMask = rawSnowMask.mul(float(1.0).sub(exposedCliffRibs.mul(0.62))).toVar();

    const flatWater = smoothstep(float(0.993), float(0.9998), slopeUp);
    const inferredLake = sea
      .oneMinus()
      .mul(flatWater)
      .mul(waterEvidence)
      .mul(smoothstep(float(1), float(9), hC))
      .mul(smoothstep(float(0.12), float(0.26), satLuma).oneMinus())
      .mul(snowMask.oneMinus())
      .toVar();
    const surveyedLake = mapped.water
      .mul(marine.oneMinus())
      .mul(smoothstep(float(0.67), float(0.92), slopeUp));
    const inlandWaterMask = mix(inferredLake, surveyedLake, trust).toVar();
    // Man-made crossings and piers can lie wholly between DEM samples.
    // Keep their neutral, high-contrast image where the water vote is weak.
    const dryDeck = smoothstep(float(0.034), float(0.107), rawSat.r)
      .mul(smoothstep(float(0.012), float(0.055), rawSat.g.sub(rawSat.r)).oneMinus())
      .mul(smoothstep(float(0.02), float(0.09), rawSat.b.sub(rawSat.r)).oneMinus());
    const structures = dryDeck
      .mul(waterEvidence.oneMinus())
      .mul(trust.oneMinus())
      .mul(params.uniforms.uTropical.oneMinus())
      .mul(wMid);
    const wetSurface = clamp(
      sea.mul(structures.oneMinus()).add(inlandWaterMask),
      float(0),
      float(1),
    ).toVar();
    const span = bridge.mul(max(wetSurface, mapped.water.mul(trust))).toVar();
    const waterMask = wetSurface.mul(bridge.oneMinus()).toVar();

    const rockMask = smoothstep(float(0.6), float(0.86), slopeUp)
      .oneMinus()
      .mul(float(1.0).sub(snowMask))
      .mul(float(1.0).sub(inlandWaterMask))
      .toVar();

    const greenExcess = satAlbedo.y.sub(max(satAlbedo.x, satAlbedo.z).mul(0.88));
    const forestMask = smoothstep(float(0.006), float(0.042), greenExcess)
      .mul(smoothstep(float(0.03), float(0.24), satLuma).oneMinus().mul(0.65).add(0.35))
      .mul(float(1.0).sub(snowMask))
      .mul(float(1.0).sub(inlandWaterMask))
      .mul(float(1.0).sub(rockMask.mul(0.7)))
      .toVar();

    const canopyA = vnoise2TSL(xz.mul(0.048).add(vec2(2.3, 8.1)));
    const canopyB = vnoise2TSL(xz.mul(0.108).add(vec2(-6.4, 3.7)));
    const canopyRelief = canopyA.mul(0.6).add(canopyB.mul(0.4).mul(nearGeoFade));

    const rockRelief = ridgeMacro
      .mul(ridgeMacro)
      .mul(0.38)
      .add(ridgeMed.mul(ridgeMed).mul(0.32))
      .add(rockStrata.mul(0.18))
      .add(ridgeFine.mul(0.12).mul(nearGeoFade));

    const glacierCrevasse = pow(
      ridgeMed.mul(0.62).add(ridgeFine.mul(0.38).mul(nearGeoFade)),
      float(2.2),
    ).toVar();

    const baseSoilRelief = detailNoiseA
      .mul(0.42)
      .add(detailNoiseB.mul(0.34))
      .add(detailNoiseC.mul(0.24).mul(nearGeoFade));

    const biomeRelief = mix(mix(baseSoilRelief, canopyRelief, forestMask), rockRelief, rockMask);
    const reliefHeight = mix(biomeRelief, glacierCrevasse, snowMask.mul(0.75)).add(
      satLuma.mul(0.62),
    );

    const bumpStrength = mix(
      mix(float(0.11), float(0.18), forestMask),
      float(0.34),
      max(rockMask, snowMask.mul(0.48)),
    )
      .mul(float(1.0).sub(inlandWaterMask))
      .mul(midGeoFade);
    const viewBumpN = proceduralBumpNormal(reliefHeight, bumpStrength);
    const microShade = clamp(viewBumpN.y.mul(0.18).add(0.91), float(0.66), float(1.16));

    const geoPerturbX = ridgeMed
      .sub(0.5)
      .mul(0.34)
      .add(rockStrata.sub(0.5).mul(0.24).mul(rockMask))
      .add(canopyRelief.sub(0.5).mul(0.28).mul(forestMask))
      .add(detailNoiseB.sub(0.5).mul(0.18))
      .sub(satGradX.mul(1.35));
    const geoPerturbZ = ridgeMacro
      .sub(0.5)
      .mul(0.3)
      .add(ridgeFine.sub(0.5).mul(0.2).mul(nearGeoFade))
      .add(canopyA.sub(0.5).mul(0.26).mul(forestMask))
      .add(detailNoiseA.sub(0.5).mul(0.18))
      .sub(satGradZ.mul(1.35));

    const landPerturbScale = mix(mix(float(0.28), float(0.38), forestMask), float(0.64), rockMask);
    const landPerturb = vec3(geoPerturbX, float(0.0), geoPerturbZ)
      .mul(mix(landPerturbScale, float(0.36), snowMask))
      .mul(midGeoFade);
    const nWorld = normalize(macroN.add(landPerturb)).toVar();

    const shoreWetMask = smoothstep(float(0.0), float(4.5), hC.add(detailNoiseA.sub(0.5).mul(2.2)))
      .oneMinus()
      .mul(smoothstep(float(-0.7), float(0.15), hC));
    const wetness = max(uRainWetness, shoreWetMask.mul(0.74))
      .mul(float(1.0).sub(snowMask.mul(0.92)))
      .mul(float(1.0).sub(inlandWaterMask));

    const graniteCliffTint = mix(color('#35393f'), color('#575856'), rockStrata);
    const glacierIceTint = mix(satAlbedo, color('#b9d2ea'), float(0.24));
    const sculptedSatAlbedo = mix(
      mix(satAlbedo, graniteCliffTint, rawSnowMask.mul(exposedCliffRibs).mul(0.58)),
      glacierIceTint,
      snowMask.mul(float(1.0).sub(glacierCrevasse)).mul(midGeoFade).mul(0.42),
    );

    const albedo = sculptedSatAlbedo
      .mul(mix(float(1.0), float(0.68), wetness))
      .mul(mix(float(1.0), float(0.9), microShade.sub(1.0).negate()))
      .toVar();

    const rockStrataMod = mix(
      float(0.84),
      float(1.15),
      rockStrata.mul(0.55).add(ridgeMed.mul(0.45)),
    );
    const forestCrownMod = mix(float(0.88), float(1.12), canopyRelief);
    const generalMicroMod = mix(
      float(0.9),
      float(1.1),
      detailNoiseB.mul(0.45).add(detailNoiseA.mul(0.35)).add(detailNoiseC.mul(0.2)),
    );
    const microAlbedoMod = mix(
      mix(generalMicroMod, forestCrownMod, forestMask),
      rockStrataMod,
      rockMask,
    );
    albedo.mulAssign(
      mix(
        float(1.0),
        microAlbedoMod,
        midGeoFade
          .mul(0.72)
          .mul(float(1.0).sub(inlandWaterMask))
          .mul(float(1.0).sub(snowMask.mul(0.65))),
      ),
    );

    const asphalt = mix(vec3(0.071, 0.079, 0.089), vec3(0.21, 0.203, 0.19), detailNoiseC);
    albedo.assign(mix(albedo, mix(asphalt, satAlbedo, dryDeck.mul(0.53)), span));

    const baseRough = mix(mix(float(0.95), float(0.92), forestMask), float(0.86), rockMask);
    const roughSnow = mix(baseRough, float(0.93), snowMask);
    const roughWet = clamp(
      mix(roughSnow, float(0.22), wetness.mul(0.82)),
      float(0.08),
      float(0.96),
    );
    const finalRough = mix(roughWet, float(0.07), inlandWaterMask).toVar();

    const cloudTransmittance = clamp(
      sampleCloudShadow(xz, max(hC, float(0))),
      float(0.24),
      float(1.0),
    )
      .mul(sampleTerrainSunTSL(xz, uSunDir, wMid))
      .mul(params.sampleCityShadow(wp))
      .toVar();
    const rawNdotL = dot(nWorld, uSunDir);
    const ndotl = max(rawNdotL, float(0.0)).toVar();
    const snowWrap = max(rawNdotL.mul(0.84).add(0.16), float(0.0));
    const landWrap = max(rawNdotL.mul(0.9).add(0.1), float(0.0));
    const effectiveNdotL = mix(mix(ndotl, landWrap, float(0.28)), snowWrap, snowMask.mul(0.34));

    const halfV = normalize(uSunDir.add(viewDir));
    const ndh = max(dot(nWorld, halfV), float(0.0));
    const ndv = clamp(dot(nWorld, viewDir), float(0.02), float(1.0));

    const cavityAO = mix(
      mix(float(0.78), float(1.0), smoothstep(float(0.0), float(1_200.0), hC)).mul(
        mix(float(0.82), float(1.0), slopeUp),
      ),
      float(0.95),
      snowMask.mul(0.72),
    );

    const directDiffuse = albedo
      .mul(uSunColor)
      .mul(effectiveNdotL)
      .mul(cloudTransmittance)
      .mul(mix(float(1.16), float(0.82), smoothstep(float(0.3), float(0.85), uSunDir.y)));

    const groundBounce = mix(color('#2d332c'), color('#7ba0c8'), snowMask).mul(uSkyColor);
    const skyUpTint = mix(uSkyColor, params.uniforms.uHorizonColor, float(0.23)).mul(
      mix(float(0.89), float(1.23), snowMask),
    );
    const skyHemisphere = mix(groundBounce, skyUpTint, nWorld.y.mul(0.5).add(0.5));
    const shadowFill = mix(albedo, sqrt(albedo).mul(0.61), float(0.27));
    const ambientLight = shadowFill
      .mul(skyHemisphere)
      .mul(cavityAO)
      .mul(mix(float(0.86), float(1.1), snowMask));

    const fresnelPow5 = pow(float(1.0).sub(ndv), float(5.0));
    const waterFresnel = mix(float(0.02), float(0.62), fresnelPow5);
    const dryLandFresnel = clamp(
      mix(float(0.008), float(0.048), fresnelPow5),
      float(0.008),
      float(0.05),
    );
    const wetOrWater = clamp(max(wetness, inlandWaterMask), float(0.0), float(1.0));
    const activeFresnel = mix(dryLandFresnel, waterFresnel, wetOrWater);
    const specPow = mix(float(14.0), float(180.0), float(1.0).sub(finalRough));
    const nonSnowMask = float(1.0).sub(snowMask);
    const snowSparkle = snowMask
      .mul(smoothstep(float(0.84), float(0.98), detailNoiseB))
      .mul(pow(ndh, float(240.0)))
      .mul(0.14);
    const surfaceSpec = pow(ndh, specPow)
      .mul(activeFresnel)
      .mul(mix(float(0.012), float(2.1), wetOrWater))
      .mul(nonSnowMask)
      .add(snowSparkle)
      .mul(uSunColor)
      .mul(cloudTransmittance);

    const flashDelta = wp.sub(params.uniforms.uLightningPos);
    const flash = uLightningFlash.div(
      dot(flashDelta, flashDelta)
        .mul(1 / 40_000_000)
        .add(1),
    );
    const lightning = albedo
      .mul(color('#b8d4ff'))
      .mul(flash)
      .mul(float(0.32).add(slopeUp.mul(0.68)));

    const litColor = directDiffuse
      .add(ambientLight)
      .add(surfaceSpec)
      .add(lightning)
      .mul(mix(float(1.0), microShade, float(0.78)));

    const resolved = litColor.toVar();
    If(uSunDir.y.lessThan(0.025), () => {
      resolved.addAssign(
        nightEmission({
          lights: params.nightLights,
          surface: params.surface,
          mapped,
          xz,
          gradient: vec2(satGradX, satGradZ),
          footprint,
          luma: satLuma,
          chroma: satChroma,
          slope: slopeUp,
          sunY: uSunDir.y,
        }),
      );
    });
    If(waterMask.greaterThan(0.001), () => {
      const water = shadeWater(
        params.uniforms,
        params.sampleCloudReflection,
        params.sampleHarbor,
        wp,
        viewDir,
        dem,
        rawSat,
        reference,
        mix(reference, texture(midColorTex, uvMid).level(float(1.8)).rgb, wMid),
        mix(reference, texture(midColorTex, uvMid).level(float(5.05)).rgb, wMid),
        footprint,
        cloudTransmittance,
        inlandWaterMask,
        mapped.bank,
        trust,
        flash,
      ).toVar();
      If(uSunDir.y.greaterThan(0.08).and(mapped.weight.greaterThan(0.001)), () => {
        const source = xz.add(uSunDir.xz.mul(float(41).div(uSunDir.y)));
        const cast = params.surface.sample(source, 0.68);
        water.mulAssign(
          float(1).sub(cast.bridge.mul(cast.water).mul(cloudTransmittance).mul(0.38)),
        );
      });
      If(uSunDir.y.lessThan(0.025).and(wMid.greaterThan(0.001)), () => {
        water.addAssign(
          nightWaterReflection({
            lights: params.nightLights,
            surface: params.surface,
            xz,
            view: viewDir,
            sunY: uSunDir.y,
            midMap: midColorTex,
            midUV: uvMid,
            midScale: uMidBounds.z,
            weight: wMid,
          }),
        );
      });
      resolved.assign(mix(resolved, water, waterMask));
    });
    If(mix(uLandVisible, uWaterVisible, waterMask).lessThan(0.5), () => {
      Discard();
    });

    const basin = xz.sub(params.uniforms.uThermalOrigin);
    If(dot(basin, basin).lessThan(280 * 280), () => {
      resolved.assign(
        shadeThermalBasin(
          params.uniforms,
          basin,
          rawSat,
          resolved,
          viewDir,
          cloudTransmittance,
          footprint,
        ),
      );
    });
    // Soft contact occlusion follows the terrain, fading as the wheels lift clear.
    const contact = params.uniforms.uGearContact;
    If(contact.w.greaterThan(0), () => {
      const delta = xz.sub(contact.xy);
      const right = dot(delta, vec2(cos(contact.z), sin(contact.z)));
      const aft = dot(delta, vec2(sin(contact.z).negate(), cos(contact.z)));
      const body = length(vec2(right.div(4.2), aft.div(8.5)));
      const mains = length(vec2(abs(right).sub(1.97), aft.sub(1.61)));
      const nose = length(vec2(right, aft.add(4.45)));
      const tires = smoothstep(0, 0.85, min(mains, nose)).oneMinus().mul(contact.w.pow(8));
      const occlusion = smoothstep(0, 1, body).oneMinus().mul(0.46).add(tires.mul(0.55));
      resolved.mulAssign(occlusion.mul(contact.w).oneMinus());
    });
    return applyAerialPerspective(resolved, wp);
  })();

  terrainMat.colorNode = terrainColorNode;
  return terrainMat;
}
