"""Articulated control surfaces, Hartzell 3-blade scimitar propeller, and Whelen LED lights."""

from __future__ import annotations

import math

import bmesh
import bpy
import numpy as np
from _shared.bpy_utils import set_mesh_smooth
from airfoils import DIHEDRAL_RAD, naca_0010_ring, naca_2412_ring, wing_planform
from coords import bl_to_rt, mat_rt_to_bl, rt_to_bl
from mathutils import Matrix, Vector
from mesh_helpers import (
    add_cyl_rt,
    add_loft_rings,
    uv_fuselage_livery,
    uv_htail_livery,
    uv_wing_livery,
)


def build_control_surfaces_prop_lights(
    mats: dict[str, bpy.types.Material],
    nodes: dict[str, bpy.types.Object],
    scene: bpy.types.Scene,
) -> None:
    mat_paint = mats["paint"]
    mat_chrome = mats["chrome"]
    mat_prop_blade = mats["prop_blade"]
    mat_prop_blur = mats["prop_blur"]
    mat_nav_red = mats["nav_red"]
    mat_nav_green = mats["nav_green"]
    mat_nav_white = mats["nav_white"]
    mat_landing = mats["landing"]

    def build_wing_control_surface(
        name: str, sx: float, x0: float, x1: float, c_hinge: float
    ) -> bpy.types.Object:
        x_mid = 0.5 * (x0 + x1)
        ym, zlem, chm, _ = wing_planform(x_mid)
        z_hinge_mid = zlem + chm * c_hinge

        mount_name = f"{name}_Mount"
        ob_mount = bpy.data.objects.new(mount_name, None)
        ob_mount.location = rt_to_bl(sx * x_mid, ym, z_hinge_mid)
        m_rot_rt = Matrix.Rotation(sx * DIHEDRAL_RAD, 4, "Z")
        ob_mount.rotation_euler = mat_rt_to_bl(m_rot_rt).to_euler("XYZ")
        scene.collection.objects.link(ob_mount)

        bm_cs = bmesh.new()
        inv_mount_rt = Matrix.Rotation(-sx * DIHEDRAL_RAD, 4, "Z") @ Matrix.Translation(
            (-sx * x_mid, -ym, -z_hinge_mid)
        )
        fwd_mount_rt = Matrix.Translation((sx * x_mid, ym, z_hinge_mid)) @ Matrix.Rotation(
            sx * DIHEDRAL_RAD, 4, "Z"
        )
        rings = []
        for ax in np.linspace(x0 + 0.006, x1 - 0.006, 12):
            y0, zle, ch, thk = wing_planform(float(ax))
            prof = naca_2412_ring(ch, thk, n_per_side=12, start_t=c_hinge - 0.008, end_t=1.0)
            ring = [inv_mount_rt @ Vector((sx * float(ax), y0 + py, zle + pz)) for (pz, py) in prof]
            if sx < 0:
                ring.reverse()
            rings.append(ring)

        def cs_uv(p_loc: Vector, _cx: float):
            pw = fwd_mount_rt @ p_loc
            ax_w = abs(pw.x)
            _, zle_w, ch_w, _ = wing_planform(ax_w)
            return uv_wing_livery(ax_w, (pw.z - zle_w) / max(ch_w, 0.2))

        add_loft_rings(bm_cs, rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=cs_uv)
        bmesh.ops.remove_doubles(bm_cs, verts=bm_cs.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm_cs, faces=bm_cs.faces)
        mesh_cs = bpy.data.meshes.new(name)
        mesh_cs.materials.append(mat_paint)
        bm_cs.to_mesh(mesh_cs)
        bm_cs.free()
        set_mesh_smooth(mesh_cs, 38.0)
        ob_cs = bpy.data.objects.new(name, mesh_cs)
        ob_cs.parent = ob_mount
        scene.collection.objects.link(ob_cs)
        nodes[name] = ob_cs
        return ob_cs

    build_wing_control_surface("Flap_L", -1.0, 0.86, 3.04, 0.72)
    build_wing_control_surface("Flap_R", 1.0, 0.86, 3.04, 0.72)
    build_wing_control_surface("Aileron_L", -1.0, 3.14, 5.24, 0.73)
    build_wing_control_surface("Aileron_R", 1.0, 3.14, 5.24, 0.73)

    bm_el = bmesh.new()
    el_hinge_y, el_hinge_z = 0.21, 3.86
    for sx in (-1.0, 1.0):
        el_rings = []
        for ax, zle_h, zhi_h, zte_h, thk_h in [
            (0.08, 3.22, 3.86, 4.18, 1.02),
            (0.75, 3.30, 3.86, 4.14, 0.94),
            (1.38, 3.38, 3.86, 4.09, 0.88),
            (1.94, 3.46, 3.86, 4.04, 0.76),
        ]:
            ch_full = zte_h - zle_h
            ht_t = (zhi_h - zle_h) / max(ch_full, 0.2)
            prof = naca_0010_ring(ch_full, thk_h, n_per_side=12, start_t=ht_t - 0.012, end_t=1.0)
            ring = [Vector((sx * ax, py, zle_h + pz - el_hinge_z)) for (pz, py) in prof]
            if sx < 0:
                ring.reverse()
            el_rings.append(ring)
        add_loft_rings(
            bm_el,
            el_rings,
            mat_idx=0,
            cap_start=True,
            cap_end=True,
            uv_fn=lambda p, _cx: uv_htail_livery(abs(p.x), (p.z + el_hinge_z - 3.20) / 1.02),
        )
        for ax_ew in (1.56, 1.88):
            add_cyl_rt(
                bm_el,
                Vector((sx * ax_ew, 0.0, 0.20)),
                Vector((sx * ax_ew, 0.0, 0.31)),
                0.0024,
                0.0012,
                segs=6,
                mat_idx=0,
            )
    bmesh.ops.remove_doubles(bm_el, verts=bm_el.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_el, faces=bm_el.faces)
    mesh_el = bpy.data.meshes.new("Elevator")
    mesh_el.materials.append(mat_paint)
    bm_el.to_mesh(mesh_el)
    bm_el.free()
    set_mesh_smooth(mesh_el, 38.0)
    ob_el = bpy.data.objects.new("Elevator", mesh_el)
    ob_el.location = rt_to_bl(0.0, el_hinge_y, el_hinge_z)
    scene.collection.objects.link(ob_el)
    nodes["Elevator"] = ob_el

    rud_y0, rud_z0 = 0.14, 3.89
    rud_y1, rud_z1 = 1.42, 4.27
    rud_sweep_rad = math.atan2(rud_z1 - rud_z0, rud_y1 - rud_y0)
    ob_rud_mount = bpy.data.objects.new("Rudder_Mount", None)
    ob_rud_mount.location = rt_to_bl(0.0, rud_y0, rud_z0)
    ob_rud_mount.rotation_euler = mat_rt_to_bl(Matrix.Rotation(rud_sweep_rad, 4, "X")).to_euler(
        "XYZ"
    )
    scene.collection.objects.link(ob_rud_mount)

    inv_rud_rt = Matrix.Rotation(-rud_sweep_rad, 4, "X") @ Matrix.Translation(
        (0.0, -rud_y0, -rud_z0)
    )
    fwd_rud_rt = Matrix.Translation((0.0, rud_y0, rud_z0)) @ Matrix.Rotation(rud_sweep_rad, 4, "X")
    bm_rud = bmesh.new()
    rud_stations = [
        (0.00, 3.06, 3.86, 4.18, 0.72),
        (0.14, 3.10, 3.89, 4.25, 0.84),
        (0.38, 3.18, 3.96, 4.33, 0.92),
        (0.66, 3.44, 4.05, 4.43, 0.96),
        (0.92, 3.64, 4.13, 4.52, 0.94),
        (1.18, 3.83, 4.20, 4.60, 0.88),
        (1.415, 3.99, 4.27, 4.68, 0.80),
    ]
    rud_rings = []
    for y_s, zle_s, zhi_s, zte_s, thk_s in rud_stations:
        ch_full = zte_s - zle_s
        st_t = max(0.35, (zhi_s - zle_s) / max(ch_full, 0.2) - 0.015)
        prof = naca_0010_ring(ch_full, thk_s, n_per_side=12, start_t=st_t, end_t=1.0)
        rud_rings.append([inv_rud_rt @ Vector((px, y_s, zle_s + pz)) for (pz, px) in prof])
    add_loft_rings(
        bm_rud,
        rud_rings,
        mat_idx=0,
        cap_start=True,
        cap_end=True,
        uv_fn=lambda p, cx: uv_fuselage_livery(
            fwd_rud_rt @ p, (fwd_rud_rt @ Vector((cx, 0.0, 0.0))).x
        ),
    )
    horn_rings = []
    for y_h, zle_h, zte_h, thk_h in [
        (1.422, 3.995, 4.685, 0.80),
        (1.475, 4.045, 4.712, 0.72),
        (1.525, 4.115, 4.732, 0.50),
        (1.555, 4.205, 4.740, 0.20),
    ]:
        prof = naca_0010_ring(zte_h - zle_h, thk_h, n_per_side=14, start_t=0.0, end_t=1.0)
        horn_rings.append([inv_rud_rt @ Vector((px, y_h, zle_h + pz)) for (pz, px) in prof])
    add_loft_rings(
        bm_rud,
        horn_rings,
        mat_idx=0,
        cap_start=True,
        cap_end=True,
        uv_fn=lambda p, cx: uv_fuselage_livery(
            fwd_rud_rt @ p, (fwd_rud_rt @ Vector((cx, 0.0, 0.0))).x
        ),
    )

    bmesh.ops.remove_doubles(bm_rud, verts=bm_rud.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_rud, faces=bm_rud.faces)
    mesh_rud = bpy.data.meshes.new("Rudder")
    mesh_rud.materials.append(mat_paint)
    bm_rud.to_mesh(mesh_rud)
    bm_rud.free()
    set_mesh_smooth(mesh_rud, 38.0)
    ob_rud = bpy.data.objects.new("Rudder", mesh_rud)
    ob_rud.parent = ob_rud_mount
    scene.collection.objects.link(ob_rud)
    nodes["Rudder"] = ob_rud

    PROP_Y = 0.02
    PROP_Z = -2.78

    bm_prop = bmesh.new()
    sp_rings = []
    for k_z in range(22):
        t = k_z / 21.0
        zl = 0.018 - 0.358 * t
        r = max(0.003, 0.214 * math.sqrt(max(0.0, 1.0 - (t**1.68))))
        sp_rings.append(
            [
                Vector((math.cos(2 * math.pi * j / 40) * r, math.sin(2 * math.pi * j / 40) * r, zl))
                for j in range(40)
            ]
        )
    add_loft_rings(bm_prop, sp_rings, mat_idx=0, cap_start=True, cap_end=True)
    add_cyl_rt(
        bm_prop,
        Vector((0.0, 0.0, 0.014)),
        Vector((0.0, 0.0, 0.026)),
        0.215,
        0.213,
        segs=40,
        mat_idx=0,
    )
    for b_idx in range(3):
        az = b_idx * (2.0 * math.pi / 3.0) + math.radians(28.0)
        ca, sa = math.cos(az), math.sin(az)
        add_cyl_rt(
            bm_prop,
            Vector((ca * 0.14, sa * 0.14, -0.056)),
            Vector((ca * 0.216, sa * 0.216, -0.056)),
            0.045,
            0.036,
            segs=20,
            mat_idx=0,
        )

    for b_idx in range(3):
        az = b_idx * (2.0 * math.pi / 3.0) + math.radians(28.0)
        ca, sa = math.cos(az), math.sin(az)
        blade_stations = [
            (0.15, 0.068, 0.36, 41.0, 0.000),
            (0.24, 0.122, 0.24, 34.5, 0.014),
            (0.38, 0.162, 0.15, 27.5, 0.032),
            (0.56, 0.160, 0.10, 21.5, 0.028),
            (0.74, 0.136, 0.08, 17.0, 0.006),
            (0.88, 0.104, 0.065, 14.5, -0.024),
            (0.95, 0.072, 0.055, 13.0, -0.042),
            (0.990, 0.030, 0.042, 12.0, -0.054),
        ]
        rings_b = []
        for r_b, ch_b, thk_b, pitch_d, swp in blade_stations:
            prof = naca_0010_ring(ch_b, thk_b / 0.10, n_per_side=14)
            pr = math.radians(pitch_d)
            cp, sp_s = math.cos(pr), math.sin(pr)
            ring = []
            for pz_c, py_c in prof:
                lc = pz_c - ch_b * 0.35
                tang = lc * cp - py_c * sp_s + swp
                axial = -(lc * sp_s + py_c * cp) - 0.056
                ring.append(Vector((r_b * ca - tang * sa, r_b * sa + tang * ca, axial)))
            rings_b.append(ring)
        add_loft_rings(bm_prop, rings_b, mat_idx=1, cap_start=True, cap_end=True)

    bmesh.ops.remove_doubles(bm_prop, verts=bm_prop.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_prop, faces=bm_prop.faces)
    mesh_prop = bpy.data.meshes.new("Prop_Hub")
    for m in (mat_chrome, mat_prop_blade):
        mesh_prop.materials.append(m)
    bm_prop.to_mesh(mesh_prop)
    bm_prop.free()
    set_mesh_smooth(mesh_prop, 42.0)
    ob_prop = bpy.data.objects.new("Prop_Hub", mesh_prop)
    ob_prop.location = rt_to_bl(0.0, PROP_Y, PROP_Z)
    scene.collection.objects.link(ob_prop)
    nodes["Prop_Hub"] = ob_prop

    bm_bd = bmesh.new()
    uv_bd = bm_bd.loops.layers.uv.verify()
    r_in, r_out, n_bd = 0.18, 0.990, 64
    in_verts, out_verts = [], []
    for j in range(n_bd):
        a = 2.0 * math.pi * j / n_bd
        ca, sa = math.cos(a), math.sin(a)
        in_verts.append(bm_bd.verts.new(rt_to_bl(ca * r_in, sa * r_in, 0.0)))
        out_verts.append(bm_bd.verts.new(rt_to_bl(ca * r_out, sa * r_out, 0.0)))
    for j in range(n_bd):
        jn = (j + 1) % n_bd
        f = bm_bd.faces.new((in_verts[j], out_verts[j], out_verts[jn], in_verts[jn]))
        f.material_index = 0
        for lp in f.loops:
            p_rt = bl_to_rt(lp.vert.co)
            lp[uv_bd].uv = (0.5 + (p_rt.x / r_out) * 0.5, 0.5 + (p_rt.y / r_out) * 0.5)
    bmesh.ops.recalc_face_normals(bm_bd, faces=bm_bd.faces)
    mesh_bd = bpy.data.meshes.new("Prop_BlurDisk")
    mesh_bd.materials.append(mat_prop_blur)
    bm_bd.to_mesh(mesh_bd)
    bm_bd.free()
    set_mesh_smooth(mesh_bd, 60.0)
    ob_bd = bpy.data.objects.new("Prop_BlurDisk", mesh_bd)
    ob_bd.location = rt_to_bl(0.0, PROP_Y, PROP_Z - 0.056)
    scene.collection.objects.link(ob_bd)
    nodes["Prop_BlurDisk"] = ob_bd

    def build_light_lens(
        name: str, pos_rt: Vector, sx_l: float, sy_l: float, sz_l: float, mat: bpy.types.Material
    ) -> bpy.types.Object:
        bm_l = bmesh.new()
        ret = bmesh.ops.create_icosphere(bm_l, subdivisions=2, radius=1.0)
        for v in ret["verts"]:
            v.co = rt_to_bl(v.co.x * sx_l, v.co.y * sy_l, v.co.z * sz_l)
        mesh_l = bpy.data.meshes.new(name)
        mesh_l.materials.append(mat)
        bm_l.to_mesh(mesh_l)
        bm_l.free()
        set_mesh_smooth(mesh_l, 60.0)
        ob_l = bpy.data.objects.new(name, mesh_l)
        ob_l.location = rt_to_bl(pos_rt.x, pos_rt.y, pos_rt.z)
        scene.collection.objects.link(ob_l)
        nodes[name] = ob_l
        return ob_l

    y_wt, zle_wt, _, _ = wing_planform(5.54)
    build_light_lens(
        "NavLight_Port",
        Vector((-5.71, y_wt + 0.028, zle_wt + 0.145)),
        0.024,
        0.014,
        0.090,
        mat_nav_red,
    )
    build_light_lens(
        "NavLight_Stbd",
        Vector((5.71, y_wt + 0.028, zle_wt + 0.145)),
        0.024,
        0.014,
        0.090,
        mat_nav_green,
    )
    build_light_lens(
        "NavLight_Tail", Vector((0.0, 0.115, 4.35)), 0.018, 0.018, 0.030, mat_nav_white
    )

    y_ll, zle_ll, _, _ = wing_planform(5.36)
    build_light_lens(
        "LandingLight_L",
        Vector((-5.36, y_ll + 0.006, zle_ll + 0.004)),
        0.084,
        0.015,
        0.018,
        mat_landing,
    )
    build_light_lens(
        "LandingLight_R",
        Vector((5.36, y_ll + 0.006, zle_ll + 0.004)),
        0.084,
        0.015,
        0.018,
        mat_landing,
    )
