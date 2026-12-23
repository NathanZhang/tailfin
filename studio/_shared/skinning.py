"""Metric, Y-forward bind meshes for articulated Blender assets."""

from collections import defaultdict
from functools import cache
from math import cos, floor, pi, sin

import bpy
from mathutils import Vector

X = Vector((1, 0, 0))
Y = Vector((0, 1, 0))
Z = Vector((0, 0, 1))
TAU = 2 * pi


def sat(x):
    return min(1.0, max(0.0, x))


def ease(a, b, value):
    u = sat((value - a) / (b - a))
    return u * u * (3 - 2 * u)


@cache
def color(hex_rgb):
    return Vector(tuple((v / 255) ** 2.2 for v in bytes.fromhex(hex_rgb)))


def spline(keys, t):
    """Cubic section interpolation, including non-uniformly spaced keys."""
    i = next((j for j in range(len(keys) - 2) if keys[j + 1][0] >= t), len(keys) - 2)
    a, b, c, d = keys[max(i - 1, 0)], keys[i], keys[i + 1], keys[min(len(keys) - 1, i + 2)]
    s = c[0] - b[0]
    u = sat((t - b[0]) / s)
    v = 1 - u
    return [
        q * (1 + 2 * u) * v * v
        + r * (1 + 2 * v) * u * u
        + (r - p) * s / (c[0] - a[0]) * u * v * v
        - (w - q) * s / (d[0] - b[0]) * v * u * u
        for p, q, r, w in zip(a[1:], b[1:], c[1:], d[1:], strict=True)
    ]


def blend(a, b, u):
    if u <= 0:
        return a
    if u >= 1:
        return b
    mix = defaultdict(float)
    for bones, f in ((a, 1 - u), (b, u)):
        if isinstance(bones, str):
            mix[bones] += f
        else:
            for name, w in bones.items():
                mix[name] += f * w
    return mix


def skin(bones):
    if isinstance(bones, str):
        return [(bones, 1.0)]
    pairs = sorted(bones.items(), key=lambda v: -v[1])[:4]
    total = sum(w for _, w in pairs if w > 0.002)
    return [(name, w / total) for name, w in pairs if w > 0.002]


def chain(names, t):
    u = sat(t) * (len(names) - 1)
    i = min(len(names) - 2, floor(u))
    return blend(names[i], names[i + 1], u - i)


class Surface:
    def __init__(self, name, roughness, metal=0, two_sided=False):
        self.name = name
        self.points = []
        self.faces = []
        self.colors = []
        self.uv = []
        self.corner_uv = {}
        self.groups = defaultdict(lambda: defaultdict(list))
        mat = self.material = bpy.data.materials.new(name)
        mat.use_nodes = True
        mat.use_backface_culling = not two_sided
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metal

    def vert(self, point, tint, weights, uv=(0, 0)):
        i = len(self.points)
        self.points.append(tuple(point))
        self.colors.append((*tint, 1.0))
        self.uv.append(uv)
        for bone, w in skin(weights):
            self.groups[bone][round(w * 1024)].append(i)
        return i

    def grid(self, m, n, sample, *, closed=False, flip=False, caps=False, wrap=0):
        start = len(self.points)
        row = n if closed else n + 1
        for i in range(m + 1):
            for j in range(row):
                self.vert(*sample(i / m, j / n))
        for i in range(m):
            for j in range(n):
                a = start + row * i + j
                b = start + row * i + (j + 1) % row
                face = (a, a + row, b + row, b)
                if flip:
                    face = face[::-1]
                if closed and wrap and j == n - 1:
                    self.corner_uv[len(self.faces)] = [
                        (self.uv[k][0] + wrap, self.uv[k][1])
                        if (k - start) % row == 0
                        else self.uv[k]
                        for k in face
                    ]
                self.faces.append(face)
        if caps:
            for i, reverse in ((start, flip), (start + row * m, not flip)):
                face = tuple(range(i, i + row))
                self.faces.append(face[::-1] if reverse else face)

    def build(self, rig):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        uv = mesh.uv_layers.new(name="UVMap")
        uv.uv.foreach_set(
            "vector",
            [
                v
                for j, f in enumerate(self.faces)
                for pair in self.corner_uv.get(j, (self.uv[i] for i in f))
                for v in pair
            ],
        )
        shades = mesh.color_attributes.new(name="Patina", type="BYTE_COLOR", domain="POINT")
        shades.data.foreach_set("color", [v for c in self.colors for v in c])
        mesh.color_attributes.active_color_index = 0
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = rig
        obj.modifiers.new(name="Skin", type="ARMATURE").object = rig
        obj.data.materials.append(self.material)
        for name, weights in self.groups.items():
            if name not in rig.data.bones:
                raise ValueError("Unknown joint " + name)
            group = obj.vertex_groups.new(name=name)
            for w, ids in weights.items():
                group.add(ids, w / 1024, "REPLACE")
        return obj


