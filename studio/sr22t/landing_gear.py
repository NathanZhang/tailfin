"""Tri-gear struts, SubD wheel pants, Beringer brakes, and fuselage/canopy finalization."""

from __future__ import annotations

import math

import bmesh
import bpy
from _shared.bpy_utils import apply_subsurf_to_bmesh, merge_bmesh, set_mesh_smooth
from coords import bl_to_rt, rt_to_bl
from mathutils import Vector
from mesh_helpers import (
    add_box_rt,
    add_cyl_rt,
    add_loft_rings,
    uv_pearl_white,
    uv_wheel_pant,
)


def add_landing_gear_and_finalize(
    bm_fuse: bmesh.types.BMesh,
    bm_glass: bmesh.types.BMesh,
    fuse_mats: list[bpy.types.Material],
    mat_glass: bpy.types.Material,
    nodes: dict[str, bpy.types.Object],
    scene: bpy.types.Scene,
) -> None:
    def add_wheel_pant_and_tire(
        cx: float,
        axle_y: float,
        cz: float,
        tire_r: float,
        tire_w: float,
        pant_l: float,
        pant_w: float,
        pant_h: float,
        has_brake: bool = True,
    ):
        bm_t = bmesh.new()
        n_ring_t = 32
        tire_profile = [
            (-0.50, 0.56),
            (-0.48, 0.82),
            (-0.42, 0.96),
            (-0.30, 1.00),
            (-0.23, 1.00),
            (-0.20, 0.962),
            (-0.17, 1.00),
            (-0.09, 1.00),
            (-0.06, 0.962),
            (-0.03, 1.00),
            (0.03, 1.00),
            (0.06, 0.962),
            (0.09, 1.00),
            (0.17, 1.00),
            (0.20, 0.962),
            (0.23, 1.00),
            (0.30, 1.00),
            (0.42, 0.96),
            (0.48, 0.82),
            (0.50, 0.56),
        ]
        t_rings = []
        for x_frac, r_scale in tire_profile:
            t_rings.append(
                [
                    Vector(
                        (
                            cx + x_frac * tire_w,
                            axle_y + math.sin(2 * math.pi * k / n_ring_t) * tire_r * r_scale,
                            cz + math.cos(2 * math.pi * k / n_ring_t) * tire_r * r_scale,
                        )
                    )
                    for k in range(n_ring_t)
                ]
            )
        add_loft_rings(bm_t, t_rings, mat_idx=4, cap_start=True, cap_end=True)

        add_cyl_rt(
            bm_t,
            Vector((cx - tire_w * 0.52, axle_y, cz)),
            Vector((cx + tire_w * 0.52, axle_y, cz)),
            tire_r * 0.54,
            tire_r * 0.54,
            segs=24,
            mat_idx=6 if has_brake else 2,
        )
        add_cyl_rt(
            bm_t,
            Vector((cx - tire_w * 0.54, axle_y, cz)),
            Vector((cx + tire_w * 0.54, axle_y, cz)),
            tire_r * 0.26,
            tire_r * 0.26,
            segs=18,
            mat_idx=2,
        )
        if has_brake:
            side_in = -1.0 if cx > 0 else 1.0
            bx = cx + side_in * (tire_w * 0.56)
            add_cyl_rt(
                bm_t,
                Vector((bx - 0.008, axle_y, cz)),
                Vector((bx + 0.008, axle_y, cz)),
                tire_r * 0.68,
                tire_r * 0.68,
                segs=24,
                mat_idx=2,
            )
            add_box_rt(
                bm_t,
                bx,
                axle_y - 0.025,
                cz + tire_r * 0.44,
                0.046,
                0.092,
                0.072,
                mat_idx=6,
                bevel_w=0.009,
            )
        merge_bmesh(bm_fuse, bm_t)

        bm_wp = bmesh.new()
        py_center = axle_y + 0.032
        p_stations = [
            (-0.42, 0.05, 0.06, -0.012),
            (-0.36, 0.56, 0.58, -0.006),
            (-0.22, 0.90, 0.92, 0.000),
            (-0.04, 1.00, 1.00, 0.004),
            (0.14, 0.92, 0.94, 0.006),
            (0.34, 0.66, 0.68, 0.010),
            (0.52, 0.36, 0.38, 0.014),
            (0.66, 0.14, 0.16, 0.018),
            (0.72, 0.03, 0.04, 0.020),
        ]
        n_wp = 20
        p_rings = []
        for zf, ws, hs, yoff in p_stations:
            ring = []
            cutout_env = max(0.0, 1.0 - (zf / 0.28) ** 2)
            for k in range(n_wp):
                a = 2.0 * math.pi * k / n_wp
                lx = cx + math.sin(a) * (pant_w * 0.5) * ws
                cy_loc = math.cos(a) * (pant_h * 0.5) * hs
                bottom_arch = -pant_h * (0.38 - 0.12 * cutout_env)
                if cy_loc < bottom_arch:
                    cy_loc = bottom_arch + (cy_loc - bottom_arch) * 0.10
                ring.append(Vector((lx, py_center + yoff + cy_loc, cz + zf * pant_l)))
            p_rings.append(ring)

        bm_wp_rings = [[bm_wp.verts.new(rt_to_bl(p.x, p.y, p.z)) for p in ring] for ring in p_rings]
        for i_r in range(len(bm_wp_rings) - 1):
            zf_mid = 0.5 * (p_stations[i_r][0] + p_stations[i_r + 1][0])
            for k in range(n_wp):
                kn = (k + 1) % n_wp
                in_cutout = (-0.25 < zf_mid < 0.22) and (7 <= k <= 12)
                f = bm_wp.faces.new(
                    (
                        bm_wp_rings[i_r][k],
                        bm_wp_rings[i_r][kn],
                        bm_wp_rings[i_r + 1][kn],
                        bm_wp_rings[i_r + 1][k],
                    )
                )
                f.material_index = 1 if in_cutout else 0

        vc_f = bm_wp.verts.new(rt_to_bl(cx, py_center - 0.012, cz - 0.43 * pant_l))
        vc_a = bm_wp.verts.new(rt_to_bl(cx, py_center + 0.020, cz + 0.73 * pant_l))
        for k in range(n_wp):
            kn = (k + 1) % n_wp
            bm_wp.faces.new((vc_f, bm_wp_rings[0][kn], bm_wp_rings[0][k])).material_index = 0
            bm_wp.faces.new((vc_a, bm_wp_rings[-1][k], bm_wp_rings[-1][kn])).material_index = 0

        bmesh.ops.remove_doubles(bm_wp, verts=bm_wp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm_wp, faces=bm_wp.faces)
        bm_wp = apply_subsurf_to_bmesh(bm_wp, levels=1)
        uv_wp = bm_wp.loops.layers.uv.verify()
        for f in bm_wp.faces:
            for lp in f.loops:
                lp[uv_wp].uv = uv_wheel_pant(bl_to_rt(lp.vert.co), cz, pant_l, axle_y, pant_h)
        merge_bmesh(bm_fuse, bm_wp)

    add_wheel_pant_and_tire(
        0.0,
        -1.015,
        -2.30,
        tire_r=0.165,
        tire_w=0.110,
        pant_l=0.80,
        pant_w=0.210,
        pant_h=0.275,
        has_brake=False,
    )
    bm_ng = bmesh.new()
    ng_rings = []
    for t_n in (0.0, 0.25, 0.60, 1.0):
        ny = -0.37 + (-0.87 - (-0.37)) * t_n
        nz = -1.84 + (-2.26 - (-1.84)) * t_n
        rx_n = 0.044 * (1.0 - 0.24 * t_n)
        rz_n = 0.078 * (1.0 - 0.24 * t_n)
        ng_rings.append(
            [
                Vector(
                    (
                        math.sin(2 * math.pi * k / 18) * rx_n,
                        ny,
                        nz + math.cos(2 * math.pi * k / 18) * rz_n,
                    )
                )
                for k in range(18)
            ]
        )
    add_loft_rings(bm_ng, ng_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_pearl_white)
    add_cyl_rt(
        bm_ng,
        Vector((0.0, -0.84, -2.24)),
        Vector((0.0, -0.96, -2.29)),
        0.022,
        0.020,
        segs=18,
        mat_idx=2,
    )
    add_cyl_rt(
        bm_ng,
        Vector((0.0, -0.84, -2.24)),
        Vector((0.0, -0.87, -2.25)),
        0.034,
        0.032,
        segs=18,
        mat_idx=1,
    )
    for sx_f in (-1.0, 1.0):
        add_cyl_rt(
            bm_ng,
            Vector((0.0, -0.92, -2.28)),
            Vector((sx_f * 0.072, -1.01, -2.30)),
            0.013,
            0.010,
            segs=12,
            mat_idx=2,
        )
    merge_bmesh(bm_fuse, bm_ng)

    for sx in (-1.0, 1.0):
        add_wheel_pant_and_tire(
            sx * 1.40,
            -0.990,
            -0.16,
            tire_r=0.190,
            tire_w=0.140,
            pant_l=0.90,
            pant_w=0.242,
            pant_h=0.305,
            has_brake=True,
        )

        bm_mlg = bmesh.new()
        leg_rings = []
        for idx_l in range(9):
            t_l = idx_l / 8.0
            bow = math.sin(t_l * math.pi) * 0.028
            lx = sx * (0.94 + (1.37 - 0.94) * t_l + bow)
            ly = -0.30 + (-0.88 - (-0.30)) * t_l
            lz = -0.22 + (-0.17 - (-0.22)) * t_l
            c_leg = 0.138 * (1.0 - 0.24 * t_l)
            w_leg = 0.036 * (1.0 - 0.20 * t_l)
            leg_rings.append(
                [
                    Vector(
                        (
                            lx + math.sin(2 * math.pi * k / 18) * w_leg,
                            ly,
                            lz + math.cos(2 * math.pi * k / 18) * c_leg,
                        )
                    )
                    for k in range(18)
                ]
            )
        add_loft_rings(
            bm_mlg, leg_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_pearl_white
        )

        rf_rings = []
        for dz_rf, rx_rf, ry_rf in [
            (-0.20, 0.016, 0.012),
            (-0.10, 0.080, 0.052),
            (0.02, 0.090, 0.058),
            (0.16, 0.060, 0.040),
            (0.28, 0.014, 0.010),
        ]:
            rf_rings.append(
                [
                    Vector(
                        (
                            sx * 0.95 + math.cos(2 * math.pi * k / 16) * rx_rf,
                            -0.35 + math.sin(2 * math.pi * k / 16) * ry_rf,
                            -0.21 + dz_rf,
                        )
                    )
                    for k in range(16)
                ]
            )
        add_loft_rings(
            bm_mlg, rf_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_pearl_white
        )

        ak_rings = []
        for ty_a, rx_a, rz_a in [(0.00, 0.048, 0.140), (0.05, 0.040, 0.120), (0.11, 0.032, 0.098)]:
            ak_rings.append(
                [
                    Vector(
                        (
                            sx * 1.37 + math.sin(2 * math.pi * k / 16) * rx_a,
                            -0.88 + ty_a,
                            -0.17 + math.cos(2 * math.pi * k / 16) * rz_a,
                        )
                    )
                    for k in range(16)
                ]
            )
        add_loft_rings(
            bm_mlg, ak_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_pearl_white
        )

        bm_mlg = apply_subsurf_to_bmesh(bm_mlg, levels=1)
        uv_ml = bm_mlg.loops.layers.uv.verify()
        for f in bm_mlg.faces:
            for lp in f.loops:
                lp[uv_ml].uv = uv_pearl_white(bl_to_rt(lp.vert.co))
        merge_bmesh(bm_fuse, bm_mlg)

    bmesh.ops.remove_doubles(bm_fuse, verts=bm_fuse.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_fuse, faces=bm_fuse.faces)
    mesh_fuse = bpy.data.meshes.new("Fuselage_Body")
    for m in fuse_mats:
        mesh_fuse.materials.append(m)
    bm_fuse.to_mesh(mesh_fuse)
    bm_fuse.free()
    set_mesh_smooth(mesh_fuse, 42.0)
    ob_fuse = bpy.data.objects.new("Fuselage_Body", mesh_fuse)
    scene.collection.objects.link(ob_fuse)
    nodes["Fuselage_Body"] = ob_fuse

    bmesh.ops.remove_doubles(bm_glass, verts=bm_glass.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_glass, faces=bm_glass.faces)
    mesh_glass = bpy.data.meshes.new("Canopy_Glass")
    mesh_glass.materials.append(mat_glass)
    bm_glass.to_mesh(mesh_glass)
    bm_glass.free()
    set_mesh_smooth(mesh_glass, 65.0)
    ob_glass = bpy.data.objects.new("Canopy_Glass", mesh_glass)
    scene.collection.objects.link(ob_glass)
    nodes["Canopy_Glass"] = ob_glass
