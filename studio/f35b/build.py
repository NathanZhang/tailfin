"""Import the FlightGear F-35B Lightning II (GPLv3, FlightGear UK / pjedvaj),
convert it into Tailfin coordinates with STOVL/control/gear/cockpit pivots,
export a Draco-compressed GLB, and render the exterior cover.

Run with Blender:
  blender -b --python studio/f35b/build.py -- /path/to/FGMEMBERS-F-35B/Models
"""

from collections import deque
import json
import math
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from f35.cockpit import build_cockpit

SOURCE_DIR = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
OUTPUT = Path(__file__).resolve().parents[2] / "public/assets/aircraft/f-35b"
SCRATCH_PREVIEW = (
    Path(sys.argv[sys.argv.index("--") + 2]).resolve()
    if len(sys.argv) > sys.argv.index("--") + 2
    else None
)

# Shift longitudinal midpoint so aircraft center sits near origin in Tailfin.
# F-35B.ac fuselage spans roughly FG x in [-7.74, +7.90], midpoint ~ +0.08 m.
FG_X_OFFSET = 0.08
FG_Z_OFFSET = -0.30


def ac_to_fg(v):
    """AC3D (x=aft, y=up, z=-right) -> FlightGear (x=aft, y=right, z=up)."""
    return Vector((v[0], -v[2], v[1]))


def fg_to_bl(v):
    """FlightGear (x=aft, y=right, z=up) -> Blender Tailfin (x=right, y=forward, z=up)."""
    return Vector((v[1], -(v[0] - FG_X_OFFSET), v[2] + FG_Z_OFFSET))


def fg_dir_to_bl(d):
    """Pure directional transform FlightGear -> Blender (det = +1)."""
    return Vector((d[1], -d[0], d[2]))


def ac_to_bl(v):
    return fg_to_bl(ac_to_fg(v))


def parse_ac3d(filepath):
    """Parse an AC3D (.ac) file into a flat list of mesh dicts in FG world space."""
    lines = Path(filepath).read_text(errors="ignore").splitlines()
    materials = []
    idx = 0
    n = len(lines)

    while idx < n:
        line = lines[idx].strip()
        if line.startswith("MATERIAL "):
            # MATERIAL "name" rgb r g b amb r g b emis r g b spec r g b shi s trans t
            parts = line.split()
            name = line.split('"')[1]
            rgb = [float(parts[parts.index("rgb") + 1 + k]) for k in range(3)]
            emis = [float(parts[parts.index("emis") + 1 + k]) for k in range(3)]
            trans = float(parts[parts.index("trans") + 1]) if "trans" in parts else 0.0
            materials.append({"name": name, "rgb": rgb, "emis": emis, "trans": trans})
            idx += 1
        elif line.startswith("OBJECT "):
            break
        else:
            idx += 1

    objects = []

    def read_object(parent_mat):
        nonlocal idx
        idx += 1
        name = "unnamed"
        texture = None
        loc = Vector((0.0, 0.0, 0.0))
        rot = Matrix.Identity(3)
        verts = []
        faces = []
        kids = 0

        while idx < n:
            line = lines[idx].strip()
            if line.startswith("name "):
                name = line.split('"')[1]
                idx += 1
            elif line.startswith("texture "):
                texture = line.split('"')[1]
                idx += 1
            elif line.startswith("loc "):
                p = line.split()
                loc = Vector((float(p[1]), float(p[2]), float(p[3])))
                idx += 1
            elif line.startswith("rot "):
                p = [float(x) for x in line.split()[1:10]]
                rot = Matrix((p[0:3], p[3:6], p[6:9]))
                idx += 1
            elif line.startswith("numvert "):
                nv = int(line.split()[1])
                idx += 1
                for _ in range(nv):
                    p = lines[idx].strip().split()
                    verts.append(Vector((float(p[0]), float(p[1]), float(p[2]))))
                    idx += 1
            elif line.startswith("numsurf "):
                ns = int(line.split()[1])
                idx += 1
                for _ in range(ns):
                    surf_flags = 0
                    mat_idx = 0
                    refs = []
                    while idx < n:
                        sline = lines[idx].strip()
                        if sline.startswith("SURF "):
                            surf_flags = int(sline.split()[1], 0)
                            idx += 1
                        elif sline.startswith("mat "):
                            mat_idx = int(sline.split()[1])
                            idx += 1
                        elif sline.startswith("refs "):
                            nr = int(sline.split()[1])
                            idx += 1
                            for _ in range(nr):
                                rp = lines[idx].strip().split()
                                refs.append((int(rp[0]), float(rp[1]), float(rp[2])))
                                idx += 1
                            break
                        else:
                            idx += 1
                    # Keep only polygon faces (low 4 bits == 0) with >= 3 unique verts
                    if (surf_flags & 0x0F) == 0 and len(refs) >= 3:
                        faces.append((refs, mat_idx, surf_flags))
            elif line.startswith("kids "):
                kids = int(line.split()[1])
                idx += 1
                break
            else:
                idx += 1

        local_mat = Matrix.Translation(loc) @ rot.to_4x4()
        world_mat = parent_mat @ local_mat

        if verts and faces:
            bl_verts = [ac_to_bl(world_mat @ v) for v in verts]
            objects.append(
                {
                    "name": name,
                    "texture": texture,
                    "verts": bl_verts,
                    "faces": faces,
                    "materials": materials,
                }
            )

        for _ in range(kids):
            if idx < n and lines[idx].strip().startswith("OBJECT "):
                read_object(world_mat)

    while idx < n:
        if lines[idx].strip().startswith("OBJECT "):
            read_object(Matrix.Identity(4))
        else:
            idx += 1

    return objects


