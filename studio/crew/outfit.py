"""Parachute harness, survival vest and anti-G trousers or the pressure suit harness."""

from math import cos, sin

from _shared.skinning import TAU, X, Y, Z, blend, color, ease, spline, sweep
from hardware import (
    ALLOY,
    GRAPHITE,
    IVORY,
    KHAKI,
    OCHRE,
    RUBBER,
    SAGE,
    STEEL,
    bead,
    clasp,
    cord,
    disc,
    plate,
)
from mathutils import Vector
from packs import pack
from rig import SIDES, mirror
from stitch import belt, cuts, piping, pocket, web

OLIVE = color("50553f")
BELT = color("373d32")
CHEST = "Chest"


def equipment(actor):
    arm = cuts(actor, "arm", "sleeve")
    leg = {s: cuts(actor, "leg", "thigh", side=s) for s, _ in SIDES}
    for s, side in SIDES:

        def outer(i, s=s):
            z = 0.33 + i * 0.0089
            return Vector((0.229 * s, 0.028 + sin(z * 8) * 0.019, z))

        piping(
            actor,
            leg[s],
            [outer(i) for i in range(65)],
            s * X,
            IVORY * 0.67 if actor.eva else OLIVE,
        )
        piping(
            actor,
            arm,
            [mirror((0.318, -0.013, 0.953 + 0.008 * i), s) for i in range(57)],
            s * X,
            IVORY * 0.73 if actor.eva else OLIVE,
        )
        patch(actor, s, side)
    if actor.eva:
        pack(actor, leg)
    else:
        harness(actor, leg)


def patch(actor, s, side):
    normal = Vector((0.944 * s, 0.25, 0.217)).normalized()
    x = normal.cross(Z).normalized()
    up = x.cross(normal)
    basis = x, normal, up
    arm = "Arm" + side
    p = mirror((0.321 if actor.eva else 0.286, -0.028, 1.377), s)
    tint = IVORY if actor.eva else OLIVE
    if s == 1:
        pocket(
            actor,
            p - normal * 0.011,
            normal,
            arm,
            0.096,
            0.12,
            0.023,
            tint,
            flap=False,
            zipper=True,
        )
        return
    plate(
        actor.webbing, p - normal * 0.009, (0.102, 0.03, 0.11), tint, arm, basis=basis, bevel=0.024
    )
    disc(
        actor.webbing,
        p,
        normal,
        0.045,
        0.014,
        color("283940") if actor.eva else color("3d4036"),
        arm,
        32,
    )
    bead(
        actor.webbing,
        p + normal * 0.007,
        x,
        up,
        0.041,
        0.041,
        0.0025,
        IVORY if actor.eva else KHAKI,
        arm,
        32,
    )
    for j in range(3):
        apex = p + normal * 0.008 + up * (0.026 - 0.012 * j)
        span = 0.017 + j * 0.005
        line = [apex - x * span - up * 0.013, apex + up * 0.003, apex + x * span - up * 0.013]
        cord(actor.webbing, line, 0.0031, IVORY if j < 2 else OCHRE, arm, steps=5)


