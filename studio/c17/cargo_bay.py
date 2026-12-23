"""Two-leaf closure, tracks, sidewalls and overhead services."""

from math import atan, cos, hypot, pi, sin

from _shared.airframe import TAU, subdivide
from airlift import CENTRE, CROWN, FLOOR, HINGE, LIP, SIDES, Part, empty
from hull import PORTAL, RAMP_SLOPE, bottom, deck_height, door_width, port_uv

STROKE = atan(RAMP_SLOPE)
LENGTH = hypot(LIP - HINGE, deck_height(LIP) - FLOOR)
BED = FLOOR - 0.092


def closure(panel, stations):
    prev = None
    for s in stations:
        width = door_width(s)
        loop = bottom(s, width)
        height = deck_height(s) - 0.092
        feather = 0.5 + 0.5 * cos(pi * min(1, abs(s - LIP) / 3.43))
        loop = [(x, h + 0.583 * feather * (1 - (x / width) ** 2), z) for x, h, z in loop]
        loop.extend([(width - 0.011, height, s), (-width + 0.011, height, s)])
        row = panel.row(loop)
        if prev:
            panel.bridge(prev[:25], row[:25], "Skin", mapper=port_uv, closed=False)
            panel.bridge(
                prev[24:] + prev[:1],
                row[24:] + row[:1],
                lambda j: "Deck" if j == 1 else "Graphite",
                closed=False,
                smooth=False,
            )
        else:
            panel.face(row, "Track", False, reverse=True)
        prev = row
    panel.face(prev, "Graphite", False)


def rollers(p, start, length, sloped=False):
    angle = STROKE if sloped else 0

    def place(x, y, d):
        return (
            x,
            FLOOR + d * sin(angle) + (y - 0.092) * cos(angle),
            start + d * cos(angle) - (y - 0.092) * sin(angle),
        )

    def beam(x, h, width, height, mat):
        p.box(place(x, h, length / 2), (width, height, length), mat, rot=-angle)

    for side, _ in SIDES:
        for x in (0.49, 1.82):
            beam(side * x, 0.023, 0.334, 0.046, "Track")
            for offset in (-0.157, 0.157):
                beam(side * x + offset, 0.043, 0.034, 0.057, "Alloy")
            n = round(length / 0.256)
            for i in range(n):
                d = length * (i + 0.5) / n
                p.loft(
                    [
                        [
                            place(
                                side * x + dx,
                                0.045 + 0.047 * cos(j * pi / 4),
                                d + 0.047 * sin(j * pi / 4),
                            )
                            for j in range(8)
                        ]
                        for dx in (-0.134, 0.134)
                    ],
                    "Nickel",
                )
        for x in (0.188, 1.163, 2.144, 2.396):
            beam(side * x, 0.003, 0.026, 0.012, "Alloy")
        beam(side * 2.523, 0.073, 0.122, 0.146, "Titanium")
        beam(side * 2.46, 0.146, 0.037, 0.044, "Nickel")
        n = round(length / 0.562)
        for j in range(n):
            d = (j + 0.5) * length / n
            p.box(place(2.55 * side, 0.146, d), (0.165, 0.064, 0.256), "Alloy", rot=-angle)
            p.box(place(2.55 * side, 0.18, d), (0.084, 0.01, 0.132), "Seal", rot=-angle)
            p.box(place(1.163 * side, 0.012, d), (0.161, 0.026, 0.182), "Track", rot=-angle)
            p.box(place(1.163 * side, 0.029, d), (0.082, 0.009, 0.072), "Alloy", rot=-angle)
            if sloped:
                p.box(place(2.335 * side, 0.012, d), (0.088, 0.012, 0.341), "Ocher", rot=-angle)


