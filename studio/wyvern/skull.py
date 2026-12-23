"""A wedge-shaped skull, brow shields, split maxilla and recurved ibex crown."""

from math import cos, exp, sin
from random import Random

from _shared.skinning import TAU, X, Y, Z, blend, color, ease, lens, spline, sweep
from form import BASALT, CHITIN, PLATE, RIDGE, horn, scute
from mathutils import Vector

FACE = [
    (7.52, 0.358, 0.99, 1.516, 0.325, 0.835),
    (7.93, 0.71, 1.035, 1.848, 0.597, 0.647),
    (8.31, 0.869, 1.002, 1.976, 0.82, 0.572),
    (8.62, 0.84, 0.971, 1.924, 0.764, 0.591),
    (8.95, 0.74, 0.925, 1.774, 0.647, 0.542),
    (9.32, 0.568, 0.838, 1.522, 0.56, 0.514),
    (9.65, 0.502, 0.849, 1.394, 0.471, 0.565),
    (10.06, 0.462, 0.868, 1.29, 0.428, 0.538),
    (10.31, 0.487, 0.797, 1.335, 0.421, 0.492),
    (10.55, 0.456, 0.774, 1.324, 0.362, 0.457),
    (10.69, 0.392, 0.717, 1.243, 0.289, 0.482),
    (10.761, 0.316, 0.678, 1.188, 0.188, 0.496),
    (10.79, 0.292, 0.66, 1.139, 0.117, 0.516),
    (10.827, 0.245, 0.641, 1.073, 0.024, 0.549),
    (10.863, 0.169, 0.628, 0.981, 0.015, 0.568),
    (10.883, 0.105, 0.613, 0.86, 0.003, 0.58),
    (10.89, 0.012, 0.604, 0.642, 0.002, 0.592),
]
ONYX = color("0d1018")
WINE = color("431918")
GUM = color("672827")
BONE = color("ead5a7")


def naris(y, a):
    u = (y - 10.449) / 0.194
    v = (abs(a) - 0.953 + u * 0.13) / 0.254
    return (u * u + (v * (1 + 0.284 * u)) ** 2) ** 0.5, u, v


def maxilla(y, a, upper=True):
    w, lip, bridge, jaw, chin = spline(FACE, y)
    s, c = sin(a), cos(a)
    length = y - 7.86
    if upper:
        socket = exp(-(((y - 8.991) / 0.234) ** 2) - ((abs(a) - 1.077) / 0.29) ** 2)
        width = w * abs(s) ** 0.72 * (1 - 0.12 * socket + 0.034 * sin(6 * a) ** 2)
        z = lip + (bridge - lip) * (max(0, c) ** 0.89)
        if c < 0:
            z += 0.06 * c
        else:
            z += (0.021 * abs(sin(a * 3)) + 0.026 * sin(length * 6) * c) * ease(10.889, 10.631, y)
            d, u, v = naris(y, a)
            fold = exp(-((d - 1.02) ** 2) * 14.6)
            rise = (0.049 - 0.009 * u + 0.012 * v) * fold - 0.136 * ease(0.969, 0.382, d)
            width += 0.774 * rise
            z += 0.671 * rise
    else:
        width = jaw * abs(s) ** 0.819
        z = lip - (lip - chin) * max(0, c) ** 0.74 - 0.043
        if c < 0:
            z -= 0.046 * c
    return Vector((width * (1 if s >= 0 else -1), y, z))


