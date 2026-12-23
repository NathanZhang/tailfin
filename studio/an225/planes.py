"""Metre sections of swept surfaces, including the crank of the double delta."""

from math import cos, pi, sin, sqrt

from _shared.airframe import interp, subdivide
from assembly import SIDES, Mriya, lathe

WING = (
    (0, 3.342, 23.26, 42.58, 2.4, 0.031),
    (2.44, 3.33, 23.78, 42.685, 2.329, 0.031),
    (5.21, 3.245, 24.851, 42.71, 2.18, 0.03),
    (10.84, 3.12, 28.17, 42.734, 1.78, 0.027),
    (13.56, 2.944, 29.813, 42.816, 1.615, 0.025),
    (19.36, 2.474, 33.26, 44.586, 1.286, 0.021),
    (26.98, 1.822, 37.836, 47.21, 0.984, 0.009),
    (34.57, 1.221, 42.32, 49.781, 0.79, -0.002),
    (42.68, 0.589, 47.224, 52.506, 0.462, -0.022),
    (43.72, 0.523, 47.998, 52.945, 0.386, -0.027),
    (44.11, 0.541, 48.867, 53.11, 0.263, -0.03),
    (44.2, 0.562, 49.853, 53.15, 0.153, -0.03),
)
TAIL = (
    (0, 3.27, 63.32, 75.459, 1.516, -0.006),
    (2.35, 3.638, 64.942, 76.228, 1.27, -0.008),
    (8.81, 4.598, 68.136, 78.059, 0.877, -0.01),
    (16.434, 5.712, 71.949, 80.013, 0.64, -0.01),
)
FIN = (
    (2.04, 16.009, 76.293, 80.373, 0.331, 0),
    (2.137, 16.03, 75.464, 80.451, 0.489, 0),
    (2.573, 16.08, 74.564, 80.527, 0.568, 0),
    (5.33, 16.446, 71.9, 81.012, 0.748, 0),
    (5.73, 16.491, 71.637, 81.087, 0.758, 0),
    (6.094, 16.433, 71.953, 81.144, 0.741, 0),
    (11.695, 15.648, 78.516, 82.132, 0.401, 0),
    (12.088, 15.59, 79.128, 82.197, 0.356, 0),
    (12.3, 15.57, 81.182, 82.25, 0.201, 0),
)
DELTA = (
    (1.73, 0.891, 8.061, 31.247, 2.03, -0.002),
    (2.751, 0.935, 9.1, 31.098, 1.809, -0.001),
    (4.03, 1.004, 15.698, 30.859, 1.414, -0.001),
    (4.8, 1.061, 18.592, 30.756, 1.17, 0.002),
    (5.47, 1.084, 19.81, 30.643, 1.011, 0.003),
    (10.117, 1.126, 24.207, 29.947, 0.563, 0.0),
    (11.619, 1.127, 25.826, 29.706, 0.453, -0.004),
    (11.887, 1.135, 26.572, 29.668, 0.416, -0.005),
    (11.96, 1.158, 27.22, 29.616, 0.306, -0.006),
)
SHUTTLE_FIN = (
    (5.47, 0, 26.994, 30.6, 0.63, 0),
    (6.136, 0, 27.03, 31.92, 0.685, 0),
    (6.493, 0, 27.03, 32.859, 0.662, 0),
    (7.373, 0, 27.139, 33.331, 0.63, 0),
    (12.928, 0, 32.73, 36.316, 0.361, 0),
    (13.442, 0, 33.342, 36.37, 0.304, 0),
    (13.749, 0, 33.941, 36.37, 0.277, 0),
    (13.782, 0, 34.473, 36.351, 0.199, 0),
)


def sample(profile, span, t, side, face=1):
    level, front, rear, thick, twist = interp(span, profile)
    depth = 5 * (
        0.2969 * sqrt(max(0.00003, t)) - 0.126 * t - 0.3516 * t**2 + 0.2843 * t**3 - 0.1015 * t**4
    )
    sag = (0.012 * sin(pi * t) - 0.004 * sin(2 * pi * t)) if profile is WING else 0
    delta = face * thick * depth + ((0.25 - t) * twist + sag) * (rear - front)
    z = front + (rear - front) * t
    if profile is FIN or profile is SHUTTLE_FIN:
        return (side * level + delta, span, z)
    if profile is DELTA:
        delta += 0.092 * cos(pi * t * 1.45)
    return (side * span, level + delta, z)


def project(profile, vertices):
    if profile is FIN:
        return [((s - 70) / 14, (h - 1) / 12) for _, h, s in vertices]
    if profile is SHUTTLE_FIN:
        return [((s - 26) / 11, (h - 5) / 9) for _, h, s in vertices]
    if profile is DELTA:
        return [(0.5 + x / 24.4, 1 - (s - 8) / 24) for x, _, s in vertices]
    if profile is TAIL:
        return [(abs(x) / 17, 1 - (s - 63) / 18) for x, _, s in vertices]
    return [((x + 45) / 90, 1 - (s - 21) / 34) for x, _, s in vertices]


