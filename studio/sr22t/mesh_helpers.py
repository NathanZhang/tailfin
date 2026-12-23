"""BMesh geometry primitives, UV mappers, and vertex AO baking for `tailfin`."""

from __future__ import annotations

import math

import bmesh
import bpy
from coords import C_RT_TO_BL, bl_to_rt, rt_to_bl
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree


def bake_ao_cavity_on_object(
    ob: bpy.types.Object,
    bvh: BVHTree | None = None,
    rays: int = 14,
    max_dist: float = 0.75,
    floor: float = 0.56,
    cavity: float = 0.10,
) -> None:
    mesh = ob.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.normal_update()
    bm.verts.index_update()

    local_bvh = bvh or BVHTree.FromBMesh(bm)
    world_mat = ob.matrix_world
    world_rot = world_mat.to_3x3().normalized()
    use_world = bvh is not None

    golden = math.pi * (3.0 - math.sqrt(5.0))
    dirs = []
    for i in range(rays):
        z = 0.18 + (i + 0.5) / rays * 0.80
        r = math.sqrt(max(0.0, 1.0 - z * z))
        dirs.append((math.cos(i * golden) * r, math.sin(i * golden) * r, z))

    ao_vals = {}
    for v in bm.verts:
        n = (world_rot @ v.normal).normalized() if use_world else v.normal.normalized()
        if n.length < 1e-6:
            n = Vector((0.0, 0.0, 1.0))
        ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        t = ref.cross(n).normalized()
        b = n.cross(t)
        co = (world_mat @ v.co) if use_world else v.co
        origin = co + n * 0.004
        occ = 0.0
        for dx, dy, dz in dirs:
            dvec = (t * dx + b * dy + n * dz).normalized()
            hit, _, _, dist = local_bvh.ray_cast(origin, dvec, max_dist)
            if hit is not None:
                occ += 1.0 - (dist / max_dist) * 0.55
        a = max(floor, 1.0 - (occ / rays) * 0.52)
        if v.link_edges:
            curv = 0.0
            for e in v.link_edges:
                dv = e.other_vert(v).co - v.co
                ln = dv.length
                if ln > 1e-6:
                    curv += (dv / ln).dot(v.normal)
            curv /= len(v.link_edges)
            a -= curv * cavity
        ao_vals[v.index] = min(1.0, max(floor, a))

    for cl in list(bm.loops.layers.float_color):
        bm.loops.layers.float_color.remove(cl)
    for cl in list(bm.loops.layers.color):
        bm.loops.layers.color.remove(cl)

    layer = bm.loops.layers.float_color.new("AO")
    for f in bm.faces:
        min_f = 0.78 if (ob.name == "Fuselage_Body" and f.material_index == 3) else floor
        for lp in f.loops:
            c = max(min_f, ao_vals[lp.vert.index])
            lp[layer] = (c, c, c, 1.0)

    bm.to_mesh(mesh)
    bm.free()
    if "AO" in mesh.color_attributes:
        mesh.color_attributes.active_color = mesh.color_attributes["AO"]
        mesh.color_attributes.render_color_index = mesh.color_attributes.find("AO")


def add_box_rt(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    cz: float,
    sx: float,
    sy: float,
    sz: float,
    mat_idx: int = 0,
    rot_rt: Euler | None = None,
    bevel_w: float = 0.0,
    bevel_segs: int = 2,
) -> list[bmesh.types.BMFace]:
    existing = set(bm.faces)
    m = Matrix.Translation((cx, cy, cz))
    if rot_rt is not None:
        m = m @ rot_rt.to_matrix().to_4x4()
    m = m @ Matrix.Diagonal((sx, sy, sz, 1.0))
    m_bl = C_RT_TO_BL @ m
    bmesh.ops.create_cube(bm, size=1.0, matrix=m_bl)
    new_faces = [f for f in bm.faces if f not in existing]
    if bevel_w > 0.0:
        edges = list({e for f in new_faces for e in f.edges})
        bmesh.ops.bevel(
            bm, geom=edges, offset=bevel_w, segments=bevel_segs, affect="EDGES", clamp_overlap=True
        )
    faces = [f for f in bm.faces if f not in existing and f.is_valid]
    for f in faces:
        f.material_index = mat_idx
    return faces


