"""Inflate the retargeted topology into clothing, preserving the original UV seams and digit loops."""

from collections import defaultdict
from math import exp, sin

from _shared.skinning import color, ease
from mathutils import Vector, noise
from retarget import average, fit


def refine(points, weights, faces):
    output = []
    edges = {}

    def midpoint(ids):
        p = sum((points[i] for i in ids), Vector()) / len(ids)
        points.append(p)
        weights.append(average([weights[i] for i in ids]))
        return len(points) - 1

    for region, f, uv in faces:
        centre = midpoint(f)
        st = sum(uv, Vector((0, 0))) / len(f)
        halfway = []
        corners = []
        for i, j in enumerate(f):
            key = min(j, f[i - 1]), max(j, f[i - 1])
            if key not in edges:
                edges[key] = midpoint(key)
            halfway.append(edges[key])
            corners.append((uv[i] + uv[i - 1]) * 0.5)
        for i, j in enumerate(f):
            k = (i + 1) % len(f)
            output.append(
                (region, (j, halfway[k], centre, halfway[i]), (uv[i], corners[k], st, corners[i]))
            )
    return output


def smooth(points, neighbors, rate):
    return [
        p.lerp(sum((points[j] for j in neighbors[i]), Vector()) / len(neighbors[i]), rate)
        for i, p in enumerate(points)
    ]


def crease(p, sleeve, eva):
    x, y, z = p
    s = 1 if x > 0 else -1
    bend = 0.074 if sleeve else 0.102
    focus = 1.172 if sleeve else 0.529
    distance = (z - focus) / bend
    compression = exp(-distance * distance)
    cuff = exp(-(((z - (0.983 if sleeve else 0.284)) / 0.066) ** 2))
    side = x * s - (0.279 if sleeve else 0.128)
    warp = noise.noise(Vector((x * 11, y * 12, z * 7)), noise_basis="PERLIN_ORIGINAL")
    bias = noise.noise(Vector((x * 7, y * 11, z * 14)), noise_basis="PERLIN_ORIGINAL")
    angle = 27 + 37 * sin(15 * z + 7 * side + s) + bias * 23
    r = z * 99 + warp * 3.25 + side * angle + y * (33 + 26 * sin(z * 26))
    q = z * 158 - y * 77 + side * (29 - 3 * angle) + bias * 3
    inside = ease(-0.058, 0.054, y if sleeve else -y)
    slack = 0.21 + (0.46 + 0.72 * inside) * compression + 0.52 * cuff
    if not sleeve:
        slack *= 0.77 + 0.21 * ease(0.69, 0.41, z)
    thickness = 0.024 if sleeve else 0.025
    if eva:
        thickness += 0.023 if sleeve else 0.024
        slack *= 1.35
    rise = 0.0051 * sin(r) + 0.0042 * sin(q + sin(r)) + 0.0037 * sin(q * 1.82 - 2 * warp)
    fold = exp(-8 * (0.63 + sin(r * 0.84)) ** 2)
    wrinkle = slack * (rise - 0.0073 * fold)
    return thickness + wrinkle + warp * 0.012 + bias * 0.007, 0.963 + wrinkle * 12 + warp * 0.065


def tailor(actor, gloves=False):
    p, w, polys = fit(actor.eva, gloves)
    for _ in range(1 if gloves else 2):
        polys = refine(p, w, polys)
    surface = actor.gloves if gloves else actor.cloth
    tags = {}
    adjacency = defaultdict(set)
    for region, f, _ in polys:
        for j, i in enumerate(f):
            adjacency[i].update((f[j - 1], f[(j + 1) % len(f)]))
            tags[i] = region
    for _ in range(3):
        p = smooth(p, adjacency, 0.68)
    normals = [Vector() for _ in p]
    for _, f, _ in polys:
        a, b, c, d = (p[i] for i in f)
        n = (c - a).cross(d - b).normalized()
        for i in f:
            normals[i] += n
    eva = actor.eva
    dye = color("ebe9df" if eva else "69705b")
    leather = color("b2aea4" if eva else "383633")
    grip = color("424444" if eva else "2c2925")
    fitted = []
    shades = []
    for i, point in enumerate(p):
        n = normals[i].normalized()
        region = tags[i]
        if gloves:
            loft = 0.0048 if eva else 0.0034
            tone = leather.lerp(grip, ease(0.21, 0.86, -n.x * (1 if point.x > 0 else -1)))
            if isinstance(region, tuple) and region[1] == 2:
                tone = grip
        elif region == "body":
            wr = noise.noise(point * 17, noise_basis="PERLIN_ORIGINAL")
            loft = (0.045 if eva else 0.021) + 0.007 * wr
            loft += sin(point.z * 112 + 47 * point.x + wr * 7) * 0.004 * ease(1.325, 1.132, point.z)
            tone = dye * (0.937 + wr * 0.125)
        else:
            sleeve = region in {"arm", "sleeve"}
            loft, shade = crease(point, sleeve, eva)
            tone = dye * shade
            if sleeve:
                loft *= 0.33 + 0.67 * ease(0.915, 1.043, point.z)
            else:
                loft *= 0.27 + 0.73 * ease(0.211, 0.316, point.z)
        if not gloves:
            if point.z < 1 and abs(point.x) < 0.18:
                loft *= 0.28 + 0.72 * ease(0.0, 0.087, abs(point.x))
            if 1.27 < point.z < 1.48 and abs(point.x) > 0.132:
                loft *= 1 - 0.63 * ease(0.095, 0.022, abs(point.y))
        fitted.append(point + n * loft)
        shades.append(tone)
    for _ in range(2):
        fitted = smooth(fitted, adjacency, 0.48)
    if not gloves:
        for i, p in enumerate(fitted):
            if tags[i] == "body":
                waist = ease(0.94, 1.035, p.z) * ease(1.516, 1.39, p.z)
                p.x *= 1 - 0.112 * waist
                p.y *= 1 - 0.167 * waist
        actor.pattern = (fitted, w, polys)
    first = len(surface.points)
    for i, point in enumerate(fitted):
        surface.vert(point, shades[i], w[i])
    for _, indices, uv in polys:
        surface.corner_uv[len(surface.faces)] = [v * 6.2 for v in uv]
        surface.faces.append(tuple(first + k for k in indices))
