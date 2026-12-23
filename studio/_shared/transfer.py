"""Near-field form factors for moving actors. UV1 and UV2 store visibility and RGB return."""

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from _shared.contact import hemisphere


def bake_transfer(parts, *, radius, samples):
    vertices = []
    normals = []
    colors = []
    faces = []
    for part in parts:
        mesh = part.data
        offset = len(vertices)
        transform = part.matrix_world
        inverse = transform.to_3x3().inverted().transposed()
        vertices.extend(transform @ v.co for v in mesh.vertices)
        normals.extend((inverse @ v.normal).normalized() for v in mesh.vertices)
        faces.extend(tuple(offset + i for i in face.vertices) for face in mesh.loop_triangles)
        colors.extend(p.color[:3] for p in mesh.color_attributes.active_color.data)
    tree = BVHTree.FromPolygons(vertices, faces, all_triangles=True)
    rays = hemisphere(samples)
    pole = Vector((0, 0, 1))
    count = len(vertices)
    hits = np.zeros((count, samples), np.int32)
    coverage = np.zeros_like(hits, dtype=np.float32)
    for i, (vertex, normal) in enumerate(zip(vertices, normals, strict=True)):
        origin = vertex + normal * (radius * 0.0018)
        turn = pole.rotation_difference(normal)
        for j, sample in enumerate(rays):
            direction = turn @ sample
            _, _, triangle, distance = tree.ray_cast(origin, direction, radius)
            if triangle is not None:
                hits[i, j] = triangle
                coverage[i, j] = (1 - distance / radius) ** 2
    access = 1 - coverage.mean(axis=1)
    outgoing = np.array(colors, dtype=np.float32) * access[:, None]
    reflected = outgoing[np.array(faces, np.int32)].mean(axis=1)
    incoming = np.empty((count, 3), np.float32)
    for start in range(0, count, 8192):
        block = slice(start, start + 8192)
        incoming[block] = np.einsum("ij,ijk->ik", coverage[block], reflected[hits[block]]) / samples

    start = 0
    for part in parts:
        mesh = part.data
        indices = np.empty(len(mesh.loops), np.int32)
        mesh.loops.foreach_get("vertex_index", indices)
        indices += start
        r, g, b = np.sqrt(np.clip(incoming[indices], 0, 1)).T
        for name, u, v in [("AccessRed", access[indices], r), ("GreenBlue", g, b)]:
            layer = mesh.uv_layers.new(name=name)
            layer.uv.foreach_set("vector", np.stack([u, 1 - v], axis=-1).ravel())
        mesh.uv_layers.active_index = 0
        mesh.uv_layers[0].active_render = True
        start += len(mesh.vertices)
    print(
        "Local transfer",
        count,
        "vertices",
        samples,
        "samples",
        "visible",
        float(access.mean()),
        "return",
        incoming.mean(axis=0),
    )
