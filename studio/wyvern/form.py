"""Cervical arch, keeled sternum, caudal chain and interlocking dorsal scutes."""

from math import cos, exp, pi, sin
from random import Random

from _shared.skinning import TAU, X, Y, Z, blend, color, ease, spline, sweep
from mathutils import Vector

ADULT_SCALE = 1.5

SECTIONS = [
    (-16.4, 0.38, 0.012, 0.012, 0.012, -0.54),
    (-15.35, 0.21, 0.116, 0.137, 0.16, -0.55),
    (-14.4, 0.16, 0.144, 0.166, 0.19, -0.48),
    (-13, 0.09, 0.165, 0.207, 0.214, -0.29),
    (-11, -0.13, 0.245, 0.28, 0.32, 0.12),
    (-9.5, -0.23, 0.326, 0.358, 0.397, 0.29),
    (-7, -0.38, 0.495, 0.528, 0.58, 0.22),
    (-5.5, -0.37, 0.64, 0.69, 0.72, 0.09),
    (-4.35, -0.28, 0.799, 0.795, 0.88, 0.03),
    (-3.2, -0.143, 1.04, 0.858, 1.12, 0),
    (-1.9, -0.096, 1.14, 1.02, 1.14, 0),
    (-0.62, -0.085, 1.381, 1.3, 1.58, 0),
    (0.47, 0.021, 1.556, 1.39, 1.844, 0),
    (1.48, 0.233, 1.32, 1.16, 1.74, 0),
    (2.26, 0.416, 1.02, 0.944, 1.37, 0),
    (3.06, 0.653, 0.836, 0.835, 1.086, 0),
    (4.14, 0.788, 0.725, 0.739, 0.847, 0),
    (5.01, 0.838, 0.663, 0.705, 0.743, 0),
    (6.18, 0.879, 0.574, 0.573, 0.596, 0),
    (6.94, 0.962, 0.549, 0.518, 0.568, 0),
    (7.91, 1.145, 0.565, 0.526, 0.573, 0),
    (8.49, 1.226, 0.618, 0.543, 0.586, 0),
]
TAIL = [
    -2.42,
    -3.35,
    -4.33,
    -5.26,
    -6.27,
    -7.36,
    -8.43,
    -9.44,
    -10.52,
    -11.55,
    -12.6,
    -13.57,
    -14.58,
    -15.56,
]
NECK = [2.42, 3.41, 4.5, 5.55, 6.53, 7.64]
BASALT = color("363533")
PEARL = color("b4a185")
CHITIN = color("473529")
RIDGE = color("6a5e50")
RUST = color("8b4332")
IRON = color("272422")
SAND = color("80654d")
PLATE = color("54504b")


def core(y):
    z, w, h, d, x = spline(SECTIONS, y)
    return Vector((x, y, z)), w, h, d


def trunk(y, angle):
    p, w, h, d = core(y)
    c = cos(angle)
    s = sin(angle)
    flank = abs(s) ** 0.66
    scapula = exp(-(((y - 0.52) / 1.52) ** 2))
    throat = ease(2, 4, y)
    ribs = (1 - c * c) ** 0.8 * (sin(y * 12.6 - 3 * c) + 0.4 * sin(y * 8.1 - 6 * c))
    sternum = max(0, -c) ** 4 * scapula
    wid = w * (
        1
        + scapula * (0.066 * c + 0.067 * sin(angle * 5) ** 2)
        + 0.021 * ribs
        + 0.048 * throat * sin(angle * 3) ** 4
    )
    z = (h if c > 0 else d) * c * (1 - 0.055 * flank + 0.018 * ribs + 0.041 * sternum)
    return p + Vector((wid * s, 0, z))


def spine_weights(y):
    stations, names = (
        (NECK, ["Neck" + str(i) for i in range(5)] + ["Skull"])
        if y > 0
        else ([-v for v in TAIL], ["Tail" + str(i) for i in range(len(TAIL))])
    )
    prev = "Chest"
    for pivot, key in zip(stations, names, strict=True):
        u = ease(abs(pivot) - 0.62, abs(pivot) + 0.62, abs(y))
        if u < 1:
            return blend(prev, key, u)
        prev = key
    return prev


def horn(drake, points, r, bone, ratio=0.74, tip=PEARL, root=IRON, steps=9, sides=7, ref=Z):
    def tint(t, v):
        streak = 0.86 + 0.14 * sin(19 * TAU * v + t * 2.1) + 0.09 * sin(t * 58 + v * TAU)
        return root.lerp(tip, 0.018 + 0.94 * t**3) * streak

    sweep(
        drake.horn,
        points,
        r,
        tint,
        bone,
        ratio=ratio,
        steps=steps,
        sides=sides,
        flutes=0.115,
        ref=ref,
    )