def harness(actor, leg):
    webbing = actor.webbing

    def band(u, v):
        z, w, d, mid = spline(
            [
                (0, 0.969, 0.184, 0.132, 0.006),
                (1, 1.008, 0.207, 0.145, 0.012),
                (2, 1.078, 0.194, 0.145, 0.012),
                (3, 1.177, 0.189, 0.152, 0.015),
                (4, 1.29, 0.211, 0.15, 0.019),
                (5, 1.399, 0.22, 0.147, 0.023),
                (6, 1.464, 0.205, 0.126, 0.016),
                (7, 1.511, 0.172, 0.102, 0.013),
                (8, 1.531, 0.095, 0.085, 0.008),
            ],
            8 * u,
        )
        a = TAU * v
        ripple = 0.004 * sin(8 * a + 21 * u) + 0.003 * sin(17 * a - 31 * u)
        p = Vector(((w + ripple) * sin(a), mid + (d + ripple) * cos(a), z))
        joint = blend("Spine", CHEST, ease(1.136, 1.365, z))
        return (
            p,
            OLIVE * (0.769 + ripple * 18),
            blend("Pelvis", joint, ease(0.966, 1.089, z)),
            (v * 4, u * 2),
        )

    webbing.grid(42, 56, band, closed=True, caps=True)
    collar = Vector((0, 0.01, 1.526))
    for step in range(3):
        bead(
            webbing,
            collar + Z * 0.012 * step,
            X,
            Y,
            0.109,
            0.104,
            0.021 - step * 0.002,
            OLIVE,
            CHEST,
        )
    for s, _ in SIDES:

        def loc(x, y, z, s=s):
            return mirror((x, y, z), s)

        path = [
            loc(0.003, -0.095, 1.496),
            loc(0.097, -0.084, 1.523),
            loc(0.139, 0.013, 1.521),
            loc(0.128, 0.115, 1.466),
            loc(0.119, 0.156, 1.38),
            loc(0.094, 0.168, 1.305),
        ]
        sweep(
            webbing,
            path,
            [0.046, 0.043, 0.047, 0.048, 0.046, 0.037],
            lambda t, v: SAGE * (0.87 + 0.081 * sin(t * 67 + v * 9)),
            CHEST,
            ref=X * s,
            steps=37,
            sides=22,
            ratio=1.212,
            flutes=0.046,
            uv_scale=3.5,
        )
        cord(webbing, [p + X * s * 0.051 for p in path[1:]], 0.0047, OLIVE, CHEST, steps=20)
        strap = [
            loc(0.054, -0.142, 1.156),
            loc(0.133, -0.129, 1.323),
            loc(0.149, -0.097, 1.46),
            loc(0.161, -0.042, 1.53),
            loc(0.157, 0.082, 1.525),
            loc(0.135, 0.185, 1.437),
            loc(0.116, 0.222, 1.334),
            loc(0.124, 0.166, 1.234),
            loc(0.14, 0.114, 1.121),
            loc(0.169, 0.086, 1.049),
        ]

        def shoulders(t):
            return blend(CHEST, "Spine", max(ease(0.687, 0.926, t), ease(0.22, 0, t)))

        web(webbing, strap, 0.052, X, color("817963"), shoulders)
        for p in [loc(0.132, 0.2, 1.429), loc(0.116, 0.22, 1.348)]:
            clasp(actor, p, (X, Y, Z), CHEST, 0.055)
            for k in [-1, 1]:
                disc(actor.metal, p + X * 0.027 * k + Y * 0.009, Y, 0.004, 0.005, STEEL, CHEST, 9)
        p = loc(0.129, 0.136, 1.247)
        normal = Vector((0.38 * s, 0.926, 0))
        pocket(actor, p, normal, CHEST, 0.117, 0.166, 0.053, OLIVE, zipper=s > 0, flap=s < 0)
        thigh = leg[s]
        belt(actor, thigh, s, 0.802, 0.042, BELT)
        belt(actor, thigh, s, 0.611, 0.036, BELT)
        p, b = thigh(loc(0.125, 0, 0.611), s * X, 0.012)
        clasp(actor, p, (Y, X * s, Z), b, 0.034)
        if s == -1:
            n = Vector((-0.081, 0.992, 0.149)).normalized()
            x = n.cross(Z).normalized()
            basis = x, n, x.cross(n)
            p, b = thigh(loc(0.131, 0, 0.716), Y, 0.01)
            plate(webbing, p - n * 0.005, (0.115, 0.03, 0.18), BELT, b, basis=basis, bevel=0.013)
            plate(
                webbing,
                p + n * 0.011,
                (0.093, 0.003, 0.151),
                color("98998b"),
                b,
                basis=basis,
                bevel=0.001,
            )
            for j in range(11):
                for offset, length in [(-0.03, 0.018), (0.012, 0.046 + 0.009 * cos(j * 3.41))]:
                    point = p + n * 0.013 + x * offset + basis[2] * (0.059 - 0.0115 * j)
                    plate(
                        webbing,
                        point,
                        (length, 0.001, 0.0014 if j % 3 else 0.003),
                        KHAKI if j % 3 else SAGE,
                        b,
                        basis=basis,
                        steps=2,
                    )
            plate(
                actor.metal,
                p + n * 0.015 + basis[2] * 0.074,
                (0.051, 0.006, 0.012),
                STEEL,
                b,
                basis=basis,
            )
        else:
            p, b = thigh(loc(0.146, 0, 0.723), Y, 0.009)
            pocket(
                actor,
                p,
                Vector((0.103, 0.986, 0.128)).normalized(),
                b,
                0.141,
                0.198,
                0.032,
                OLIVE,
                zipper=True,
            )
        p, b = thigh(loc(0.155, 0.023, 0.385), X * s, 0.003)
        pocket(
            actor,
            p,
            Vector((s * 0.94, 0.332, 0.0)).normalized(),
            b,
            0.091,
            0.146,
            0.021,
            SAGE,
            flap=False,
            zipper=True,
        )

    def waist(t, v):
        p, dye, bone, uv = band(0.156 + 0.105 * t, v)
        p.x *= 1.033
        p.y *= 1.078
        return p, BELT, bone, uv

    webbing.grid(6, 56, waist, closed=True)
    for t in (0.05, 0.95):
        cord(webbing, [waist(t, i / 56)[0] for i in range(57)], 0.0023, OLIVE, "Pelvis")
    plate(
        actor.metal, Vector((0, 0.175, 1.049)), (0.072, 0.019, 0.058), STEEL, "Pelvis", bevel=0.005
    )
    plate(actor.seal, Vector((0, 0.185, 1.049)), (0.053, 0.01, 0.041), GRAPHITE, "Pelvis")
    line = [band(0.188 + 0.605 * i / 53, 0)[0] + 0.004 * Y for i in range(54)]
    cord(webbing, line, 0.0082, BELT, lambda t: blend("Spine", CHEST, ease(0.16, 0.62, t)))
    for i, p in enumerate(line):
        b = blend("Spine", CHEST, ease(0.16, 0.62, i / 53))
        plate(actor.metal, p + Y * 0.007, (0.009, 0.001, 0.002), STEEL, b, steps=2)
    for z in (1.14, 1.288):
        b = "Spine" if z < 1.2 else CHEST
        p = Vector((0, 0.184, z))
        plate(webbing, p, (0.221, 0.022, 0.045), BELT, b, bevel=0.007)
        clasp(actor, p + Y * 0.016, (X, Y, Z), b, 0.04)
        if z < 1.2:
            disc(actor.metal, p + Y * 0.02, Y, 0.032, 0.016, GRAPHITE, b, 22)
            disc(actor.metal, p + Y * 0.031, Y, 0.023, 0.009, ALLOY, b, 20)
            plate(actor.polymer, p + Y * 0.038, (0.031, 0.009, 0.008), RUBBER, b)

    p = Vector((0, -0.145, 1.33))
    pocket(actor, p, -Y, CHEST, 0.265, 0.336, 0.069, OLIVE, flap=True)
    for s, _ in SIDES:
        left = mirror((0.099, -0.201, 1.433), s)
        line = [left, mirror((0.04, -0.223, 1.35), s), mirror((-0.074, -0.202, 1.205), s)]
        web(webbing, line, 0.032, Vector((1, 0, -0.66 * s)), BELT, CHEST)
    cord(
        webbing,
        [Vector((x, -0.155, 1.465 + 0.041 * cos(25 * x))) for x in (-0.05, -0.03, 0.03, 0.05)],
        0.0082,
        OCHRE,
        CHEST,
        steps=14,
    )
