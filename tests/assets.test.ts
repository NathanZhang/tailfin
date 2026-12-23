import { readdirSync, readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { BoxGeometry, Vector3, type BufferGeometry } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { isMesh } from '@/aircraft/mesh';
import { AUDIO_CREDITS, RECORDINGS } from '@/config/audio-profiles';
import { ASSET_BASE, CAMERA_SHOTS, CAMERA_MODE_BY_SHOT } from '@/config/constants';
import {
  DEFAULT_AIRCRAFT,
  riders,
  FLEET,
  type AircraftDefinition,
  type AircraftId,
} from '@/config/fleet.catalog';
import { WEATHER_OPTIONS } from '@/config/weather.presets';
import { vehicles } from '@/plugins/catalog';
import { GLOBAL_LANDMARKS } from '@/navigation';
import { destinationArt, FEATURED_IDS, weatherArt } from '@/navigation/flight-previews';
import { glbMetadata, loadTestModel } from './glb';
import { parseGlb } from '../scripts/parse-glb.mjs';

const root = 'public' + ASSET_BASE + '/';
const file = (name: string) => readFileSync(root + name);
const fleet = Object.values(FLEET);
function photoPaths({ exterior, cockpit }: { exterior: string; cockpit: string }) {
  return [exterior + '.webp', cockpit + '.webp'];
}
const artwork = new Set([
  ...Object.values(vehicles).flatMap(({ liveries }) =>
    (liveries ?? []).flatMap(({ photos }) => (photos ? photoPaths(photos) : [])),
  ),
  ...fleet.flatMap(({ assets }) => Object.values(assets.textures)),
  ...fleet.map(({ art }) => art + '/hangar.webp'),
  ...[...Object.values(vehicles), ...Object.values(riders)].flatMap(({ covers }) =>
    Object.values(covers ?? {}).flatMap((art) =>
      typeof art === 'string'
        ? [art + '.webp']
        : [photoPaths(art), ...Object.values(art.liveries ?? {}).map(photoPaths)].flat(),
    ),
  ),
  ...fleet.filter(({ camera }) => camera.cockpit).map(({ art }) => art + '/cockpit.webp'),
  ...WEATHER_OPTIONS.map(({ id }) => weatherArt(id) + '.webp'),
  ...FEATURED_IDS.map((id) => destinationArt(id) + '.webp'),
]);
const recordings = new Set(Object.values(RECORDINGS));

function checkGeometry(geometry: BufferGeometry, label: string) {
  const position = geometry.getAttribute('position');
  if (!position?.count || position.itemSize !== 3) throw new Error(label + ': missing positions');
  for (const index of geometry.index?.array ?? []) {
    if (!Number.isInteger(index) || index < 0 || index >= position.count)
      throw new Error(`${label}: index ${index} outside ${position.count} vertices`);
  }
  for (const [name, attr] of Object.entries(geometry.attributes)) {
    if (attr.count !== position.count) throw new Error(`${label}: inconsistent ${name} count`);
    for (let vertex = 0; vertex < attr.count; vertex++) {
      for (let component = 0; component < attr.itemSize; component++) {
        if (!Number.isFinite(attr.getComponent(vertex, component)))
          throw new Error(`${label}: non-finite ${name} at vertex ${vertex}`);
      }
    }
  }
  const normal = geometry.getAttribute('normal');
  if (normal) {
    const v = new Vector3();
    for (let i = 0; i < normal.count; i++) {
      if (normal.itemSize !== 3 || Math.abs(v.fromBufferAttribute(normal, i).lengthSq() - 1) > 0.02)
        throw new Error(`${label}: invalid normal at vertex ${i}`);
    }
  }
}

describe('Flight assets', () => {
  it('matches every managed asset on disk to the runtime catalogs in both directions', () => {
    const expected = new Set([
      ...fleet.map(({ assets }) => assets.model),
      ...Object.values(riders).map(({ assets }) => assets.model),
      ...artwork,
      ...recordings,
      AUDIO_CREDITS,
    ]);
    const formats = new Set([...expected].map((name) => extname(name).toLowerCase()));
    const shipped = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((name) => formats.has(extname(name).toLowerCase()))
      .map((name) => name.replaceAll('\\', '/'));
    expect(new Set(shipped)).toEqual(expected);
  });
  it('keeps catalog identifiers stable and camera bindings complete', () => {
    const ids = GLOBAL_LANDMARKS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const { lat, lon, recommendedAltM } of GLOBAL_LANDMARKS) {
      expect(Math.abs(lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(lon)).toBeLessThanOrEqual(180);
      expect(recommendedAltM).toBeGreaterThan(0);
    }
    for (const { id, mode } of CAMERA_SHOTS) expect(CAMERA_MODE_BY_SHOT[id]).toBe(mode);
    expect(new Set(CAMERA_SHOTS.map((c) => c.id)).size).toBe(CAMERA_SHOTS.length);
  });
  it('checks the per-aircraft budget and GLB container', () => {
    expect(Object.hasOwn(FLEET, DEFAULT_AIRCRAFT)).toBe(true);
    for (const [id, definition] of Object.entries(FLEET)) {
      expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      const { assets, span, motion, camera, liveries }: AircraftDefinition = definition;
      const { model: name, requiredNodes: nodes, textures } = assets;
      expect(name, id).toMatch(/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.glb$/i);
      expect(new Set(nodes).size, id).toBe(nodes.length);
      expect(new Set(liveries).size, id).toBe(liveries.length);
      expect(
        [span, motion.cruiseKt, camera.formationSpanM].every((v) => Number.isFinite(v) && v > 0),
        id,
      ).toBe(true);
      const raw = file(name);
      let bytes = raw.length;
      for (const texture of new Set(Object.values(textures))) {
        expect(texture, id).toMatch(/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.webp$/i);
        bytes += file(texture).length;
      }
      expect(bytes, id).toBeLessThanOrEqual(10_000_000);
      expect(raw.toString('ascii', 0, 4)).toBe('glTF');
      expect(raw.readUInt32LE(4)).toBe(2);
      expect(raw.readUInt32LE(8)).toBe(raw.length);
      expect(raw.toString('ascii', 16, 20)).toBe('JSON');
      const doc = glbMetadata(raw);
      expect(
        raw.length <= 512_000 || doc.extensionsUsed.includes('KHR_draco_mesh_compression'),
        name,
      ).toBe(true);
      expect(doc.buffers.every((buffer) => !buffer.uri)).toBe(true);
    }
  });
  it.each(Object.keys(FLEET) as AircraftId[])('decodes and checks all %s meshes', async (id) => {
    const scene = await loadTestModel(id);
    let meshes = 0;
    const names = new Set<string>();
    scene.traverse((node) => {
      names.add(node.name);
      if (!isMesh(node)) return;
      checkGeometry(node.geometry, id + '/' + node.name);
      meshes++;
    });
    expect(meshes).toBeGreaterThan(0);
    expect(FLEET[id].assets.requiredNodes.filter((name) => !names.has(name))).toEqual([]);
  });
  it('detects invalid data after decompression', () => {
    const mesh = new BoxGeometry();
    const validate = () => checkGeometry(mesh, 'test');
    mesh.index!.setX(0, mesh.getAttribute('position').count);
    expect(validate).toThrow(/index/);
    mesh.index!.setX(0, 0);
    mesh.getAttribute('position').setX(0, Number.NaN);
    expect(validate).toThrow(/non-finite position/);
    mesh.getAttribute('position').setX(0, 0);
    mesh.getAttribute('normal').setXYZ(0, 0, 0, 0);
    expect(validate).toThrow(/invalid normal/);
    mesh.dispose();
  });
  it('rejects dangling material and texture references', async () => {
    const invalid = (data: object) =>
      parseGlb(Buffer.from(JSON.stringify({ asset: { version: '2.0' }, ...data })));
    await expect(
      invalid({
        accessors: [
          { count: 3, componentType: 5126, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
        ],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
      }),
    ).rejects.toThrow(/UNRESOLVED_REFERENCE .*material/);
    await expect(invalid({ materials: [{ normalTexture: { index: 0 } }] })).rejects.toThrow(
      /UNRESOLVED_REFERENCE .*normalTexture/,
    );
  });
  it('ships valid WebP textures and previews for every featured location, aircraft and weather style', () => {
    for (const name of artwork) {
      const b = file(name);
      expect(b.toString('ascii', 0, 4), name).toBe('RIFF');
      expect(b.toString('ascii', 8, 12), name).toBe('WEBP');
      expect(b.readUInt32LE(4) + 8, name).toBe(b.length);
    }
  });
  it.each(Object.values(riders))(
    'validates the independent rider mesh and rig',
    async ({ assets }) => {
      const raw = file(assets.model);
      expect(raw.length).toBeLessThanOrEqual(3_500_000);
      const scene = await parseGlb(raw);
      for (const joint of assets.requiredNodes)
        expect(scene.getObjectByName(joint), joint).toBeDefined();
      scene.traverse((node) => {
        if (isMesh(node)) checkGeometry(node.geometry, assets.model + '/' + node.name);
      });
    },
  );
  it('credits each local recording', () => {
    const credits = file(AUDIO_CREDITS).toString();
    for (const name of recordings) {
      expect(file(name).length, name).toBeGreaterThan(1000);
      expect(credits, name).toContain(basename(name));
    }
  });
});
