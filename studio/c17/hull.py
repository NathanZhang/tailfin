"""Pressure shell, visor, rear fairings and retractable cargo closure."""

from math import asin, cos, sin

from _shared.airframe import TAU, interp, subdivide
from airlift import CROWN, FLOOR, HALF_DOOR, HINGE, LIP, SIDES, Part

FORE = [
    (0.00, 0.045, -0.275, -0.365, 1),
    (0.04, 0.316, -0.036, -0.592, 1),
    (0.26, 0.708, 0.356, -1.011, 1),
    (0.62, 1.023, 0.713, -1.346, 1),
    (1.23, 1.391, 0.998, -1.733, 0.98),
    (1.49, 1.522, 1.144, -1.857, 0.961),
    (2.55, 1.966, 2.078, -2.313, 0.936),
    (3.12, 2.158, 2.384, -2.521, 0.931),
    (4.26, 2.577, 2.833, -2.882, 0.923),
    (6.08, 3.101, 3.249, -3.219, 0.912),
    (8.32, 3.416, 3.387, -3.377, 0.912),
    (10.53, 3.45, 3.39, -3.39, 0.912),
    (HINGE, 3.45, 3.39, -3.39, 0.912),
]
PORTAL = [
    (HINGE, 3.45, 3.39, HALF_DOOR),
    (31.25, 3.45, 3.443, HALF_DOOR),
    (LIP, 3.373, 3.817, HALF_DOOR),
    (37.68, 3.171, 4.035, 2.559),
    (39.9, 2.732, 4.16, 2.167),
    (CROWN, 2.061, 4.06, 1.608),
]
NOSE_START, NOSE_END = 2.63, 4.96
RAMP_SLOPE = 0.25
DOOR_DEPTH = 0.264


def signed(a, power):
    return abs(a) ** power * (-1 if a < 0 else 1)


def door_width(s):
    return interp(s, PORTAL)[2]


def deck_height(s):
    return FLOOR + (s - HINGE) * RAMP_SLOPE


def rear(s):
    w, top, opening = interp(s, PORTAL)
    power = 0.912
    c = (1 - (opening / w) ** (2 / power)) ** (power / 2)
    return w, top, top - 2 * (top - deck_height(s) + DOOR_DEPTH) / (1 + c), power


TAIL = [
    (CROWN, *rear(CROWN)),
    (44.3, 1.32, 3.808, 1.288, 0.934),
    (46.1, 0.701, 3.384, 1.937, 0.963),
    (47.53, 0.372, 3.056, 2.372, 1),
    (48.26, 0.19, 2.87, 2.54, 1),
    (48.48, 0.063, 2.747, 2.653, 1),
]


def station(s):
    if s <= HINGE:
        return interp(s, FORE)
    if s > CROWN:
        return interp(s, TAIL)
    return rear(s)


def section(s, a, offset=0):
    width, top, bottom, exponent = station(s)
    return (
        (width + offset) * signed(sin(a), exponent),
        (top + bottom) * 0.5 - ((top - bottom) * 0.5 + offset) * signed(cos(a), exponent),
        s,
    )


def port_uv(vertices):
    port = sum(v[0] for v in vertices) < 0
    return [
        (s / 50 if port else 1 - s / 50, (h + 4 + (8 if port else 0)) / 16) for _, h, s in vertices
    ]


def bottom(s, width, offset=0):
    w, _, _, p = station(s)
    angle = asin((width / w) ** (1 / p))
    return [section(s, angle * (i / 12 - 1), offset) for i in range(25)]