def scute(surface, p, back, out, half, bone, tint, chip=0, tall=0.16):
    """A lapped osteoderm. An irregular transverse ridge catches daylight on its worn shoulder."""
    across = out.cross(back).normalized() * half
    seed = p.x * 6.19 + p.y * 19.17 + p.z * 27.03
    worn = ease(-0.71, 0.86, sin(seed * 42.14))
    tint = tint.lerp(CHITIN, 0.23 * worn)
    uv = Vector((p.y * 0.248 + 0.179 * p.x, p.z * 0.401 - p.y * 0.116))
    verts = []
    profile = [
        (-0.09, 0.452, -0.81),
        (0.126, 0.891, -0.167),
        (0.36, 1, 0.102),
        (0.587, 0.878, 0.23),
        (0.789, 0.552, 0.241),
        (0.922, 0.274, 0.203),
    ]
    for u, width, lift in profile:
        row = []
        for v in [-1, -0.831, -0.413, -0.061, 0.297, 0.72, 1]:
            centre = 0.171 * sin(seed + u * 2.13)
            ridge = (1 - min(1, abs(v - centre))) ** 2.61
            erode = sin(seed * 3.1 + u * 18.1 + v * 6.6) + 0.441 * cos(34 * v + seed * 5 + 8.71 * u)
            damage = 0.093 * worn * erode
            h = lift + ridge * (0.91 - u * 0.377) - v * v * 0.66 + damage * 0.911
            d = u + width * (0.112 - v * v * 0.107) + chip * v + 0.024 * erode * abs(v)
            q = p + back * d + across * ((v + 0.17 * u * sin(seed)) * width * (1 + 0.328 * damage))
            q += out * (half * h * 0.427 + tall * half * u)
            shade = 0.478 + 0.41 * u + 0.311 * ridge + 0.193 * abs(v) ** 6 + 0.167 * damage
            c = tint.lerp(RIDGE, 0.095 * abs(v) ** 3 + 0.11 * u * worn) * shade
            row.append(surface.vert(q, c, bone, uv + Vector(((v + 1) * half, u * back.length))))
        verts.append(row)
    for a, b in zip(verts[:-1], verts[1:], strict=True):
        for j in range(len(a) - 1):
            surface.faces.append((a[j], b[j], b[j + 1], a[j + 1]))
    tip = surface.vert(
        p
        + back * (1.012 + 0.068 * cos(seed * 4))
        + out * (half * (0.323 + tall))
        + across * (0.177 * sin(seed)),
        tint.lerp(RIDGE, 0.282) * 1.17,
        bone,
        uv + Vector((half, back.length)),
    )
    for j in range(len(verts[-1]) - 1):
        surface.faces.append((verts[-1][j], tip, verts[-1][j + 1]))
    rim = [r[0] for r in verts] + [tip] + [r[-1] for r in reversed(verts)] + verts[0][-2:0:-1]
    heel = surface.vert(
        p + back * 0.37 - out * half * 0.688,
        tint * 0.31,
        bone,
        uv + Vector((half, 0.37 * back.length)),
    )
    for i, a in enumerate(rim):
        surface.faces.append((a, heel, rim[(i + 1) % len(rim)]))