def face(drake, upper):
    name = "Skull" if upper else "Mandible"

    def point(u, v):
        a = TAU * (v - 0.5)
        y = 7.52 + (u * (1.71 - 0.71 * u) * 3.37 if upper else u * 3.307)
        q = maxilla(y, a, upper)
        c = cos(a)
        thin = max(ease(-0.029, 0.091, c), ease(10.628, 10.855, y))
        tint = BASALT.lerp(PLATE, 0.17 + 0.36 * sin(a * 5 + y) ** 2)
        if not upper:
            tint = tint.lerp(RIDGE, 0.312)
        elif y > 10.03 and c > 0:
            d, _, _ = naris(y, a)
            tint = color("0b0707").lerp(tint, ease(0.613, 1.042, d))
            tint *= 1 + 0.341 * exp(-((d - 1.09) ** 2) * 54)
        ridge = ease(1.21, 1.51, abs(a)) * ease(1.61, 1.534, abs(a))
        lobe = sin(53 * y + sin(y * 21) + sin(8.3 * a)) * 0.5 + 0.5
        q.x *= 1 + ridge * (0.031 * lobe + 0.022 * lobe**4)
        tint *= 1 + ridge * (0.669 * lobe - 0.181)
        tint = WINE.lerp(tint, thin)
        _, lip, bridge, _, chin = spline(FACE, y)
        depth = bridge - q.z if upper else q.z - chin
        lateral = q.x + (0.47 if a >= 0 else -0.47) * depth * ease(10.86, 10.53, y)
        fall = (q.z - lip) * (-0.51 if upper else 0.47)
        field = 0.847 * y + fall
        return q, tint, name, (lateral * 0.94, field)

    drake.hide.grid(
        193 if upper else 76, 148 if upper else 80, point, flip=upper, closed=True, caps=True
    )
    for side in [-1, 1]:
        for j in range(2):
            edge = [
                maxilla(
                    7.99 + i * (0.0994 if upper else 0.09621),
                    side * (1.55 - 0.132 * j + 0.011 * sin(i * 1.333)),
                    upper,
                )
                for i in range(30)
            ]
            sweep(
                drake.scales,
                edge,
                [
                    (0.024 - j * 0.011) * (1 + 0.15 * sin(i * 2.32)) * ease(29.41, 26, i)
                    for i in range(30)
                ],
                CHITIN if j == 0 else BASALT,
                name,
                steps=52,
                sides=7,
            )
        gum = [
            maxilla(8.19 + i * 0.096, side * 1.64, upper) * Vector((0.83, 1, 1)) for i in range(26)
        ]
        sweep(
            drake.wet, gum, [0.054 + 0.009 * sin(i * 1.93) for i in range(26)], GUM, name, steps=46
        )
        for row in range(3):
            for i in range(15):
                y = 8.075 + i * 0.173 + 0.055 * row + 0.024 * sin(i * 4.71 + row * 2 + 1.3 * side)
                angle = side * (1.29 - 0.424 * row + 0.054 * sin(11 * i + 4.1 * row))
                if upper and row != 0 and (abs(y - 8.975) < 0.354 or naris(y, angle)[0] < 1.44):
                    continue
                p = maxilla(y, angle, upper)
                out = Vector((sin(angle), 0.18, cos(angle) * (1 if upper else -1))).normalized()
                q = maxilla(y - 0.214 - 0.031 * sin(i * 15 + row), angle + 0.092 * side, upper)
                width = (0.074 + 0.092 * ease(10, 9, y)) * (1 if upper else 0.642)
                scute(
                    drake.scales,
                    p - out * 0.005,
                    q - p + out * 0.027,
                    out,
                    width,
                    name,
                    PLATE if upper else RIDGE,
                    0.092 * sin(y * 8.27 + side),
                    0.079 + 0.048 * sin(y * 6.3),
                )
        for i in range(18):
            y = 8.764 + i * 0.106 + 0.014 * sin(i * 1.141) + (0.05 if upper else 0)
            p = maxilla(y, 1.56 * side, upper)
            p.x *= 0.899 if upper else 0.782
            h = 0.086 + 0.038 * (1 + sin(i * 2.22 + 0.16 * side)) + 0.127 * (i in [12, 15, 4])
            b = Z * h * (-1 if upper else 0.794)
            root = 0.041 + 0.007 * sin(i * 1.92) + 0.007 * (h > 0.2)
            horn(
                drake,
                [
                    p - b * 0.146,
                    p + b * 0.281 + X * 0.014 * side,
                    p + b * 0.672 - Y * 0.013,
                    p + b * 0.95 - Y * 0.048 - X * 0.013 * side,
                ],
                [root, root * 0.831, root * 0.468, 0.0008],
                name,
                0.71,
                tip=BONE,
                root=color("9b6849"),
                steps=11,
                sides=11,
            )


