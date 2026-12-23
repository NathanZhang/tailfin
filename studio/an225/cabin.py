"""Windscreen, crew trim and utility panels in the upper compartment."""

from math import cos, sin

from assembly import SIDES, seam, sheet


def patch(p, mat, c, size, uv, flat=False, underside=False):
    x, y, z = c
    w, h = [v * 0.5 for v in size]
    u, v, du, dv = uv
    a, b = u + du, v + dv
    pts = [
        (x + dx, y + (0 if flat else dy), z + (dy if underside else -dy if flat else 0))
        for dx, dy in [(-w, -h), (w, -h), (w, h), (-w, h)]
    ]
    sheet(p, pts, mat, uv=[(u, 1 - b), (a, 1 - b), (a, 1 - v), (u, 1 - v)])


def panel(p, x, y, s, width, depth, first, columns, down=False):
    direction = -1 if down else 1
    p.box((x, y - 0.009 * direction, s), (width + 0.009, 0.019, depth + 0.009), "Oxide", 0.005)
    patch(
        p,
        "Placards",
        (x, y + 0.0018 * direction, s),
        (width, depth),
        (first / 4, 0, columns / 4, 0.75),
        True,
        down,
    )
    for column in range(columns):
        u = x + width * ((column + 0.5) / columns - 0.5)
        for j in range(6):
            v = s + (j + 0.605 - 3) * depth / 6 * direction
            z = y + 0.004 * direction
            idx = first + column
            if idx == 1:
                p.box((u, z, v), (width * 0.9 / columns, 0.014, depth * 0.148), "Vinyl", 0.005)
                for b in range(4):
                    for a in (-1, 1):
                        p.box(
                            (u + a * 0.0425, z + 0.008 * direction, v + (b - 1.5) * 0.029),
                            (0.076, 0.011, 0.022),
                            "Titanium" if b != 2 or a < 0 or j != 1 else "Levers",
                            0.002,
                        )
            elif (j + idx) % 3 == 0:
                for a in (-0.041, 0.041):
                    t = u + a
                    p.tube((t, y, v), (t, y + 0.009 * direction, v), 0.028, "Steel", 12)
                    p.tube(
                        (t, y + 0.009 * direction, v),
                        (t, y + 0.046 * direction, v),
                        0.023,
                        "Seals",
                        14,
                        0.019,
                    )
                    angle = 1.92 * sin(21 * v + 31 * t)
                    p.tube(
                        (t, y + 0.047 * direction, v),
                        (t + 0.018 * cos(angle), y + 0.047 * direction, v + 0.018 * sin(angle)),
                        0.0021,
                        "Liner",
                        6,
                    )
            else:
                for i in range(3):
                    t = u + (i - 1) * width / (columns * 3.35)
                    angle = 0.018 if (i + idx + j * 3) % 7 else -0.018
                    p.tube((t, y, v), (t, y + 0.011 * direction, v), 0.014, "Oxide", 6)
                    p.tube(
                        (t, y + 0.009 * direction, v),
                        (t, y + 0.043 * direction, v + angle),
                        0.004,
                        "Chrome",
                        6,
                        0.006,
                    )
                    p.tube(
                        (t, y + 0.029 * direction, v + angle * 0.6),
                        (t, y + 0.047 * direction, v + angle),
                        0.0066,
                        "Guard" if idx == 2 and i == 1 and j == 5 else "Liner",
                        8,
                    )