def armor(drake):
    rng = Random(125)
    for i in range(8):
        y = 8.03
        while y > -15.65:
            p, w, h, d = core(y)
            size = 0.215 + w * 0.76
            y -= rng.uniform(0.355, 0.47) * size
            if i < 6 and 0.72 < y < 3.29:
                continue
            if i >= 4 and -3.3 < y < 2 or i >= 6 and y < -6:
                continue
            for side in [1] if i == 0 else [1, -1]:
                a = (i * 0.271 + rng.uniform(-0.035, 0.035)) * side
                root = trunk(y, a)
                normal = Vector((sin(a), 0, cos(a))).normalized()
                back = trunk(y - 0.61 * size, a + side * (0 if i == 0 else 0.101)) - root
                half = w * rng.uniform(0.152, 0.219)
                tint = BASALT.lerp(PLATE, rng.uniform(0.21, 0.94))
                if i == 0 or i == 3:
                    tint = tint.lerp(RIDGE, 0.23)
                scute(
                    drake.scales,
                    root + normal * 0.015 * size,
                    back,
                    normal,
                    half,
                    spine_weights(y - 0.1),
                    tint,
                    rng.uniform(-0.08, 0.08),
                    rng.uniform(0.171, 0.384) if i < 3 else rng.uniform(0.105, 0.24),
                )

    y = 7.88
    while y > -14.5:
        _, w, *_ = core(y)
        size = 0.22 + w * 0.78
        y -= size * rng.uniform(0.33, 0.42)
        plate = drake.scales
        seed = rng.uniform(0.68, 1.15)

        def lamella(u, v, y=y, size=size, seed=seed, w=w):
            a = (v - 0.5) * 1.904
            along = y + size * (0.19 * abs(a) - 0.56 * u)
            point = trunk(along, pi + a)
            point.z -= 0.068 * size * (0.74 + u + 0.33 * sin(pi * u)) * (1 - abs(a) ** 2)
            light = seed * (0.41 + 0.67 * ease(0.18, 1, u) + 0.29 * ease(0.92, 0.99, u))
            tint = SAND.lerp(PLATE, ease(0.02, 1, abs(a))) * light
            return point, tint, spine_weights(along), (a * w, u * 0.46 * size)

        plate.grid(4, 14, lamella)
    for i, y in enumerate(
        [
            7.99,
            7.71,
            7.39,
            6.96,
            6.52,
            6.1,
            5.61,
            5.12,
            4.58,
            4.06,
            3.57,
            3.19,
            0.55,
            0.01,
            -0.57,
            -1.08,
            -1.74,
            -2.33,
            -2.97,
            -3.59,
            -4.12,
            -4.65,
            -5.16,
            -5.68,
            -6.21,
            -6.7,
            -7.18,
            -7.62,
            -8.06,
            -8.5,
            -8.94,
            -9.38,
            -9.8,
            -10.19,
            -10.56,
            -10.96,
            -11.33,
            -11.7,
            -12.06,
            -12.43,
            -12.78,
            -13.1,
            -13.43,
            -13.76,
            -14.05,
        ]
    ):
        w = core(y)[1]
        s = (w * 0.54 + 0.2) * (0.58 + 0.46 * abs(sin(i * 1.71))) * (0.68 if y < 1 else 1.03)
        if 2.9 < y < 4:
            s *= 0.45
        if y > 3.9:
            s *= 0.968 + 0.164 * sin(y * 6.13) + 0.08 * sin(y * 3.12)
        p = trunk(y, 0)
        k = Vector((0.076 * sin(y * 8), -0.62 - 0.096 * sin(y * 2.32), 1.0))
        horn(
            drake,
            [
                p - Z * 0.17 * s,
                p + k * s * 0.34,
                p + (k - Y * 0.32) * s * 0.61,
                p + (k - Y * 0.6) * s,
            ],
            [s * 0.33, s * 0.283, s * 0.115, 0.006],
            spine_weights(y),
            0.58,
            tip=RIDGE.lerp(SAND, 0.411 + 0.279 * sin(y * 15)),
            ref=X,
            steps=13,
            sides=11,
        )
        if i % 3 != 2 and (y > 4 or y < 0):
            for side in [-1, 1]:
                p = trunk(y + 0.03, side * 0.6)
                k = Vector((side * 0.456, -1.14, 0.44))
                horn(
                    drake,
                    [p - Z * 0.09, p + k * s * 0.34, p + k * s * 0.83],
                    [s * 0.222, s * 0.13, 0.004],
                    spine_weights(y),
                    0.51,
                    tip=CHITIN,
                    ref=X,
                    steps=6,
                )


def body(drake):
    drake.joint("Chest", (0, 0, 0))
    for chain, keys in [
        (TAIL, ["Tail" + str(i) for i in range(len(TAIL))]),
        (NECK, ["Neck" + str(i) for i in range(5)] + ["Skull"]),
    ]:
        parent = "Chest"
        for y, bone in zip(chain, keys, strict=True):
            parent = drake.joint(bone, core(y)[0], parent)

    def scales(u, v):
        y = -16.4 + u * 24.89
        a = TAU * (v - 0.5)
        p = trunk(y, a)
        edge = 0.79 + 0.16 * sin(a * 7.5 + sin(y) * 0.56) ** 2 + 0.113 * cos(y * 9 + 3 * sin(a))
        tint = BASALT.lerp(color("665c53"), 0.46 * ease(0.62, 0.8, abs(sin(a))))
        tint = tint.lerp(SAND, 0.46 * ease(-0.29, -0.95, cos(a))) * edge
        return p, tint, spine_weights(y), (v * 3, y * 0.68)

    drake.hide.grid(158, 44, scales, flip=True)
    armor(drake)