def rostrum(drake, side):
    """Bony labial plates stop at the nares and get smaller towards the front of the snout."""
    rng = Random(781 + side)
    for upper in (True, False):
        name = "Skull" if upper else "Mandible"
        for row in range(5 if upper else 3):
            y = 9.568 + 0.293 * max(row - 1, 0) + rng.uniform(-0.045, 0.055)
            while y < (10.81 if upper else 10.728):
                a = side * (
                    (1.418 - row * 0.293 if upper else 1.391 - row * 0.433)
                    + rng.uniform(-0.036, 0.033)
                )
                radius = (0.045 + 0.026 * ease(10.816, 10.033, y)) * rng.uniform(0.67, 1.19)
                y += radius * 1.26
                if upper and naris(y, a)[0] < 1.479:
                    continue
                base = maxilla(y, a, upper)
                across = maxilla(y, a + 0.012, upper) - maxilla(y, a - 0.012, upper)
                rear = maxilla(y - 0.075, a, upper) - base
                normal = rear.cross(across).normalized() * (1 if upper else -1)
                scale = radius * (1 if upper else 0.79)
                tint = CHITIN.lerp(RIDGE, rng.uniform(0.08, 0.68))
                scute(
                    drake.scales,
                    base - normal * scale * 0.118,
                    rear.normalized() * scale * 1.73,
                    normal,
                    scale,
                    name,
                    tint,
                    rng.uniform(-0.14, 0.14),
                    rng.uniform(-0.024, 0.091),
                )


def sight(drake, side):
    mid = Vector((0.652 * side, 8.98, 1.395))
    out = Vector((0.88 * side, 0.54, 0.047)).normalized()
    along = out.cross(Z).normalized()
    up = along.cross(out)
    eye = drake.joint("Eye" + ("L" if side < 0 else "R"), mid, "Skull")
    axes = (along, out, up)
    lens(drake.wet, mid, axes, (0.192, 0.176, 0.153), ONYX, eye, 28)

    def iris(u, v):
        t = TAU * v
        a, b = cos(t), sin(t)
        pupil = Vector((a * (0.009 + 0.011 * abs(a)), 0.089 * b))
        amber = Vector((0.134 * a, 0.108 * b))
        w = max(0, (u - 0.25) / 0.75)
        x, y = pupil * (4 * u) if u < 0.25 else pupil.lerp(amber, w)
        sag = (1 - (x / 0.196) ** 2 - (y / 0.168) ** 2) ** 0.5
        p = mid + along * x + up * y + out * (0.184 * sag)
        fibre = sin(51 * t + w * 3.7) + 0.68 * cos(39 * t - w * 2.365) + 0.53 * cos(7 * t)
        tint = color("edaa45").lerp(color("833716"), ease(0.078, 0.88, w))
        tint *= (0.863 + 0.21 * fibre) * (1 - 0.197 * b)
        tint = tint.lerp(color("2f1a12"), ease(0.783, 0.967, w))
        return p, color("09070a").lerp(tint, ease(0.235, 0.292, u)), eye

    drake.eye.grid(28, 196, iris, closed=True, flip=True)
    for sign in [-1, 1]:
        name = ("Brow" if sign > 0 else "Lid") + ("L" if side < 0 else "R")
        bone = drake.joint(name, mid, "Skull")

        def lid(u, v, sign=sign, bone=bone):
            meridian = (u - 0.5) * 3.1
            arc = 0.589 + 1.628 * v
            r = 0.201 + 0.003 * cos(27 * v) + 0.008 * exp(-((v - 0.07) ** 2) * 190)
            p = mid + along * 0.207 * sin(meridian)
            p += (out * cos(arc) + up * sign * sin(arc)) * cos(meridian) * r
            tint = ONYX.lerp(RIDGE if sign < 0 else PLATE, 0.86 * ease(0.0, 0.19, v))
            return p, tint, bone, (u * 0.183, v * 0.201)

        drake.hide.grid(26, 16, lid, flip=sign > 0)
        a = Vector((0.72 * side, 8.7, 1.46))
        b = mid + out * 0.117 + Z * (0.136 * sign)
        c = Vector((0.615 * side, 9.195, 1.35))
        sweep(
            drake.hide,
            [a, a.lerp(b, 0.68) + Z * 0.032 * sign, b, c.lerp(b, 0.65), c],
            [0.081, 0.052, 0.035, 0.031, 0.081],
            CHITIN,
            "Skull",
            steps=18,
        )
    p = Vector((0.684 * side, 8.27, 1.8))
    sweep(
        drake.scales,
        [
            p,
            (0.784 * side, 8.68, 1.753),
            (0.798 * side, 8.992, 1.579),
            (0.651 * side, 9.197, 1.478),
            (0.291 * side, 9.549, 1.271),
        ],
        [0.24, 0.19, 0.121, 0.098, 0.013],
        PLATE,
        "Skull",
        ratio=0.77,
        flutes=0.153,
        sides=15,
        steps=25,
    )


