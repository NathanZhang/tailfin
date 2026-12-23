import draco from 'draco3dgltf';
import { validateBytes } from 'gltf-validator';
import { BufferAttribute, BufferGeometry, LoadingManager, Texture } from 'three/webgpu';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

function nodeDraco(lib) {
  const types = {
    Float32Array: [Float32Array, lib.DT_FLOAT32],
    Int8Array: [Int8Array, lib.DT_INT8],
    Uint8Array: [Uint8Array, lib.DT_UINT8],
    Int16Array: [Int16Array, lib.DT_INT16],
    Uint16Array: [Uint16Array, lib.DT_UINT16],
    Uint32Array: [Uint32Array, lib.DT_UINT32],
  };
  function read(ArrayType, count, width, fill) {
    const bytes = count * width * ArrayType.BYTES_PER_ELEMENT;
    const pointer = lib._malloc(bytes);
    try {
      if (!pointer || !fill(bytes, pointer)) throw new Error('Invalid Draco buffer');
      const array = new ArrayType(lib.HEAPU8.buffer, pointer, count * width);
      return new BufferAttribute(array.slice(), width);
    } finally {
      lib._free(pointer);
    }
  }

  return {
    preload() {},
    decodeDracoFile(buffer, done, ids, formats) {
      const decoder = new lib.Decoder();
      const mesh = new lib.Mesh();
      try {
        const status = decoder.DecodeArrayToMesh(new Int8Array(buffer), buffer.byteLength, mesh);
        if (!status.ok()) throw new Error('Draco: ' + status.error_msg());
        const geometry = new BufferGeometry();
        geometry.setIndex(
          read(Uint32Array, mesh.num_faces() * 3, 1, (n, p) =>
            decoder.GetTrianglesUInt32Array(mesh, n, p),
          ),
        );
        for (const [name, id] of Object.entries(ids)) {
          const attr = decoder.GetAttributeByUniqueId(mesh, id);
          if (!attr.ptr) throw new Error('Missing Draco attribute: ' + name);
          const [ArrayType, dataType] = types[formats[name]];
          geometry.setAttribute(
            name,
            read(ArrayType, mesh.num_points(), attr.num_components(), (n, p) =>
              decoder.GetAttributeDataArrayForAllPoints(mesh, attr, dataType, n, p),
            ),
          );
        }
        done(geometry);
      } finally {
        lib.destroy(mesh);
        lib.destroy(decoder);
      }
    },
  };
}

let decoder;
export async function parseGlb(raw, externalResourceFunction) {
  const { issues } = await validateBytes(raw, { maxIssues: 0, externalResourceFunction });
  if (issues.numErrors) {
    const { code, pointer, message } = issues.messages.find((item) => item.severity === 0);
    throw new Error(`${code} ${pointer}: ${message}`);
  }
  const offline = new LoadingManager().setURLModifier((url) => {
    throw new Error('Unexpected external asset: ' + url);
  });
  decoder ??= draco.createDecoderModule();
  const loader = new GLTFLoader(offline)
    .setDRACOLoader(nodeDraco(await decoder))
    .setMeshoptDecoder(MeshoptDecoder)
    .register(() => ({ name: 'headless-textures', loadTexture: async () => new Texture() }));
  const { scene } = await loader.parseAsync(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length),
    '',
  );
  return scene;
}
