"""Cabin floor pan, sealed sidewalls, A-pillars, sun visors, compass, CAPS handle & glareshield."""

from __future__ import annotations

import math

import bmesh
from _shared.bpy_utils import apply_subsurf_to_bmesh, merge_bmesh
from coords import rt_to_bl
from mathutils import Euler, Vector
from mesh_helpers import (
    add_box_rt,
    add_cyl_rt,
    add_loft_rings,
    assign_cockpit_quadrant_uv,
)


def build_cockpit_shell(bm_cockpit: bmesh.types.BMesh) -> None:
    flr_rings = []
    for z_f, w_top_f, w_bot_f, y_f in [
        (-1.38, 0.56, 0.36, -0.30),
        (-1.05, 0.60, 0.40, -0.32),
        (-0.65, 0.61, 0.42, -0.33),
        (0.05, 0.60, 0.41, -0.33),
        (0.68, 0.52, 0.34, -0.30),
        (0.96, 0.42, 0.26, -0.26),
    ]:
        flr_rings.append(
            [
                Vector((-w_top_f, 0.20, z_f)),
                Vector((-w_bot_f, y_f, z_f)),
                Vector((w_bot_f, y_f, z_f)),
                Vector((w_top_f, 0.20, z_f)),
                Vector((w_top_f + 0.012, 0.20, z_f)),
                Vector((w_bot_f + 0.010, y_f - 0.015, z_f)),
                Vector((-w_bot_f - 0.010, y_f - 0.015, z_f)),
                Vector((-w_top_f - 0.012, 0.20, z_f)),
            ]
        )
    f_flr = add_loft_rings(bm_cockpit, flr_rings, mat_idx=0, cap_start=True, cap_end=True)
    assign_cockpit_quadrant_uv(bm_cockpit, f_flr, "obsidian", proj="top")

    fw_rings = []
    for z_fw in (-1.04, -0.96):
        fw_rings.append(
            [
                Vector((-0.55, 0.20, z_fw)),
                Vector((0.55, 0.20, z_fw)),
                Vector((0.51, -0.06, z_fw)),
                Vector((0.39, -0.32, z_fw)),
                Vector((-0.39, -0.32, z_fw)),
                Vector((-0.51, -0.06, z_fw)),
            ]
        )
    f_fw_blk = add_loft_rings(bm_cockpit, fw_rings, mat_idx=0, cap_start=True, cap_end=True)
    assign_cockpit_quadrant_uv(bm_cockpit, f_fw_blk, "obsidian", proj="front")

    kn_rings = []
    for z_kn in (-0.96, -0.80):
        kn_rings.append(
            [
                Vector((-0.51, -0.055, z_kn)),
                Vector((0.51, -0.055, z_kn)),
                Vector((0.39, -0.320, z_kn)),
                Vector((-0.39, -0.320, z_kn)),
            ]
        )
    f_kn_blk = add_loft_rings(bm_cockpit, kn_rings, mat_idx=0, cap_start=True, cap_end=True)
    assign_cockpit_quadrant_uv(bm_cockpit, f_kn_blk, "obsidian", proj="front")

    for sx in (-1.0, 1.0):
        for px_off in (-0.105, 0.105):
            px_p = sx * 0.24 + px_off
            add_cyl_rt(
                bm_cockpit,
                Vector((px_p, -0.31, -0.98)),
                Vector((px_p, -0.19, -0.92)),
                0.009,
                0.008,
                segs=10,
                mat_idx=4,
            )
            add_box_rt(
                bm_cockpit,
                px_p,
                -0.21,
                -0.91,
                0.068,
                0.140,
                0.014,
                mat_idx=2,
                rot_rt=Euler((math.radians(-18.0), 0.0, 0.0), "XYZ"),
                bevel_w=0.004,
            )

    for sx in (-1.0, 1.0):
        add_cyl_rt(
            bm_cockpit,
            Vector((sx * 0.24, 0.790, -0.68)),
            Vector((sx * 0.22, 0.774, -0.71)),
            0.006,
            0.005,
            segs=10,
            mat_idx=4,
        )
        f_sv = add_box_rt(
            bm_cockpit,
            sx * 0.19,
            0.774,
            -0.73,
            0.20,
            0.005,
            0.072,
            mat_idx=3,
            rot_rt=Euler(
                (math.radians(14.0), sx * math.radians(-8.0), sx * math.radians(-10.0)), "XYZ"
            ),
            bevel_w=0.002,
        )
        assign_cockpit_quadrant_uv(bm_cockpit, f_sv, "obsidian", proj="top")

    add_cyl_rt(
        bm_cockpit,
        Vector((0.0, 0.812, -0.76)),
        Vector((0.0, 0.776, -0.79)),
        0.007,
        0.006,
        segs=12,
        mat_idx=2,
    )
    f_cmp = add_box_rt(
        bm_cockpit, 0.0, 0.762, -0.802, 0.052, 0.030, 0.042, mat_idx=2, bevel_w=0.008, bevel_segs=3
    )
    assign_cockpit_quadrant_uv(bm_cockpit, f_cmp, "aluminum", proj="front")
    add_box_rt(bm_cockpit, 0.0, 0.761, -0.780, 0.034, 0.013, 0.003, mat_idx=3)
    add_box_rt(bm_cockpit, 0.0, 0.761, -0.778, 0.024, 0.0025, 0.002, mat_idx=5)

    f_oh = add_box_rt(bm_cockpit, 0.0, 0.812, -0.18, 0.17, 0.038, 0.46, mat_idx=0, bevel_w=0.014)
    assign_cockpit_quadrant_uv(bm_cockpit, f_oh, "obsidian", 2.4)
    add_box_rt(bm_cockpit, 0.0, 0.794, -0.18, 0.105, 0.014, 0.150, mat_idx=3, bevel_w=0.004)
    add_cyl_rt(
        bm_cockpit,
        Vector((0.0, 0.792, -0.18)),
        Vector((0.0, 0.762, -0.18)),
        0.008,
        0.008,
        segs=12,
        mat_idx=4,
    )
    add_box_rt(bm_cockpit, 0.0, 0.758, -0.18, 0.096, 0.018, 0.024, mat_idx=6, bevel_w=0.006)
    for sx in (-1.0, 1.0):
        add_cyl_rt(
            bm_cockpit,
            Vector((sx * 0.048, 0.798, -0.34)),
            Vector((sx * 0.048, 0.786, -0.34)),
            0.015,
            0.013,
            segs=16,
            mat_idx=4,
        )
        add_cyl_rt(
            bm_cockpit,
            Vector((sx * 0.048, 0.787, -0.34)),
            Vector((sx * 0.048, 0.784, -0.34)),
            0.009,
            0.009,
            segs=14,
            mat_idx=5,
        )

    def eval_gs_arch(u_arch: float) -> tuple[float, float, float]:
        """u_arch in [-1.0 .. +1.0]: -1/+1 = lower outer wrap ends (x=±0.595, y=0.078), 0 = top center (x=0, y=0.366)."""
        au = abs(u_arch)
        sgn = 1.0 if u_arch >= 0.0 else -1.0
        if au <= 0.74:
            tn = au / 0.74
            x = sgn * tn * 0.555
            y = 0.366 - 0.036 * (tn**2.1)
            z_lip = -0.842 + 0.046 * (tn**2.0)
        else:
            tw = (au - 0.74) / 0.26
            ang = tw * (math.pi * 0.48)
            x = sgn * (0.555 + 0.042 * math.sin(ang))
            y = 0.330 - 0.252 * (1.0 - math.cos(ang))
            z_lip = -0.796 + 0.022 * tw
        return x, y, z_lip

    bm_gs = bmesh.new()
    n_gs = 40
    gs_pts = [eval_gs_arch(-1.0 + 2.0 * (k / n_gs)) for k in range(n_gs + 1)]
    gs_rings = []
    stitch_rings = []
    for k, (xg, yg, z_lip) in enumerate(gs_pts):
        p_prv = Vector(gs_pts[max(0, k - 1)])
        p_nxt = Vector(gs_pts[min(n_gs, k + 1)])
        tang = (p_nxt - p_prv).normalized()
        out_xy = Vector((-tang.y, tang.x, 0.0)).normalized()
        if out_xy.y < -0.2:
            out_xy = -out_xy

        ax_f = min(1.0, abs(xg) / 0.60)
        z_front = -1.50 + 0.26 * (ax_f**2.0)
        y_front = min(yg - 0.012, 0.336 - 0.030 * (ax_f**2.0))

        p_center = Vector((xg, yg, z_lip))
        ring = [
            p_center - out_xy * 0.034 + Vector((0.0, 0.0, -0.055)),
            p_center - out_xy * 0.024 + Vector((0.0, 0.0, 0.012)),
            p_center - out_xy * 0.008 + Vector((0.0, 0.0, 0.022)),
            p_center + out_xy * 0.010 + Vector((0.0, 0.0, 0.014)),
            p_center + out_xy * 0.016 + Vector((0.0, 0.0, -0.025)),
            Vector((xg * 1.01, 0.5 * (yg + y_front) + 0.004, 0.5 * (z_lip + z_front))),
            Vector((xg * 1.02, y_front, z_front)),
            Vector((xg * 1.01, y_front - 0.036, z_front + 0.03)),
        ]
        gs_rings.append(ring)

        stitch_rings.append(
            [
                p_center - out_xy * 0.011 + Vector((0.0, 0.0, 0.0235)),
                p_center - out_xy * 0.001 + Vector((0.0, 0.0, 0.0265)),
                p_center + out_xy * 0.009 + Vector((0.0, 0.0, 0.0210)),
                p_center + out_xy * 0.002 + Vector((0.0, 0.0, 0.0155)),
            ]
        )

    add_loft_rings(bm_gs, gs_rings, mat_idx=0, cap_start=True, cap_end=True)
    bm_gs = apply_subsurf_to_bmesh(bm_gs, levels=1)
    assign_cockpit_quadrant_uv(bm_gs, bm_gs.faces, "obsidian", proj="top")
    merge_bmesh(bm_cockpit, bm_gs)

    bm_st = bmesh.new()
    uv_st = bm_st.loops.layers.uv.verify()
    st_bm_rings = [
        [bm_st.verts.new(rt_to_bl(p.x, p.y, p.z)) for p in ring] for ring in stitch_rings
    ]
    v_cross = [0.443, 0.456, 0.478, 0.462]
    for i_r in range(len(st_bm_rings) - 1):
        u_a = 0.53 + (i_r / max(1, len(st_bm_rings) - 1)) * 0.44
        u_b = 0.53 + ((i_r + 1) / max(1, len(st_bm_rings) - 1)) * 0.44
        for j_c in range(3):
            f = bm_st.faces.new(
                (
                    st_bm_rings[i_r][j_c],
                    st_bm_rings[i_r][j_c + 1],
                    st_bm_rings[i_r + 1][j_c + 1],
                    st_bm_rings[i_r + 1][j_c],
                )
            )
            f.material_index = 0
            uvs_q = [
                (u_a, v_cross[j_c]),
                (u_a, v_cross[j_c + 1]),
                (u_b, v_cross[j_c + 1]),
                (u_b, v_cross[j_c]),
            ]
            for lp, uv_q in zip(f.loops, uvs_q, strict=True):
                lp[uv_st].uv = uv_q
    merge_bmesh(bm_cockpit, bm_st)

    for sx in (-1.0, 1.0):
        add_box_rt(
            bm_cockpit,
            sx * 0.22,
            0.346,
            -1.24,
            0.24,
            0.008,
            0.042,
            mat_idx=3,
            rot_rt=Euler((math.radians(4.0), 0.0, 0.0), "XYZ"),
            bevel_w=0.002,
        )