def add_cyl_rt(
    bm: bmesh.types.BMesh,
    p0_rt: Vector,
    p1_rt: Vector,
    r0: float,
    r1: float,
    segs: int = 18,
    mat_idx: int = 0,
    cap: bool = True,
) -> list[bmesh.types.BMFace]:
    a = rt_to_bl(p0_rt.x, p0_rt.y, p0_rt.z)
    b = rt_to_bl(p1_rt.x, p1_rt.y, p1_rt.z)
    axis = b - a
    length = axis.length
    if length < 1e-6:
        return []
    mid = (a + b) * 0.5
    q = Vector((0.0, 0.0, 1.0)).rotation_difference(axis.normalized())
    m = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
    existing = set(bm.faces)
    bmesh.ops.create_cone(
        bm,
        cap_ends=cap,
        cap_tris=False,
        segments=segs,
        radius1=r0,
        radius2=r1,
        depth=length,
        matrix=m,
    )
    faces = [f for f in bm.faces if f not in existing and f.is_valid]
    for f in faces:
        f.material_index = mat_idx
    return faces


def add_knurled_knob_rt(
    bm: bmesh.types.BMesh,
    p0_rt: Vector,
    p1_rt: Vector,
    radius: float,
    teeth: int = 20,
    flute_depth: float = 0.09,
    mat_idx: int = 2,
) -> list[bmesh.types.BMFace]:
    """Build a CNC-fluted knurled rotary encoder cylinder between p0_rt and p1_rt."""
    axis = p1_rt - p0_rt
    ln = axis.length
    if ln < 1e-6:
        return []
    n_dir = axis.normalized()
    ref = Vector((0.0, 1.0, 0.0)) if abs(n_dir.y) < 0.9 else Vector((1.0, 0.0, 0.0))
    tx = ref.cross(n_dir).normalized()
    ty = n_dir.cross(tx).normalized()
    n_seg = teeth * 2
    rings = []
    for t_s, r_mul in [(0.0, 0.94), (0.12, 1.00), (0.88, 1.00), (1.0, 0.88)]:
        c = p0_rt + axis * t_s
        ring = []
        for k in range(n_seg):
            ang = 2.0 * math.pi * k / n_seg
            flute = 1.0 - (flute_depth if (k % 2 == 1 and 0.05 < t_s < 0.95) else 0.0)
            rr = radius * r_mul * flute
            ring.append(c + (tx * math.cos(ang) + ty * math.sin(ang)) * rr)
        rings.append(ring)
    return add_loft_rings(bm, rings, mat_idx=mat_idx, cap_start=True, cap_end=True)