def ramp(root):
    moving = Part("CargoRamp", (0, FLOOR, HINGE))
    closure(moving, subdivide([(HINGE,), (LIP,)], 0.31))
    rollers(moving, HINGE, LENGTH, True)
    for side, _ in SIDES:
        moving.ellipsoid(
            (side * 2.608, deck_height(33.84) + 0.078, 33.84), (0.109, 0.163, 0.23), "Alloy"
        )
    for i in range(23):
        x = (i - 11) * 0.226
        moving.box((x, deck_height(LIP) - 0.198, LIP + 0.021), (0.224, 0.184, 0.064), "Track")
        moving.box((x, deck_height(LIP) - 0.157, LIP + 0.058), (0.174, 0.063, 0.011), "Alloy")
        moving.box(
            (x, deck_height(LIP) - 0.181, LIP + 0.066),
            (0.046, 0.014, 0.006),
            "Ocher" if i % 2 else "Carbon",
        )
    for i in range(11):
        x = (i - 5) * 0.382
        height = deck_height(LIP) - 0.36 + 0.056 * (x / 2) ** 2
        moving.box((x, height, LIP + 0.023), (0.377, 0.131, 0.063), "Graphite")
        moving.box((x, height, LIP + 0.057), (0.342, 0.067, 0.019), "Titanium")
        for dx in (-0.133, 0.133):
            moving.tube(
                (x + dx, height, LIP + 0.064), (x + dx, height, LIP + 0.075), 0.014, "Alloy", 7
            )
    obj = moving.build(root)
    obj["travel"] = STROKE
    obj["lip"] = LENGTH
    for side, label in SIDES:
        empty(
            "RampJack" + label,
            (side * 2.601, deck_height(33.84) + 0.092 - FLOOR, CENTRE + 33.84 - HINGE),
            obj,
        )

    door = Part("AftDoor", (0, deck_height(CROWN), CROWN))
    closure(door, subdivide([(LIP,), *[r for r in PORTAL if r[0] > LIP]], 0.31))
    for j in range(11):
        s = LIP + 0.113 + j * 0.608
        door.box(
            (0, deck_height(s) - 0.039, s),
            (2 * door_width(s) - 0.172, 0.087, 0.069),
            "CargoFrame",
            rot=-STROKE,
        )
    for x in (-1.47, -0.68, 0, 0.68, 1.47):
        door.box(
            (x, deck_height(38.6) + 0.021, 38.6), (0.084, 0.053, 6.74), "CargoFrame", rot=-STROKE
        )
    for x in (-2.21, -1.43, -0.75, 0, 0.75, 1.43, 2.21):
        door.box((x, deck_height(LIP) - 0.223, LIP + 0.035), (0.21, 0.224, 0.112), "Alloy")
    door.build(root)["travel"] = 0.493


def ceiling_duct(p, x, h, radius):
    s = 33.84
    bend = 0.302
    n = 16
    rings = []
    for i in range(9):
        pitch = max(0, i - 1) * pi / 14
        station = 9.56 if i == 0 else s + bend * sin(pitch)
        height = h + bend * (1 - cos(pitch))
        rings.append(
            [
                (
                    x + radius * cos(a),
                    height + radius * sin(a) * cos(pitch),
                    station - radius * sin(a) * sin(pitch),
                )
                for a in (j * TAU / n for j in range(n))
            ]
        )
    rings.append([(u, 2.832, z) for u, _, z in rings[-1]])
    p.loft(rings, "CargoFrame")
    p.box((x, 2.639, s + bend), (2.58 * radius, 0.054, 2.69 * radius), "Titanium", 0.006)
    for i in range(13):
        d = 11.035 + i * 1.83
        p.tube((x, h, d - 0.046), (x, h, d + 0.046), radius + 0.018, "Seal", n)
        p.tube((x, h, d - 0.025), (x, h, d + 0.025), radius + 0.024, "Alloy", n)
        p.box((x, h + radius + 0.091, d), (0.043, 0.193, 0.048), "Titanium")
    p.tube((x, h, s - 0.285), (x, h, s - 0.024), radius * 1.067, "Track", n)
    for i in range(6):
        d = s - 0.281 + i * 0.047
        p.tube((x, h, d), (x, h, d + 0.019), radius * 1.104, "Alloy", n)


def service_lines(p, side):
    x = 2.535 * side
    p.box((x, 1.142, 34.831), (0.279, 0.845, 0.197), "CargoFrame", 0.01)
    p.box((x, 1.142, 34.94), (0.219, 0.719, 0.031), "Track", 0.006)
    for i in range(4):
        h = 0.898 + 0.162 * i
        p.box((x, h, 34.958), (0.159, 0.031, 0.018), "Titanium")
    for y, r, mat in [
        (1.276, 0.066, "Carbon"),
        (1.108, 0.069, "Alloy"),
        (0.963, 0.034, "Service"),
        (0.806, 0.052, "CargoFrame"),
        (1.404, 0.033, "Track"),
    ]:
        p.tube((x, y, 9.56), (x, y, 34.734), r, mat, 12)
        for d in (24.378, 28.038, 30.783, 32.613, 34.443):
            p.tube((x, y, d - 0.043), (x, y, d + 0.043), r + 0.013, "Seal", 8)
    for j in range(14):
        s = 10.653 + j * 1.83
        p.box((2.446 * side, 1.123, s), (0.026, 0.816, 0.066), "Alloy")
        for y in (0.748, 1.477):
            p.box((2.564 * side, y, s), (0.289, 0.044, 0.07), "Titanium")
    for x, h, r in [(0.842, 2.368, 0.061), (1.607, 2.18, 0.152)]:
        ceiling_duct(p, side * x, h, r)


