"""Contoured riding pad, raised cantle and four measured contact points."""

from math import cos, pi, sin

from _shared.patina import Field, pbr, smooth
from _shared.skinning import TAU, X, Y, Z, color, ease, lens, sweep
from bridle import stations
from form import ADULT_SCALE, spine_weights, trunk
from mathutils import Vector
from tree import carve, stirrup

SEAT = trunk(1.914, 0) * ADULT_SCALE + Z * 0.852
BRASS = color("926f4b")
OAK = color("50291e")
OXBLOOD = color("5f3028")
SUEDE = color("764836")
WAX = color("d3a574")


def tack(drake):
    leather = drake.leather = drake.surface("Tack", 0.607, 0, True)
    metal = drake.surface("Brass", 0.617, 0.57)
    field = Field(384, 81)
    grain = field.noise(111, 27) + field.noise(178) * 0.43
    oxide = field.noise(8, 14) + field.noise(24) * 0.518
    scratches = smooth(0.706, 0.947, grain + 0.24 * oxide)
    color = 0.876 + 0.13 * grain - 0.187 * oxide - 0.32 * scratches
    pbr(
        [metal],
        "Saddle fittings",
        color,
        0.056 * grain - 0.163 * scratches,
        1.27,
        0.526 + 0.11 * grain + 0.176 * oxide,
    )
    seat = drake.joint("Seat", SEAT, "Chest")

    def cord(points, r, tint, sides=6):
        sweep(leather, points, [r] * len(points), tint, seat, steps=len(points) - 1, sides=sides)

    def pad(u, v):
        a = (v - 0.5) * 2.328
        y = 1.901 + (u - 0.5) * (1.78 - 0.301 * a * a) + 0.064 * a * a
        out = Vector((sin(a), 0, cos(a)))
        p = trunk(y, a) * ADULT_SCALE + out * (
            0.096 + 0.066 * (1 - a * a) + 0.006 * cos(a * 33 + 6 * u)
        )
        return p, out

    def blanket(u, v):
        p, _ = pad(u, v)
        bias = min(u, v, 1 - u, 1 - v)
        tint = OXBLOOD if bias > 0.08 else OAK
        return p, tint * (0.827 + 0.063 * sin(v * 51) + 0.04 * sin(u * 12)), seat, (v, u)

    leather.grid(23, 48, blanket, flip=True)
    for i in (0, 1):
        for transpose in (True, False):

            def edge(t, margin=0, i=i, transpose=transpose):
                u = abs(i - margin)
                return pad(u, t) if transpose else pad(t, u)

            cord([edge(j / 68)[0] for j in range(69)], 0.028, SUEDE)
            cord([edge(j / 68, 0.059)[0] for j in range(69)], 0.014, OAK)
            count = 44 if transpose else 24
            for j in range(count):
                a, n = edge((j + 0.1) / count, 0.029)
                b, _ = edge((j + 0.708) / count, 0.029)
                cord([a + n * 0.004, b + n * 0.004], 0.005, WAX, 4)
    carve(leather, metal, seat, SEAT)
    stations(drake, leather, metal)
    for side in (-1, 1):
        suffix = "R" if side > 0 else "L"

        def pos(x, y, z, side=side):
            return SEAT + Vector((side * x, y, z))

        def ring(p, a, b, r, tube):
            points = [p + (a * sin(i * TAU / 24) + b * cos(i * TAU / 24)) * r for i in range(25)]
            sweep(
                metal, points, [tube] * len(points), BRASS, seat, steps=24, sides=9, ref=a.cross(b)
            )

        def rivet(p, direction, bone=seat):
            along = direction.cross(Y).normalized()
            lens(metal, p, (along, direction, Y), (0.029, 0.015, 0.029), BRASS, bone, 11)

        drake.joint("Grip" + suffix, pos(0.182, 0.548, 0.299), seat)
        stirrup(drake, metal, leather, pos, seat, side, suffix)
        buckle = trunk(2.084, side * 0.958) * ADULT_SCALE + Vector((side * 0.129, 0, 0.06))
        ring(buckle, Y, Z, 0.152, 0.026)
        ring(buckle, Y, Z, 0.092, 0.011)
        for i in (-1, 1):
            path = [
                pos(0.488, 0.309 * i, -0.673),
                pos(0.842, 0.228 * i + 0.049, -0.861),
                trunk(1.996 + i * 0.133, side * 0.71) * ADULT_SCALE
                + Vector((0.134 * side, 0, 0.14)),
                buckle + Y * 0.109 * i,
                buckle - Y * 0.022 * i - Z * 0.127,
            ]
            sweep(
                leather,
                path,
                [0.098, 0.091, 0.087, 0.085, 0.073],
                OAK,
                seat,
                steps=13,
                ratio=0.241,
                ref=X,
            )
            rivet(buckle + Y * 0.123 * i + X * 0.019 * side, X * side)

        def girth(u, v, side=side):
            edge = min(v, 1 - v)
            y = 2.147 - 0.358 * u + 0.213 * (v - 0.5) / 0.875
            a = side * (0.958 + (pi - 0.958) * u)
            normal = Vector((sin(a), 0, cos(a)))
            belly = max(0, 1 - ((pi - abs(a)) / 0.963) ** 2)
            rim = ease(0, 0.0625, edge)
            p = trunk(y, a) * ADULT_SCALE + normal * (0.038 + 0.006 * ease(0.173, 0.066, edge))
            p.z -= 0.121 * ADULT_SCALE * belly
            p -= normal * (0.075 * (1 - rim))
            tone = OAK.lerp(SUEDE, ease(0.139, 0.057, edge))
            return p, tone * (0.38 + rim * 0.62), spine_weights(y), (v, u * 7)

        leather.grid(64, 16, girth, flip=side < 0)
        for v in (0.125, 0.875):
            for i in range(60):
                a, _, w, _ = girth((i + 0.08) / 60, v)
                b = girth((i + 0.766) / 60, v)[0]
                sweep(leather, [a, b], [0.0043, 0.0043], WAX * 0.64, w, steps=1, sides=4)
        for i in range(7):
            p, _, w, _ = girth(0.092 + 0.024 * i, 0.46)
            rivet(p, X * side, w)
