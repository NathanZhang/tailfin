"""2024 G7 bolster switch panel, dual-GTC center pedestal, door armrests & yoke boots."""

from __future__ import annotations

import math

import bmesh
from _shared.bpy_utils import apply_subsurf_to_bmesh, merge_bmesh
from cockpit_avionics import add_wemac_eyeball_vent
from mathutils import Euler, Matrix, Vector
from mesh_helpers import (
    add_box_rt,
    add_cyl_rt,
    add_knurled_knob_rt,
    add_loft_rings,
    assign_cockpit_quadrant_uv,
)


def build_pedestal(
    bm_cockpit: bmesh.types.BMesh,
    bm_ped: bmesh.types.BMesh,
) -> None:
    f_bol = add_box_rt(
        bm_ped, 0.0, -0.048, -0.84, 1.12, 0.096, 0.16, mat_idx=0, bevel_w=0.018, bevel_segs=3
    )
    assign_cockpit_quadrant_uv(bm_ped, f_bol, "obsidian", proj="top")

    bol_rot = Euler((math.radians(-22.0), 0.0, 0.0), "XYZ")
    m_swl = Matrix.Translation((-0.295, -0.010, -0.772)) @ bol_rot.to_matrix().to_4x4()
    f_swl = add_box_rt(
        bm_ped,
        -0.295,
        -0.010,
        -0.772,
        0.340,
        0.048,
        0.022,
        mat_idx=2,
        rot_rt=bol_rot,
        bevel_w=0.004,
    )
    assign_cockpit_quadrant_uv(bm_ped, f_swl, "aluminum", 3.2)

    add_cyl_rt(
        bm_ped,
        m_swl @ Vector((-0.142, 0.002, 0.010)),
        m_swl @ Vector((-0.142, 0.002, 0.017)),
        0.0145,
        0.0135,
        segs=22,
        mat_idx=4,
    )
    add_cyl_rt(
        bm_ped,
        m_swl @ Vector((-0.142, 0.002, 0.014)),
        m_swl @ Vector((-0.142, 0.002, 0.0185)),
        0.0110,
        0.0108,
        segs=20,
        mat_idx=8,
    )
    add_cyl_rt(
        bm_ped,
        m_swl @ Vector((-0.142, 0.002, 0.016)),
        m_swl @ Vector((-0.142, 0.002, 0.020)),
        0.0092,
        0.0090,
        segs=20,
        mat_idx=3,
    )
    add_knurled_knob_rt(
        bm_ped,
        m_swl @ Vector((-0.104, 0.002, 0.010)),
        m_swl @ Vector((-0.104, 0.002, 0.023)),
        0.0085,
        teeth=16,
        mat_idx=2,
    )
    p_ig_ptr = m_swl @ Vector((-0.104, 0.005, 0.0235))
    add_box_rt(
        bm_ped, p_ig_ptr.x, p_ig_ptr.y, p_ig_ptr.z, 0.0025, 0.008, 0.002, mat_idx=5, rot_rt=bol_rot
    )

    p_rg = m_swl @ Vector((-0.026, 0.0, 0.012))
    add_box_rt(
        bm_ped,
        p_rg.x,
        p_rg.y,
        p_rg.z,
        0.108,
        0.032,
        0.006,
        mat_idx=3,
        rot_rt=bol_rot,
        bevel_w=0.0015,
    )
    rocker_Tilt = Euler((math.radians(-14.0), 0.0, 0.0), "XYZ")
    for idx_rk, lx_rk in enumerate((-0.068, -0.048, -0.028, -0.008, 0.016)):
        prk = m_swl @ Vector((lx_rk, -0.002, 0.0165))
        rk_mat = 6 if idx_rk < 4 else 2
        add_box_rt(
            bm_ped,
            prk.x,
            prk.y,
            prk.z,
            0.0145,
            0.023,
            0.009,
            mat_idx=rk_mat,
            rot_rt=rocker_Tilt,
            bevel_w=0.002,
        )
        plg = m_swl @ Vector((lx_rk, 0.017, 0.0125))
        add_box_rt(bm_ped, plg.x, plg.y, plg.z, 0.012, 0.0024, 0.0015, mat_idx=5, rot_rt=bol_rot)

    for idx_tg in range(5):
        lx_tg = 0.052 + idx_tg * 0.024
        p_nut = m_swl @ Vector((lx_tg, -0.003, 0.011))
        p_col = m_swl @ Vector((lx_tg, -0.003, 0.016))
        p_tip = m_swl @ Vector((lx_tg, 0.006, 0.030))
        add_cyl_rt(bm_ped, p_nut, p_col, 0.0048, 0.0045, segs=6, mat_idx=2)
        add_cyl_rt(bm_ped, p_col, p_tip, 0.0020, 0.0034, segs=12, mat_idx=4)
        plg = m_swl @ Vector((lx_tg, 0.016, 0.0125))
        add_box_rt(bm_ped, plg.x, plg.y, plg.z, 0.014, 0.0024, 0.0015, mat_idx=5, rot_rt=bol_rot)

    m_swr = Matrix.Translation((0.285, -0.010, -0.772)) @ bol_rot.to_matrix().to_4x4()
    f_swr = add_box_rt(
        bm_ped, 0.285, -0.010, -0.772, 0.280, 0.048, 0.022, mat_idx=2, rot_rt=bol_rot, bevel_w=0.004
    )
    assign_cockpit_quadrant_uv(bm_ped, f_swr, "aluminum", 3.2)
    for lx_cl in (-0.095, -0.040, 0.015):
        add_knurled_knob_rt(
            bm_ped,
            m_swr @ Vector((lx_cl, -0.001, 0.010)),
            m_swr @ Vector((lx_cl, -0.001, 0.024)),
            0.0115,
            teeth=18,
            mat_idx=2,
        )
        p_cl_ptr = m_swr @ Vector((lx_cl, 0.004, 0.0245))
        add_box_rt(
            bm_ped,
            p_cl_ptr.x,
            p_cl_ptr.y,
            p_cl_ptr.z,
            0.0024,
            0.009,
            0.0018,
            mat_idx=5,
            rot_rt=bol_rot,
        )
    p_elt = m_swr @ Vector((0.072, 0.0, 0.015))
    add_box_rt(
        bm_ped,
        p_elt.x,
        p_elt.y,
        p_elt.z,
        0.018,
        0.026,
        0.010,
        mat_idx=6,
        rot_rt=bol_rot,
        bevel_w=0.002,
    )
    for dy_u in (-0.007, 0.007):
        pu = m_swr @ Vector((0.112, dy_u, 0.012))
        add_box_rt(bm_ped, pu.x, pu.y, pu.z, 0.012, 0.0045, 0.004, mat_idx=3, rot_rt=bol_rot)

    for sx_kv in (-0.155, 0.155):
        add_wemac_eyeball_vent(bm_ped, Vector((sx_kv, -0.052, -0.762)), r_outer=0.022)

    bm_con = bmesh.new()
    con_rings = []
    for z_c, w_top_c, w_bot_c, y_top_c, y_bot_c in [
        (-0.84, 0.108, 0.132, -0.014, -0.33),
        (-0.68, 0.112, 0.136, -0.036, -0.33),
        (-0.46, 0.106, 0.130, -0.044, -0.33),
        (-0.18, 0.100, 0.124, -0.042, -0.33),
        (0.10, 0.094, 0.116, -0.075, -0.33),
    ]:
        con_rings.append(
            [
                Vector((-w_bot_c, y_bot_c, z_c)),
                Vector((-w_top_c, y_top_c - 0.028, z_c)),
                Vector((-w_top_c * 0.80, y_top_c, z_c)),
                Vector((w_top_c * 0.80, y_top_c, z_c)),
                Vector((w_top_c, y_top_c - 0.028, z_c)),
                Vector((w_bot_c, y_bot_c, z_c)),
            ]
        )
    add_loft_rings(bm_con, con_rings, mat_idx=0, cap_start=True, cap_end=True)
    bm_con = apply_subsurf_to_bmesh(bm_con, levels=1)
    assign_cockpit_quadrant_uv(bm_con, bm_con.faces, "obsidian", 2.4)
    merge_bmesh(bm_ped, bm_con)

    gtc_rot = Euler((math.radians(-42.0), 0.0, 0.0), "XYZ")
    m_gtc = Matrix.Translation((-0.02, -0.002, -0.748)) @ gtc_rot.to_matrix().to_4x4()
    f_gb = add_box_rt(
        bm_ped, -0.02, -0.002, -0.748, 0.195, 0.138, 0.022, mat_idx=2, rot_rt=gtc_rot, bevel_w=0.005
    )
    assign_cockpit_quadrant_uv(bm_ped, f_gb, "aluminum", 3.0)
    for sx_g in (-0.046, 0.046):
        pg_s = m_gtc @ Vector((sx_g, 0.010, 0.011))
        add_box_rt(
            bm_ped,
            pg_s.x,
            pg_s.y,
            pg_s.z,
            0.078,
            0.088,
            0.004,
            mat_idx=3,
            rot_rt=gtc_rot,
            bevel_w=0.0015,
        )
        pg_b = m_gtc @ Vector((sx_g, 0.044, 0.0135))
        add_box_rt(bm_ped, pg_b.x, pg_b.y, pg_b.z, 0.056, 0.0035, 0.0015, mat_idx=5, rot_rt=gtc_rot)
        pg_h = m_gtc @ Vector((sx_g, -0.022, 0.0135))
        add_box_rt(bm_ped, pg_h.x, pg_h.y, pg_h.z, 0.042, 0.0025, 0.0015, mat_idx=7, rot_rt=gtc_rot)
        for dx_k in (-0.022, 0.022):
            add_knurled_knob_rt(
                bm_ped,
                m_gtc @ Vector((sx_g + dx_k, -0.050, 0.011)),
                m_gtc @ Vector((sx_g + dx_k, -0.050, 0.024)),
                0.0068,
                teeth=16,
                mat_idx=2,
            )

    f_cp = add_box_rt(bm_ped, 0.0, -0.040, -0.50, 0.176, 0.012, 0.36, mat_idx=1, bevel_w=0.004)
    assign_cockpit_quadrant_uv(bm_ped, f_cp, "carbon", 2.8)
    f_qg = add_box_rt(bm_ped, -0.006, -0.033, -0.555, 0.086, 0.008, 0.20, mat_idx=2, bevel_w=0.003)
    assign_cockpit_quadrant_uv(bm_ped, f_qg, "aluminum", 3.2)
    add_box_rt(bm_ped, -0.024, -0.030, -0.555, 0.012, 0.007, 0.165, mat_idx=3)
    add_box_rt(bm_ped, 0.016, -0.030, -0.555, 0.010, 0.007, 0.155, mat_idx=3)
    for kt in range(6):
        add_box_rt(bm_ped, -0.038, -0.0285, -0.62 + kt * 0.026, 0.008, 0.0015, 0.0022, mat_idx=5)
    add_knurled_knob_rt(
        bm_ped,
        Vector((0.038, -0.034, -0.55)),
        Vector((0.048, -0.034, -0.55)),
        0.018,
        teeth=20,
        mat_idx=2,
    )

    add_cyl_rt(
        bm_ped,
        Vector((0.016, -0.045, -0.55)),
        Vector((0.016, 0.048, -0.58)),
        0.0055,
        0.0050,
        segs=14,
        mat_idx=4,
    )
    add_knurled_knob_rt(
        bm_ped,
        Vector((0.002, 0.050, -0.582)),
        Vector((0.030, 0.050, -0.582)),
        0.0135,
        teeth=14,
        flute_depth=0.12,
        mat_idx=6,
    )

    add_box_rt(bm_ped, 0.062, -0.033, -0.50, 0.024, 0.006, 0.068, mat_idx=2, bevel_w=0.002)
    add_cyl_rt(
        bm_ped,
        Vector((0.062, -0.036, -0.51)),
        Vector((0.062, 0.004, -0.52)),
        0.0045,
        0.0040,
        segs=12,
        mat_idx=4,
    )
    add_box_rt(bm_ped, 0.062, 0.006, -0.522, 0.034, 0.008, 0.024, mat_idx=4, bevel_w=0.003)
    add_box_rt(bm_ped, 0.078, -0.029, -0.522, 0.004, 0.002, 0.004, mat_idx=8)

    add_cyl_rt(
        bm_ped,
        Vector((0.0, -0.040, -0.37)),
        Vector((0.0, -0.028, -0.37)),
        0.038,
        0.035,
        segs=24,
        mat_idx=2,
    )
    add_cyl_rt(
        bm_ped,
        Vector((0.0, -0.032, -0.37)),
        Vector((0.0, -0.026, -0.37)),
        0.030,
        0.030,
        segs=22,
        mat_idx=3,
    )
    add_box_rt(bm_ped, 0.0, -0.021, -0.37, 0.014, 0.014, 0.050, mat_idx=6, bevel_w=0.0035)
    add_box_rt(bm_ped, 0.0, -0.025, -0.398, 0.016, 0.002, 0.003, mat_idx=8)

    f_carm = add_box_rt(
        bm_ped, 0.0, -0.016, -0.11, 0.168, 0.046, 0.36, mat_idx=0, bevel_w=0.016, bevel_segs=3
    )
    assign_cockpit_quadrant_uv(bm_ped, f_carm, "tan_quilt", 2.6)

    for sx in (-1.0, 1.0):
        f_arm = add_box_rt(
            bm_cockpit,
            sx * 0.575,
            -0.058,
            -0.44,
            0.110,
            0.145,
            0.64,
            mat_idx=0,
            bevel_w=0.024,
            bevel_segs=2,
        )
        assign_cockpit_quadrant_uv(bm_cockpit, f_arm, "obsidian", 2.4)
        add_box_rt(
            bm_cockpit, sx * 0.592, 0.015, -0.34, 0.022, 0.016, 0.16, mat_idx=4, bevel_w=0.004
        )
        add_cyl_rt(
            bm_cockpit,
            Vector((sx * 0.492, 0.038, -0.775)),
            Vector((sx * 0.492, 0.038, -0.758)),
            0.046,
            0.043,
            segs=24,
            mat_idx=2,
        )
        for b_i in range(4):
            zb = -0.762 + b_i * 0.020
            add_cyl_rt(
                bm_cockpit,
                Vector((sx * 0.492, 0.038, zb)),
                Vector((sx * 0.492, 0.038, zb + 0.020)),
                0.036 - b_i * 0.0042,
                0.031 - b_i * 0.0042,
                segs=20,
                mat_idx=3,
            )
