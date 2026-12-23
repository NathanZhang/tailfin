"""Build the An-225 and its removable Buran orbiter in two local coordinate frames."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from _shared.blender import build_args

SHOTS = (
    ("hero", (-91, 114, 34), (0, 0, 2.5), 0),
    ("side", (-145, 0, 5), (0, 0, 5), 93),
    ("plan", (0, 0, 142), (0, 0, 0), 154),
    ("nose", (-18, 56, 6), (0, 33, 1), 0),
    ("bow", (21, 49, 16), (0, 15, 7), 0),
    ("split", (-31, -33, 18), (0, 0, 9), 0),
    ("pods", (9, -18, 11), (0, -4, 9), 0),
    ("tail", (-36, -103, 23), (0, -7, 3), 0),
    ("front", (0, 150, 4), (0, 0, 4), 96),
    ("keel", (-46, 45, -24), (0, 11, -2), 0),
)


def main():
    args = build_args(__file__)
    import bpy
    from _shared.airframe import group
    from _shared.contact import bake
    from _shared.export import export_draco_glb, save_blend_file
    from assembly import Mriya
    from bogies import undercarriage
    from engines import engines
    from flight_deck import deck
    from hull import fuselage
    from orbiter import orbiter
    from planes import planes
    from saddle import supports

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    airframe = group("Airframe", Mriya.centre)
    fuselage(airframe)
    planes(airframe)
    engines(airframe)
    undercarriage(airframe)
    supports(airframe)
    load = orbiter(airframe)
    cockpit = deck()
    bpy.context.view_layer.update()
    meshes = [obj for obj in scene.objects if obj.type == "MESH"]
    tris = sum(len(obj.data.loop_triangles) for obj in meshes)
    print(f"An-225 {len(meshes)} meshes, {tris:,} triangles", flush=True)
    if tris > 490000:
        raise ValueError("Unexpected geometry budget")
    orbiter_meshes = [obj for obj in meshes if obj.parent == load]
    carrier = [obj for obj in meshes if obj.parent == airframe]
    for key in ["retractM", "doorAxis"]:
        moving = [obj for obj in carrier if key in obj]
        bake(moving, 0.577, 0.598, 24)
        carrier = [obj for obj in carrier if key not in obj]
    bake(carrier, 3.27, 0.79, 36)
    bake(orbiter_meshes, 1.82, 0.77, 36)
    bake([obj for obj in meshes if obj.parent == cockpit], 0.44, 0.8, 28)
    bpy.context.preferences.filepaths.save_version = 0
    save_blend_file(str(Path(__file__).with_name("an-225.blend")))
    path = Path(__file__).resolve().parents[2] / "public/assets/aircraft/an-225/an-225.glb"
    path.parent.mkdir(exist_ok=True, parents=True)
    export_draco_glb(
        str(path),
        position_quantization=16,
        normal_quantization=12,
        texcoord_quantization=14,
        color_quantization=6,
        export_cameras=False,
        export_lights=False,
        export_extras=True,
    )
    print(f"Draco {path.stat().st_size / 1024:.1f} KiB", flush=True)
    if args.renders:
        from _shared.contact_sheet import render_sheet

        hidden = [*cockpit.children_recursive, *[obj for obj in scene.objects if "retractM" in obj]]
        render_sheet(args.renders, SHOTS, hidden)


if __name__ == "__main__":
    main()