def panel(part, profile, side, start, end, lo, hi, material):
    span = [start, *[p[0] for p in profile if start < p[0] < end], end]
    stations = subdivide([(s,) for s in span], 0.57 if profile is WING else 0.39)
    n = 22 if not lo else 6
    ts = [lo + (hi - lo) * (0.5 + 0.5 * cos(pi * i / n)) for i in range(n + 1)]
    rings = [
        [sample(profile, v, t, side, d) for d in (1, -1) for t in (ts if d == 1 else reversed(ts))]
        for v in stations
    ]
    vertical = profile is FIN or profile is SHUTTLE_FIN

    def coat(i):
        if i < 0:
            return "Ceramic" if profile is DELTA or profile is SHUTTLE_FIN else "Oxide"

        def finish(j):
            k = min(j, 2 * n - j)
            if profile is DELTA and n < j < 2 * n + 1:
                return "Belly"
            if profile is DELTA and (j == n or k < 0 or ts[k] < 0.058):
                return "Ceramic"
            if profile is SHUTTLE_FIN and (k < 0 or ts[k] < 0.061):
                return "Ceramic"
            if k < 0 or k == n:
                return "Seals" if lo or k < 0 else "Steel"
            if not lo and ts[k + 1] < 0.013:
                return "Steel"
            return material

        return finish

    part.loft(rings, coat, reverse=not vertical and side > 0, mapper=lambda v: project(profile, v))


def segmented(root, fixed, side, key, profile, segments, split, mat):
    for j, (lo, hi, role) in enumerate(segments):
        panel(fixed, profile, side, lo, hi, 0, split if role else 1, mat)
        if role:
            a = sample(profile, lo, split, side, 0)
            b = sample(profile, hi, split, side, 0)
            flap = Mriya(f"Jet{role}{key}{j}", a)
            panel(flap, profile, side, lo + 0.015, hi - 0.015, split + 0.0024, 1, mat)
            flap.build(root)["hinge"] = [v - u for u, v in zip(a, b, strict=True)]


def tracks(part, side):
    for i, x in enumerate([5.37, 9.244, 13.59, 17.797, 21.948, 26.153, 30.322, 34.6]):
        _, a, b, *_ = interp(x, WING)
        size = min(1.05, (b - a) / 10.2)
        y = sample(WING, x, 0.765, side, -1)[1]
        rings = []
        for d, h, r in [
            (-4.24, 0.043, 0.05),
            (-3.62, -0.01, 0.69),
            (-2.98, -0.015, 0.95),
            (-2.1, -0.008, 1),
            (-1.72, -0.01, 1),
            (-1.685, -0.01, 1),
            (-0.173, -0.12, 0.82),
            (0.613, -0.154, 0.54),
            (0.971, -0.19, 0.115),
        ]:
            rings.append(
                [
                    (
                        side * x + cos(j * pi / 8) * r * 0.194 * size,
                        y + (h + sin(j * pi / 8) * r * 0.31) * size,
                        b + d * size,
                    )
                    for j in range(16)
                ]
            )
        part.loft(rings, lambda k: "Oxide" if k == 4 else "Fairing")
        if i % 2:
            part.tube(
                (side * x, y - 0.21, b - 2.43), (side * x, y + 0.011, b - 0.646), 0.069, "Steel", 8
            )


def empennage(root, fixed, side, key):
    segmented(
        root,
        fixed,
        side,
        key,
        TAIL,
        [(0, 1.92, None), (1.946, 9.277, "Pitch"), (9.302, 16.47, "Pitch")],
        0.733,
        "Stabilizer",
    )
    segmented(
        root,
        fixed,
        side,
        key,
        FIN,
        [
            (2.04, 2.65, None),
            (2.667, 5.45, "Yaw"),
            (5.477, 5.968, None),
            (5.991, 11.725, "Yaw"),
            (11.748, 12.3, None),
        ],
        0.726,
        "Fins",
    )
    lathe(
        fixed,
        (side * 16.45, 5.73, 0),
        [
            (73.654, 0.181),
            (76.92, 0.403),
            (78.341, 0.437),
            (79.321, 0.424),
            (80.28, 0.384),
            (82.353, 0.224),
            (83.995, 0.018),
        ],
        "Enamel",
        24,
    )
    fixed.ellipsoid((side * 16.45, 5.73, 83.957), (0.044, 0.045, 0.043), "Mat_NavWhite")


def planes(root):
    fixed = Mriya("CentreSection")
    for side, key in SIDES:
        segmented(
            root,
            fixed,
            side,
            key,
            WING,
            [
                (0, 4.269, None),
                (4.29, 13.58, "Flap"),
                (13.602, 21.932, "Flap"),
                (21.957, 30.31, "Flap"),
                (30.335, 34.591, "Roll"),
                (34.616, 42.69, "Roll"),
                (42.71, 44.2, None),
            ],
            0.742,
            "Wings",
        )
        tracks(fixed, side)
        empennage(root, fixed, side, key)
        fixed.ellipsoid(
            (side * 44.072, 0.571, 48.771),
            (0.092, 0.092, 0.209),
            "Mat_NavRed" if side < 0 else "Mat_NavGreen",
        )
        fixed.ellipsoid((side * 44.14, 0.569, 52.69), (0.063, 0.072, 0.15), "Mat_NavWhite")
        fixed.ellipsoid((side * 1.96, 3.822, 30.213), (1.173, 1.423, 6.798), "Enamel", 36, 22)
        fixed.ellipsoid((side * 2.538, 3.382, 41.35), (1.146, 0.677, 4.55), "Enamel", 24, 14)
    fixed.build(root)


def delta(part):
    for side, _ in SIDES:
        panel(part, DELTA, side, 1.73, 2.773, 0, 1, "Delta")
        panel(part, DELTA, side, 2.773, 11.96, 0, 0.858, "Delta")
        for a, b in [(2.782, 7.26), (7.29, 11.94)]:
            panel(part, DELTA, side, a, b, 0.8595, 1, "Delta")
    panel(part, SHUTTLE_FIN, 1, 5.47, 13.782, 0, 1, "Rudder")
