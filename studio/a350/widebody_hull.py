"""A350-1000 exterior. Distances run aft along the cabin centreline."""

from math import cos, pi, sin, sqrt

from widebody_bays import cut_wells, wheel_wells
from widebody_mesh import TAU, Part, interp, subdivide
from widebody_wing import WING, skin

PROFILE = [
    (0, 0.034, -0.64, -0.72),
    (0.04, 0.25, -0.46, -0.916),
    (0.2, 0.568, -0.201, -1.17),
    (0.51, 0.899, 0.052, -1.454),
    (1.1, 1.276, 0.36, -1.80),
    (1.76, 1.544, 0.574, -2.126),
    (2.52, 1.803, 0.735, -2.425),
    (3.08, 1.995, 0.837, -2.583),
    (3.35, 2.072, 0.966, -2.66),
    (3.95, 2.23, 1.515, -2.776),
    (4.48, 2.366, 1.945, -2.82),
    (5.18, 2.52, 2.291, -2.868),
    (6.03, 2.664, 2.584, -2.919),
    (7.48, 2.859, 2.866, -2.976),
    (9.5, 2.967, 3.029, -3.019),
    (12, 2.98, 3.045, -3.045),
    (53, 2.98, 3.045, -3.045),
    (55.44, 2.979, 3.037, -3.022),
    (57.46, 2.924, 3.017, -2.91),
    (59.35, 2.78, 2.956, -2.491),
    (61.2, 2.54, 2.85, -1.808),
    (63.5, 2.15, 2.658, -1.038),
    (66.6, 1.544, 2.436, -0.032),
    (69.4, 0.983, 2.203, 0.714),
    (71.61, 0.566, 2.012, 1.17),
    (73.26, 0.315, 1.904, 1.421),
    (73.79, 0.214, 1.861, 1.562),
]


def section(s):
    w, top, base = interp(s, PROFILE)
    return w, (top + base) / 2, (top - base) / 2


def map_skin(poly):
    port = sum(p[0] for p in poly) < 0
    return [
        (s / 73.79 if port else 1 - s / 73.79, (0.5 if port else 0) + (y + 3.4) / 13.6)
        for x, y, s in poly
    ]


def side_point(sign, y, s, depth):
    rx, cy, ry = section(s)
    return (sign * (rx * sqrt(max(0, 1 - ((y - cy) / ry) ** 2)) + depth), y, s)


