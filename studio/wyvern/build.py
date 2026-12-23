"""Build Vesper, Tailfin's articulated dusk wyvern."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from _shared.blender import build_args


def main():
    build_args(__file__)
    import bpy
    from _shared.export import export_draco_glb, save_blend_file
    from _shared.skinning import Figure
    from _shared.transfer import bake_transfer
    from form import ADULT_SCALE, body
    from legs import leg
    from materials import finish
    from saddle import tack
    from skull import skull
    from wings import rudder, wing

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    drake = Figure("Vesper")
    drake.hide = drake.surface("Hide", 0.6)
    drake.scales = drake.surface("Osteoderms", 0.56, 0, True)
    drake.horn = drake.surface("Horn", 0.51, 0)
    drake.membrane = drake.surface("Sail", 0.58, 0, True)
    drake.eye = drake.surface("Iris", 0.21, 0, True)
    drake.wet = drake.surface("Cornea", 0.173)
    body(drake)
    skull(drake)
    for side in [-1, 1]:
        wing(drake, side)
        leg(drake, side)
    rudder(drake)
    for surface in drake.surfaces:
        surface.points = [tuple(x * ADULT_SCALE for x in p) for p in surface.points]
    for pivot, _ in drake.joints.values():
        pivot *= ADULT_SCALE
    tack(drake)
    finish(drake)
    drake.build()
    meshes = [
        o
        for o in bpy.context.scene.objects
        if o.type == "MESH" and o.name not in {"Sail", "Iris", "Cornea"}
    ]
    bake_transfer(meshes, radius=0.524 * ADULT_SCALE, samples=48)
    save_blend_file(str(HERE / "vesper.blend"))
    target = HERE.parents[1] / "public/assets/plugins/wyverns/vesper.glb"
    export_draco_glb(
        str(target),
        export_apply=False,
        position_quantization=16,
        compression_level=7,
        export_image_format="JPEG",
    )
    print("Vesper", target.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
