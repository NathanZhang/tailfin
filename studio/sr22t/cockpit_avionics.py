"""3K carbon instrument panel, Wemac vents, GMC 707, dual 14-inch G1000 bezels & MD302."""

from __future__ import annotations

import math

import bmesh
from mathutils import Euler, Matrix, Vector
from mesh_helpers import (
    add_box_rt,
    add_cyl_rt,
    add_knurled_knob_rt,
    add_loft_rings,
    assign_cockpit_quadrant_uv,
)

PANEL_TILT = math.radians(-8.0)
PANEL_ROT = Euler((PANEL_TILT, 0.0, 0.0), "XYZ")

SCREEN_W = 0.310
SCREEN_H = 0.202
SCREEN_Y = 0.156
SCREEN_Z = -0.898
PFD_X = -0.255
MFD_X = 0.155


def add_wemac_eyeball_vent(bm_dst: bmesh.types.BMesh, pos_rt: Vector, r_outer: float = 0.027):
    p_back = pos_rt + Vector((0.0, 0.0, -0.016))
    p_mid = pos_rt + Vector((0.0, 0.0, 0.004))
    p_front = pos_rt + Vector((0.0, 0.0, 0.012))
    add_knurled_knob_rt(bm_dst, p_back, p_mid, r_outer, teeth=24, flute_depth=0.05, mat_idx=2)
    ball_rings = []
    for tz, rs in [(-0.004, 0.84), (0.003, 0.80), (0.009, 0.70), (0.013, 0.54)]:
        ball_rings.append(
            [
                pos_rt
                + Vector(
                    (
                        math.cos(2 * math.pi * k / 20) * r_outer * rs,
                        math.sin(2 * math.pi * k / 20) * r_outer * rs,
                        tz,
                    )
                )
                for k in range(20)
            ]
        )
    add_loft_rings(bm_dst, ball_rings, mat_idx=4, cap_start=False, cap_end=False)
    add_cyl_rt(
        bm_dst,
        p_back,
        p_front - Vector((0.0, 0.0, 0.003)),
        r_outer * 0.53,
        r_outer * 0.52,
        segs=18,
        mat_idx=3,
    )
    for dv in (-0.0065, 0.0, 0.0065):
        add_box_rt(
            bm_dst,
            pos_rt.x,
            pos_rt.y + dv,
            pos_rt.z + 0.008,
            r_outer * 0.92,
            0.0022,
            0.012,
            mat_idx=2,
            bevel_w=0.0005,
        )
    add_box_rt(
        bm_dst,
        pos_rt.x,
        pos_rt.y,
        pos_rt.z + 0.012,
        0.004,
        r_outer * 0.78,
        0.008,
        mat_idx=4,
        bevel_w=0.0008,
    )


