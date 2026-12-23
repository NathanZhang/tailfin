"""Karman wing-root fillets, NACA 2412 cuffed wings, Spectra wingtips, and empennage."""

from __future__ import annotations

import math

import bmesh
from _shared.bpy_utils import apply_subsurf_to_bmesh, merge_bmesh
from airfoils import naca_0010_ring, naca_2412_ring, wing_planform
from coords import bl_to_rt
from mathutils import Vector
from mesh_helpers import (
    add_box_rt,
    add_cyl_rt,
    add_loft_rings,
    uv_fuselage_livery,
    uv_htail_livery,
    uv_pearl_white,
    uv_wing_livery,
)


def add_wings_and_tail(bm_fuse: bmesh.types.BMesh) -> None:
    for sx in (-1.0, 1.0):
        y_td, zle_td, _, _ = wing_planform(3.08)
        add_cyl_rt(
            bm_fuse,
            Vector((sx * 3.08, y_td - 0.042, zle_td + 0.44)),
            Vector((sx * 3.08, y_td - 0.088, zle_td + 0.44)),
            0.0065,
            0.0065,
            segs=10,
            mat_idx=2,
        )
    y_pt, zle_pt, _, _ = wing_planform(2.68)
    add_cyl_rt(
        bm_fuse,
        Vector((-2.68, y_pt - 0.04, zle_pt + 0.24)),
        Vector((-2.68, y_pt - 0.165, zle_pt + 0.26)),
        0.010,
        0.008,
        segs=12,
        mat_idx=2,
    )
    add_cyl_rt(
        bm_fuse,
        Vector((-2.68, y_pt - 0.165, zle_pt + 0.27)),
        Vector((-2.68, y_pt - 0.165, zle_pt - 0.02)),
        0.008,
        0.005,
        segs=12,
        mat_idx=2,
    )
    add_cyl_rt(
        bm_fuse,
        Vector((-0.64, 0.24, -1.32)),
        Vector((-0.70, 0.24, -1.32)),
        0.005,
        0.004,
        segs=10,
        mat_idx=2,
    )

    bm_wings = bmesh.new()

    def build_wing_half(sx: float):
        bm_kf = bmesh.new()
        kf_stations = [
            (0.24, -0.095, 0.18, 0.020, 0.012, 0.82),
            (0.42, -0.088, 0.17, 0.036, 0.016, 1.02),
            (0.58, -0.072, 0.14, 0.044, 0.018, 1.06),
            (0.68, -0.044, 0.09, 0.026, 0.010, 1.03),
            (0.79, -0.020, 0.04, 0.012, 0.004, 1.01),
            (0.90, -0.005, 0.01, 0.003, 0.001, 1.00),
            (1.02, 0.000, 0.00, -0.002, -0.001, 0.98),
        ]
        kf_rings = []
        for ax, dz_le, dz_te, yu_fl, yd_fl, thk_m in kf_stations:
            y0, zle, ch, thk = wing_planform(ax)
            ch_k = ch - dz_le + dz_te
            prof = naca_2412_ring(ch_k, thk * thk_m, n_per_side=16)
            ring = []
            for pz, py in prof:
                t_c = pz / max(ch_k, 0.1)
                arch = math.sin(min(1.0, max(0.0, t_c)) * math.pi) ** 0.85
                py_eff = py + (yu_fl * arch if py >= 0 else -yd_fl * arch)
                y_vert = y0 + py_eff
                if ax < 0.48:
                    y_vert = min(y_vert, -0.352)
                ring.append(Vector((sx * ax, y_vert, zle + dz_le + pz)))
            if sx < 0:
                ring.reverse()
            kf_rings.append(ring)
        add_loft_rings(
            bm_kf,
            kf_rings,
            mat_idx=0,
            cap_start=True,
            cap_end=False,
            uv_fn=lambda p, _cx: uv_wing_livery(
                min(0.84, abs(p.x)),
                (p.z - wing_planform(abs(p.x))[1]) / max(wing_planform(abs(p.x))[2], 0.2),
            ),
        )
        bm_kf = apply_subsurf_to_bmesh(bm_kf, levels=1)
        uv_kf = bm_kf.loops.layers.uv.verify()
        for f in bm_kf.faces:
            for lp in f.loops:
                p = bl_to_rt(lp.vert.co)
                _, zle_w, ch_w, _ = wing_planform(abs(p.x))
                lp[uv_kf].uv = uv_wing_livery(min(0.84, abs(p.x)), (p.z - zle_w) / max(ch_w, 0.2))
        merge_bmesh(bm_fuse, bm_kf)

        wing_xs = [
            0.26,
            0.44,
            0.60,
            0.76,
            0.96,
            1.32,
            1.85,
            2.45,
            2.98,
            3.12,
            3.17,
            3.21,
            3.25,
            3.48,
            4.00,
            4.60,
            5.18,
            5.38,
            5.54,
        ]
        box_rings = []
        for ax in wing_xs:
            y0, zle, ch, thk = wing_planform(ax)
            profile = naca_2412_ring(ch, thk, n_per_side=18, start_t=0.0, end_t=0.73)
            ring = [
                Vector((sx * ax, min(y0 + py, -0.352) if ax < 0.48 else (y0 + py), zle + pz))
                for (pz, py) in profile
            ]
            if sx < 0:
                ring.reverse()
            box_rings.append(ring)
        add_loft_rings(
            bm_wings,
            box_rings,
            mat_idx=0,
            cap_start=True,
            cap_end=False,
            uv_fn=lambda p, _cx: uv_wing_livery(
                abs(p.x), (p.z - wing_planform(abs(p.x))[1]) / max(wing_planform(abs(p.x))[2], 0.2)
            ),
        )

        for xs_stub in ([0.24, 0.44, 0.60, 0.72, 0.86], [3.04, 3.09, 3.14], [5.24, 5.40, 5.54]):
            st_rings = []
            for ax in xs_stub:
                y0, zle, ch, thk = wing_planform(ax)
                prof = naca_2412_ring(ch, thk, n_per_side=12, start_t=0.70, end_t=1.00)
                ring = [
                    Vector((sx * ax, min(y0 + py, -0.352) if ax < 0.48 else (y0 + py), zle + pz))
                    for (pz, py) in prof
                ]
                if sx < 0:
                    ring.reverse()
                st_rings.append(ring)
            add_loft_rings(
                bm_wings,
                st_rings,
                mat_idx=0,
                cap_start=True,
                cap_end=True,
                uv_fn=lambda p, _cx: uv_wing_livery(
                    abs(p.x),
                    (p.z - wing_planform(abs(p.x))[1]) / max(wing_planform(abs(p.x))[2], 0.2),
                ),
            )

        y_tip, zle_tip, ch_tip, thk_tip = wing_planform(5.54)
        wl_stations = [
            (0.00, 0.000, 0.00, 1.00, 0.0),
            (0.08, 0.008, 0.05, 0.90, 8.0),
            (0.16, 0.024, 0.13, 0.74, 16.0),
            (0.23, 0.046, 0.23, 0.52, 24.0),
            (0.28, 0.068, 0.34, 0.28, 30.0),
            (0.30, 0.082, 0.43, 0.12, 34.0),
        ]
        wl_rings = []
        for dx, dy, dz, c_scale, cant_deg in wl_stations:
            prof = naca_2412_ring(ch_tip * c_scale, thk_tip * 0.82, n_per_side=16)
            cant = math.radians(cant_deg)
            ring = []
            for pz, py in prof:
                lx = sx * (5.54 + dx) - sx * py * math.sin(cant)
                ly = y_tip + dy + py * math.cos(cant)
                lz = zle_tip + dz + pz
                ring.append(Vector((lx, ly, lz)))
            if sx < 0:
                ring.reverse()
            wl_rings.append(ring)
        add_loft_rings(
            bm_wings,
            wl_rings,
            mat_idx=0,
            cap_start=False,
            cap_end=True,
            uv_fn=lambda p, _cx: uv_wing_livery(
                min(5.84, abs(p.x) + (p.y - y_tip) * 0.3), (p.z - zle_tip) / max(ch_tip, 0.2)
            ),
        )

        add_box_rt(
            bm_fuse,
            sx * 5.69,
            y_tip + 0.028,
            zle_tip + 0.145,
            0.044,
            0.030,
            0.220,
            mat_idx=1,
            bevel_w=0.008,
        )
        add_box_rt(
            bm_fuse,
            sx * 5.70,
            y_tip + 0.028,
            zle_tip + 0.145,
            0.026,
            0.020,
            0.190,
            mat_idx=2,
            bevel_w=0.004,
        )

        y_ll, zle_ll, _, _ = wing_planform(5.36)
        add_box_rt(
            bm_fuse,
            sx * 5.36,
            y_ll + 0.006,
            zle_ll + 0.026,
            0.210,
            0.036,
            0.052,
            mat_idx=1,
            bevel_w=0.008,
        )
        add_box_rt(
            bm_fuse,
            sx * 5.36,
            y_ll + 0.006,
            zle_ll + 0.018,
            0.182,
            0.026,
            0.028,
            mat_idx=2,
            bevel_w=0.005,
        )

        for ax_ft in (1.22, 2.04, 2.86):
            y_ft, zle_ft, ch_ft, _ = wing_planform(ax_ft)
            z_ft = zle_ft + ch_ft * 0.72
            ft_rings = [
                [
                    Vector((sx * (ax_ft - 0.010), y_ft - 0.015, z_ft - 0.14)),
                    Vector((sx * (ax_ft + 0.010), y_ft - 0.015, z_ft - 0.14)),
                    Vector((sx * (ax_ft + 0.010), y_ft - 0.010, z_ft + 0.08)),
                    Vector((sx * (ax_ft - 0.010), y_ft - 0.010, z_ft + 0.08)),
                ],
                [
                    Vector((sx * (ax_ft - 0.006), y_ft - 0.115, z_ft - 0.01)),
                    Vector((sx * (ax_ft + 0.006), y_ft - 0.115, z_ft - 0.01)),
                    Vector((sx * (ax_ft + 0.006), y_ft - 0.115, z_ft + 0.04)),
                    Vector((sx * (ax_ft - 0.006), y_ft - 0.115, z_ft + 0.04)),
                ],
            ]
            add_loft_rings(bm_fuse, ft_rings, mat_idx=0, uv_fn=uv_pearl_white)

        y_fc, zle_fc, ch_fc, _ = wing_planform(2.05)
        add_cyl_rt(
            bm_fuse,
            Vector((sx * 2.05, y_fc + 0.084, zle_fc + ch_fc * 0.34)),
            Vector((sx * 2.05, y_fc + 0.098, zle_fc + ch_fc * 0.34)),
            0.040,
            0.038,
            segs=20,
            mat_idx=2,
        )

        for dx_w, dy_w, dz_w in [(0.14, 0.025, 0.12), (0.21, 0.048, 0.22), (0.27, 0.070, 0.33)]:
            add_cyl_rt(
                bm_fuse,
                Vector((sx * (5.54 + dx_w), y_tip + dy_w, zle_tip + ch_tip * 0.72 + dz_w)),
                Vector((sx * (5.54 + dx_w), y_tip + dy_w, zle_tip + ch_tip * 0.72 + dz_w + 0.12)),
                0.0028,
                0.0014,
                segs=6,
                mat_idx=1,
            )

    build_wing_half(-1.0)
    build_wing_half(1.0)
    merge_bmesh(bm_fuse, bm_wings)

    bm_tail = bmesh.new()
    vfin_stations = [
        (0.24, 2.30, 3.92, 4.28, 0.62),
        (0.38, 2.90, 3.96, 4.32, 0.80),
        (0.50, 3.22, 4.00, 4.36, 0.92),
        (0.66, 3.44, 4.05, 4.42, 0.96),
        (0.92, 3.64, 4.13, 4.51, 0.94),
        (1.18, 3.83, 4.20, 4.60, 0.88),
        (1.42, 3.99, 4.27, 4.68, 0.80),
    ]
    vfin_rings = []
    for y_s, zle_s, zhi_s, zte_s, thk_s in vfin_stations:
        ch_full = zte_s - zle_s
        hinge_t = (zhi_s - zle_s) / max(ch_full, 0.2)
        prof = naca_0010_ring(ch_full, thk_s, n_per_side=16, start_t=0.0, end_t=hinge_t)
        vfin_rings.append([Vector((px, y_s, zle_s + pz)) for (pz, px) in prof])
    add_loft_rings(
        bm_tail, vfin_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_fuselage_livery
    )

    for sx_v in (-1.0, 1.0):
        add_cyl_rt(
            bm_tail,
            Vector((sx_v * 0.032, 1.35, 4.12)),
            Vector((sx_v * 0.16, 1.35, 4.46)),
            0.0045,
            0.0022,
            segs=8,
            mat_idx=2,
        )

    for sx in (-1.0, 1.0):
        ht_rings = []
        for ax, zle_h, zhi_h, zte_h, thk_h in [
            (0.04, 3.20, 3.86, 4.20, 1.18),
            (0.24, 3.24, 3.86, 4.18, 1.02),
            (0.80, 3.31, 3.86, 4.14, 0.94),
            (1.42, 3.39, 3.86, 4.09, 0.88),
            (1.92, 3.46, 3.86, 4.04, 0.76),
            (1.985, 3.52, 3.86, 4.00, 0.40),
        ]:
            ch_full = zte_h - zle_h
            ht_t = (zhi_h - zle_h) / max(ch_full, 0.2)
            prof = naca_0010_ring(ch_full, thk_h, n_per_side=14, start_t=0.0, end_t=ht_t)
            ring = [Vector((sx * ax, 0.21 + py, zle_h + pz)) for (pz, py) in prof]
            if sx < 0:
                ring.reverse()
            ht_rings.append(ring)
        add_loft_rings(
            bm_tail,
            ht_rings,
            mat_idx=0,
            cap_start=True,
            cap_end=True,
            uv_fn=lambda p, _cx: uv_htail_livery(abs(p.x), (p.z - 3.20) / 1.02),
        )

    bm_tail = apply_subsurf_to_bmesh(bm_tail, levels=1)
    uv_t = bm_tail.loops.layers.uv.verify()
    for f in bm_tail.faces:
        face_cx = sum(bl_to_rt(lp.vert.co).x for lp in f.loops) / len(f.loops)
        face_ax = abs(face_cx)
        for lp in f.loops:
            p = bl_to_rt(lp.vert.co)
            if face_ax > 0.16:
                lp[uv_t].uv = uv_htail_livery(abs(p.x), (p.z - 3.20) / 1.02)
            else:
                lp[uv_t].uv = uv_fuselage_livery(p, face_cx)
    merge_bmesh(bm_fuse, bm_tail)