def crown(drake, side):
    def pt(x, y, z):
        return Vector((x * side, y, z))

    path = [
        pt(0.439, 8.68, 1.541),
        pt(0.613, 8.28, 1.876),
        pt(0.864, 7.872, 2.178),
        pt(1.079, 7.32, 2.34),
        pt(1.125, 6.799, 2.36),
        pt(1.073, 6.294, 2.597),
        pt(0.955, 6.071, 2.908),
    ]
    radii = [0.299, 0.321, 0.253, 0.177, 0.119, 0.059, 0.003]
    keys = [(i, *p, r) for i, (p, r) in enumerate(zip(path, radii, strict=True))]
    frames = []
    cross = X
    count = 166
    for i in range(count + 1):
        t = 6 * i / count
        *co, r = spline(keys, t)
        d = (Vector(spline(keys, t + 0.02)[:3]) - Vector(spline(keys, t - 0.02)[:3])).normalized()
        cross = (cross - d * cross.dot(d)).normalized()
        frames.append((Vector(co), r, cross, cross.cross(d)))

    def growth(u, v):
        p, r, x, z = frames[round(u * count)]
        a = v * TAU
        curl = 1.03 * sin(3 * a + 13 * u) + 0.474 * sin(9 * a - 39 * u)
        rings = (
            22.6 * u + 0.61 * sin(16 * u + side * 0.57) + 0.092 * curl + 0.043 * sin(5 * a + 23 * u)
        )
        ridge = (0.5 - 0.5 * cos(TAU * rings)) ** 3
        furrow = sin(TAU * rings + 1.241) * 0.5 + 0.5
        age = ease(0.108, 0.247, u) * ease(0.886, 0.49, u)
        wear = 0.167 * sin(7 * a + 32 * u) + 0.178 * sin(11 * a + 1.3 * curl)
        ridged = (
            1 + 0.052 * curl + 0.02 * sin(a * 13 + 8 * u) + age * (0.113 + wear * 0.193) * ridge
        )
        p = p + r * ridged * (x * cos(a) * 0.858 + z * sin(a))
        tint = color("49352d").lerp(color("8a6a4d"), ease(0.08, 0.761, u))
        tint = tint.lerp(color("c3b18d"), ease(0.634, 0.97, u))
        value = (0.881 + wear) * (1 + age * (0.257 * ridge - 0.24 * furrow))
        return p, tint * value, "Skull", (v, u * 3.1)

    drake.horn.grid(count, 44, growth, closed=True, caps=True, wrap=1)
    for start, end, r in [
        ((0.53, 8.92, 1.635), (0.87, 7.84, 2.196), 0.15),
        ((0.62, 8.63, 1.57), (1.32, 7.113, 1.937), 0.175),
        ((0.71, 8.47, 1.405), (1.479, 7.123, 1.435), 0.232),
        ((0.729, 8.534, 1.202), (1.276, 7.315, 1.009), 0.182),
        ((0.567, 8.553, 0.84), (1.102, 7.528, 0.367), 0.155),
        ((0.57, 8.664, 0.69), (0.798, 7.986, 0.226), 0.106),
        ((0.202, 8.739, 1.729), (0.325, 7.663, 2.315), 0.172),
        ((0.13, 10.402, 1.18), (0.188, 9.947, 1.588), 0.099),
    ]:
        a, b = pt(*start), pt(*end)
        bone = "Skull" if a.z > 1 else "Mandible"
        horn(
            drake,
            [
                a,
                a.lerp(b, 0.269) + pt(0.066, 0.06, 0.086),
                a.lerp(b, 0.62) + pt(0.056, 0, 0.017),
                b,
            ],
            [r, r * 1.1, r * 0.61, 0.003],
            bone,
            0.714,
            root=PLATE,
            tip=color("b6936a"),
            steps=21,
            sides=14,
        )
    rng = Random(391 if side > 0 else 392)
    for _ in range(20):
        y = rng.uniform(8.02, 8.774)
        a = rng.uniform(0.544, 1.26) * side
        p = maxilla(y, a)
        out = Vector((sin(a), 0, cos(a)))
        scute(
            drake.scales,
            p,
            -0.405 * Y + out * rng.uniform(0.09, 0.213) - Z * 0.013,
            out,
            0.11,
            "Skull",
            RIDGE,
        )


