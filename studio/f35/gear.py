"""Split the F-35C GearDown mesh into articulated gear leg and door pivots.

Preserves original vertex positions, normals, UVs, and materials from GearDown
while parenting each sub-assembly under an empty Pivot_* node whose local +X
axis is the hinge axis.
"""

from mathutils import Matrix, Vector

import bpy


def _make_pivot(name, parent, origin, axis, aim=None):
    """Create a pivot Empty at origin whose local +X axis aligns with axis.

    If aim is provided, local +Y aligns with the component of aim orthogonal to axis.
    """
    u = Vector(axis).normalized()
    if aim is not None:
        v = Vector(aim) - u * Vector(aim).dot(u)
        v.normalize()
        w = u.cross(v).normalized()
    else:
        ref = Vector((0, 0, 1)) if abs(u.z) < 0.9 else Vector((0, 1, 0))
        v = ref.cross(u).normalized()
        w = u.cross(v).normalized()
    rot = Matrix(((u.x, v.x, w.x, 0), (u.y, v.y, w.y, 0), (u.z, v.z, w.z, 0), (0, 0, 0, 1)))
    mat = Matrix.Translation(Vector(origin)) @ rot
    node = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(node)
    node.parent = parent
    node.matrix_world = mat
    return node


def _attach_to_pivot(obj, pivot):
    """Reparent mesh object to pivot while keeping world-space vertex positions intact."""
    inv = pivot.matrix_world.inverted()
    obj.data.transform(inv @ obj.matrix_world)
    obj.parent = pivot
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.matrix_basis = Matrix.Identity(4)


