"""Machined parts, boot lasts, webbing, pleated cuffs and their shared trim."""

from math import copysign, cos, pi, sin

from _shared.skinning import TAU, X, Y, Z, blend, color, ease, spline, sweep
from mathutils import Vector
from rig import ANKLE, SIDES, WRIST, mirror

RUBBER = color("272729")
ALLOY = color("bbb7a6")
STEEL = color("737475")
GRAPHITE = color("34363b")
IVORY = color("e6e5dd")
KHAKI = color("827963")
SAGE = color("656550")
RED = color("ae3824")
OCHRE = color("db8b3a")


def soft(a, k):
    return copysign(abs(a) ** k, a)


def rounded(angle, width, depth, r):
    x, y = cos(angle), sin(angle)
    return (copysign(width - r, x) + x * r, copysign(depth - r, y) + y * r)


def plate(mesh, p, dimensions, tint, joint, *, basis=(X, Y, Z), bevel=0.0025, steps=4):
    """Full extents. The second axis is the panel normal."""
    w, t, h = (d * 0.5 for d in dimensions)
    r = min(bevel, w * 0.93, h * 0.93)
    c = min(t * 0.65, r * 0.75)
    x, y, z = basis
    rows = [
        (-t, c),
        (-t + c * 0.27, c * 0.24),
        (-t + c, 0),
        (t - c, 0),
        (t - c * 0.27, c * 0.24),
        (t, c),
    ]

    def vertex(u, v):
        d, b = rows[round(5 * u)]
        a = round(v * steps * 4)
        angle = pi * 0.5 * (a // steps + (0.0001 + 0.9998 * (a % steps) / (steps - 1)))
        dw, dh = rounded(angle, w - b, h - b, r - b)
        edge = 1.095 if b > 0 else 0.991
        return p + x * dw + y * d + z * dh, tint * edge, joint, (dw * 5, dh * 5)

    start = len(mesh.faces)
    mesh.grid(5, steps * 4, vertex, closed=True, caps=True, flip=x.cross(y).dot(z) < 0)
    for j in range(start, len(mesh.faces) - 2):
        face = mesh.faces[j]
        points = [Vector(mesh.points[i]) - p for i in face]
        tangent = (
            points[3] - points[0] if x.cross(y).dot(z) > 0 else points[0] - points[3]
        ).normalized()
        mesh.corner_uv[j] = [(q.dot(tangent) * 5, q.dot(y) * 5) for q in points]


def cord(mesh, points, r, tint, joint, *, steps=None, sides=6, ref=Z, ratio=1):
    sweep(
        mesh,
        points,
        [r] * len(points),
        tint,
        joint,
        steps=steps or len(points) - 1,
        sides=sides,
        ref=ref,
        ratio=ratio,
        uv_scale=5,
    )


def disc(mesh, p, axis, r, t, tint, joint, sides=16):
    d = axis.normalized()
    sweep(
        mesh,
        [p - d * (t * 0.5), p - d * (t * 0.32), p + d * (t * 0.32), p + d * (t * 0.5)],
        [r * 0.923, r, r, r * 0.923],
        tint,
        joint,
        ref=d.orthogonal(),
        steps=4,
        sides=sides,
    )


def bead(mesh, p, u, v, rx, ry, wire, tint, joint, steps=28):
    pts = [
        p + u * (cos(i * TAU / steps) * rx) + v * (sin(i * TAU / steps) * ry)
        for i in range(steps + 1)
    ]
    cord(mesh, pts, wire, tint, joint, ref=u.cross(v))


def clasp(actor, p, basis, bone, size=0.037):
    x, y, z = basis
    for sign in (-1, 1):
        plate(
            actor.metal,
            p + x * size * 0.544 * sign,
            (0.006, 0.008, 0.038),
            ALLOY,
            bone,
            basis=basis,
        )
        plate(
            actor.metal,
            p + z * 0.016 * sign,
            (size + 0.006, 0.008, 0.006),
            ALLOY,
            bone,
            basis=basis,
        )
    plate(actor.metal, p + y * 0.003, (size, 0.009, 0.011), STEEL, bone, basis=basis)
    for i in range(5):
        plate(
            actor.seal,
            p + y * 0.007 + (i - 2) * x * 0.006,
            (0.002, 0.0018, 0.005),
            RUBBER,
            bone,
            basis=basis,
            steps=2,
        )


def boots(actor):
    for sign, side in SIDES:
        foot(actor, sign, side)
        wrist(actor, sign, side)


def foot(actor, side, tag):
    eva = actor.eva
    ankle = "Ankle" + tag
    shin = "Knee" + tag
    toe = mirror(ANKLE, side) - ANKLE.z * Z
    shape = [
        (0, 0.010, 0.065, 0.068, 0.139),
        (1, 0.017, 0.066, 0.067, 0.144),
        (2, 0.029, 0.067, 0.066, 0.144),
        (3, 0.035, 0.063, 0.067, 0.139),
        (4, 0.046, 0.062, 0.067, 0.139),
        (5, 0.066, 0.060, 0.068, 0.136),
        (6, 0.083, 0.058, 0.062, 0.127),
        (7, 0.095, 0.053, 0.023, 0.090),
        (8, 0.119, 0.052, 0.004, 0.066),
        (9, 0.155, 0.054, -0.003, 0.064),
        (10, 0.193, 0.057, -0.003, 0.065),
        (11, 0.23, 0.061, 0.003, 0.071),
        (12, 0.255, 0.062, 0.003, 0.070),
        (13, 0.262, 0.058, 0.003, 0.066),
        (14, 0.257, 0.043, 0.003, 0.047),
    ]

    def upper(u, v):
        level = u * 14
        z, w, y, r = spline(shape, level)
        a = v * TAU
        t = soft(cos(a), 0.674)
        x = w * soft(sin(a), 0.793) * (0.931 + 0.15 * t)
        y += r * t
        if eva:
            x *= 1.087
        bias = ease(0.14, 0.22, y)
        z += 0.015 * bias * ease(0.112, 0.025, z)
        flex = ease(0.142, 0.247, z) * 0.85
        p = toe + Vector((x, y, z))
        if z > 0.147:
            p.y += 0.011 * flex
        base = IVORY if eva else color("453c35")
        if level < 2.82:
            base = RUBBER
        elif level < 3.4:
            base = color("979795") if eva else color("696052")
        elif level < 4.1 or (level < 6 and y > 0.145):
            base = color("86878a") if eva else GRAPHITE
        if level > 11.3:
            base = KHAKI if eva else color("383331")
        shade = 1 + 0.036 * sin(38 * a) + 0.027 * cos(11 * level)
        return p, base * shade, blend(ankle, shin, flex), (v * 2, u * 1.64)

    actor.boots.grid(43, 44, upper, closed=True, caps=True)
    for i in range(11):
        y = -0.045 + 0.020 * i
        if i in (3, 4):
            continue
        width = 0.087 if i < 3 else 0.108
        plate(
            actor.seal,
            toe + Y * y + Z * 0.007,
            (width, 0.017, 0.014),
            RUBBER,
            ankle,
            bevel=0.003,
            steps=2,
        )
    sole = toe + Y * 0.114
    plate(
        actor.seal, sole + Z * 0.006, (0.108, 0.021, 0.012), GRAPHITE, ankle, bevel=0.003, steps=2
    )
    for j in [3.38, 4.02, 10.95]:
        pts = [upper(j / 14, i / 44)[0] for i in range(45)]
        cord(actor.boots, pts, 0.0028, STEEL if eva else RUBBER, ankle if j < 6 else shin)
    for i in [-1, 1]:
        line = [upper(j / 14, i * 0.27)[0] for j in (3, 5, 6, 7, 8, 9, 10, 11)]
        cord(
            actor.boots,
            line,
            0.0025,
            ALLOY if eva else KHAKI,
            lambda u: blend(ankle, shin, ease(0.56, 0.91, u)),
            steps=15,
        )
    if eva:
        plate(
            actor.polymer,
            toe + Y * 0.064 + Z * 0.18,
            (0.087, 0.021, 0.084),
            IVORY,
            shin,
            bevel=0.008,
        )
        for j in range(4):
            plate(
                actor.seal,
                toe + Y * 0.076 + Z * (0.156 + 0.015 * j),
                (0.067, 0.004, 0.006),
                ALLOY,
                shin,
            )
    else:
        for j in range(6):
            level = 6.78 + 0.729 * j
            a = upper(level / 14, 0)[0] + Y * 0.002
            b = blend(ankle, shin, ease(1.9, 6, j))
            for k in [-1, 1]:
                loop = upper(level / 14, k * 0.077)[0]
                far = upper((level + 0.37) / 14, -k * 0.077)[0]
                disc(actor.metal, loop, Y, 0.0064, 0.004, STEEL, b, 9)
                cord(actor.seal, [loop, a + Z * 0.004 + Y * 0.004, far], 0.0028, RUBBER, b, steps=5)
    bead(
        actor.webbing,
        toe + Z * 0.249 + Y * 0.009,
        X,
        Y,
        0.061 if not eva else 0.067,
        0.069,
        0.006,
        IVORY if eva else SAGE,
        shin,
    )


def wrist(actor, sign, tag):
    center = mirror(WRIST, sign)
    hand = "Wrist" + tag
    forearm = "Forearm" + tag
    eva = actor.eva
    radius = 0.06 if eva else 0.043

    def roll(u, v):
        angle = v * TAU
        k = sin(pi * u)
        z = u * 0.104 - 0.032
        r = radius * (0.845 + 0.183 * k + 0.029 * cos(u * 31))
        a = Z * z + Vector((cos(angle) * r, sin(angle) * r * 0.946, 0))
        a.y -= 0.019 * u
        a.x -= sign * 0.009 * u
        tone = (IVORY if eva else color("41413b")) * (0.83 + 0.18 * k)
        return center + a, tone, blend(hand, forearm, ease(0.166, 0.655, u)), (v, u)

    actor.gloves.grid(19, 25, roll, closed=True, flip=True)
    for h in (0.0, 0.027, 0.052):
        p = center + Z * h - Y * (h * 0.28) - X * (sign * h * 0.127)
        joint = forearm if h > 0 else hand
        r = radius * (0.93 if not h else 1.03)
        tint = STEEL if eva else GRAPHITE
        bead(actor.metal if eva else actor.gloves, p, X, Y, r, r, 0.0042, tint, joint)
    if eva:
        disc(
            actor.polymer,
            center - Y * 0.01 + 0.028 * Z,
            Z,
            radius * 1.044,
            0.031,
            RED if sign == 1 else color("385472"),
            forearm,
            30,
        )
    else:
        plate(
            actor.gloves,
            center + X * sign * 0.041 - Y * 0.008 + Z * 0.035,
            (0.041, 0.01, 0.024),
            GRAPHITE,
            forearm,
            basis=(Y, X, Z),
        )
        disc(
            actor.metal,
            center + X * sign * 0.048 - Y * 0.005 + Z * 0.035,
            X,
            0.005,
            0.004,
            STEEL,
            forearm,
            10,
        )