def chair(p, side):
    x = side * 0.692
    p.box((x, 2.586, 8.546), (0.557, 1.386, 0.283), "Seat", 0.113, 0.073)
    p.box((x, 3.304, 8.531), (0.409, 0.318, 0.253), "Seat", 0.092)
    p.box((x, 2.118, 8.199), (0.55, 0.199, 0.663), "Vinyl", 0.069)
    for a in (-1, 1):
        u = x + 0.247 * a
        p.box((u, 2.841, 8.469), (0.149, 0.763, 0.244), "Seat", 0.066, 0.142)
        p.box((x + 0.297 * a, 2.49, 8.178), (0.087, 0.102, 0.497), "Vinyl", 0.039)
        p.tube((u, 2.264, 8.483), (u, 2.521, 8.395), 0.028, "Oxide")
        seam(
            p,
            [
                (x + 0.115 * a, 3.16, 8.412),
                (x + 0.124 * a, 3.365, 8.403),
                (x + 0.113 * a, 3.416, 8.422),
                (x + 0.078 * a, 3.456, 8.489),
            ],
            0.005,
            "Vinyl",
        )
        p.box((x + 0.159 * a, 2.873, 8.401), (0.062, 0.673, 0.018), "Vinyl", 0.007, 0.074)
        p.box((x + 0.159 * a, 2.778, 8.384), (0.085, 0.054, 0.027), "Steel", 0.007)
        p.box((x + 0.159 * a, 2.778, 8.371), (0.067, 0.033, 0.009), "Seals", 0.003)
    for h in [2.736, 2.903, 3.07]:
        y = 8.413 + (h - 2.586) * 0.073
        p.box((x, h, y), (0.353, 0.16, 0.051), "Seat", 0.024, 0.073)


def side_console(p, side):
    p.box((side * 1.558, 2.472, 8.384), (0.209, 1.047, 2.65), "Panel", 0.058)
    p.box((side * 1.659, 3.423, 9.457), (0.418, 1.363, 1.221), "Liner", 0.063)
    p.box((side * 1.554, 3.007, 8.067), (0.201, 0.089, 1.731), "Seals", 0.029)
    p.box((side * 1.291, 2.42, 7.886), (0.417, 0.482, 1.491), "Panel", 0.033)
    p.box((side * 1.112, 2.63, 7.929), (0.066, 0.087, 1.438), "Vinyl", 0.028)
    panel(p, 1.291 * side, 2.677, 7.681, 0.317, 0.948, 2, 2)
    p.box((side * 1.292, 2.672, 8.396), (0.317, 0.044, 0.439), "Vinyl", 0.014)
    for i in range(6):
        t = 8.241 + i * 0.058
        p.box((side * 1.288, 2.697, t), (0.276, 0.009, 0.049), "Seals", 0.003)
        for j in range(5):
            p.box(
                (side * (1.193 + j * 0.047), 2.713, t),
                (0.039, 0.022, 0.028),
                "Oxide" if i != 3 else "Liner",
                0.005,
            )
    p.tube((side * 1.449, 3.852, 8.609), (side * 1.45, 3.852, 9.588), 0.019, "Steel")
    for j in range(7):
        z = 8.937 + 0.048 * j
        p.box(
            (side * (1.478 + 0.018 * (-1) ** j), 3.411, z),
            (0.091, 0.872, 0.067),
            "Seat",
            0.03,
            (-1) ** j * 0.022,
        )
    p.box((side * 1.473, 3.275, 9.081), (0.149, 0.087, 0.368), "Vinyl", 0.022)
    p.box((side * 1.276, 3.427, 9.509), (0.721, 0.969, 0.226), "Panel", 0.034)
    p.box((side * 1.295, 3.854, 9.38), (0.593, 0.042, 0.059), "Yoke", 0.01)
    x = side * 1.287
    for j in range(5):
        h = 3.071 + 0.153 * j
        p.box((x, h, 9.385), (0.576, 0.133, 0.026), "Vinyl", 0.009)
        for i in range(6):
            u = x + 0.089 * (i - 2.5)
            p.tube((u, h, 9.381), (u, h, 9.344), 0.037, "Oxide", 14, 0.034)
            p.tube((u, h, 9.351), (u, h, 9.318), 0.032, "Recess", 16, 0.027)
            p.tube(
                (u, h, 9.316),
                (u + 0.017 * cos(i + j), h + 0.017 * sin(i + j), 9.316),
                0.0023,
                "Liner",
                6,
            )
    p.tube((side * 1.47, 2.84, 7.417), (side * 1.423, 2.84, 7.417), 0.101, "Oxide", 24)
    p.tube((side * 1.429, 2.84, 7.417), (side * 1.411, 2.84, 7.417), 0.085, "Recess", 24)
    for i in range(-3, 4):
        p.box(
            (side * 1.409, 2.84 + i * 0.02, 7.417),
            (0.018, 0.006, 2 * (0.084**2 - (i * 0.02) ** 2) ** 0.5),
            "Steel",
            rot=-0.032,
        )
    p.tube((side * 1.437, 2.982, 7.441), (side * 1.437, 2.982, 8.63), 0.012, "Chrome")
    for i in range(6):
        t = 7.513 + i * 0.222
        p.box((side * 1.449, 2.974, t), (0.061, 0.036, 0.037), "Oxide", 0.006)
    p.box((side * 1.443, 2.851, 8.081), (0.032, 0.151, 0.823), "Vinyl", 0.008)
    p.box((side * 1.416, 2.866, 8.05), (0.06, 0.081, 0.321), "Oxide", 0.017)
    p.tube((side * 1.409, 2.876, 7.965), (side * 1.346, 2.876, 7.965), 0.033, "Steel")
    p.tube((side * 1.346, 2.876, 7.965), (side * 1.283, 2.88, 8.158), 0.019, "Yoke", 12, 0.022)
    p.tube((side * 1.303, 2.878, 8.116), (side * 1.279, 2.88, 8.165), 0.024, "Guard")
    for t in [7.698, 8.326]:
        for h in [2.799, 2.903]:
            p.tube((side * 1.431, h, t), (side * 1.425, h, t), 0.009, "Steel", 8)