def cabin_port(part, side, station):
    rows = []
    for w, h, rad, depth in (
        (0.181, 0.265, 0.153, 0.005),
        (0.165, 0.247, 0.138, 0.026),
        (0.144, 0.222, 0.13, 0.023),
        (0.136, 0.211, 0.124, 0.016),
    ):
        vertices = []
        for i in range(20):
            a = (i // 5 + i % 5 / 4) * pi / 2
            sx = 1 if i // 5 in (0, 3) else -1
            sy = 1 if i // 5 in (0, 1) else -1
            s = station - (sx * (w - rad) + rad * cos(a))
            y = 0.373 + sy * (h - rad) + rad * sin(a)
            vertices.append(side_point(side, y, s, depth))
        rows.append(part.row(vertices))
    for a, b, mat in zip(rows[:-1], rows[1:], ("Alloy", "Titanium", "Seal"), strict=True):
        part.bridge(a, b, mat, False, side < 0)
    part.face(rows[-1], "Glass", False, reverse=side < 0)


def visor(part, sign):
    bounds = [
        (0, 2.98, 4.24, 0, 0),
        (0.21, 3.123, 4.252, 0.292, 0.232),
        (0.46, 3.628, 4.414, 0.634, 0.506),
        (0.56, 3.926, 4.545, 0.77, 0.637),
        (0.78, 4.926, 5.198, 1.024, 0.903),
        (0.934, 5.903, 5.979, 1.195, 1.055),
        (1, 6.3, 6.278, 1.215, 1.081),
    ]

    def p(u, v, dist):
        a, b, k, j = interp(u, bounds)
        s = a + (b - a) * v
        w, y, h = section(s)
        angle = k + (j - k) * v + (0.225 - 0.38 * v) * u**2
        return (sign * (w + dist) * sin(angle), y + (h + dist) * cos(angle), s)

    def surface(lo, hi, vmin, vmax, depth, mat):
        last = None
        for row in range(9):
            v = row / 8
            r = []
            for col in range(33):
                u = col / 32
                inset = max(0, abs(v - 0.5) - 0.28) ** 2 * 0.36
                u = lo + inset + (hi - lo - 2 * inset) * u if lo > 0 else u * (hi - inset)
                bottom = vmin + (0.2 * max(0, (u - 0.83) / 0.17) ** 2 if lo == 0 else 0)
                r.append(p(u, bottom + (vmax - bottom) * v, depth))
            cur = part.row(r)
            if last:
                part.bridge(last, cur, mat, reverse=sign > 0, closed=False)
            last = cur

    surface(0, 1, 0, 1, 0.022, "Rubber")
    for start, end in ((0.012, 0.544), (0.564, 0.793), (0.816, 0.962)):
        surface(start, end, 0.158, 0.89, 0.039, "Alloy")
        surface(start + 0.008, end - 0.008, 0.184, 0.86, 0.05, "Skylight")
    for start, end in ((0.077, 0.225), (0.224, 0.473)):
        part.tube(p(start, 0.167, 0.086), p(end, 0.195, 0.088), 0.026, "Seal", 8)
    part.tube(p(0.30, 0.15, 0.103), p(0.488, 0.18, 0.12), 0.017, "Rubber", 8)


def fuselage(root):
    hull = Part("Fuselage")
    stations = subdivide(PROFILE, 0.34)
    circles = []
    for s in stations:
        rx, y, ry = section(s)
        circles.append(
            [(rx * cos(a * TAU / 112), y + ry * sin(a * TAU / 112), s) for a in range(112)]
        )
    hull.loft(
        circles, lambda i: "Skin" if i >= 0 and stations[i] < 73.24 else "Thermal", mapper=map_skin
    )
    cut_wells(hull, nose=True)
    hull.build(root)
    trim = Part("Doors_windows_and_ports")
    for side in (-1, 1):
        visor(trim, side)
        for start, last, count in (
            (8.95, 17.56, 14),
            (20.53, 29.8, 15),
            (30.46, 40.72, 17),
            (43.44, 52.69, 15),
            (53.33, 58.95, 10),
        ):
            for i in range(count):
                cabin_port(trim, side, start + (last - start) * i / (count - 1))
        for s in (7.6, 19, 42.09, 60.4):
            cabin_port(trim, side, s + 0.018)
        for i in range(3):
            s = 2.6 + 0.38 * i
            c = side_point(side, -0.395 - 0.18 * i, s, 0.06)
            trim.tube(c, (c[0] + side * 0.1, c[1], s - 0.24), 0.047, "Titanium", 10, 0.026)
        trim.tube(
            side_point(side, -0.24, 4.07, 0.07),
            side_point(side, -0.24, 4.07, 0.019),
            0.109,
            "Titanium",
            18,
        )
    trim.ellipsoid((0, 3.005, 21.1), (0.59, 0.247, 1.14), "Porcelain", 32, 12)
    trim.ellipsoid((0, 3.028, 21.1), (0.645, 0.083, 1.194), "Alloy", 32, 8)
    for s in [10.15, 14.45, 46, 49.85, 54.22]:
        trim.loft(
            [
                [
                    (x, h, s + z)
                    for x, z in [
                        (-w, -half_length),
                        (w, -half_length),
                        (w, half_length),
                        (-w, half_length),
                    ]
                ]
                for w, h, half_length, s in (
                    (0.048, 2.977, 0.26, s),
                    (0.03, 3.105, 0.18, s + 0.053),
                    (0.018, 3.419, 0.085, s + 0.175),
                )
            ],
            "Porcelain",
            True,
        )
    trim.ellipsoid((0, 3.042, 26.16), (0.13, 0.099, 0.189), "Beacon")
    trim.ellipsoid((0, -3.499, 34.24), (0.123, 0.09, 0.181), "Beacon")
    trim.tube((0, 1.708, 73.78), (0, 1.708, 73.797), 0.133, "Rubber", 36)
    trim.tube((0, 2.011, 72.06), (0, 2.026, 72.16), 0.068, "Mat_NavWhite", 12)
    trim.build(root)
    belly = Part("Belly")
    profile = [
        (20.72, 1.23, -1.92, 0.72),
        (23.83, 2.64, -2.017, 0.93),
        (26.08, 3.56, -1.963, 1.208),
        (30, 4.032, -1.73, 1.7),
        (34, 4.081, -1.71, 1.81),
        (38.2, 3.91, -1.78, 1.72),
        (40.2, 3.78, -1.86, 1.47),
        (43.85, 3.37, -1.95, 1.216),
        (47, 2.76, -2, 0.978),
        (50.4, 1.847, -2.029, 0.79),
    ]
    rings = []
    for s in subdivide(profile, 0.48):
        w, y, h = interp(s, profile)
        rings.append([(w * cos(j * TAU / 56), y + h * sin(j * TAU / 56), s) for j in range(56)])
    belly.loft(rings, "Ink")
    cut_wells(belly)
    belly.build(root)

    def underside(x, s):
        w, cy, h = interp(s, profile)
        belly_y = cy - h * sqrt(max(0, 1 - (x / w) ** 2))
        if x < WING[0][0]:
            return belly_y
        leading, chord, *_ = interp(x, WING)
        t = (s - leading) / chord
        if t >= 1:
            return belly_y
        wing_y = skin(x, t, 1, WING, False)[1]
        return min(belly_y, wing_y) if x < w else wing_y

    wheel_wells(root, section, map_skin, underside)
