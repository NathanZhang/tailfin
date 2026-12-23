"""Four loop-aligned two-tone quilted leather seats and cockpit mesh finalization."""

from __future__ import annotations

import math

import bmesh
import bpy
from _shared.bpy_utils import apply_subsurf_to_bmesh, merge_bmesh, set_mesh_smooth
from coords import bl_to_rt
from mathutils import Euler, Matrix, Vector
from mesh_helpers import (
    add_box_rt,
    add_cyl_rt,
    add_loft_rings,
    assign_cockpit_quadrant_uv,
)


def build_seats_and_finalize_cockpit(
    bm_cockpit: bmesh.types.BMesh,
    bm_ped: bmesh.types.BMesh,
    cockpit_mats: list[bpy.types.Material],
    nodes: dict[str, bpy.types.Object],
    scene: bpy.types.Scene,
) -> None:
    def add_luxury_seat(
        cx_s: float, cz_base: float, scale_w: float = 1.0, recline_deg: float = 15.0
    ):
        bm_s = bmesh.new()
        w_c = 0.212 * scale_w
        cush_rings = []
        for tz, y_dip, h_bol in [
            (-0.23, 0.000, 0.014),
            (-0.16, 0.014, 0.050),
            (0.00, 0.004, 0.058),
            (0.15, -0.006, 0.046),
            (0.22, -0.010, 0.016),
        ]:
            zc = cz_base + tz
            cush_rings.append(
                [
                    Vector((cx_s - w_c * 1.02, -0.265, zc)),
                    Vector((cx_s - w_c * 1.06, -0.195 + h_bol * 0.6, zc)),
                    Vector((cx_s - w_c * 0.76, -0.168 + h_bol, zc)),
                    Vector((cx_s - w_c * 0.54, -0.182 + y_dip, zc)),
                    Vector((cx_s + w_c * 0.54, -0.182 + y_dip, zc)),
                    Vector((cx_s + w_c * 0.76, -0.168 + h_bol, zc)),
                    Vector((cx_s + w_c * 1.06, -0.195 + h_bol * 0.6, zc)),
                    Vector((cx_s + w_c * 1.02, -0.265, zc)),
                ]
            )
        f_cush = add_loft_rings(bm_s, cush_rings, mat_idx=0, cap_start=True, cap_end=True)

        rec = math.radians(recline_deg)
        m_bk = (
            Matrix.Translation((cx_s, -0.17, cz_base + 0.20))
            @ Euler((rec, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
        )
        back_rings = []
        for ty, w_mul, z_cup, z_bol in [
            (0.00, 0.96, 0.000, 0.026),
            (0.14, 1.02, -0.016, 0.072),
            (0.32, 0.98, -0.018, 0.068),
            (0.48, 0.86, -0.010, 0.044),
            (0.56, 0.64, 0.004, 0.018),
        ]:
            wb = w_c * w_mul
            pts_loc = [
                Vector((-wb * 0.96, ty, 0.055)),
                Vector((-wb * 1.04, ty, -0.010 - z_bol * 0.5)),
                Vector((-wb * 0.74, ty, -0.042 - z_bol)),
                Vector((-wb * 0.52, ty, -0.028 - z_cup)),
                Vector((wb * 0.52, ty, -0.028 - z_cup)),
                Vector((wb * 0.74, ty, -0.042 - z_bol)),
                Vector((wb * 1.04, ty, -0.010 - z_bol * 0.5)),
                Vector((wb * 0.96, ty, 0.055)),
            ]
            back_rings.append([m_bk @ p for p in pts_loc])
        f_back = add_loft_rings(bm_s, back_rings, mat_idx=0, cap_start=True, cap_end=True)

        for fg in (f_cush, f_back):
            for f in fg:
                if len(f.verts) == 4:
                    xs_f = [bl_to_rt(v.co).x - cx_s for v in f.verts]
                    if max(abs(x) for x in xs_f) <= w_c * 0.56:
                        n_rt = bl_to_rt(f.normal)
                        if n_rt.y > 0.25 or n_rt.z < -0.25:
                            f.material_index = 99

        hr_rings = []
        for ty, wh, zh in [
            (0.58, 0.092, 0.032),
            (0.63, 0.114, 0.046),
            (0.70, 0.108, 0.044),
            (0.75, 0.078, 0.026),
        ]:
            hr_rings.append(
                [
                    m_bk
                    @ Vector(
                        (
                            math.cos(2 * math.pi * k / 14) * wh,
                            ty,
                            -0.012 + math.sin(2 * math.pi * k / 14) * zh,
                        )
                    )
                    for k in range(14)
                ]
            )
        add_loft_rings(bm_s, hr_rings, mat_idx=0, cap_start=True, cap_end=True)

        bm_s = apply_subsurf_to_bmesh(bm_s, levels=2)
        tan_faces, obs_faces = [], []
        for f in bm_s.faces:
            if f.material_index == 99:
                f.material_index = 0
                tan_faces.append(f)
            else:
                f.material_index = 0
                obs_faces.append(f)
        assign_cockpit_quadrant_uv(bm_s, tan_faces, "tan_quilt", 2.2)
        assign_cockpit_quadrant_uv(bm_s, obs_faces, "obsidian", 2.4)
        merge_bmesh(bm_cockpit, bm_s)

        for px in (-0.056, 0.056):
            add_cyl_rt(
                bm_cockpit,
                m_bk @ Vector((px, 0.52, 0.0)),
                m_bk @ Vector((px, 0.62, -0.005)),
                0.0075,
                0.0075,
                segs=10,
                mat_idx=4,
            )
            p_st = m_bk @ Vector((px * 1.45, 0.34, -0.044))
            add_box_rt(
                bm_cockpit,
                p_st.x,
                p_st.y,
                p_st.z,
                0.040,
                0.38,
                0.008,
                mat_idx=3,
                rot_rt=Euler((rec, 0.0, 0.0), "XYZ"),
                bevel_w=0.002,
            )
            p_b = m_bk @ Vector((px * 1.35, 0.18, -0.050))
            add_box_rt(
                bm_cockpit,
                p_b.x,
                p_b.y,
                p_b.z,
                0.046,
                0.034,
                0.012,
                mat_idx=4,
                rot_rt=Euler((rec, 0.0, 0.0), "XYZ"),
                bevel_w=0.002,
            )

    add_luxury_seat(-0.27, -0.17, scale_w=1.00, recline_deg=15.0)
    add_luxury_seat(0.27, -0.17, scale_w=1.00, recline_deg=15.0)
    add_luxury_seat(-0.26, 0.54, scale_w=0.94, recline_deg=16.0)
    add_luxury_seat(0.26, 0.54, scale_w=0.94, recline_deg=16.0)

    for c_name, bm_c_part in (
        ("Cockpit_Interior", bm_cockpit),
        ("Cockpit_Pedestal_Bolster_GTC", bm_ped),
    ):
        bmesh.ops.remove_doubles(bm_c_part, verts=bm_c_part.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm_c_part, faces=bm_c_part.faces)
        mesh_cp = bpy.data.meshes.new(c_name)
        for m in cockpit_mats:
            mesh_cp.materials.append(m)
        bm_c_part.to_mesh(mesh_cp)
        bm_c_part.free()
        set_mesh_smooth(mesh_cp, 42.0)
        ob_cp = bpy.data.objects.new(c_name, mesh_cp)
        scene.collection.objects.link(ob_cp)
        nodes[c_name] = ob_cp
