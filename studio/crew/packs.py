"""Hard upper torso, display, cooling manifolds and EVA life-support pack."""

from math import cos, sin

from _shared.skinning import TAU, X, Y, Z, blend, color, ease, spline
from hardware import ALLOY, GRAPHITE, IVORY, RED, RUBBER, STEEL, bead, cord, disc, plate
from mathutils import Vector
from rig import SIDES, mirror
from stitch import belt, pocket, web

BONE = "Chest"
CLOTH = color("d3d1c5")
BLUE = color("284f76")


def pack(actor, legs):
    white = actor.polymer
    textile = actor.webbing
    hard = actor.metal

    def enclosure(u, v):
        z, w, d, y = spline(
            [
                (0, 0.923, 0.173, 0.161, 0.021),
                (1, 0.989, 0.224, 0.181, 0.022),
                (2, 1.118, 0.244, 0.193, 0.032),
                (3, 1.29, 0.249, 0.197, 0.049),
                (4, 1.412, 0.243, 0.195, 0.049),
                (5, 1.51, 0.231, 0.186, 0.036),
                (6, 1.563, 0.17, 0.169, 0.026),
            ],
            u * 6,
        )
        a = TAU * v
        rigid = ease(0.28, 0.421, u)
        fold = 0.009 * sin(u * 85 + 1.07 * sin(a * 3) + 0.667 * sin(a * 7)) + 0.0031 * sin(
            u * 135 + 4 * a
        )
        fold *= ease(0.016, 0.116, u) * (1 - rigid)
        point = Vector(((w + fold) * sin(a), y + (d + fold) * cos(a), z))
        tone = IVORY * (0.935 + fold * 6 + 0.036 * cos(a * 14))
        bone = blend("Pelvis", blend("Spine", BONE, rigid), ease(0.08, 0.27, u))
        return point, tone, bone, (v * 4, u * 3)

    textile.grid(96, 84, enclosure, closed=True, caps=True, wrap=4)
    for t in [0.123, 0.337, 0.368, 0.774, 0.936]:
        points = [enclosure(t, j / 67)[0] for j in range(68)]
        b = enclosure(t, 0)[2]
        cord(textile, points, 0.0067, CLOTH, b)
    back = Vector((0, -0.242, 1.406))
    plate(textile, back, (0.497, 0.246, 0.774), CLOTH, BONE, bevel=0.044, steps=8)
    plate(white, back + Y * 0.105, (0.465, 0.063, 0.619), IVORY, BONE, bevel=0.039, steps=7)
    plate(textile, back - Y * 0.111, (0.466, 0.049, 0.683), IVORY, BONE, bevel=0.024, steps=7)
    for k in [-1, 1]:
        edge = back + X * (0.222 * k) - Y * 0.128
        cord(textile, [edge - Z * 0.312, edge + Z * 0.312], 0.007, CLOTH, BONE)
        for j in [-1, 1]:
            plate(white, edge + Z * 0.282 * j, (0.032, 0.04, 0.067), CLOTH, BONE, bevel=0.009)
            disc(hard, edge - Y * 0.02 + Z * 0.282 * j, Y, 0.008, 0.006, STEEL, BONE)
    for height in [-0.238, 0.182, 0.239]:
        belt_y = back + Z * height
        path = [
            belt_y + Vector((x, y, 0))
            for x, y in [
                (-0.222, 0.047),
                (-0.253, -0.083),
                (-0.238, -0.125),
                (-0.17, -0.139),
                (0, -0.139),
                (0.17, -0.139),
                (0.238, -0.125),
                (0.253, -0.083),
                (0.222, 0.047),
            ]
        ]
        web(textile, path, 0.024, Z, CLOTH, BONE)
    back_panel = back - Y * 0.145
    pocket(actor, back_panel, -Y, BONE, 0.342, 0.313, 0.026, CLOTH, flap=True)
    for j in range(3):
        plate(white, back_panel + Z * (0.267 + 0.015 * j), (0.298, 0.012, 0.006), IVORY, BONE)
    for j in range(2):
        plate(white, back_panel - Z * (0.286 + 0.015 * j), (0.36, 0.012, 0.01), STEEL, BONE)
    center = Vector((0, 0.237, 1.384))
    plate(textile, center - Y * 0.043, (0.347, 0.083, 0.232), CLOTH, BONE, bevel=0.029, steps=7)
    plate(white, center, (0.295, 0.097, 0.188), IVORY, BONE, bevel=0.014, steps=6)
    plate(hard, center + Y * 0.049, (0.253, 0.013, 0.118), ALLOY, BONE, bevel=0.006)
    plate(actor.seal, center + Y * 0.057 + Z * 0.029, (0.208, 0.009, 0.036), GRAPHITE, BONE)
    plate(hard, center + Y * 0.063 + Z * 0.029, (0.186, 0.006, 0.023), color("465957"), BONE)
    for i in range(4):
        p = center + X * (i - 1.5) * 0.053 + Y * 0.063 - Z * 0.024
        disc(actor.seal, p, Y, 0.019, 0.012, RUBBER, BONE)
        disc(white, p + Y * 0.009, Y, 0.014, 0.012, CLOTH if i < 3 else RED, BONE)
        plate(white, p + Y * 0.019, (0.007, 0.011, 0.027), IVORY, BONE)
    for sign, side in SIDES:
        leg = legs[sign]
        belt(actor, leg, sign, 0.778, 0.028, RED)
        belt(actor, leg, sign, 0.591, 0.026, CLOTH)
        for h in [0.45, 0.481]:
            belt(actor, leg, sign, h, 0.011, CLOTH)
        p, b = leg(mirror((0.174, 0, 0.677), sign), Y, 0.012)
        pocket(
            actor,
            p,
            Vector((0.146 * sign, 0.974, 0.14)).normalized(),
            b,
            0.133,
            0.134,
            0.019,
            IVORY,
        )
        p, b = leg(mirror((0.162, 0.014, 0.336), sign), X * sign, 0.006)
        pocket(
            actor,
            p,
            Vector((0.85 * sign, 0.527, 0)),
            b,
            0.09,
            0.111,
            0.021,
            CLOTH,
            flap=False,
            zipper=True,
        )
        upper = mirror((0.209, -0.019, 1.463), sign)
        axis = mirror((0.952, 0.006, -0.319), sign).normalized()
        orth = axis.cross(Y)
        for i in range(2):
            bead(
                textile,
                upper + axis * 0.019 * i,
                Y,
                orth,
                0.108,
                0.101,
                0.012,
                CLOTH,
                {"Clavicle" + side: 0.47, "Arm" + side: 0.53},
                47,
            )
        normal = mirror((0.38, 0.925, 0), sign)
        for i, hue in enumerate((RED, BLUE)):
            p = mirror((0.107, 0.201, 1.156 + 0.091 * i), sign)
            disc(hard, p, normal, 0.048, 0.048, STEEL, BONE, 29)
            disc(white, p + normal * 0.028, normal, 0.041, 0.028, hue, BONE, 26)
            disc(actor.seal, p + normal * 0.045, normal, 0.027, 0.017, GRAPHITE, BONE, 25)
            disc(hard, p + normal * 0.056, normal, 0.018, 0.017, ALLOY, BONE, 25)
            if i == 1:
                line = [
                    p + normal * 0.057,
                    p + normal * 0.101 - Z * 0.018,
                    mirror((0.177, 0.276, 1.097), sign),
                    mirror((0.262, 0.102, 1.092), sign),
                    mirror((0.287, -0.081, 1.158), sign),
                    mirror((0.288, -0.147, 1.216), sign),
                    mirror((0.283, -0.184, 1.249), sign),
                    mirror((0.268, -0.198, 1.253), sign),
                ]
                port = mirror((0.248, -0.198, 1.253), sign)
                plate(
                    white,
                    port,
                    (0.099, 0.014, 0.138),
                    CLOTH,
                    BONE,
                    basis=(Y, X * sign, Z),
                    bevel=0.017,
                )
                for height, radius, finish in [
                    (0.007, 0.046, STEEL),
                    (0.016, 0.041, CLOTH),
                    (0.024, 0.032, ALLOY),
                    (0.029, 0.023, RUBBER),
                ]:
                    disc(hard, port + X * height * sign, X, radius, 0.011, finish, BONE, 26)
                cord(textile, line, 0.016, IVORY, BONE, steps=52, sides=14)
                for j in range(3):
                    disc(
                        actor.seal,
                        line[0] + (line[1] - line[0]) * (0.18 + 0.14 * j),
                        line[1] - line[0],
                        0.019,
                        0.0049,
                        GRAPHITE,
                        BONE,
                    )
                    disc(
                        textile,
                        line[-2] + (line[-3] - line[-2]) * (0.16 + 0.192 * j),
                        line[-3] - line[-2],
                        0.019,
                        0.0051,
                        CLOTH,
                        BONE,
                    )
        for j in (-1, 1):
            bolt = center + Vector((sign * 0.137, 0.048, j * 0.078))
            disc(hard, bolt, Y, 0.0035, 0.006, STEEL, BONE, 8)
        edge = back + X * sign * 0.248
        for d in [-0.073, 0.071]:
            points = [edge + Y * d + Z * z for z in [-0.311, -0.03, 0.1, 0.32]]
            cord(textile, points, 0.0046, CLOTH * 0.86, BONE)
        pouch = edge + Z * 0.184
        plate(
            textile, pouch, (0.134, 0.016, 0.152), IVORY, BONE, basis=(Y, X * sign, Z), bevel=0.018
        )
        plate(
            textile,
            pouch + X * sign * 0.008 + Z * 0.046,
            (0.131, 0.012, 0.052),
            CLOTH,
            BONE,
            basis=(Y, X * sign, Z),
            bevel=0.006,
        )
        disc(hard, pouch + X * sign * 0.016 + Z * 0.035, X, 0.006, 0.005, STEEL, BONE, 10)
        clip = back + Vector((0.248 * sign, 0, 0.046))
        plate(hard, clip, (0.064, 0.036, 0.052), ALLOY, BONE, basis=(Y, X, Z))
        disc(white, clip + X * sign * 0.018, X, 0.018, 0.019, BLUE, BONE)