def shell(body):
    stations = sorted(
        set(
            [
                *subdivide(FORE, 0.365),
                *subdivide(PORTAL, 0.31),
                *subdivide(TAIL, 0.24),
                NOSE_START,
                NOSE_END,
                1.41,
                1.441,
                47.581,
            ]
        )
    )
    prev = None
    for s in stations:
        width, _, _, p = station(s)
        cut = (
            interp(
                s,
                [
                    (0, 0.022),
                    (0.17, 0.31),
                    (NOSE_START, 0.609),
                    (NOSE_END, 0.609),
                    (10.53, HALF_DOOR),
                    (HINGE, HALF_DOOR),
                ],
            )[0]
            if s <= HINGE
            else door_width(s)
            if s <= CROWN
            else width * 0.78
        )
        angle = asin((cut / width) ** (1 / p))
        points = bottom(s, cut)[:-1] + [
            section(s, angle + (TAU - 2 * angle) * i / 72) for i in range(72)
        ]
        row = body.row(points)
        if prev:
            mat = (
                "Graphite"
                if s > 47.581
                else "Dove"
                if s <= 1.41
                else "Graphite"
                if s <= 1.441
                else "Skin"
            )
            if NOSE_START < s <= NOSE_END or HINGE < s <= CROWN:
                body.bridge(
                    prev[24:] + prev[0:1], row[24:] + row[0:1], mat, closed=False, mapper=port_uv
                )
            else:
                body.bridge(prev, row, mat, mapper=port_uv)
        else:
            body.face(row, "Graphite", False, reverse=True)
        prev = row
    body.face(prev, "Graphite", False)


def cheek(side, s, h, gap=0):
    w, top, base, p = station(s)
    y = min(1, abs((2 * h - top - base) / (top - base)))
    return side * (gap + w * (1 - y ** (2 / p)) ** (p / 2)), h, s


def visor(x, h, gap):
    lo, hi = 0, 8.5
    for _ in range(18):
        s = (lo + hi) / 2
        if station(s)[1] < h or cheek(1, s, h)[0] < abs(x):
            lo = s
        else:
            hi = s
    return x, h, hi - gap


def pane(p, corners, sample, reverse, tint="Glass", inset=0.055):
    def point(u, v, depth):
        return sample(
            *[
                a * (1 - u) * (1 - v) + b * u * (1 - v) + c * u * v + d * (1 - u) * v
                for a, b, c, d in zip(*corners, strict=True)
            ],
            depth,
        )

    n = 7

    def edge(d, depth):
        return p.row(
            [
                point(d + (1 - 2 * d) * u, d + (1 - 2 * d) * v, depth)
                for i in range(4)
                for t in range(n)
                for u, v in [[(t / n, 0), (1, t / n), (1 - t / n, 1), (0, 1 - t / n)][i]]
            ]
        )

    prev = edge(0, 0.006)
    for r, h, mat in [
        (0.33, 0.032, "Dove"),
        (0.56, 0.041, "Alloy"),
        (0.85, 0.042, "Seal"),
        (1, 0.026, "Carbon"),
    ]:
        ring_ids = edge(inset * r, h)
        p.bridge(prev, ring_ids, mat, reverse=reverse)
        prev = ring_ids
    for i in range(6):
        u = 0.079 + 0.1684 * i
        for v in (0.018, 0.982):
            p.ellipsoid(point(u, v, 0.036), (0.011, 0.009, 0.011), "Titanium", 7, 4)
    row = None
    for j in range(n + 1):
        cur = p.row(
            [
                point(inset + (1 - 2 * inset) * i / n, inset + (1 - 2 * inset) * j / n, 0.026)
                for i in range(n + 1)
            ]
        )
        if row:
            p.bridge(row, cur, tint, reverse=reverse, closed=False)
        row = cur


