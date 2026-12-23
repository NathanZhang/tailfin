"""Swept supercritical planform with a continuously blended tip under cruise load."""

from math import cos, pi, sin, sqrt

from widebody_bays import cut_wells
from widebody_mesh import TAU, Part, interp, subdivide

WING = [
    (1.61, 23.72, 16.36, -1.42, 0.153, 0.051),
    (3.48, 25.635, 14.45, -1.38, 0.147, 0.05),
    (5, 26.656, 13.571, -1.25, 0.141, 0.046),
    (7.3, 28.25, 12.135, -1.04, 0.134, 0.041),
    (9.62, 29.815, 10.86, -0.795, 0.127, 0.034),
    (11.54, 31.125, 9.592, -0.588, 0.122, 0.026),
    (14, 32.77, 8.11, -0.312, 0.115, 0.022),
    (16.12, 34.181, 7.146, -0.04, 0.113, 0.019),
    (18.2, 35.57, 6.36, 0.286, 0.11, 0.017),
    (22.55, 38.46, 4.98, 1.041, 0.105, 0.011),
    (25.02, 40.11, 4.198, 1.558, 0.104, 0.003),
    (27.5, 41.801, 3.41, 2.192, 0.102, -0.009),
    (29.55, 43.181, 2.803, 2.795, 0.096, -0.018),
    (30.525, 43.915, 2.43, 3.169, 0.093, -0.019),
    (31.19, 44.486, 2.104, 3.523, 0.091, -0.022),
    (31.61, 44.95, 1.875, 3.879, 0.089, -0.024),
    (31.957, 45.496, 1.58, 4.34, 0.086, -0.024),
    (32.172, 46.08, 1.249, 4.836, 0.081, -0.024),
    (32.312, 46.77, 0.805, 5.29, 0.078, -0.022),
    (32.375, 47.47, 0.241, 5.624, 0.081, -0.019),
]
TAIL = [
    (0.38, 59.1, 9.147, 1.333, 0.15, 0),
    (1.87, 60.412, 8.05, 1.5, 0.139, 0),
    (8.92, 66.1, 4.59, 2.405, 0.122, -0.02),
    (9.33, 66.441, 4.379, 2.46, 0.117, -0.024),
    (9.395, 66.93, 3.75, 2.469, 0.115, -0.024),
]
FIN = [
    (1.31, 53.68, 15.32, 0, 0.098, 0),
    (2.64, 54.99, 14.4, 0, 0.101, 0),
    (3.4, 56.7, 13.01, 0, 0.102, 0),
    (4.003, 58.582, 11.446, 0, 0.096, 0),
    (4.624, 59.815, 10.519, 0, 0.098, 0),
    (11.69, 66.164, 6.495, 0, 0.101, 0),
    (11.951, 66.504, 6.178, 0, 0.103, 0),
    (12.041, 66.938, 5.7, 0, 0.104, 0),
]


def skin(span, t, side, foil, upper=True):
    le, c, h, thick, inc = interp(span, foil)
    camber = (0.0135 * sin(pi * t) - 0.004 * sin(2 * pi * t)) if foil == WING else 0
    f = 5 * (
        0.2969 * sqrt(max(0.0001, t)) - 0.126 * t - 0.3516 * t * t + 0.2843 * t**3 - 0.1015 * t**4
    )
    y = c * ((0.25 - t) * inc + camber + thick * f * (1 if upper else -1))
    if foil == FIN:
        return (y, span, le + c * t)
    angle = 0
    if foil == WING and span > 30:
        angle = interp(span, [(30, 0), (31, 0.361), (31.65, 0.85), (32.375, 1.446)])[0]
    return (side * (span - sin(angle) * y), h + cos(angle) * y, le + c * t)


def surface(poly, foil):
    uv = []
    port = sum(pt[0] for pt in poly) < 0
    for x, y, s in poly:
        if foil == FIN:
            uv.append(((s - 53.0) / 42 if port else 1 - (s - 53.0) / 42, (y - 1.2) / 11.2))
        else:
            le, c, *_ = interp(abs(x), foil)
            uv.append((abs(x) / 32.5, 1 - (s - le) / c))
    return uv


