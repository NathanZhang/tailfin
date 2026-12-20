"""Import the supplied Sketchfab GLB, put it in Tailfin coordinates and render its covers.

Run with Blender: blender -b --python studio/f35/build.py -- path/to/source.glb
"""

import json
import math
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from f35.cockpit import build_cockpit
from f35.gear import rig_f35c_gear

SOURCE = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
OUTPUT = Path(__file__).resolve().parents[2] / "public/assets/aircraft/f-35c"


def read_metadata(path):
    with path.open("rb") as file:
        file.seek(12)
        length, _ = struct.unpack("<II", file.read(8))
        return json.loads(file.read(length))["asset"].get("extras", {})


def credit_glb(path, extras):
    data = path.read_bytes()
    length, _ = struct.unpack_from("<II", data, 12)
    document = json.loads(data[20 : 20 + length])
    document["asset"]["extras"] = extras
    content = json.dumps(document, separators=(",", ":")).encode()
    content += b" " * (-len(content) % 4)
    body = struct.pack("<I4s", len(content), b"JSON") + content + data[20 + length :]
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body)


def group(name, parent=None):
    node = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(node)
    node.parent = parent
    return node


def point(object_, target):
    object_.rotation_euler = (Vector(target) - object_.location).to_track_quat("-Z", "Y").to_euler()


def light(name, position, color, energy, size):
    data = bpy.data.lights.new(name, "AREA")
    data.color, data.energy, data.shape, data.size = color, energy, "DISK", size
    object_ = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(object_)
    object_.location = position
    point(object_, (0, 0, 0))


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE))
    scene = bpy.context.scene
    source_nodes = {
        "Object_4": "F35_Airframe",
        "Object_6": "Canopy",
        "Object_10": "WingGlass",
        "Object_12": "SensorGlass",
        "Object_14": "GearUp",
        "Object_16": "GearDown",
        "Object_18": "LandingLight",
    }
    meshes = {name: bpy.data.objects[name] for name in source_nodes}
    # Original geometry has a +X nose and dimensions in decimetres. Tailfin uses metres,
    # with the nose at -Z in glTF (Blender +Y), and the longitudinal midpoint at the origin.
    transform = (
        Matrix.Rotation(math.pi / 2, 4, "Z")
        @ Matrix.Scale(0.1, 4)
        @ Matrix.Translation((-21.859354, 0, 0))
    )
    matrices = {name: object_.matrix_world.copy() for name, object_ in meshes.items()}
    airframe = group("Airframe")
    for name, object_ in meshes.items():
        object_.data.transform(transform @ matrices[name])
        object_.parent = airframe
        object_.matrix_parent_inverse = Matrix.Identity(4)
        object_.matrix_basis = Matrix.Identity(4)
        object_.name = source_nodes[name]
    for object_ in list(scene.objects):
        if object_ != airframe and object_ not in meshes.values():
            bpy.data.objects.remove(object_, do_unlink=True)
    eye = group("Pilot_Eye_Anchor", airframe)
    eye.location = (0, 4.65, 0.86)

    build_cockpit(airframe, eye, stovl=False)
    rig_f35c_gear(airframe)

    # Keep the color atlas at 2K and the normal and material maps at 1.5K.
    # This keeps the model under Tailfin's per-aircraft download budget.
    for image in bpy.data.images:
        size = 2048 if image.name == "Image_0" else 1536
        if image.size[0] > size:
            image.scale(size, size)
            image.pack()

    path = OUTPUT / "f-35c.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_image_format="AUTO",
        export_vertex_color="ACTIVE",
    )
    credit_glb(path, read_metadata(SOURCE))

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 960, 540
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.world = bpy.data.worlds.new("Hangar world")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.13, 0.20, 0.33, 1)
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.65
    light("Key", (-10, 12, 15), (1, 0.91, 0.78), 6500, 8)
    light("Fill", (12, -8, 7), (0.6, 0.77, 1), 4200, 9)
    light("Rim", (-3, -14, 8), (0.85, 0.9, 1), 5500, 7)
    camera_data = bpy.data.cameras.new("Cover camera")
    camera = bpy.data.objects.new("Cover camera", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    for obj in bpy.data.objects:
        if obj.name.startswith(("GearNose", "GearMain", "DoorNose", "DoorMain")) or obj.name == "LandingLight":
            obj.hide_render = True
    camera.location = (-18, 13, 8)
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 21
    point(camera, (0, 0, 0.2))
    with tempfile.TemporaryDirectory() as folder:
        image = Path(folder) / "hangar.png"
        scene.render.filepath = str(image)
        bpy.ops.render.render(write_still=True)
        subprocess.run(
            ["cwebp", "-quiet", "-q", "88", str(image), "-o", str(OUTPUT / "hangar.webp")],
            check=True,
        )


if __name__ == "__main__":
    main()
