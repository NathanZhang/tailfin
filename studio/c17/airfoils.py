"""High-set anhedral wing, tip fins, T empennage and hinged flying surfaces."""

from math import cos, pi, sin, sqrt

from _shared.airframe import interp, subdivide
from airlift import SIDES, Part, ring

WING = [
    (0, 0, 3.00, 12.81, 12.04, 0.151, 0.048, 0),
    (2.4, 2.4, 2.976, 14.06, 11.13, 0.146, 0.046, 0),
    (4.31, 4.31, 2.82, 15.10, 10.35, 0.138, 0.043, 0),
    (7.61, 7.61, 2.502, 16.906, 9.053, 0.128, 0.041, 0),
    (10.08, 10.08, 2.264, 18.264, 8.031, 0.123, 0.037, 0),
    (14.27, 14.27, 1.859, 20.542, 6.418, 0.111, 0.025, 0),
    (19.19, 19.19, 1.391, 23.231, 4.617, 0.106, 0.012, 0),
    (23.82, 23.82, 0.981, 25.759, 2.942, 0.098, -0.008, 0),
    (24.96, 24.96, 0.912, 26.403, 2.475, 0.092, -0.016, 0),
    (25.14, 25.14, 0.938, 26.526, 2.347, 0.085, -0.018, 0.59),
    (25.3, 25.242, 1.063, 26.661, 2.192, 0.085, -0.018, 1.31),
    (25.52, 25.302, 1.274, 26.867, 1.973, 0.088, -0.014, 1.32),
    (27.88, 25.89, 3.552, 29.022, 0.739, 0.085, -0.012, 1.32),
    (27.914, 25.905, 3.595, 29.142, 0.572, 0.085, -0.012, 1.32),
]
TAIL = [
    (0, 0, 11.895, 44.05, 6.74, 0.156, 0.005, 0),
    (0.94, 0.94, 11.868, 44.653, 6.341, 0.138, 0, 0),
    (8.71, 8.71, 11.403, 49.428, 3.116, 0.117, -0.014, 0),
    (9.836, 9.836, 11.343, 50.134, 2.674, 0.113, -0.015, 0),
    (9.968, 9.968, 11.341, 50.433, 2.316, 0.107, -0.015, 0),
]
FIN = [
    (2.57, 0, 2.57, 33.408, 14.2, 0.14, 0, 0),
    (3.985, 0, 3.985, 35.198, 13.183, 0.135, 0, 0),
    (4.311, 0, 4.311, 37.249, 11.312, 0.126, 0, 0),
    (5.342, 0, 5.342, 38.492, 10.461, 0.121, 0, 0),
    (10.374, 0, 10.374, 43.131, 7.662, 0.112, 0, 0),
    (11.946, 0, 11.946, 44.504, 6.915, 0.11, 0, 0),
    (12.342, 0, 12.342, 44.993, 6.43, 0.105, 0, 0),
]


def sample(profile, span, t, sign, upper=1):
    x, h, leading, chord, ratio, angle, tilt = interp(span, profile)
    camber = (0.015 * sin(pi * t) - 0.005 * sin(2 * pi * t)) if profile is WING else 0
    y = 5 * (
        0.2969 * sqrt(max(0.000065, t)) - 0.126 * t - 0.3516 * t**2 + 0.2843 * t**3 - 0.1015 * t**4
    )
    dz = chord * ((0.25 - t) * angle + camber + upper * ratio * y)
    station = leading + chord * t
    if profile is FIN:
        return dz, h, station
    return sign * (x - dz * sin(tilt)), h + dz * cos(tilt), station


def uv_for(profile, vertices):
    if profile is FIN:
        port = sum(v[0] for v in vertices) < 0
        return [
            ((s - 33) / 40 if port else 1 - (s - 33) / 40, (h - 2) / 11) for _, h, s in vertices
        ]
    return [(abs(x) / 26, 1 - (s - 12) / 19) for x, _, s in vertices]


def panel(part, profile, sign, lo, hi, front, end, finish):
    stations = subdivide([(s,) for s in [lo, *[k[0] for k in profile if lo < k[0] < hi], hi]], 0.58)
    n = 16 if front == 0 else 5
    ts = [front + (end - front) * (0.5 + 0.5 * cos(pi * i / n)) for i in range(n + 1)]
    rings = [
        [sample(profile, v, t, sign, d) for d in (1, -1) for t in (ts if d == 1 else ts[::-1])]
        for v in stations
    ]

    def coat(i):
        if i < 0:
            return "Graphite"

        def edge(j):
            m = min(j, 2 * n - j)
            if m < 0 or m == n:
                return "Graphite" if front == 0 else "Seal"
            if front == 0 and ts[m + 1] < 0.018:
                return "Graphite" if profile is FIN else "Alloy"
            return finish

        return edge

    part.loft(
        rings, coat, reverse=profile is not FIN and sign > 0, mapper=lambda vs: uv_for(profile, vs)
    )


