"""Dual 14-inch G1000 display quads, inward-canted Cirrus side-yokes & power lever."""

from __future__ import annotations

import math

import bmesh
import bpy
import numpy as np
from _shared.bpy_utils import apply_subsurf_to_bmesh, merge_bmesh, set_mesh_smooth
from cockpit_avionics import MFD_X, PANEL_ROT, PFD_X, SCREEN_H, SCREEN_W, SCREEN_Y, SCREEN_Z
from coords import bl_to_rt, rt_to_bl
from mathutils import Euler, Matrix, Vector
from mesh_helpers import (
    add_box_rt,
    add_cyl_rt,
    add_loft_rings,
    assign_cockpit_quadrant_uv,
)


def build_screens_yokes_throttle(
    mats: dict[str, bpy.types.Material],
    nodes: dict[str, bpy.types.Object],
    scene: bpy.types.Scene,
) -> None:
    mat_pfd = mats["pfd"]
    mat_mfd = mats["mfd"]
    mat_chrome = mats["chrome"]
    mat_leather = mats["leather"]
    mat_cockpit_metal = mats["cockpit_metal"]
    mat_carbon = mats["carbon"]
    mat_accent_red = mats["accent_red"]

    def build_g1000_screen(name: str, cx: float, mat: bpy.types.Material) -> bpy.types.Object:
        bm_s = bmesh.new()
        uv_s = bm_s.loops.layers.uv.verify()
        hw = SCREEN_W * 0.5
        hh = SCREEN_H * 0.5
        m_s = Matrix.Translation((cx, SCREEN_Y, SCREEN_Z + 0.002)) @ PANEL_ROT.to_matrix().to_4x4()
        corners_rt = [
            m_s @ Vector((-hw, -hh, 0.0)),
            m_s @ Vector((hw, -hh, 0.0)),
            m_s @ Vector((hw, hh, 0.0)),
            m_s @ Vector((-hw, hh, 0.0)),
        ]
        uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
        verts = [bm_s.verts.new(rt_to_bl(p.x, p.y, p.z)) for p in corners_rt]
        f = bm_s.faces.new(verts)
        f.material_index = 0
        for lp, uv_pt in zip(f.loops, uvs, strict=True):
            lp[uv_s].uv = uv_pt
        mesh_s = bpy.data.meshes.new(name)
        mesh_s.materials.append(mat)
        bm_s.to_mesh(mesh_s)
        bm_s.free()
        ob_s = bpy.data.objects.new(name, mesh_s)
        scene.collection.objects.link(ob_s)
        nodes[name] = ob_s
        return ob_s

    build_g1000_screen("MFD_PFD_Screen", PFD_X, mat_pfd)
    build_g1000_screen("MFD_Nav_Screen", MFD_X, mat_mfd)

    def build_side_yoke(name: str, sx: float) -> bpy.types.Object:
        bm_y = bmesh.new()
        shaft_rings = []
        for ts in np.linspace(0.0, 1.0, 8):
            sz_p = -0.075 + ts * 0.215
            sx_p = -sx * 0.042 * (ts**1.35)
            sy_p = 0.012 * (ts**1.5)
            rr = 0.0145 - 0.0012 * ts
            shaft_rings.append(
                [
                    Vector(
                        (
                            sx_p + math.cos(2 * math.pi * k / 18) * rr,
                            sy_p + math.sin(2 * math.pi * k / 18) * rr,
                            sz_p,
                        )
                    )
                    for k in range(18)
                ]
            )
        add_loft_rings(bm_y, shaft_rings, mat_idx=0, cap_start=True, cap_end=True)

        cant_roll = sx * math.radians(25.0)
        rake_pitch = math.radians(-14.0)
        m_grip = (
            Matrix.Translation((-sx * 0.038, 0.010, 0.142))
            @ Euler((rake_pitch, 0.0, cant_roll), "XYZ").to_matrix().to_4x4()
        )

        bm_grip = bmesh.new()
        grip_stations = [
            (-0.036, 0.006, 0.019, 0.022, 0.022),
            (-0.016, 0.002, 0.017, 0.019, 0.021),
            (0.004, 0.000, 0.020, 0.023, 0.025),
            (0.024, -0.001, 0.019, 0.020, 0.026),
            (0.044, 0.000, 0.022, 0.024, 0.028),
            (0.064, -0.001, 0.020, 0.020, 0.027),
            (0.084, 0.001, 0.022, 0.024, 0.027),
            (0.104, 0.000, 0.020, 0.020, 0.026),
            (0.126, 0.004, 0.025, 0.027, 0.030),
            (0.146, 0.008, 0.025, 0.025, 0.028),
            (0.156, 0.010, 0.017, 0.017, 0.019),
        ]
        grip_rings = []
        for ly, lz_o, rx, rzf, rza in grip_stations:
            ring = []
            for k in range(16):
                a = 2.0 * math.pi * k / 16
                ca, sa = math.cos(a), math.sin(a)
                rz = rza if ca >= 0.0 else rzf
                ring.append(m_grip @ Vector((sa * rx, ly, lz_o + ca * rz)))
            grip_rings.append(ring)
        add_loft_rings(bm_grip, grip_rings, mat_idx=1, cap_start=True, cap_end=True)
        bm_grip = apply_subsurf_to_bmesh(bm_grip, levels=2)
        assign_cockpit_quadrant_uv(bm_grip, bm_grip.faces, "obsidian", proj="front")

        uv_gp = bm_grip.loops.layers.uv.verify()
        inv_grip = m_grip.inverted()
        for f in bm_grip.faces:
            fc_loc = inv_grip @ bl_to_rt(f.calc_center_median())
            if abs(fc_loc.x) < 0.0075 and fc_loc.z > 0.012 and -0.030 < fc_loc.y < 0.135:
                for lp in f.loops:
                    pl = inv_grip @ bl_to_rt(lp.vert.co)
                    u_s = 0.56 + min(1.0, max(0.0, (pl.y + 0.04) / 0.18)) * 0.38
                    v_s = 0.462 + max(-1.0, min(1.0, pl.x / 0.014)) * 0.018
                    lp[uv_gp].uv = (u_s, v_s)
        merge_bmesh(bm_y, bm_grip)

        m_crown = (
            m_grip
            @ Matrix.Translation((0.0, 0.142, 0.018))
            @ Euler((math.radians(-38.0), -sx * math.radians(12.0), 0.0), "XYZ")
            .to_matrix()
            .to_4x4()
        )
        add_cyl_rt(
            bm_y,
            m_crown @ Vector((0.0, 0.0, -0.004)),
            m_crown @ Vector((0.0, 0.0, 0.004)),
            0.020,
            0.018,
            segs=20,
            mat_idx=2,
        )
        add_cyl_rt(
            bm_y,
            m_crown @ Vector((0.0, -0.006, 0.003)),
            m_crown @ Vector((0.0, -0.006, 0.010)),
            0.0045,
            0.0082,
            segs=16,
            mat_idx=3,
        )
        add_cyl_rt(
            bm_y,
            m_crown @ Vector((0.0, -0.006, 0.010)),
            m_crown @ Vector((0.0, -0.006, 0.0125)),
            0.0082,
            0.0055,
            segs=16,
            mat_idx=3,
        )
        add_cyl_rt(
            bm_y,
            m_crown @ Vector((-sx * 0.003, 0.009, 0.003)),
            m_crown @ Vector((-sx * 0.003, 0.009, 0.007)),
            0.0058,
            0.0054,
            segs=16,
            mat_idx=2,
        )
        add_cyl_rt(
            bm_y,
            m_crown @ Vector((-sx * 0.003, 0.009, 0.005)),
            m_crown @ Vector((-sx * 0.003, 0.009, 0.011)),
            0.0044,
            0.0042,
            segs=16,
            mat_idx=4,
        )
        p_ptt = m_grip @ Vector((0.0, 0.104, -0.022))
        add_box_rt(bm_y, p_ptt.x, p_ptt.y, p_ptt.z, 0.011, 0.018, 0.008, mat_idx=3, bevel_w=0.002)

        bmesh.ops.recalc_face_normals(bm_y, faces=bm_y.faces)
        mesh_y = bpy.data.meshes.new(name)
        for m in (mat_chrome, mat_leather, mat_cockpit_metal, mat_carbon, mat_accent_red):
            mesh_y.materials.append(m)
        bm_y.to_mesh(mesh_y)
        bm_y.free()
        set_mesh_smooth(mesh_y, 40.0)
        ob_y = bpy.data.objects.new(name, mesh_y)
        ob_y.location = rt_to_bl(sx * 0.492, 0.038, -0.665)
        scene.collection.objects.link(ob_y)
        nodes[name] = ob_y
        return ob_y

    build_side_yoke("Yoke_L", -1.0)
    build_side_yoke("Yoke_R", 1.0)

    bm_th = bmesh.new()
    add_cyl_rt(
        bm_th,
        Vector((0.0, 0.0, 0.0)),
        Vector((0.0, 0.118, -0.024)),
        0.0075,
        0.0068,
        segs=16,
        mat_idx=0,
    )
    bm_th_h = bmesh.new()
    th_rings = []
    for tx_h, rx_y, rx_z, y_arc in [
        (-0.044, 0.013, 0.017, -0.003),
        (-0.032, 0.016, 0.022, 0.000),
        (0.000, 0.017, 0.024, 0.002),
        (0.032, 0.016, 0.022, 0.000),
        (0.044, 0.013, 0.017, -0.003),
    ]:
        th_rings.append(
            [
                Vector(
                    (
                        tx_h,
                        0.124 + y_arc + math.sin(2 * math.pi * k / 16) * rx_y,
                        -0.026 + math.cos(2 * math.pi * k / 16) * rx_z,
                    )
                )
                for k in range(16)
            ]
        )
    add_loft_rings(bm_th_h, th_rings, mat_idx=1, cap_start=True, cap_end=True)
    bm_th_h = apply_subsurf_to_bmesh(bm_th_h, levels=1)
    assign_cockpit_quadrant_uv(bm_th_h, bm_th_h.faces, "obsidian", 3.6)
    merge_bmesh(bm_th, bm_th_h)
    add_box_rt(bm_th, 0.0, 0.125, -0.048, 0.068, 0.010, 0.008, mat_idx=0, bevel_w=0.0025)
    add_cyl_rt(
        bm_th,
        Vector((-0.042, 0.122, -0.026)),
        Vector((-0.048, 0.122, -0.026)),
        0.0065,
        0.0060,
        segs=14,
        mat_idx=2,
    )

    bmesh.ops.recalc_face_normals(bm_th, faces=bm_th.faces)
    mesh_th = bpy.data.meshes.new("Throttle_Lever")
    for m in (mat_chrome, mat_leather, mat_cockpit_metal):
        mesh_th.materials.append(m)
    bm_th.to_mesh(mesh_th)
    bm_th.free()
    set_mesh_smooth(mesh_th, 40.0)
    ob_th = bpy.data.objects.new("Throttle_Lever", mesh_th)
    ob_th.location = rt_to_bl(-0.024, -0.052, -0.555)
    scene.collection.objects.link(ob_th)
    nodes["Throttle_Lever"] = ob_th