def build_cockpit_avionics(bm_cockpit: bmesh.types.BMesh) -> None:
    m_pan_base = Matrix.Translation((0.0, 0.155, -0.922)) @ PANEL_ROT.to_matrix().to_4x4()

    pan_rings = []
    for dz_p in (-0.022, 0.016):
        ring_p = []
        for kx in range(13):
            tx = -1.0 + 2.0 * (kx / 12.0)
            ring_p.append(m_pan_base @ Vector((tx * 0.575, -0.182, dz_p)))
        for kx in range(12, -1, -1):
            tx = -1.0 + 2.0 * (kx / 12.0)
            y_top_loc = 0.192 - 0.058 * (tx * tx)
            ring_p.append(m_pan_base @ Vector((tx * 0.568, y_top_loc, dz_p)))
        pan_rings.append(ring_p)
    f_pan = add_loft_rings(bm_cockpit, pan_rings, mat_idx=1, cap_start=True, cap_end=True)
    assign_cockpit_quadrant_uv(bm_cockpit, f_pan, "carbon", proj="front")

    for sx in (-1.0, 1.0):
        add_wemac_eyeball_vent(bm_cockpit, Vector((sx * 0.505, 0.215, -0.892)), r_outer=0.028)

    ap_rot = Euler((math.radians(-12.0), 0.0, 0.0), "XYZ")
    m_ap = Matrix.Translation((-0.05, 0.304, -0.884)) @ ap_rot.to_matrix().to_4x4()
    f_ap = add_box_rt(
        bm_cockpit,
        -0.05,
        0.304,
        -0.884,
        0.495,
        0.044,
        0.028,
        mat_idx=2,
        rot_rt=ap_rot,
        bevel_w=0.005,
    )
    assign_cockpit_quadrant_uv(bm_cockpit, f_ap, "aluminum", 3.2)
    p_ap_face = m_ap @ Vector((0.0, 0.0, 0.013))
    add_box_rt(
        bm_cockpit,
        p_ap_face.x,
        p_ap_face.y,
        p_ap_face.z,
        0.478,
        0.034,
        0.004,
        mat_idx=3,
        rot_rt=ap_rot,
    )

    active_ap_leds = {1, 3, 4, 6}
    for kb in range(10):
        lx_k = -0.215 + kb * 0.038 + (0.024 if kb >= 5 else 0.0)
        for row_i, ly_k in enumerate((0.0075, -0.0085)):
            if row_i == 1 and kb in (2, 5, 8):
                continue
            pk = m_ap @ Vector((lx_k, ly_k, 0.016))
            add_box_rt(
                bm_cockpit,
                pk.x,
                pk.y,
                pk.z,
                0.018,
                0.0095,
                0.006,
                mat_idx=3,
                rot_rt=ap_rot,
                bevel_w=0.0012,
            )
            pl = m_ap @ Vector((lx_k, ly_k, 0.0192))
            add_box_rt(
                bm_cockpit, pl.x, pl.y, pl.z, 0.011, 0.0022, 0.0015, mat_idx=5, rot_rt=ap_rot
            )
            if row_i == 0 and kb in active_ap_leds:
                pg = m_ap @ Vector((lx_k, ly_k + 0.0068, 0.0165))
                add_box_rt(
                    bm_cockpit, pg.x, pg.y, pg.z, 0.009, 0.0022, 0.002, mat_idx=8, rot_rt=ap_rot
                )

    p_vs_slot = m_ap @ Vector((-0.012, 0.0, 0.015))
    add_box_rt(
        bm_cockpit,
        p_vs_slot.x,
        p_vs_slot.y,
        p_vs_slot.z,
        0.014,
        0.028,
        0.006,
        mat_idx=3,
        rot_rt=ap_rot,
    )
    add_cyl_rt(
        bm_cockpit,
        m_ap @ Vector((-0.017, 0.0, 0.014)),
        m_ap @ Vector((-0.007, 0.0, 0.014)),
        0.0125,
        0.0125,
        segs=20,
        mat_idx=2,
    )
    for wr in range(7):
        ang_w = -0.75 + wr * 0.25
        pw = m_ap @ Vector((-0.012, math.sin(ang_w) * 0.0125, 0.014 + math.cos(ang_w) * 0.0125))
        add_box_rt(bm_cockpit, pw.x, pw.y, pw.z, 0.0095, 0.0016, 0.0025, mat_idx=4, rot_rt=ap_rot)

    for lx_kn in (-0.232, 0.022, 0.175):
        add_knurled_knob_rt(
            bm_cockpit,
            m_ap @ Vector((lx_kn, -0.002, 0.014)),
            m_ap @ Vector((lx_kn, -0.002, 0.030)),
            0.0088,
            teeth=18,
            mat_idx=2,
        )
        add_cyl_rt(
            bm_cockpit,
            m_ap @ Vector((lx_kn, -0.002, 0.029)),
            m_ap @ Vector((lx_kn, -0.002, 0.035)),
            0.0058,
            0.0052,
            segs=14,
            mat_idx=4,
        )

    add_cyl_rt(
        bm_cockpit,
        m_ap @ Vector((0.222, 0.0, 0.014)),
        m_ap @ Vector((0.222, 0.0, 0.021)),
        0.0105,
        0.0098,
        segs=18,
        mat_idx=4,
    )
    add_cyl_rt(
        bm_cockpit,
        m_ap @ Vector((0.222, 0.0, 0.017)),
        m_ap @ Vector((0.222, 0.0, 0.0235)),
        0.0076,
        0.0072,
        segs=18,
        mat_idx=7,
    )

    def add_garmin_bezel(cx: float):
        bw = 0.020
        bh = 0.024
        m_panel = Matrix.Translation((cx, SCREEN_Y, SCREEN_Z)) @ PANEL_ROT.to_matrix().to_4x4()

        def local_box(lx, ly, lz, sx_b, sy_b, sz_b, midx, bev=0.003, quad="aluminum"):
            p = m_panel @ Vector((lx, ly, lz))
            fs = add_box_rt(
                bm_cockpit,
                p.x,
                p.y,
                p.z,
                sx_b,
                sy_b,
                sz_b,
                mat_idx=midx,
                rot_rt=PANEL_ROT,
                bevel_w=bev,
            )
            if midx in (0, 1, 2):
                assign_cockpit_quadrant_uv(bm_cockpit, fs, quad, 3.0)
            return fs

        local_box(
            0.0,
            SCREEN_H * 0.5 + bw * 0.5,
            0.007,
            SCREEN_W + bw * 2.1,
            bw,
            0.022,
            2,
            0.003,
            "aluminum",
        )
        local_box(
            0.0,
            -(SCREEN_H * 0.5 + bh * 0.5),
            0.007,
            SCREEN_W + bw * 2.1,
            bh,
            0.022,
            2,
            0.003,
            "aluminum",
        )
        local_box(
            -(SCREEN_W * 0.5 + bw * 0.52),
            -0.002,
            0.007,
            bw * 1.05,
            SCREEN_H + bw + bh,
            0.022,
            2,
            0.003,
            "aluminum",
        )
        local_box(
            (SCREEN_W * 0.5 + bw * 0.52),
            -0.002,
            0.007,
            bw * 1.05,
            SCREEN_H + bw + bh,
            0.022,
            2,
            0.003,
            "aluminum",
        )
        local_box(0.0, SCREEN_H * 0.5 + bw * 0.5, 0.0185, 0.032, 0.0032, 0.0015, 5, 0.0)
        local_box(SCREEN_W * 0.5 + bw * 0.52, 0.022, 0.017, 0.005, 0.048, 0.004, 3, 0.0008)

        for k in range(12):
            kx = -SCREEN_W * 0.455 + k * (SCREEN_W * 0.91 / 11.0)
            local_box(kx, -(SCREEN_H * 0.5 + bh * 0.52), 0.0185, 0.0155, 0.0095, 0.0055, 3, 0.0012)
            local_box(
                kx, -(SCREEN_H * 0.5 + bh * 0.52) + 0.0022, 0.0215, 0.0085, 0.0020, 0.0012, 5, 0.0
            )

        for side_x in (-(SCREEN_W * 0.5 + bw * 0.52), (SCREEN_W * 0.5 + bw * 0.52)):
            for ky in (0.072, -0.068):
                p0 = m_panel @ Vector((side_x, ky, 0.014))
                p1 = m_panel @ Vector((side_x, ky, 0.027))
                p2 = m_panel @ Vector((side_x, ky, 0.036))
                add_knurled_knob_rt(
                    bm_cockpit, p0, p1, 0.0082, teeth=20, flute_depth=0.08, mat_idx=3
                )
                add_knurled_knob_rt(
                    bm_cockpit, p1, p2, 0.0054, teeth=16, flute_depth=0.07, mat_idx=2
                )
                add_cyl_rt(
                    bm_cockpit,
                    m_panel @ Vector((side_x, ky, 0.0355)),
                    m_panel @ Vector((side_x, ky, 0.0372)),
                    0.0042,
                    0.0040,
                    segs=14,
                    mat_idx=4,
                )

    add_garmin_bezel(PFD_X)
    add_garmin_bezel(MFD_X)

    m_stby = Matrix.Translation((0.418, 0.165, -0.896)) @ PANEL_ROT.to_matrix().to_4x4()
    f_sb = add_box_rt(
        bm_cockpit,
        0.418,
        0.165,
        -0.896,
        0.088,
        0.088,
        0.020,
        mat_idx=2,
        rot_rt=PANEL_ROT,
        bevel_w=0.004,
    )
    assign_cockpit_quadrant_uv(bm_cockpit, f_sb, "aluminum", 3.0)
    for ly_w in (0.017, -0.016):
        pw = m_stby @ Vector((-0.004, ly_w, 0.010))
        add_box_rt(bm_cockpit, pw.x, pw.y, pw.z, 0.062, 0.026, 0.004, mat_idx=3, rot_rt=PANEL_ROT)
    p_sky = m_stby @ Vector((-0.004, 0.023, 0.0122))
    add_box_rt(
        bm_cockpit, p_sky.x, p_sky.y, p_sky.z, 0.056, 0.011, 0.0015, mat_idx=7, rot_rt=PANEL_ROT
    )
    p_hz = m_stby @ Vector((-0.004, 0.017, 0.0128))
    add_box_rt(
        bm_cockpit, p_hz.x, p_hz.y, p_hz.z, 0.056, 0.0020, 0.0015, mat_idx=5, rot_rt=PANEL_ROT
    )
    for dy_t in (-0.011, -0.016, -0.021):
        p_tk = m_stby @ Vector((0.008, dy_t, 0.0125))
        add_box_rt(
            bm_cockpit, p_tk.x, p_tk.y, p_tk.z, 0.026, 0.0018, 0.0015, mat_idx=5, rot_rt=PANEL_ROT
        )
    add_knurled_knob_rt(
        bm_cockpit,
        m_stby @ Vector((0.032, -0.030, 0.010)),
        m_stby @ Vector((0.032, -0.030, 0.024)),
        0.0068,
        teeth=16,
        mat_idx=4,
    )