def ceiling(p):
    p.box((0, 4.051, 8.692), (2.947, 0.155, 0.207), "Liner", 0.026)
    p.box((0, 4.128, 9.741), (3.41, 0.298, 1.953), "Liner", 0.078)
    p.box((0, 3.921, 7.4), (0.842, 0.183, 1.235), "Panel", 0.027)
    p.box((0, 3.916, 8.013), (0.822, 0.179, 0.078), "Vinyl", 0.016)
    panel(p, 0, 3.819, 7.395, 0.776, 1.107, 0, 4, True)
    for side, _ in SIDES:
        x = side * 0.764
        p.box((x, 3.994, 7.92), (0.626, 0.09, 1.39), "Liner", 0.034)
        p.box((x, 3.942, 7.526), (0.416, 0.021, 0.281), "Oxide", 0.009)
        p.box((x, 3.928, 7.526), (0.395, 0.024, 0.256), "Vinyl", 0.011)
        for i in range(10):
            p.box((x, 3.912, 7.424 + i * 0.023), (0.368, 0.013, 0.009), "Steel", 0.003, rot=0.389)
        p.box((x, 3.941, 7.996), (0.292, 0.067, 0.177), "Yoke", 0.026)
        p.box((x, 3.902, 7.996), (0.259, 0.026, 0.134), "Enamel", 0.009)
        p.tube((side * 0.443, 3.949, 7.524), (side * 0.443, 3.846, 7.524), 0.021, "Steel")
        p.tube((side * 0.443, 3.949, 7.961), (side * 0.443, 3.846, 7.961), 0.021, "Steel")
        p.tube((side * 0.443, 3.846, 7.501), (side * 0.443, 3.846, 7.981), 0.019, "Vinyl")
        p.box((side * 1.291, 3.941, 8.197), (0.422, 0.132, 1.195), "Liner", 0.037)
        p.tube((side * 1.35, 3.85, 7.702), (side * 1.413, 3.831, 8.611), 0.024, "Oxide")
        p.box((side * 1.396, 3.802, 8.126), (0.046, 0.123, 0.783), "Vinyl", 0.017)
        for i in range(3):
            p.box((side * 1.367, 3.765 + i * 0.04, 8.124), (0.016, 0.036, 0.759), "Seat", 0.006)