def load_image(path, max_size=2048):
    img = bpy.data.images.load(str(path), check_existing=True)
    if img.size[0] > max_size or img.size[1] > max_size:
        scale = max_size / max(img.size[0], img.size[1])
        img.scale(int(img.size[0] * scale), int(img.size[1] * scale))
    img.pack()
    return img


def make_material(
    name,
    image=None,
    base_color=(0.35, 0.37, 0.40, 1.0),
    metallic=0.25,
    roughness=0.52,
    alpha=1.0,
    emission_image=None,
    emission_color=None,
    emission_strength=0.0,
    double_sided=False,
):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    if alpha < 0.999:
        mat.blend_method = "BLEND"

    if image is not None:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = image
        links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    if emission_image is not None and emission_strength > 0:
        etex = nodes.new("ShaderNodeTexImage")
        etex.image = emission_image
        links.new(etex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    elif emission_color is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = emission_color
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    return mat


def build_mesh_object(name, entries, material):
    """Build a single clean triangulated Blender mesh from one or more AC3D object dicts."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    for entry in entries:
        v_map = [bm.verts.new(co) for co in entry["verts"]]
        for refs, _mat_idx, _flags in entry["faces"]:
            # Deduplicate consecutive identical vertex indices
            clean = []
            seen = set()
            for vi, u, v in refs:
                if vi not in seen:
                    seen.add(vi)
                    clean.append((vi, u, v))
            if len(clean) < 3:
                continue
            try:
                face = bm.faces.new([v_map[vi] for vi, _, _ in clean])
                face.smooth = True
                for loop, (_, u, v) in zip(face.loops, clean, strict=True):
                    loop[uv_layer].uv = (u, v)
            except ValueError:
                # Duplicate face; skip
                continue

    # Triangulate and remove degenerate / zero-area faces so normals are always finite unit vectors
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.faces.ensure_lookup_table()
    bad_faces = [f for f in bm.faces if f.calc_area() < 1e-10]
    if bad_faces:
        bmesh.ops.delete(bm, geom=bad_faces, context="FACES")

    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(material)

    # Edge split at 38 degrees gives crisp stealth chines + smooth fuselage curves
    mod = obj.modifiers.new("EdgeSplit", "EDGE_SPLIT")
    mod.split_angle = math.radians(38.0)
    mod.use_edge_angle = True
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

    return obj


def group(name, parent=None, location=(0, 0, 0), matrix_world=None):
    node = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(node)
    if parent is not None:
        node.parent = parent
    if matrix_world is not None:
        node.matrix_world = matrix_world
    else:
        node.location = location
    return node


def make_pivot(name, parent, center_fg, axis_fg):
    """Create a pivot Empty at center_fg whose local +X axis aligns with axis_fg."""
    origin = fg_to_bl(Vector(center_fg))
    u = fg_dir_to_bl(Vector(axis_fg)).normalized()
    ref = Vector((0, 0, 1)) if abs(u.z) < 0.9 else Vector((0, 1, 0))
    v = ref.cross(u).normalized()
    w = u.cross(v).normalized()
    rot = Matrix(((u.x, v.x, w.x, 0), (u.y, v.y, w.y, 0), (u.z, v.z, w.z, 0), (0, 0, 0, 1)))
    mat = Matrix.Translation(origin) @ rot
    return group(name, parent=parent, matrix_world=mat)


def attach_to_pivot(obj, pivot):
    """Reparent mesh object to pivot while keeping its world-space vertex positions intact."""
    inv = pivot.matrix_world.inverted()
    obj.data.transform(inv @ obj.matrix_world)
    obj.parent = pivot
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.matrix_basis = Matrix.Identity(4)


def credit_glb(path, extras):
    data = path.read_bytes()
    length, _ = struct.unpack_from("<II", data, 12)
    document = json.loads(data[20 : 20 + length])
    document["asset"]["extras"] = extras
    content = json.dumps(document, separators=(",", ":")).encode()
    content += b" " * (-len(content) % 4)
    body = struct.pack("<I4s", len(content), b"JSON") + content + data[20 + length :]
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body)


def point(object_, target):
    object_.rotation_euler = (Vector(target) - object_.location).to_track_quat("-Z", "Y").to_euler()


def light(name, position, color, energy, size):
    data = bpy.data.lights.new(name, "AREA")
    data.color, data.energy, data.shape, data.size = color, energy, "DISK", size
    object_ = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(object_)
    object_.location = position
    point(object_, (0, 0, 0))


def regrade_airframe_texture(img):
    """Match F-35C stealth grey finish (~0.32 sRGB) from the lighter FlightGear livery."""
    w, h = img.size
    arr = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    scale = np.array([0.529, 0.526, 0.518], dtype=np.float32)
    arr[:, :, :3] = np.clip(arr[:, :, :3] * scale, 0.0, 1.0)
    img.pixels.foreach_set(arr.ravel())
    img.pack()


def remove_nose_pitot(obj):
    """Strip the external flight-test nose pitot boom components forward of Y = 7.0 m."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    visited = set()
    verts_to_delete = []
    for v in bm.verts:
        if v.index in visited:
            continue
        comp = []
        q = deque([v])
        visited.add(v.index)
        while q:
            cur = q.popleft()
            comp.append(cur)
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if ov.index not in visited:
                    visited.add(ov.index)
                    q.append(ov)
        if min(p.co.y for p in comp) > 7.0:
            verts_to_delete.extend(comp)
    if verts_to_delete:
        bmesh.ops.delete(bm, geom=verts_to_delete, context="VERTS")
        bm.to_mesh(obj.data)
        obj.data.update()
    bm.free()


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    # Load textures
    livery_img = load_image(SOURCE_DIR / "Liveries/VMFAT501.png", max_size=2048)
    regrade_airframe_texture(livery_img)
    engine_img = load_image(SOURCE_DIR / "Liveries/Engine.png", max_size=1024)
    gear_img = load_image(SOURCE_DIR / "Liveries/Gear.png", max_size=1024)

    mat_airframe = make_material(
        "F35B_Airframe", image=livery_img, metallic=0.40, roughness=0.54, double_sided=True
    )
    mat_canopy = make_material(
        "F35B_Canopy",
        base_color=(1.0, 0.459811, 0.083121, 1.0),
        metallic=1.0,
        roughness=0.0,
        alpha=0.65,
        double_sided=True,
    )
    mat_eots = make_material(
        "F35B_EOTS",
        base_color=(0.08, 0.14, 0.16, 1.0),
        metallic=0.4,
        roughness=0.08,
        alpha=0.65,
    )
    mat_engine = make_material(
        "F35B_Engine", image=engine_img, metallic=0.72, roughness=0.34, double_sided=True
    )
    mat_reheat = make_material(
        "F35B_Reheat",
        base_color=(0.18, 0.14, 0.12, 1.0),
        metallic=0.5,
        roughness=0.4,
        emission_color=(1.0, 0.42, 0.08, 1.0),
        emission_strength=0.6,
        double_sided=True,
    )
    mat_gear = make_material(
        "F35B_Gear", image=gear_img, metallic=0.30, roughness=0.46, double_sided=True
    )

    # Parse AC3D models
    ext_by_name = {o["name"]: o for o in parse_ac3d(SOURCE_DIR / "F-35B.ac")}
    engine_by_name = {o["name"]: o for o in parse_ac3d(SOURCE_DIR / "Engine.ac")}
    gear_by_name = {o["name"]: o for o in parse_ac3d(SOURCE_DIR / "Gear.ac")}

    airframe = group("Airframe")

    # Pilot eye anchor (FlightGear view: x_fg=-4.70, y_fg=0, z_fg=1.15 -> tuned slightly forward/down for panoramic MFD view)
    eye = group("Pilot_Eye_Anchor", parent=airframe)
    eye.location = fg_to_bl(Vector((-4.82, 0.0, 1.12)))

    # Static fuselage parts (excluding pylons & animated doors/surfaces)
    static_ext_names = [
        "fuselage",
        "arch",
        "box",
        "case",
        "intake",
        "tail",
        "antennas",
        "fuel top",
        "fuel box",
        "fuel intake",
        "fuel lever",
        "door bayLI",
        "door bayLO",
        "door bayRI",
        "door bayRO",
        "lights",
    ]
    fuselage_obj = build_mesh_object(
        "F35B_Airframe",
        [ext_by_name[k] for k in static_ext_names if k in ext_by_name],
        mat_airframe,
    )
    remove_nose_pitot(fuselage_obj)
    attach_to_pivot(fuselage_obj, airframe)

    if "eots" in ext_by_name:
        eots_obj = build_mesh_object("SensorGlass", [ext_by_name["eots"]], mat_eots)
        attach_to_pivot(eots_obj, airframe)

    if "canopy" in ext_by_name:
        canopy_obj = build_mesh_object("Canopy", [ext_by_name["canopy"]], mat_canopy)
        attach_to_pivot(canopy_obj, airframe)

    if "engine" in engine_by_name:
        eng_static = build_mesh_object("EngineDuct", [engine_by_name["engine"]], mat_engine)
        attach_to_pivot(eng_static, airframe)

    build_cockpit(airframe, eye, stovl=True)

    # --- STOVL / VTOL Mechanisms (exact hinge axes from F-35B.xml & Engine.xml) ---
    def add_hinged(pivot_name, mesh_name, source_dict, key, p1, p2, mat):
        if key not in source_dict:
            return None
        axis = Vector(p2) - Vector(p1)
        piv = make_pivot(pivot_name, airframe, p1, axis)
        obj = build_mesh_object(mesh_name, [source_dict[key]], mat)
        attach_to_pivot(obj, piv)
        return piv

    # Lift fan rotor (spins around vertical Z axis in FG)
    if "fan" in ext_by_name:
        piv_fan = make_pivot("Rotor_LiftFan", airframe, (-2.9674, 0.0, 1.3679), (0, 0, 1))
        attach_to_pivot(
            build_mesh_object("LiftFanBlades", [ext_by_name["fan"]], mat_airframe), piv_fan
        )

    # Lift fan top & bottom doors, auxiliary intake doors, rear engine doors, roll-post thrusters
    add_hinged(
        "Pivot_DoorFanTop",
        "DoorFanTop",
        ext_by_name,
        "door fan",
        (-1.97, -0.49, 1.33),
        (-1.97, 0.49, 1.33),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorFanL",
        "DoorFanL",
        ext_by_name,
        "door fanL",
        (-3.57, -0.52, -0.33),
        (-1.82, -0.44, -0.74),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorFanR",
        "DoorFanR",
        ext_by_name,
        "door fanR",
        (-3.57, 0.52, -0.33),
        (-1.82, 0.44, -0.74),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorAuxL",
        "DoorAuxL",
        ext_by_name,
        "door topL",
        (-1.11, -0.61, 1.26),
        (-0.07, -0.61, 1.20),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorAuxR",
        "DoorAuxR",
        ext_by_name,
        "door topR",
        (-1.11, 0.61, 1.26),
        (-0.07, 0.61, 1.20),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorEngineL",
        "DoorEngineL",
        ext_by_name,
        "door engineL",
        (3.68, -0.64, -0.38),
        (5.47, -0.68, -0.07),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorEngineR",
        "DoorEngineR",
        ext_by_name,
        "door engineR",
        (3.68, 0.64, -0.38),
        (5.47, 0.68, -0.07),
        mat_airframe,
    )
    add_hinged(
        "Pivot_ThrusterL",
        "ThrusterL",
        ext_by_name,
        "thrusterL",
        (1.74, -3.00, 0.47),
        (2.35, -3.00, 0.47),
        mat_airframe,
    )
    add_hinged(
        "Pivot_ThrusterR",
        "ThrusterR",
        ext_by_name,
        "thrusterR",
        (1.74, 3.00, 0.47),
        (2.35, 3.00, 0.47),
        mat_airframe,
    )

    # 3-Bearing Swivel Nozzle (pitches down 95 deg around FG (4.5, 0, 0), axis (0, 1, 0))
    piv_nozzle = make_pivot("Pivot_NozzleSwivel", airframe, (4.5, 0.0, 0.0), (0, 1, 0))
    nozzle_parts = [v for k, v in engine_by_name.items() if k.startswith("Nozzle")]
    if nozzle_parts:
        attach_to_pivot(build_mesh_object("NozzleAssembly", nozzle_parts, mat_engine), piv_nozzle)
    if "ReheatL" in engine_by_name:
        attach_to_pivot(
            build_mesh_object("NozzleReheat", [engine_by_name["ReheatL"]], mat_reheat), piv_nozzle
        )

    # --- Control Surfaces ---
    add_hinged(
        "Pivot_FlaperonL",
        "FlaperonL",
        ext_by_name,
        "flaperonL",
        (3.55, -1.79, 0.47),
        (2.92, -4.85, 0.51),
        mat_airframe,
    )
    add_hinged(
        "Pivot_FlaperonR",
        "FlaperonR",
        ext_by_name,
        "flaperonR",
        (3.55, 1.79, 0.47),
        (2.92, 4.85, 0.51),
        mat_airframe,
    )
    add_hinged(
        "Pivot_Elevators",
        "Elevators",
        ext_by_name,
        "elevators",
        (6.18, -0.87, 0.32),
        (6.18, 0.87, 0.32),
        mat_airframe,
    )
    add_hinged(
        "Pivot_RudderL",
        "RudderL",
        ext_by_name,
        "rudderL",
        (5.14, -1.30, 0.61),
        (6.08, -2.10, 2.83),
        mat_airframe,
    )
    add_hinged(
        "Pivot_RudderR",
        "RudderR",
        ext_by_name,
        "rudderR",
        (5.14, 1.30, 0.61),
        (6.08, 2.10, 2.83),
        mat_airframe,
    )
    add_hinged(
        "Pivot_SlatL",
        "SlatL",
        ext_by_name,
        "spoilerL",
        (2.70, -5.41, 0.52),
        (0.76, -2.46, 0.51),
        mat_airframe,
    )
    add_hinged(
        "Pivot_SlatR",
        "SlatR",
        ext_by_name,
        "spoilerR",
        (2.70, 5.41, 0.52),
        (0.76, 2.46, 0.51),
        mat_airframe,
    )

    # --- Landing Gear & Gear Doors ---
    add_hinged(
        "Pivot_DoorNoseL",
        "DoorNoseL",
        ext_by_name,
        "doorFL",
        (-5.78, -0.41, -0.16),
        (-3.64, -0.47, -0.36),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorNoseR",
        "DoorNoseR",
        ext_by_name,
        "doorFR",
        (-5.78, 0.41, -0.16),
        (-3.64, 0.47, -0.36),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorMain1L",
        "DoorMain1L",
        ext_by_name,
        "doorB1L",
        (0.36, -2.30, 0.42),
        (1.18, -2.28, 0.41),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorMain2L",
        "DoorMain2L",
        ext_by_name,
        "doorB2L",
        (1.97, -2.26, 0.42),
        (1.18, -2.28, 0.41),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorMain1R",
        "DoorMain1R",
        ext_by_name,
        "doorB1R",
        (0.36, 2.30, 0.42),
        (1.18, 2.28, 0.41),
        mat_airframe,
    )
    add_hinged(
        "Pivot_DoorMain2R",
        "DoorMain2R",
        ext_by_name,
        "doorB2R",
        (1.97, 2.26, 0.42),
        (1.18, 2.28, 0.41),
        mat_airframe,
    )

    # Gear legs (parented to hinge pivots so gear smoothly retracts/extends)
    piv_gear_n = make_pivot("Pivot_GearNose", airframe, (-3.74, 0.0, 0.07), (0, 1, 0))
    attach_to_pivot(
        build_mesh_object(
            "GearNose",
            [
                gear_by_name[k]
                for k in ("wheel.F", "gear1.F", "gear2.F", "gear3.F")
                if k in gear_by_name
            ],
            mat_gear,
        ),
        piv_gear_n,
    )

    piv_gear_l = make_pivot("Pivot_GearMainL", airframe, (1.97, -1.85, 0.15), (0, -1, 0))
    attach_to_pivot(
        build_mesh_object(
            "GearMainL",
            [
                gear_by_name[k]
                for k in ("wheel.L", "gear1.L", "gear2.L", "gear3.L", "gear4.L")
                if k in gear_by_name
            ],
            mat_gear,
        ),
        piv_gear_l,
    )

    piv_gear_r = make_pivot("Pivot_GearMainR", airframe, (1.97, 1.85, 0.15), (0, -1, 0))
    attach_to_pivot(
        build_mesh_object(
            "GearMainR",
            [
                gear_by_name[k]
                for k in ("wheel.R", "gear1.R", "gear2.R", "gear3.R", "gear4.R")
                if k in gear_by_name
            ],
            mat_gear,
        ),
        piv_gear_r,
    )

    # Export Draco-compressed GLB
    path = OUTPUT / "f-35b.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_image_format="AUTO",
        export_vertex_color="ACTIVE",
    )
    credit_glb(
        path,
        {
            "title": "Lockheed Martin F-35B Lightning II",
            "author": "FlightGear UK / pjedvaj (FGMEMBERS/F-35B)",
            "license": "GPL-3.0",
            "source": "https://github.com/FGMEMBERS/F-35B",
        },
    )

    # --- Render hangar.webp (and optional STOVL verification preview) ---
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 960, 540
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.world = bpy.data.worlds.new("Hangar world")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.13, 0.20, 0.33, 1)
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.65
    light("Key", (-10, 12, 15), (1, 0.91, 0.78), 6500, 8)
    light("Fill", (12, -8, 7), (0.6, 0.77, 1), 4200, 9)
    light("Rim", (-3, -14, 8), (0.85, 0.9, 1), 5500, 7)

    camera_data = bpy.data.cameras.new("Cover camera")
    camera = bpy.data.objects.new("Cover camera", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera

    # Hide landing gear for clean in-flight hangar cover
    for gname in ("GearNose", "GearMainL", "GearMainR"):
        if gname in bpy.data.objects:
            bpy.data.objects[gname].hide_render = True

    camera.location = (-16, 12, 7.5)
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 19.0
    point(camera, (0, 0, 0.2))

    with tempfile.TemporaryDirectory() as folder:
        # 1. Hangar exterior cover
        hangar_png = Path(folder) / "hangar.png"
        scene.render.filepath = str(hangar_png)
        bpy.ops.render.render(write_still=True)
        subprocess.run(
            ["cwebp", "-quiet", "-q", "88", str(hangar_png), "-o", str(OUTPUT / "hangar.webp")],
            check=True,
        )

        # 2. Optional STOVL-deployed verification shot
        if SCRATCH_PREVIEW is not None:
            if "Canopy" in bpy.data.objects:
                bpy.data.objects["Canopy"].hide_render = False
            for gname in ("GearNose", "GearMainL", "GearMainR"):
                if gname in bpy.data.objects:
                    bpy.data.objects[gname].hide_render = False
            stovl_angles = {
                "Pivot_DoorFanTop": 80,
                "Pivot_DoorFanL": -100,
                "Pivot_DoorFanR": 100,
                "Pivot_DoorAuxL": 95,
                "Pivot_DoorAuxR": -95,
                "Pivot_DoorEngineL": -90,
                "Pivot_DoorEngineR": 90,
                "Pivot_ThrusterL": -95,
                "Pivot_ThrusterR": 95,
                "Pivot_NozzleSwivel": 95,
                "Pivot_DoorNoseL": -90,
                "Pivot_DoorNoseR": 90,
            }
            for pname, deg in stovl_angles.items():
                if pname in bpy.data.objects:
                    pobj = bpy.data.objects[pname]
                    pobj.matrix_basis = pobj.matrix_basis @ Matrix.Rotation(
                        math.radians(deg), 4, "X"
                    )
            camera.location = (-14, -9, 5.5)
            camera_data.type = "ORTHO"
            camera_data.ortho_scale = 18.5
            point(camera, (0, -0.5, 0.2))
            scene.render.filepath = str(SCRATCH_PREVIEW)
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
