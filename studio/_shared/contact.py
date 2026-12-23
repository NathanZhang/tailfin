"""Short-range baked contact shading in the resting pose of each assembly."""

from math import cos, pi, sin, sqrt

from mathutils import Vector
from mathutils.bvhtree import BVHTree


def hemisphere(count):
    vectors = []
    for i in range(count):
        theta = i * pi * (3 - sqrt(5))
        radius = sqrt((i + 0.5) / count)
        vectors.append(
            Vector((radius * cos(theta), radius * sin(theta), sqrt(1 - radius * radius)))
        )
    return vectors


def bake(parts, radius, strength, samples, *, multiply=False):
    vertices = []
    faces = []
    for obj in parts:
        offset = len(vertices)
        vertices.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
        faces.extend(tuple(offset + i for i in face.vertices) for face in obj.data.loop_triangles)
    tree = BVHTree.FromPolygons(vertices, faces, all_triangles=True)
    rays = hemisphere(samples)
    pole = Vector((0, 0, 1))
    for obj in parts:
        mesh = obj.data
        normals = obj.matrix_world.to_3x3().inverted().transposed()
        shade = mesh.color_attributes.active_color if multiply else None
        if shade is None:
            shade = mesh.color_attributes.new(name="Occlusion", type="BYTE_COLOR", domain="POINT")
        mesh.color_attributes.active_color_index = 0
        frame = [
            (obj.matrix_world @ vertex.co, (normals @ vertex.normal).normalized())
            for vertex in mesh.vertices
        ]
        for index, (position, normal) in enumerate(frame):
            origin = position + normal * (radius * 0.003)
            rotation = pole.rotation_difference(normal)
            blocked = 0.0
            for ray in rays:
                distance = tree.ray_cast(origin, rotation @ ray, radius)[3]
                if distance is not None:
                    blocked += (1 - distance / radius) ** 2
            factor = 1 - strength * blocked / samples
            point = shade.data[index]
            if multiply:
                r, g, b, a = point.color
                point.color = (r * factor, g * factor, b * factor, a)
            else:
                point.color = (factor, factor, factor, 1)