class Figure:
    def __init__(self, name):
        self.joints = {}
        self.name = name
        self.surfaces = []

    def joint(self, name, pivot, parent=None):
        self.joints[name] = (Vector(pivot), parent)
        return name

    def surface(self, *args, **kwargs):
        surface = Surface(*args, **kwargs)
        self.surfaces.append(surface)
        return surface

    def build(self):
        data = bpy.data.armatures.new(self.name)
        rig = bpy.data.objects.new(self.name, data)
        bpy.context.collection.objects.link(rig)
        bpy.context.view_layer.objects.active = rig
        rig.select_set(True)
        bpy.ops.object.mode_set(mode="EDIT")
        for name, (pivot, parent) in self.joints.items():
            joint = data.edit_bones.new(name)
            joint.head = pivot
            joint.tail = pivot + Y * 0.12
            if parent:
                joint.parent = data.edit_bones[parent]
        bpy.ops.object.mode_set(mode="OBJECT")
        for surface in self.surfaces:
            if surface.points:
                surface.build(rig)
        bpy.context.view_layer.update()
        print(
            self.name,
            len(self.joints),
            "bones",
            sum(len(s.points) for s in self.surfaces),
            "vertices",
        )
        return rig


def lens(mesh, center, axes, radii, tint, bone, steps=18):
    x, y, z = (d * r for d, r in zip(axes, radii, strict=True))

    def point(u, v):
        lat = (u - 0.5) * 3.138
        normal = (x * cos(v * TAU) + z * sin(v * TAU)) * cos(lat)
        return center + normal + y * sin(lat), tint, bone, (v, u)

    mesh.grid(steps // 2, steps, point, closed=True, caps=True)


def sweep(
    mesh, path, widths, tint, bone, *, ref=Z, steps=10, sides=8, ratio=1, flutes=0, uv_scale=1
):
    points = [Vector(p) for p in path]
    keys = [(i, *p, r) for i, (p, r) in enumerate(zip(points, widths, strict=True))]
    rings = []
    cross = ref
    length = sum((p - q).length for p, q in zip(points[1:], points[:-1], strict=True))
    for i in range(steps + 1):
        t = i / steps * (len(keys) - 1)
        *p, r = spline(keys, t)
        axis = (
            Vector(spline(keys, t + 0.01)[:3]) - Vector(spline(keys, t - 0.01)[:3])
        ).normalized()
        if abs(axis.dot(cross)) > 0.995:
            cross = axis.orthogonal()
        x = (cross - axis * axis.dot(cross)).normalized()
        y = x.cross(axis).normalized()
        cross = x
        rings.append((Vector(p), max(0.0006, r), x, y))

    def point(t, v):
        p, r, x, y = rings[round(t * steps)]
        a = v * TAU
        wave = cos(a * 5 + t * 1.3) * 0.47 + cos(a * 11 + t) * 0.13 + sin(60 * t + sin(a) * 2) * 0.4
        edge = (x * cos(a) * ratio + y * sin(a)) * r * (1 + flutes * wave)
        w = bone(t) if callable(bone) else bone
        c = tint(t, v) if callable(tint) else tint
        return p + edge, c * (1 + flutes * wave), w, (v * uv_scale, t * length * uv_scale)

    mesh.grid(steps, sides, point, closed=True, caps=True, wrap=uv_scale)