def mouth(drake):
    for side in [-1, 1]:

        def cheek(u, v, side=side):
            fold = sin(v * 3.1416)
            y = 8.18 + u * (0.784 - 0.169 * fold)
            a = maxilla(y, 1.55 * side)
            b = maxilla(y, 1.55 * side, False)
            p = a.lerp(b, v)
            cords = sin(u * 37 + v * 1.2) + 0.27 * sin(u * 72)
            p.x *= 0.925 - 0.074 * fold + 0.027 * cords * fold
            p.z += 0.033 * (1 - 2 * v)
            tint = WINE.lerp(color("a44935"), 0.37 + u * 0.196 + 0.11 * cords)
            return p, tint, blend("Skull", "Mandible", v)

        drake.wet.grid(28, 14, cheek, flip=side > 0)

    def tongue(u, v):
        y = 8.27 + 2.127 * u
        _, lip, _, jaw, _ = spline(FACE, y)
        cross = 2 * v - 1
        tip = ease(0.857, 1, u)
        width = jaw * (0.71 - 0.096 * u) * (1 - 0.983 * tip)
        ridge = 0.07 * (1 - cross**2) - 0.023 * exp(-((cross / 0.116) ** 2))
        fold = sin(u * 54 + 5 * cross**2) * (1 - u)
        height = lip - 0.072 + ridge + 0.009 * fold - tip * 0.087
        tint = WINE.lerp(color("bc5350"), 0.22 + ridge * 5 + 0.059 * fold + 0.084 * u)
        return Vector((cross * width, y, height)), tint, "Mandible"

    drake.wet.grid(52, 26, tongue, flip=True)
    for i in range(10):
        y = 8.648 + i * 0.159
        width = spline(FACE, y)[0]
        path = []
        for k in range(11):
            t = k / 5 - 1
            p = maxilla(y - 0.076 * t * t, 3.1416 - t * 0.617)
            p.x = t * width * 0.755
            path.append(p)
        sweep(drake.wet, path, [0.026] * 11, GUM, "Skull", steps=16, sides=7)


def skull(drake):
    drake.joint("Mandible", (0, 8.17, 0.94), "Skull")
    drake.joint("Mouth", (0, 10.47, 0.811), "Skull")
    for upper in [True, False]:
        face(drake, upper)
    for side in [-1, 1]:
        rostrum(drake, side)
        sight(drake, side)
        crown(drake, side)
    for i in range(8):
        y = 8.269 + i * 0.245
        p = maxilla(y, 0)
        scute(
            drake.scales,
            p,
            maxilla(y - 0.381, 0) - p + Z * 0.06,
            Z,
            0.288 - i * 0.014,
            "Skull",
            PLATE,
        )
    mouth(drake)