def windows(p, side):
    for shape in [
        [(0.029, 1.198), (1.105, 1.166), (1.057, 1.926), (0.032, 1.968)],
        [(1.126, 1.153), (1.746, 1.023), (1.44, 1.852), (1.078, 1.922)],
        [(0.838, 2.032), (1.355, 1.993), (1.295, 2.281), (0.893, 2.344)],
        [(1.357, 0.151), (1.752, 0.157), (1.776, 0.756), (1.431, 0.818)],
    ]:
        pane(p, [(side * x, h) for x, h in shape], visor, side > 0)
    _, _, start = visor(1.746, 1.023, 0)
    _, _, end = visor(1.44, 1.852, 0)
    pane(
        p,
        [(start + 0.027, 1.021), (3.817, 0.932), (3.994, 1.782), (end + 0.024, 1.845)],
        lambda s, h, d: cheek(side, s, h, d),
        side > 0,
    )
    pts = [
        visor(side * x, h, 0.072)
        for x, h in [(0.13, 1.076), (0.162, 1.158), (0.377, 1.243), (0.767, 1.26)]
    ]
    p.cable(pts, 0.016, "Carbon")
    p.cable(
        [visor(side * (0.257 + 0.112 * i), 1.21 + i * 0.007, 0.069) for i in range(8)],
        0.019,
        "Carbon",
    )
    for s, h, r in [(7.24, -0.412, 0.101), (27.611, 0.102, 0.114), (31.46, 0.493, 0.115)]:
        x = cheek(side, s, h)[0]
        p.ellipsoid((x, h, s), (0.044, r + 0.049, r + 0.049), "Alloy", 18, 8)
        p.ellipsoid((x + side * 0.021, h, s), (0.034, r, r), "Glass", 18, 8)
    for s, h in [(1.24, -0.442), (1.536, -0.37), (1.91, -0.385)]:
        x = cheek(side, s, h)[0]
        p.tube((x, h, s), (x + side * 0.161, h + 0.028, s - 0.072), 0.048, "Alloy", 10, 0.029)
        p.tube(
            (x + side * 0.161, h + 0.028, s - 0.072),
            (x + side * 0.16, h + 0.035, s - 0.342),
            0.021,
            "Nickel",
            9,
            0.013,
        )


def aerials(body):
    for s, x, h, high, length in [
        (7.4, 0.0, 3.33, 0.36, 0.291),
        (8.7, 0.0, -3.35, -0.442, 0.254),
        (25.42, 0.0, -3.36, -0.37, 0.331),
        (30.12, 0.0, 3.39, 0.291, 0.38),
    ]:
        base = body.row(
            [
                (x + dx, h, s + dz)
                for dx, dz in [(-0.026, 0), (-0.026, length), (0.026, length), (0.026, 0)]
            ]
        )
        tip = body.row(
            [
                (x + dx, h + high, s + dz)
                for dx, dz in [
                    (-0.011, 0.18),
                    (-0.011, 0.163 + length * 0.6),
                    (0.011, 0.163 + length * 0.6),
                    (0.011, 0.18),
                ]
            ]
        )
        body.bridge(base, tip, "Graphite", False, reverse=high < 0)
        body.face(tip, "Graphite", reverse=high < 0)
    for s, h, scale in [(10.78, 3.38, 1), (17.8, -3.385, -1)]:
        body.ellipsoid((0, h, s), (0.144, 0.054, 0.15), "Titanium")
        body.ellipsoid((0, h + 0.053 * scale, s), (0.103, 0.078, 0.103), "Beacon")
    for s, size in [(9.2, 0.194), (12.17, 0.317), (28.16, 0.325), (33.06, 0.239)]:
        body.ellipsoid((0, station(s)[1] - 0.045, s), (size * 0.59, 0.152, size), "Fairing", 22)
    body.ellipsoid((0, 2.694, 48.475), (0.059, 0.046, 0.076), "Mat_NavWhite")
    for side, _ in SIDES:
        windows(body, side)
        prev = None
        for s, height, span in [
            (39.92, 1.021, 0.025),
            (40.61, 1.194, 0.204),
            (42.18, 1.604, 0.382),
            (43.98, 1.983, 0.488),
            (45.78, 2.326, 0.443),
            (46.54, 2.503, 0.218),
        ]:
            root = cheek(1, s, height)[0]
            rise = span * 0.634
            loop = body.row(
                [
                    (side * (root + x), height + h, s)
                    for x, h in [
                        (-0.098, 0.046),
                        (-0.098, -0.078),
                        (span, -rise - 0.043),
                        (span, -rise),
                    ]
                ]
            )
            if prev is None:
                body.face(loop, "Graphite", False, reverse=side > 0)
            else:
                body.bridge(prev, loop, "Dove", reverse=side < 0)
            prev = loop
        body.face(prev, "Graphite", False, reverse=side < 0)


def fuselage(root):
    p = Part("PressureShell")
    shell(p)
    aerials(p)
    p.build(root)