def windows(p):
    ceiling(p)
    p.box((0, 1.868, 8.11), (3.962, 0.12, 3.927), "Vinyl")
    p.box((0, 2.449, 6.727), (2.627, 0.956, 0.465), "Vinyl", 0.075)
    p.box((0, 2.191, 9.599), (3.841, 1.899, 0.253), "Panel")
    for side, _ in SIDES:
        side_console(p, side)
        chair(p, side)
        posts = [
            ((0, 3.009, 6.25), (0, 3.934, 6.973)),
            ((1.098, 2.992, 6.542), (0.965, 3.942, 7.11)),
            ((1.546, 2.955, 7.251), (1.398, 3.947, 7.676)),
            ((1.65, 2.96, 8.117), (1.494, 3.896, 8.254)),
            ((1.617, 3.011, 8.897), (1.483, 3.932, 8.924)),
        ]
        lower = []
        upper = []
        for idx, (a, b) in enumerate(posts):
            start = (a[0] * side, *a[1:])
            end = (b[0] * side, *b[1:])
            lower.append(start)
            upper.append(end)
            p.tube(start, end, 0.052 if idx else 0.037, "Vinyl", 8)
            p.tube(
                (start[0] * 0.98, start[1], start[2] + 0.041),
                (end[0] * 0.976, end[1], end[2] + 0.04),
                0.046 if idx else 0.029,
                "Liner",
                8,
            )
            for i in range(5):
                t = 0.117 + i * 0.186
                x = (start[0] + (end[0] - start[0]) * t) * 0.979
                h = start[1] + (end[1] - start[1]) * t
                z = start[2] + (end[2] - start[2]) * t + 0.041
                n = 0.034 if not idx else 0.048
                dx, dz = (-side * 0.831 * n, 0.56 * n) if idx > 1 else (-side * 0.32 * n, 0.94 * n)
                p.tube((x, h, z), (x + dx, h, z + dz), 0.006, "Oxide", 8)
            p.box(
                (start[0] * 0.974, start[1] + 0.078, start[2] + 0.083),
                (0.086 if idx else 0.055, 0.114, 0.079),
                "Oxide",
                0.012,
                -0.501 if idx < 3 else -0.149,
            )
        for edge, h, mat, reverse in [
            (upper, 3.983, "Liner", side < 0),
            (lower[:3], 2.984, "Vinyl", side > 0),
        ]:
            s = 9.055 if mat == "Liner" else 7.258
            polygon = [(x, h, z) for x, y, z in edge]
            polygon.extend([(edge[-1][0], h, s), (0, h, s)])
            sheet(p, polygon, mat, reverse=reverse)
        seam(p, lower, 0.084, "Vinyl", 10)
        seam(p, upper, 0.114, "Liner", 10)
        seam(p, [(x * 0.973, h - 0.089, z + 0.018) for x, h, z in upper], 0.024, "Vinyl", 10)
        pivot = (0.953 * side, 3.059, 6.506)
        p.tube((0.953 * side, 2.938, 6.506), pivot, 0.036, "Oxide", 14)
        p.tube(pivot, (0.953 * side, 3.088, 6.506), 0.028, "Seals", 14)
        for h in [0, 0.027]:
            seam(
                p,
                [pivot, (0.889 * side, 3.058 + h, 6.491), (0.526 * side, 3.098 + h, 6.393)],
                0.008,
                "Seals",
            )
        p.box((0.519 * side, 3.112, 6.392), (0.081, 0.047, 0.048), "Vinyl", 0.009)
        seam(
            p,
            [
                (0.838 * side, 3.085, 6.483),
                (0.519 * side, 3.112, 6.392),
                (0.124 * side, 3.13, 6.276),
            ],
            0.014,
            "Seals",
            8,
        )
        seam(p, [(0.849 * side, 3.095, 6.48), (0.123 * side, 3.14, 6.272)], 0.004, "Oxide")
        p.box((side * 0.738, 2.985, 6.712), (0.687, 0.014, 0.103), "Recess", 0.005)
        for i in range(6):
            p.box((side * 0.738, 2.994, 6.673 + 0.016 * i), (0.659, 0.009, 0.005), "Seals")