def add_loft_rings(
    bm: bmesh.types.BMesh,
    rings_rt: list[list[Vector]],
    mat_idx: int = 0,
    cap_start: bool = True,
    cap_end: bool = True,
    uv_fn=None,
) -> list[bmesh.types.BMFace]:
    uv_layer = bm.loops.layers.uv.verify()
    bm_rings = [[bm.verts.new(rt_to_bl(p.x, p.y, p.z)) for p in ring] for ring in rings_rt]
    n_rings = len(bm_rings)
    n_seg = len(bm_rings[0])
    created = []
    for i in range(n_rings - 1):
        r0 = bm_rings[i]
        r1 = bm_rings[i + 1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
                f.material_index = mat_idx
                created.append(f)
            except ValueError:
                pass
    if cap_start and n_seg >= 3:
        c = sum((rt_to_bl(p.x, p.y, p.z) for p in rings_rt[0]), Vector()) / n_seg
        vc = bm.verts.new(c)
        r0 = bm_rings[0]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((vc, r0[jn], r0[j]))
                f.material_index = mat_idx
                created.append(f)
            except ValueError:
                pass
    if cap_end and n_seg >= 3:
        c = sum((rt_to_bl(p.x, p.y, p.z) for p in rings_rt[-1]), Vector()) / n_seg
        vc = bm.verts.new(c)
        r1 = bm_rings[-1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((vc, r1[j], r1[jn]))
                f.material_index = mat_idx
                created.append(f)
            except ValueError:
                pass
    if uv_fn is not None:
        for f in created:
            face_cx = sum(bl_to_rt(lp.vert.co).x for lp in f.loops) / len(f.loops)
            for lp in f.loops:
                p_rt = bl_to_rt(lp.vert.co)
                lp[uv_layer].uv = uv_fn(p_rt, face_cx)
    return created


def assign_cockpit_quadrant_uv(
    bm: bmesh.types.BMesh,
    faces,
    quadrant: str,
    repeats_per_m: float = 0.72,
    proj: str = "auto",
) -> None:
    """Purely linear, zero-fold metric UV mapping into the 4K cockpit atlas quadrants (ZERO smear streaks!)."""
    uv_layer = bm.loops.layers.uv.verify()
    bounds = {
        "tan_quilt": (0.025, 0.475, 0.025, 0.475),
        "obsidian": (0.525, 0.975, 0.025, 0.422),
        "carbon": (0.025, 0.475, 0.525, 0.975),
        "aluminum": (0.525, 0.975, 0.525, 0.975),
    }[quadrant]
    u0, u1, v0, v1 = bounds
    du = u1 - u0
    dv = v1 - v0
    valid_faces = [f for f in faces if f.is_valid]
    if not valid_faces:
        return

    pts_rt = [bl_to_rt(lp.vert.co) for f in valid_faces for lp in f.loops]
    cx = 0.5 * (min(p.x for p in pts_rt) + max(p.x for p in pts_rt))
    cy = 0.5 * (min(p.y for p in pts_rt) + max(p.y for p in pts_rt))
    cz = 0.5 * (min(p.z for p in pts_rt) + max(p.z for p in pts_rt))
    span_x = max(p.x for p in pts_rt) - min(p.x for p in pts_rt)
    span_y = max(p.y for p in pts_rt) - min(p.y for p in pts_rt)
    span_z = max(p.z for p in pts_rt) - min(p.z for p in pts_rt)

    if proj == "auto":
        if span_z <= min(span_x, span_y) * 1.15:
            mode = "front"
        elif span_y <= min(span_x, span_z) * 1.15:
            mode = "top"
        elif span_x <= min(span_y, span_z) * 1.15:
            mode = "side"
        else:
            mode = "triplanar"
    else:
        mode = proj

    max_s = max(span_x, span_y, span_z, 0.12)
    eff_scale = min(0.76, 0.94 / max_s) if max_s > 0.85 else min(1.05, 0.94 / max_s)

    for f in valid_faces:
        f.normal_update()
        n_rt = bl_to_rt(f.normal)
        ax, ay, az = abs(n_rt.x), abs(n_rt.y), abs(n_rt.z)
        f_mode = mode
        if f_mode == "triplanar":
            if az >= ax and az >= ay:
                f_mode = "front"
            elif ay >= ax:
                f_mode = "top"
            else:
                f_mode = "side"

        for lp in f.loops:
            p = bl_to_rt(lp.vert.co)
            if f_mode == "front":
                su = 0.5 + (p.x - cx) * eff_scale
                sv = 0.5 + (p.y - cy) * eff_scale
            elif f_mode == "top":
                su = 0.5 + (p.x - cx) * eff_scale
                sv = 0.5 + (p.z - cz) * eff_scale
            else:
                su = 0.5 + (p.z - cz) * eff_scale
                sv = 0.5 + (p.y - cy) * eff_scale
            su = min(0.995, max(0.005, su))
            sv = min(0.995, max(0.005, sv))
            lp[uv_layer].uv = (u0 + su * du, v0 + sv * dv)


def uv_fuselage_livery(p_rt: Vector, face_cx: float | None = None) -> tuple[float, float]:
    """Non-mirrored 4K fuselage UV: Zone 1 (Port) reads nose->tail, Zone 2 (Stbd) reads tail->nose."""
    cx = p_rt.x if face_cx is None else face_cx
    u_nt = min(0.992, max(0.008, (p_rt.z + 2.86) / 7.72))
    vl = min(1.0, max(0.0, (p_rt.y + 0.54) / 2.15))
    if cx < 0.0:
        return (u_nt, 0.675 + vl * 0.310)
    return (1.0 - u_nt, 0.340 + vl * 0.310)


def uv_wing_livery(abs_x: float, chord_t: float) -> tuple[float, float]:
    u = min(0.992, max(0.008, abs_x / 5.835))
    v = 0.018 + min(1.0, max(0.0, chord_t)) * 0.285
    return (u, v)


def uv_htail_livery(abs_x: float, chord_t: float) -> tuple[float, float]:
    """Clean H-tail UV sampling pearl-white inboard + swept copper/obsidian tip (ZERO fuel cap/wingwalk!)."""
    u = 0.44 + min(1.0, max(0.0, abs_x / 1.99)) * 0.54
    v = 0.018 + min(1.0, max(0.0, chord_t)) * 0.285
    return (u, v)


def uv_pearl_white(_p_rt: Vector, _cx: float = 0.0) -> tuple[float, float]:
    """Clean gleaming pearl-white sample on fuselage atlas."""
    return (0.42, 0.91)


def uv_wheel_pant(
    p_rt: Vector, cz: float, pant_l: float, axle_y: float, pant_h: float
) -> tuple[float, float]:
    """Map wheel pant cleanly onto pearl-white upper + lower obsidian + burnt-copper pinstripe (zero text!)."""
    zf = min(1.0, max(0.0, (p_rt.z - (cz - pant_l * 0.5)) / max(pant_l, 0.1)))
    yf = min(1.0, max(0.0, (p_rt.y - (axle_y - pant_h * 0.42)) / max(pant_h, 0.1)))
    u = 0.36 + zf * 0.10
    v = 0.675 + (0.145 + yf * 0.205) * 0.310
    return (u, v)