def make_part(p, lo, hi, side, foil, t0, t1, mat):
    n = 21 if t0 == 0 else 8
    path = [t0 + (t1 - t0) * (0.5 + 0.5 * cos(i * pi / n)) for i in range(n + 1)]
    stations = subdivide(
        [[s] for s in [lo] + [r[0] for r in foil if lo < r[0] < hi] + [hi]],
        0.44 if foil == WING else 0.53,
    )
    rings = [
        [skin(span, t, side, foil) for t in path]
        + [skin(span, t, side, foil, False) for t in path[::-1]]
        for span in stations
    ]

    def finish(k):
        if k < 0:
            return "Alloy"

        def stripe(i):
            edge = i if i <= n else n * 2 - i
            if edge < 0 or edge == n:
                return "Seal" if t0 > 0.02 else "Alloy"
            if t0 == 0 and path[edge + 1] < 0.021:
                return "Titanium"
            return mat

        return stripe

    p.loft(rings, finish, side > 0 and foil != FIN, mapper=lambda poly: surface(poly, foil))


def actuator(p, x, sign):
    le, ch, h, _, _ = interp(x, WING)
    radius = 0.191 + 0.11 * (1 - x / 30)
    s = le + ch
    rings = []
    for dy, z, f in [
        (0, -0.53, 0.12),
        (-0.1, -0.39, 0.7),
        (-0.11, -0.32, 0.96),
        (-0.11, -0.23, 1),
        (-0.132, -0.15, 1),
        (-0.17, -0.105, 0.95),
        (-0.207, 0.02, 0.75),
        (-0.235, 0.098, 0.518),
        (-0.244, 0.176, 0.15),
        (-0.244, 0.187, 0.03),
    ]:
        rings.append(
            [
                (
                    x * sign + radius * f * cos(a * TAU / 18),
                    h + dy + radius * f * sin(a * TAU / 18) * 1.25,
                    s + z * min(8, ch),
                )
                for a in range(18)
            ]
        )
    p.loft(rings, lambda i: "Alloy" if i == 5 else "Porcelain")


def wings(root):
    base = Part("WingBox")
    for side, label in ((1, "R"), (-1, "L")):
        for i, (lo, hi, t) in enumerate(
            (
                (1.61, 6.34, 1),
                (6.353, 11.82, 0.705),
                (11.84, 18.51, 0.716),
                (18.53, 22.4, 0.727),
                (22.418, 27.65, 0.743),
                (27.668, 30.34, 1),
                (30.34, 32.375, 1),
            )
        ):
            make_part(base, lo, hi, side, WING, 0, t, "Wing" if i < 6 else "Ink")
            if t < 1:
                axis = skin(lo, t, side, WING)
                panel = Part(("JetFlap" if i < 3 else "JetRoll") + label + str(i), axis)
                make_part(panel, lo, hi, side, WING, t + 0.0025, 1, "Wing")
                obj = panel.build(root)
                ex, ey, ez = skin(hi, t, side, WING)
                obj["hinge"] = [ex - axis[0], ey - axis[1], ez - axis[2]]
        for x in (6.65, 11.47, 15.74, 19.54):
            actuator(base, x, side)
        for x in (24.53, 26.8, 28.73, 29.41, 30.04):
            start = skin(x, 0.998, side, WING)
            base.tube(start, (start[0], start[1], start[2] + 0.297), 0.019, "Seal", 7, 0.009)
        base.ellipsoid(
            (side * 30.405, 3.12, 43.889),
            (0.196, 0.083, 0.185),
            "Mat_NavGreen" if side > 0 else "Mat_NavRed",
            20,
        )
        base.ellipsoid((side * 30.712, 3.296, 44.084), (0.137, 0.069, 0.11), "Mat_NavWhite", 20)
        make_part(base, 0.41, 9.395, side, TAIL, 0, 0.716, "Porcelain")
        tail = Part("JetPitch" + label, skin(1.22, 0.718, side, TAIL))
        make_part(tail, 1.22, 9.395, side, TAIL, 0.719, 1, "Porcelain")
        tail.build(root)["hinge"] = [side, 0.135, 0.63]
    make_part(base, 1.31, 12.041, 1, FIN, 0, 0.682, "Fin")
    fin = Part("JetYaw", skin(1.71, 0.683, 1, FIN))
    make_part(fin, 1.71, 12.041, 1, FIN, 0.684, 1, "Fin")
    fin.build(root)["hinge"] = [0, 1, 0.478]
    cut_wells(base)
    base.build(root)
