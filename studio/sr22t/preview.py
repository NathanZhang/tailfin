"""Blender EEVEE verification renders, stats reporting, and tire contact plane checks."""

from __future__ import annotations

import math
import os
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from coords import bl_to_rt, rt_to_bl
from mathutils import Vector
from textures_common import save_webp


def create_mock_g1000_preview_webp(kind: str, tmp_dir: str) -> str:
    w, h = 640, 420
    img = np.zeros((h, w, 3), dtype=np.uint8)
    if kind == "pfd":
        img[: h // 2, :] = (22, 102, 208)
        img[h // 2 :, :] = (110, 68, 34)
        img[h // 2 - 2 : h // 2 + 2, :] = (248, 250, 255)
        for dy in (-88, -44, 44, 88):
            img[h // 2 + dy - 1 : h // 2 + dy + 2, w // 2 - 52 : w // 2 + 52] = (238, 244, 255)
        img[h // 2 - 4 : h // 2 + 4, w // 2 - 34 : w // 2 + 34] = (255, 212, 24)
        img[36 : h - 40, 16:104] = (14, 20, 30)
        img[36 : h - 40, w - 104 : w - 16] = (14, 20, 30)
        for ty in range(48, h - 52, 26):
            img[ty : ty + 3, 76:102] = (210, 224, 238)
            img[ty : ty + 3, w - 102 : w - 76] = (210, 224, 238)
        img[h // 2 - 15 : h // 2 + 15, 16:104] = (12, 148, 192)
        img[h // 2 - 15 : h // 2 + 15, w - 104 : w - 16] = (12, 148, 192)
        img[:30, :] = (12, 16, 24)
        img[8:22, 180:460] = (46, 226, 114)
        img[h - 30 :, :] = (12, 16, 24)
        yy, xx = np.ogrid[:h, :w]
        dist = np.sqrt((xx - w // 2) ** 2 + (yy - (h - 96)) ** 2)
        img[(dist <= 58)] = (14, 20, 30)
        img[(dist > 55) & (dist < 60)] = (232, 240, 248)
        img[(np.abs(xx - w // 2) < 2) & (yy > h - 152) & (yy < h - 40)] = (248, 62, 215)
    else:
        img[:, :] = (20, 50, 38)
        yy, xx = np.ogrid[:h, :w]
        elev = np.sin(xx * 0.015) * np.cos(yy * 0.018) + np.sin((xx + yy) * 0.01)
        img[elev > 0.35] = (56, 84, 50)
        img[elev > 0.85] = (134, 112, 82)
        img[elev < -0.45] = (16, 60, 114)
        img[:, :142] = (12, 16, 22)
        for idx_g, gy in enumerate([60, 122, 184, 246, 308]):
            img[gy : gy + 15, 16:124] = (36, 44, 54)
            fill_w = 64 + (idx_g * 13) % 44
            img[gy : gy + 15, 16 : 16 + fill_w] = (42, 224, 118)
        for t in range(380):
            mx = 195 + int(t * 0.92)
            my = h - 42 - int(t * 0.86)
            if 0 <= my < h and 144 <= mx < w:
                img[max(0, my - 2) : min(h, my + 3), max(144, mx - 2) : min(w, mx + 3)] = (
                    248,
                    66,
                    220,
                )
        img[:28, :] = (12, 16, 24)
        img[h - 28 :, :] = (12, 16, 24)
        for k in range(8):
            img[h - 20 : h - 8, 152 + k * 58 : 196 + k * 58] = (175, 218, 245)

    out_webp = os.path.join(tmp_dir, f"mock_{kind}.webp")
    save_webp(img, out_webp, quality=92, flip_v=False)
    return out_webp


def setup_eevee_studio_lighting(
    sun_elev_deg: float = 24.0,
    sun_azim_deg: float = 142.0,
    sky_strength: float = 0.28,
    exposure: float = -0.8,
) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    enum_ids = [
        i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items
    ]
    scene.view_settings.view_transform = "AgX" if "AgX" in enum_ids else "Filmic"
    scene.view_settings.exposure = exposure

    world = bpy.data.worlds.new("SkyWorld")
    scene.world = world
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = sky_strength
    sky = nt.nodes.new("ShaderNodeTexSky")
    if hasattr(sky, "sky_type"):
        sky.sky_type = "MULTIPLE_SCATTERING"
    if hasattr(sky, "sun_elevation"):
        sky.sun_elevation = math.radians(sun_elev_deg)
    if hasattr(sky, "sun_rotation"):
        sky.sun_rotation = math.radians(sun_azim_deg)
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    sun_data = bpy.data.lights.new("SunKey", type="SUN")
    sun_data.energy = 3.8
    sun_data.color = (1.0, 0.95, 0.88)
    sun_ob = bpy.data.objects.new("SunKey", sun_data)
    sun_ob.rotation_euler = (math.radians(90 - sun_elev_deg), 0.0, math.radians(sun_azim_deg))
    scene.collection.objects.link(sun_ob)

    rim_data = bpy.data.lights.new("SkyRim", type="SUN")
    rim_data.energy = 0.85
    rim_data.color = (0.78, 0.89, 1.0)
    rim_ob = bpy.data.objects.new("SkyRim", rim_data)
    rim_ob.rotation_euler = (math.radians(52.0), 0.0, math.radians(sun_azim_deg + 160.0))
    scene.collection.objects.link(rim_ob)


def render_camera(
    out_png: str,
    cam_pos_rt: Vector,
    look_at_rt: Vector,
    lens_mm: float = 44.0,
    vfov_deg: float | None = None,
) -> None:
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("RenderCam")
    cam_data.type = "PERSP"
    if vfov_deg is not None:
        cam_data.sensor_fit = "VERTICAL"
        cam_data.sensor_height = 24.0
        cam_data.angle_y = math.radians(vfov_deg)
    else:
        cam_data.sensor_width = 36.0
        cam_data.lens = lens_mm
    cam_data.clip_start = 0.05
    cam_data.clip_end = 2000.0
    cam_ob = bpy.data.objects.new("RenderCam", cam_data)
    cam_pos_bl = rt_to_bl(cam_pos_rt.x, cam_pos_rt.y, cam_pos_rt.z)
    look_bl = rt_to_bl(look_at_rt.x, look_at_rt.y, look_at_rt.z)
    cam_ob.location = cam_pos_bl
    direction = (look_bl - cam_pos_bl).normalized()
    cam_ob.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam_ob)
    scene.camera = cam_ob
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam_ob, do_unlink=True)
    bpy.data.cameras.remove(cam_data)


def render_cirrus_beauty_shots(nodes: dict[str, bpy.types.Object], render_dir: str) -> None:
    os.makedirs(render_dir, exist_ok=True)
    setup_eevee_studio_lighting(
        sun_elev_deg=25.0, sun_azim_deg=138.0, sky_strength=0.28, exposure=-0.75
    )

    with tempfile.TemporaryDirectory() as tmp_d:
        pfd_path = create_mock_g1000_preview_webp("pfd", tmp_d)
        mfd_path = create_mock_g1000_preview_webp("mfd", tmp_d)
        for mat_name, img_path in [
            ("Mat_CockpitScreenPFD", pfd_path),
            ("Mat_CockpitScreenMFD", mfd_path),
        ]:
            mat = bpy.data.materials.get(mat_name)
            if mat and mat.node_tree:
                nt = mat.node_tree
                bsdf = nt.nodes.get("Principled BSDF")
                img = bpy.data.images.load(img_path)
                img.colorspace_settings.name = "sRGB"
                tex = nt.nodes.new("ShaderNodeTexImage")
                tex.image = img
                nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
                nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
                bsdf.inputs["Emission Strength"].default_value = 2.2

        render_camera(
            os.path.join(render_dir, "v3_hero_front34.png"),
            cam_pos_rt=Vector((5.9, 1.35, -7.0)),
            look_at_rt=Vector((-0.08, -0.06, -0.25)),
            lens_mm=50.0,
        )

        render_camera(
            os.path.join(render_dir, "v3_rear34_chase.png"),
            cam_pos_rt=Vector((-5.8, 2.35, 8.2)),
            look_at_rt=Vector((0.15, 0.02, -0.25)),
            lens_mm=46.0,
        )

        eye_rt = bl_to_rt(nodes["Pilot_Eye_Anchor"].location)
        fill_d = bpy.data.lights.new("CabinFill", type="POINT")
        fill_d.energy = 14.0
        fill_d.shadow_soft_size = 0.55
        fill_ob = bpy.data.objects.new("CabinFill", fill_d)
        fill_ob.location = rt_to_bl(0.0, 0.54, -0.26)
        bpy.context.scene.collection.objects.link(fill_ob)

        yaw_r = math.radians(3.8)
        pitch_r = math.radians(-6.4)
        look_dir_rt = Vector(
            (
                math.sin(yaw_r) * math.cos(pitch_r),
                math.sin(pitch_r),
                -math.cos(yaw_r) * math.cos(pitch_r),
            )
        )
        render_camera(
            os.path.join(render_dir, "v3_cockpit_pov.png"),
            cam_pos_rt=eye_rt,
            look_at_rt=eye_rt + look_dir_rt * 2.0,
            vfov_deg=60.0,
        )

        render_camera(
            os.path.join(render_dir, "v3_cockpit_macro_panel.png"),
            cam_pos_rt=Vector((-0.14, 0.30, -0.14)),
            look_at_rt=Vector((-0.08, 0.08, -0.86)),
            lens_mm=34.0,
        )


def print_scene_stats(label: str) -> int:
    total_tris = 0
    for ob in bpy.data.objects:
        if ob.type == "MESH":
            bm = bmesh.new()
            bm.from_mesh(ob.data)
            bmesh.ops.triangulate(bm, faces=bm.faces)
            tris = len(bm.faces)
            bm.free()
            total_tris += tris
            mat_names = [m.name for m in ob.data.materials]
            print(
                f"  [{label}] {ob.name:30s}: {len(ob.data.vertices):6d} verts, {tris:6d} tris | mats={mat_names}"
            )
    print(f"  [{label} TOTAL] {total_tris} tris | {len(bpy.data.materials)} materials")
    return total_tris


def verify_tire_contact_plane(nodes: dict[str, bpy.types.Object]) -> None:
    fuse_ob = nodes["Fuselage_Body"]
    ys_rt = [bl_to_rt(v.co).y for v in fuse_ob.data.vertices]
    min_y = min(ys_rt)
    max_x = max(abs(bl_to_rt(v.co).x) for v in fuse_ob.data.vertices)
    print(
        f"  [METRICS] Fuselage+Wings half-span = {max_x:.3f} m (span {max_x * 2.0:.3f} m) | min_y = {min_y:.4f} m (target -1.1800 m)"
    )
    if abs(min_y - (-1.180)) > 0.008:
        print(
            f"[ERROR] Tire contact plane drifted from y = -1.180 m: got {min_y:.4f} m",
            file=sys.stderr,
        )
        sys.exit(1)