def _partition_gear_polygons(gear_down):
    """Group GearDown polygons into door and leg buckets by 2mm spatial connectivity."""
    mesh = gear_down.data
    mat = gear_down.matrix_world
    world_co = [mat @ v.co for v in mesh.vertices]

    parent = list(range(len(mesh.vertices)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    cell_rep = {}
    scale = 500.0  # 2mm quantization
    for i, p in enumerate(world_co):
        ck = (int(round(p.x * scale)), int(round(p.y * scale)), int(round(p.z * scale)))
        if ck in cell_rep:
            union(i, cell_rep[ck])
        else:
            cell_rep[ck] = i

    for poly in mesh.polygons:
        v0 = poly.vertices[0]
        for vi in poly.vertices[1:]:
            union(v0, vi)

    comp_polys = {}
    for pi, poly in enumerate(mesh.polygons):
        comp_polys.setdefault(find(poly.vertices[0]), []).append(pi)

    def classify(polys):
        pts = [world_co[vi] for pi in polys for vi in mesh.polygons[pi].vertices]
        mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        ctr = (mn + mx) * 0.5

        if ctr.y > 1.0:
            if (mx.x - mn.x) > 0.5 and mn.y > 2.4 and mx.y < 3.55:
                return "DoorNoseAft"
            if mx.x < -0.18 and mn.y > 3.55 and mn.z > -1.28:
                return "DoorNoseL"
            if mn.x > 0.18 and mn.y > 3.55 and mn.z > -1.28:
                return "DoorNoseR"
            if mn.y < 3.35 and mx.y < 3.58 and mn.z > -1.45:
                return "GearNoseBrace"
            return "GearNose"

        if ctr.x < 0:
            if mn.y > -1.60 and mn.z > -0.75 and mx.y > -0.50:
                return "DoorMain1L"
            if mx.x < -2.10 and mn.z > -1.10 and mx.z > -0.50:
                return "DoorMain2L"
            return "GearMainL"

        if mn.y > -1.60 and mn.z > -0.75 and mx.y > -0.50:
            return "DoorMain1R"
        if mn.x > 2.10 and mn.z > -1.10 and mx.z > -0.50:
            return "DoorMain2R"
        return "GearMainR"

    buckets = {}
    for polys in comp_polys.values():
        buckets.setdefault(classify(polys), []).extend(polys)
    return buckets


def _extract_submesh(src_obj, name, poly_indices):
    """Create a new mesh object containing only the selected polygons, preserving UVs and normals."""
    src_mesh = src_obj.data
    new_mesh = src_mesh.copy()
    new_mesh.name = name

    keep = set(poly_indices)
    new_obj = bpy.data.objects.new(name, new_mesh)
    bpy.context.scene.collection.objects.link(new_obj)
    new_obj.matrix_world = src_obj.matrix_world.copy()

    # Delete unselected polygons via bmesh to preserve UV layers, materials, and split normals
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(new_mesh)
    bm.faces.ensure_lookup_table()
    to_del = [f for i, f in enumerate(bm.faces) if i not in keep]
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")
    # Remove any orphaned vertices left after deleting faces
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(new_mesh)
    bm.free()
    new_mesh.update()
    return new_obj


def rig_f35c_gear(airframe):
    """Replace static GearDown with articulated Pivot_Door* and Pivot_Gear* hierarchies."""
    gear_down = bpy.data.objects.get("GearDown")
    if gear_down is None:
        return
    landing_light = bpy.data.objects.get("LandingLight")

    buckets = _partition_gear_polygons(gear_down)

    # Door hinge lines in Blender Tailfin space (X=right, Y=forward, Z=up):
    # - Nose L/R doors hinge along the outer nose bay rims (open at rest in GearDown).
    # - Nose aft door hinges along the aft edge of the nose bay (open at rest in GearDown).
    # - Main forward doors (1L/1R) hinge along the outboard main bay rim (closed at rest in GearDown).
    # - Main aft doors (2L/2R) hinge along the outboard aft bay rim (open at rest in GearDown).
    door_specs = [
        ("Pivot_DoorNoseL", "DoorNoseL", (-0.365, 3.60, -0.88), (-0.300, 5.88, -0.72)),
        ("Pivot_DoorNoseR", "DoorNoseR", (0.365, 3.60, -0.88), (0.300, 5.88, -0.72)),
        ("Pivot_DoorNoseAft", "DoorNoseAft", (-0.30, 2.57, -0.96), (0.30, 2.57, -0.96)),
        ("Pivot_DoorMain1L", "DoorMain1L", (-2.110, -1.180, -0.448), (-2.110, -0.372, -0.202)),
        ("Pivot_DoorMain1R", "DoorMain1R", (2.110, -1.180, -0.448), (2.110, -0.372, -0.202)),
        ("Pivot_DoorMain2L", "DoorMain2L", (-2.223, -2.259, -0.391), (-2.237, -1.526, -0.357)),
        ("Pivot_DoorMain2R", "DoorMain2R", (2.223, -2.259, -0.391), (2.237, -1.526, -0.357)),
    ]

    for piv_name, mesh_name, p0, p1 in door_specs:
        polys = buckets.get(mesh_name)
        if not polys:
            continue
        origin = (Vector(p0) + Vector(p1)) * 0.5
        axis = Vector(p1) - Vector(p0)
        piv = _make_pivot(piv_name, airframe, origin, axis)
        sub = _extract_submesh(gear_down, mesh_name, polys)
        _attach_to_pivot(sub, piv)

    # Gear leg pivots (extended at rest in GearDown):
    # - Nose gear trunnion: swings forward (+X axis = right -> positive angle swings -Z forward to +Y).
    # - Nose aft drag brace: hinged at its aft bay mount, local +Y aimed toward the nose strut lug.
    # - Main gear trunnions: swing forward and inboard into the fuselage wheel wells.
    leg_specs = [
        ("Pivot_GearNose", "GearNose", (0.0, 3.74, -0.58), (1.0, 0.0, 0.0), None),
        ("Pivot_NoseBrace", "GearNoseBrace", (0.0, 2.38, -0.72), (1.0, 0.0, 0.0), (0.0, 1.17, -0.66)),
        ("Pivot_GearMainL", "GearMainL", (-1.85, -2.25, -0.35), (1.0, 0.0, 0.0), None),
        ("Pivot_GearMainR", "GearMainR", (1.85, -2.25, -0.35), (1.0, 0.0, 0.0), None),
    ]

    pivots = {}
    for piv_name, mesh_name, origin, axis, aim in leg_specs:
        polys = buckets.get(mesh_name)
        if not polys:
            continue
        piv = _make_pivot(piv_name, airframe, origin, axis, aim=aim)
        sub = _extract_submesh(gear_down, mesh_name, polys)
        _attach_to_pivot(sub, piv)
        pivots[piv_name] = piv

    if landing_light is not None and "Pivot_GearNose" in pivots:
        _attach_to_pivot(landing_light, pivots["Pivot_GearNose"])

    # Remove the original monolithic GearDown object and its mesh data
    old_mesh = gear_down.data
    bpy.data.objects.remove(gear_down, do_unlink=True)
    if old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)