def hinged(root, base, profile, sign, lo, hi, split, finish, name):
    panel(base, profile, sign, lo, hi, 0, split, finish)
    first = sample(profile, lo, split, sign, 0)
    last = sample(profile, hi, split, sign, 0)
    surface = Part(name, first)
    panel(surface, profile, sign, lo, hi, split + 0.0034, 1, finish)
    surface.build(root)["hinge"] = [b - a for a, b in zip(first, last, strict=True)]


def track(p, x, sign):
    _, _, leading, chord, *_ = interp(x, WING)
    y = sample(WING, x, 0.76, sign, -1)[1]
    end = leading + chord
    length = min(1, chord / 7)
    p.loft(
        [
            ring(
                sign * x,
                y + h * length,
                end + d * length,
                0.159 * width * length,
                0.332 * width * length,
                16,
            )
            for d, h, width in [
                (-4.08, 0.064, 0.07),
                (-3.33, -0.036, 0.834),
                (-2.654, -0.075, 1),
                (-2.5, -0.09, 1),
                (-2.478, -0.095, 1),
                (-1.07, -0.209, 0.912),
                (0.39, -0.286, 0.659),
                (1.15, -0.309, 0.194),
                (1.223, -0.299, 0.03),
            ]
        ],
        lambda i: "Titanium" if i == 3 else "Dove",
    )


def wings(root):
    base = Part("WingBox")

    def shoulder(h, s, w, r):
        vertices = []
        for x, height, z in ring(0, h, s, w, r, 48):
            ceiling = 2.696 - max(0, abs(x) - 1.022) ** 2 * 0.267
            if height < ceiling:
                height = ceiling + 0.033 * (height - ceiling)
            vertices.append((x, height, z))
        return vertices

    base.loft(
        [
            shoulder(h, s, w, r)
            for s, h, w, r in [
                (10.78, 2.85, 0.91, 0.523),
                (12.351, 2.72, 2.44, 0.803),
                (14.106, 2.666, 3.392, 1.052),
                (16.43, 2.674, 3.672, 1.303),
                (19.68, 2.683, 3.735, 1.302),
                (23.389, 2.64, 3.619, 1.114),
                (25.381, 2.487, 3.301, 1.12),
                (27.642, 2.525, 2.478, 0.864),
                (29.46, 2.731, 1.09, 0.639),
            ]
        ],
        "Saddle",
        mapper=lambda vs: [((x + 4) / 8, 1 - (s - 10) / 20) for x, _, s in vs],
    )
    for side, label in SIDES:
        panel(base, WING, side, 2.547, 3.551, 0, 1, "Wing")
        for n, (lo, hi, split, kind) in enumerate(
            [
                (3.565, 9.928, 0.697, "Flap"),
                (9.951, 17.6, 0.697, "Flap"),
                (17.623, 21.46, 0.743, "Roll"),
                (21.487, 24.694, 0.743, "Roll"),
            ]
        ):
            hinged(root, base, WING, side, lo, hi, split, "Wing", f"Jet{kind}{label}{n + 1}")
        panel(base, WING, side, 24.706, 25.141, 0, 1, "Wing")
        panel(base, WING, side, 25.141, 27.914, 0, 1, "Dove")
        for span in (4.892, 9.105, 11.762, 16.463):
            track(base, span, side)
        for span in (20.45, 22.7, 23.62, 24.18):
            x, h, s = sample(WING, span, 0.997, side)
            base.tube((x, h, s), (x, h, s + 0.273), 0.012, "Carbon", 6, 0.006)
        base.ellipsoid(
            (25.058 * side, 0.949, 26.57),
            (0.159, 0.083, 0.177),
            "Mat_NavGreen" if side > 0 else "Mat_NavRed",
        )
        base.ellipsoid((25.638 * side, 2.611, 28.223), (0.077, 0.119, 0.121), "Mat_NavWhite", 12, 5)
        panel(base, TAIL, side, 0, 0.471, 0, 1, "Dove")
        hinged(root, base, TAIL, side, 0.481, 9.813, 0.684, "Dove", "JetPitch" + label)
        panel(base, TAIL, side, 9.826, 9.968, 0, 1, "Dove")
    panel(base, FIN, 1, 2.57, 4.317, 0, 1, "Fin")
    hinged(root, base, FIN, 1, 4.334, 11.898, 0.668, "Fin", "JetYaw")
    panel(base, FIN, 1, 11.914, 12.342, 0, 1, "Fin")
    base.loft(
        [
            ring(0, 11.963, s, r, r * 0.792, 24)
            for s, r in [
                (43.943, 0.101),
                (44.53, 0.49),
                (46.03, 0.602),
                (48.98, 0.542),
                (51.61, 0.325),
                (52.841, 0.207),
                (53, 0.059),
            ]
        ],
        lambda i: "Graphite" if i == 5 else "Fairing",
    )
    base.ellipsoid((0, 12.476, 47.665), (0.086, 0.077, 0.102), "Beacon", 14)
    base.build(root)