def lining(p, root):
    frames = [
        (9.56, -2.043, 2.74, 1.17, 2.586),
        (HINGE, -2.043, 2.74, 1.17, 2.586),
        (LIP, deck_height(LIP) - 0.171, 2.74, 1.54, 2.945),
        (37.68, deck_height(37.68) - 0.14, 2.559, 1.73, 3.041),
        (39.9, deck_height(39.9) - 0.14, 2.167, 1.96, 3.016),
        (CROWN, deck_height(CROWN) - 0.14, 1.608, 2.041, 2.755),
    ]
    prev = None
    for s, lo, w, hi, ceiling in frames:
        side = [
            (w, lo),
            (w - 0.032, hi),
            (0.926 * w, hi + 0.312),
            (0.726 * w, ceiling - 0.225),
            (0.372 * w, ceiling),
        ]
        points = [(x, h, s) for x, h in side] + [(-x, h, s) for x, h in reversed(side)]
        row = p.row(points)
        if prev:
            p.bridge(
                prev,
                row,
                "CargoLiner",
                False,
                True,
                False,
                lambda points: [((s - 9.56) / 32.62, (h + 2.23) / 5.51) for _, h, s in points],
            )
        else:
            p.face(row, "Track", False)
        prev = row
    p.face(prev, "Track", False, reverse=True)
    for side, label in SIDES:
        p.cable(
            [
                (side * 2.711, FLOOR, HINGE),
                (side * 2.719, deck_height(LIP) - 0.191, LIP),
                (side * 2.545, deck_height(37.68) - 0.16, 37.68),
                (side * 2.14, deck_height(39.9) - 0.13, 39.9),
                (side * 1.627, deck_height(CROWN) - 0.128, CROWN),
            ],
            0.053,
            "Graphite",
            8,
        )
        for i in range(27):
            s = 10.12 + i * 0.915
            if s < HINGE:
                p.box((side * 2.654, -0.269, s), (0.096, 3.487, 0.092), "CargoFrame")
            else:
                bottom_y = deck_height(s)
                p.box(
                    (side * 2.654, (bottom_y + 1.56) / 2, s),
                    (0.084, 1.56 - bottom_y, 0.093),
                    "Alloy",
                )
            p.cable(
                [
                    (side * 2.654, 1.47, s),
                    (side * 1.96, 2.252, s),
                    (side * 0.946, 2.506, s),
                    (0, 2.506, s),
                ],
                0.068,
                "CargoFrame",
                6,
            )
            p.box((side * 2.26, 1.756, s + 0.012), (0.417, 0.192, 0.282), "Track", 0.008)
            p.box((side * 2.212, 1.674, s + 0.016), (0.395, 0.109, 0.211), "Lamp", 0.009)
            for offset in (-0.073, 0.076):
                p.box((side * 2.203, 1.617, s + 0.016 + offset), (0.419, 0.019, 0.013), "Titanium")
            p.box((side * 2.022, 1.704, s + 0.016), (0.067, 0.173, 0.276), "Alloy", 0.006)
            if s < 34.71:
                for d in (0.168, 0.433, 0.668):
                    p.box((side * 2.576, 1.068, s + d), (0.071, 0.627, 0.031), "Track")
                p.box((side * 2.451, 0.688, s + 0.401), (0.142, 0.188, 0.794), "CargoFrame")
                for k in range(3):
                    p.box(
                        (side * 2.372, 0.681, s + 0.141 + k * 0.264), (0.02, 0.117, 0.156), "Track"
                    )
                    p.box(
                        (side * 2.358, 0.71, s + 0.134 + k * 0.264), (0.014, 0.015, 0.089), "Switch"
                    )
                p.box((side * 2.365, 1.761, s), (0.186, 0.235, 0.316), "Titanium")
            if i % 2 == 0 and s < HINGE:
                p.box((side * 2.448, -0.261, s + 0.433), (0.284, 1.67, 1.51), "Seat")
                for dz in (0.028, 0.77):
                    p.box((side * 2.279, -0.267, s + dz), (0.055, 1.663, 0.072), "Track")
                p.box((side * 2.277, -1.074, s + 0.434), (0.093, 0.099, 1.46), "Alloy")
        service_lines(p, side)
        anchor = (side * 2.612, 1.341, 32.217)
        p.box(anchor, (0.214, 0.531, 0.441), "Track", 0.01)
        empty("JackMount" + label, anchor, root)

        p.box((side * 2.664, 0.241, 33.14), (0.131, 0.72, 0.371), "CargoFrame", 0.009)
        p.box((side * 2.529, 0.241, 33.131), (0.213, 0.638, 0.293), "Track", 0.011)
        for j, finish in enumerate(["HoldRed", "Lamp", "Signal"]):
            h = 0.443 - 0.203 * j
            x = side * 2.526
            p.tube((x, h, 33.265), (x, h, 33.312), 0.089, "Seal", 16)
            p.tube((x, h, 33.312), (x, h, 33.324), 0.073, "Titanium", 16)
            p.ellipsoid((x, h, 33.32), (0.062, 0.062, 0.032), finish, 16, 6)


def cargo_bay(root):
    ramp(root)
    p = Part("CargoHold")
    p.box((0, BED - 0.095, (9.56 + HINGE) / 2), (5.486, 0.19, HINGE - 9.56), "Deck")
    rollers(p, 9.56, HINGE - 9.56)
    lining(p, root)
    p.build(root)
