"""SubD Level 2 composite fuselage hull, canopy glass, and TSIO-550-K cowling."""

from __future__ import annotations

import contextlib
import math

import bmesh
from _shared.bpy_utils import apply_subsurf_to_bmesh, merge_bmesh
from airfoils import fuse_surface_pt, interp_fuse_station
from coords import bl_to_rt, rt_to_bl
from mathutils import Euler, Vector
from mesh_helpers import (
    add_box_rt,
    add_cyl_rt,
    add_loft_rings,
    assign_cockpit_quadrant_uv,
    uv_fuselage_livery,
)


def build_fuselage_and_cowling() -> tuple[bmesh.types.BMesh, bmesh.types.BMesh]:
    bm_hull = bmesh.new()
    bm_glass = bmesh.new()

    N_TH = 36
    base_thetas = [2.0 * math.pi * j / N_TH for j in range(N_TH)]

    axial_spec = [
        (-2.76, "nose", 0.0),
        (-2.70, "nose", 0.0),
        (-2.58, "nose", 0.0),
        (-2.38, "nose", 0.0),
        (-2.12, "nose", 0.0),
        (-1.86, "nose", 0.0),
        (-1.64, "nose", 0.0),
        (-1.52, "ws", 0.00),
        (-1.27, "ws", 0.33),
        (-1.02, "ws", 0.67),
        (-0.78, "ws", 1.00),
        (-0.71, "apil", 0.0),
        (-0.64, "door", 0.00),
        (-0.37, "door", 0.33),
        (-0.10, "door", 0.67),
        (0.16, "door", 1.00),
        (0.25, "rear", 0.00),
        (0.51, "rear", 0.33),
        (0.78, "rear", 0.67),
        (1.04, "rear", 1.00),
        (1.24, "tail", 0.0),
        (1.58, "tail", 0.0),
        (2.02, "tail", 0.0),
        (2.52, "tail", 0.0),
        (3.04, "tail", 0.0),
        (3.54, "tail", 0.0),
        (3.98, "tail", 0.0),
        (4.34, "tail", 0.0),
    ]
    n_z = len(axial_spec)

    def eval_curvilinear_zt(i: int, j: int) -> tuple[float, float]:
        z_nom, tag, zt = axial_spec[i]
        th = base_thetas[j]
        k = j if j <= N_TH // 2 else (N_TH - j)
        side_sgn = 1.0 if j <= N_TH // 2 else -1.0
        z_out = z_nom
        th_out = th

        if tag == "ws":
            k_frac = min(1.0, k / 5.0)
            sweep_amp = 0.20 * (1.0 - zt) + 0.075 * zt
            if k <= 5:
                z_out += sweep_amp * (k_frac**1.55)
            elif k < 11:
                fade = 1.0 - (k - 5.0) / 6.0
                z_out += sweep_amp * (fade * fade * (3.0 - 2.0 * fade))
            if k == 5:
                th_mag = base_thetas[5] - 0.075 * (zt**1.4)
                th_out = th_mag if side_sgn > 0 else (2.0 * math.pi - th_mag)
        elif tag == "nose" and z_nom > -1.72:
            if k <= 5:
                z_out += 0.07 * ((k / 5.0) ** 1.55)
        elif tag == "door" and 3 <= k <= 8:
            raked_shift = -0.075 * (1.0 - zt) * (1.0 - (k - 3.0) / 5.0)
            z_out += raked_shift
        elif tag == "rear" and 3 <= k <= 8:
            u_win = (k - 3.0) / 5.0
            t_top = base_thetas[3] + 0.36 * (zt**1.25)
            t_bot = base_thetas[8] - 0.16 * (zt**1.40)
            th_mag = t_top + (t_bot - t_top) * u_win
            th_out = th_mag if side_sgn > 0 else (2.0 * math.pi - th_mag)

        return z_out, th_out

    win_cell = [[False] * N_TH for _ in range(n_z - 1)]
    for i in range(n_z - 1):
        tag_i = axial_spec[i][1]
        tag_n = axial_spec[i + 1][1]
        for j in range(N_TH):
            jn = (j + 1) % N_TH
            k0 = j if j <= N_TH // 2 else (N_TH - j)
            k1 = jn if jn <= N_TH // 2 else (N_TH - jn)
            k_max = max(k0, k1)
            k_min = min(k0, k1)
            if (tag_i == "ws" and tag_n == "ws" and k_max <= 5) or (
                tag_i in ("door", "rear") and tag_n == tag_i and k_min >= 3 and k_max <= 8
            ):
                win_cell[i][j] = True

    cabin_i0 = 6
    cabin_i1 = 20
    zt_cache = [[eval_curvilinear_zt(i, j) for j in range(N_TH)] for i in range(n_z)]

    outer_grid = [[None] * N_TH for _ in range(n_z)]
    inner_grid = [[None] * N_TH for _ in range(n_z)]
    for i in range(n_z):
        for j in range(N_TH):
            zv, thv = zt_cache[i][j]
            outer_grid[i][j] = bm_hull.verts.new(rt_to_bl(*fuse_surface_pt(zv, thv, 0.0)))
            if cabin_i0 <= i <= cabin_i1:
                inner_grid[i][j] = bm_hull.verts.new(rt_to_bl(*fuse_surface_pt(zv, thv, 0.026)))

    glass_grid = [[None] * N_TH for _ in range(n_z)]
    for i in range(n_z - 1):
        for j in range(N_TH):
            jn = (j + 1) % N_TH
            if not win_cell[i][j]:
                f = bm_hull.faces.new(
                    (
                        outer_grid[i][j],
                        outer_grid[i + 1][j],
                        outer_grid[i + 1][jn],
                        outer_grid[i][jn],
                    )
                )
                f.material_index = 0
                if cabin_i0 <= i < cabin_i1:
                    fi = bm_hull.faces.new(
                        (
                            inner_grid[i][j],
                            inner_grid[i][jn],
                            inner_grid[i + 1][jn],
                            inner_grid[i + 1][j],
                        )
                    )
                    fi.material_index = 3
            else:
                for ii, jj in ((i, j), (i + 1, j), (i + 1, jn), (i, jn)):
                    if glass_grid[ii][jj] is None:
                        zv, thv = zt_cache[ii][jj]
                        glass_grid[ii][jj] = bm_glass.verts.new(
                            rt_to_bl(*fuse_surface_pt(zv, thv, 0.005))
                        )
                fg = bm_glass.faces.new(
                    (
                        glass_grid[i][j],
                        glass_grid[i + 1][j],
                        glass_grid[i + 1][jn],
                        glass_grid[i][jn],
                    )
                )
                fg.material_index = 0

                if cabin_i0 <= i < cabin_i1:
                    if i == 0 or not win_cell[i - 1][j]:
                        bm_hull.faces.new(
                            (
                                outer_grid[i][j],
                                outer_grid[i][jn],
                                inner_grid[i][jn],
                                inner_grid[i][j],
                            )
                        ).material_index = 1
                    if i + 1 >= n_z - 1 or not win_cell[i + 1][j]:
                        bm_hull.faces.new(
                            (
                                outer_grid[i + 1][jn],
                                outer_grid[i + 1][j],
                                inner_grid[i + 1][j],
                                inner_grid[i + 1][jn],
                            )
                        ).material_index = 1
                    jp = (j - 1) % N_TH
                    if not win_cell[i][jp]:
                        bm_hull.faces.new(
                            (
                                outer_grid[i + 1][j],
                                outer_grid[i][j],
                                inner_grid[i][j],
                                inner_grid[i + 1][j],
                            )
                        ).material_index = 1
                    if not win_cell[i][jn]:
                        bm_hull.faces.new(
                            (
                                outer_grid[i][jn],
                                outer_grid[i + 1][jn],
                                inner_grid[i + 1][jn],
                                inner_grid[i][jn],
                            )
                        ).material_index = 1

    vc_nose = bm_hull.verts.new(rt_to_bl(0.0, 0.02, -2.765))
    for j in range(N_TH):
        jn = (j + 1) % N_TH
        bm_hull.faces.new((vc_nose, outer_grid[0][j], outer_grid[0][jn])).material_index = 1
    vc_tail = bm_hull.verts.new(rt_to_bl(0.0, 0.110, 4.36))
    for j in range(N_TH):
        jn = (j + 1) % N_TH
        bm_hull.faces.new((vc_tail, outer_grid[-1][jn], outer_grid[-1][j])).material_index = 0
    vc_fw = bm_hull.verts.new(rt_to_bl(0.0, -0.04, axial_spec[cabin_i0][0]))
    for j in range(N_TH):
        jn = (j + 1) % N_TH
        bm_hull.faces.new(
            (vc_fw, inner_grid[cabin_i0][jn], inner_grid[cabin_i0][j])
        ).material_index = 3
    vc_bh = bm_hull.verts.new(rt_to_bl(0.0, 0.12, axial_spec[cabin_i1][0]))
    for j in range(N_TH):
        jn = (j + 1) % N_TH
        bm_hull.faces.new(
            (vc_bh, inner_grid[cabin_i1][j], inner_grid[cabin_i1][jn])
        ).material_index = 3

    bmesh.ops.remove_doubles(bm_hull, verts=bm_hull.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_hull, faces=bm_hull.faces)
    bm_hull = apply_subsurf_to_bmesh(bm_hull, levels=2)

    uv_hull = bm_hull.loops.layers.uv.verify()
    inner_leather_faces = []
    for f in bm_hull.faces:
        if f.material_index == 0:
            face_cx = sum(bl_to_rt(lp.vert.co).x for lp in f.loops) / len(f.loops)
            for lp in f.loops:
                lp[uv_hull].uv = uv_fuselage_livery(bl_to_rt(lp.vert.co), face_cx)
        elif f.material_index == 3:
            inner_leather_faces.append(f)
        else:
            for lp in f.loops:
                p_rt = bl_to_rt(lp.vert.co)
                lp[uv_hull].uv = (p_rt.z * 0.6, p_rt.y * 0.6)
    assign_cockpit_quadrant_uv(bm_hull, inner_leather_faces, "obsidian", proj="triplanar")

    bmesh.ops.remove_doubles(bm_glass, verts=bm_glass.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_glass, faces=bm_glass.faces)
    bm_glass = apply_subsurf_to_bmesh(bm_glass, levels=2, boundary_smooth="ALL")

    bm_gasket = bmesh.new()
    bm_glass.edges.ensure_lookup_table()
    bm_glass.verts.ensure_lookup_table()
    bm_glass.normal_update()
    v_in_acc: dict[int, Vector] = {}
    v_norm_acc: dict[int, Vector] = {}
    b_edges = [e for e in bm_glass.edges if e.is_boundary and len(e.link_faces) == 1]
    for e in b_edges:
        f_adj = e.link_faces[0]
        v0, v1 = e.verts[0], e.verts[1]
        edge_dir = (v1.co - v0.co).normalized()
        f_norm = f_adj.normal.normalized()
        in_dir = f_norm.cross(edge_dir).normalized()
        if in_dir.dot(f_adj.calc_center_median() - 0.5 * (v0.co + v1.co)) < 0:
            in_dir = -in_dir
        for v in (v0, v1):
            v_in_acc[v.index] = v_in_acc.get(v.index, Vector()) + in_dir
            v_norm_acc[v.index] = v_norm_acc.get(v.index, Vector()) + f_norm

    g_out_v: dict[int, bmesh.types.BMVert] = {}
    g_in_v: dict[int, bmesh.types.BMVert] = {}
    for vid, acc in v_in_acc.items():
        v = bm_glass.verts[vid]
        in_d = acc.normalized() if acc.length > 1e-6 else Vector((0, 0, 1))
        fn = v_norm_acc[vid].normalized() if v_norm_acc[vid].length > 1e-6 else v.normal
        g_out_v[vid] = bm_gasket.verts.new(v.co - in_d * 0.003 + fn * 0.0012)
        g_in_v[vid] = bm_gasket.verts.new(v.co + in_d * 0.007 + fn * 0.0012)
    for e in b_edges:
        i0, i1 = e.verts[0].index, e.verts[1].index
        with contextlib.suppress(ValueError):
            bm_gasket.faces.new(
                (g_out_v[i0], g_out_v[i1], g_in_v[i1], g_in_v[i0])
            ).material_index = 1
    bmesh.ops.recalc_face_normals(bm_gasket, faces=bm_gasket.faces)
    merge_bmesh(bm_hull, bm_gasket)

    uv_glass = bm_glass.loops.layers.uv.verify()
    for f in bm_glass.faces:
        for lp in f.loops:
            p_rt = bl_to_rt(lp.vert.co)
            lp[uv_glass].uv = ((p_rt.z + 1.6) * 0.4, (p_rt.y + 0.1) * 0.8)

    bm_fuse = bm_hull

    bm_cowl = bmesh.new()
    add_cyl_rt(
        bm_cowl,
        Vector((0.0, 0.02, -2.772)),
        Vector((0.0, 0.02, -2.745)),
        0.212,
        0.215,
        segs=36,
        mat_idx=1,
    )

    for sx in (-1.0, 1.0):
        lip_stations = [
            (-2.722, 0.295, 0.024, 0.112, 0.066),
            (-2.685, 0.318, 0.024, 0.124, 0.072),
            (-2.555, 0.372, 0.022, 0.128, 0.074),
            (-2.350, 0.432, 0.018, 0.088, 0.052),
        ]
        lip_rings = []
        for zs, xc, yc, rx, ry in lip_stations:
            ring = []
            for k in range(20):
                a = 2.0 * math.pi * k / 20
                ca, sa = math.cos(a), math.sin(a)
                kx = ca * rx * (1.14 if ca * sx > 0 else 0.86)
                ky = sa * ry * (1.0 - 0.12 * abs(ca))
                ring.append(Vector((sx * xc + kx, yc + ky, zs)))
            lip_rings.append(ring)
        add_loft_rings(
            bm_cowl, lip_rings, mat_idx=0, cap_start=False, cap_end=True, uv_fn=uv_fuselage_livery
        )

        duct_rings = []
        for zs, xc, yc, rx, ry in [
            (-2.728, 0.295, 0.024, 0.102, 0.058),
            (-2.702, 0.304, 0.024, 0.095, 0.053),
            (-2.615, 0.324, 0.022, 0.080, 0.044),
        ]:
            ring = []
            for k in range(20):
                a = 2.0 * math.pi * k / 20
                ca, sa = math.cos(a), math.sin(a)
                kx = ca * rx * (1.14 if ca * sx > 0 else 0.86)
                ky = sa * ry * (1.0 - 0.12 * abs(ca))
                ring.append(Vector((sx * xc + kx, yc + ky, zs)))
            duct_rings.append(ring)
        add_loft_rings(bm_cowl, duct_rings, mat_idx=1, cap_start=False, cap_end=True)
        add_box_rt(
            bm_cowl, sx * 0.298, 0.024, -2.698, 0.162, 0.086, 0.014, mat_idx=1, bevel_w=0.003
        )
        for dy_v in (-0.018, 0.0, 0.018):
            add_box_rt(bm_cowl, sx * 0.296, 0.024 + dy_v, -2.710, 0.152, 0.0036, 0.016, mat_idx=2)

        add_box_rt(
            bm_cowl,
            sx * 0.382,
            -0.175,
            -2.44,
            0.024,
            0.040,
            0.135,
            mat_idx=1,
            rot_rt=Euler((0.0, sx * math.radians(18.0), 0.0), "XYZ"),
            bevel_w=0.006,
        )

        add_box_rt(bm_cowl, sx * 0.170, -0.435, -1.96, 0.098, 0.032, 0.28, mat_idx=1, bevel_w=0.008)
        ex_p0 = Vector((sx * 0.160, -0.398, -2.08))
        ex_p1 = Vector((sx * 0.184, -0.510, -1.78))
        add_cyl_rt(bm_cowl, ex_p0, ex_p1, 0.033, 0.031, segs=20, mat_idx=5, cap=False)
        ex_in0 = ex_p0.lerp(ex_p1, 0.62)
        add_cyl_rt(
            bm_cowl,
            ex_in0,
            ex_p1 + (ex_p1 - ex_p0).normalized() * 0.002,
            0.026,
            0.025,
            segs=16,
            mat_idx=1,
            cap=True,
        )

    chin_rings = []
    for zs, w_c, y_top_c, y_bot_c in [
        (-2.72, 0.105, -0.195, -0.280),
        (-2.62, 0.132, -0.215, -0.330),
        (-2.42, 0.136, -0.260, -0.380),
        (-2.14, 0.105, -0.320, -0.420),
    ]:
        yc_m = 0.5 * (y_top_c + y_bot_c)
        ry_m = 0.5 * (y_top_c - y_bot_c)
        ring = []
        for k in range(18):
            a = 2.0 * math.pi * k / 18
            ca, sa = math.cos(a), math.sin(a)
            ring.append(
                Vector(
                    (
                        (abs(ca) ** 0.76) * (1.0 if ca >= 0 else -1.0) * w_c,
                        yc_m + (abs(sa) ** 0.78) * (1.0 if sa >= 0 else -1.0) * ry_m,
                        zs,
                    )
                )
            )
        chin_rings.append(ring)
    add_loft_rings(
        bm_cowl, chin_rings, mat_idx=0, cap_start=False, cap_end=True, uv_fn=uv_fuselage_livery
    )
    add_box_rt(bm_cowl, 0.0, -0.240, -2.695, 0.175, 0.060, 0.042, mat_idx=1, bevel_w=0.005)
    for dy_c in (-0.015, 0.0, 0.015):
        add_box_rt(bm_cowl, 0.0, -0.240 + dy_c, -2.712, 0.158, 0.0036, 0.016, mat_idx=2)

    bm_cowl = apply_subsurf_to_bmesh(bm_cowl, levels=1)
    uv_c = bm_cowl.loops.layers.uv.verify()
    for f in bm_cowl.faces:
        if f.material_index == 0:
            face_cx = sum(bl_to_rt(lp.vert.co).x for lp in f.loops) / len(f.loops)
            for lp in f.loops:
                lp[uv_c].uv = uv_fuselage_livery(bl_to_rt(lp.vert.co), face_cx)
    merge_bmesh(bm_fuse, bm_cowl)

    for sx_gps in (-0.065, 0.065):
        _, _, yt_g, _, _, _ = interp_fuse_station(-0.46)
        add_box_rt(
            bm_fuse, sx_gps, yt_g + 0.016, -0.46, 0.022, 0.036, 0.065, mat_idx=0, bevel_w=0.005
        )
    _, _, yt_w, _, _, _ = interp_fuse_station(0.26)
    add_cyl_rt(
        bm_fuse,
        Vector((0.0, yt_w - 0.012, 0.26)),
        Vector((0.0, yt_w + 0.020, 0.275)),
        0.016,
        0.010,
        segs=12,
        mat_idx=0,
    )
    add_cyl_rt(
        bm_fuse,
        Vector((0.0, yt_w + 0.016, 0.274)),
        Vector((0.0, yt_w + 0.34, 0.274 + 0.30)),
        0.0055,
        0.0022,
        segs=8,
        mat_idx=0,
    )
    add_box_rt(
        bm_fuse,
        0.0,
        -0.455,
        1.02,
        0.007,
        0.095,
        0.056,
        mat_idx=1,
        rot_rt=Euler((math.radians(-20.0), 0.0, 0.0), "XYZ"),
        bevel_w=0.002,
    )

    for sx in (-1.0, 1.0):
        add_box_rt(bm_fuse, sx * 0.665, 0.165, -0.02, 0.014, 0.036, 0.125, mat_idx=1, bevel_w=0.006)
        add_box_rt(
            bm_fuse, sx * 0.672, 0.165, -0.015, 0.009, 0.018, 0.092, mat_idx=2, bevel_w=0.003
        )
        add_cyl_rt(
            bm_fuse,
            Vector((sx * 0.28, -0.35, 1.04)),
            Vector((sx * 0.61, -0.64, 1.08)),
            0.014,
            0.012,
            segs=12,
            mat_idx=1,
        )
        add_cyl_rt(
            bm_fuse,
            Vector((sx * 0.605, -0.64, 1.08)),
            Vector((sx * 0.725, -0.64, 1.08)),
            0.011,
            0.011,
            segs=12,
            mat_idx=1,
        )
        add_box_rt(bm_fuse, sx * 0.67, -0.645, 1.08, 0.110, 0.012, 0.054, mat_idx=2, bevel_w=0.003)

    return bm_fuse, bm_glass
