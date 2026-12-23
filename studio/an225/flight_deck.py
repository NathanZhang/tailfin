"""Upper forward flight deck. Two mechanical control columns and the common throttle shaft."""

from math import cos, sin

from _shared.airframe import TAU, group
from assembly import SIDES, Mriya, lathe, sheet
from cabin import patch, windows

EYE = (-0.648, 3.34, 8.185)
PANEL_Z = 7.122


def knob(p, x, y, z, size=0.016, mat="Seals"):
    p.tube((x, y, z), (x, y, z + 0.006), size * 1.24, "Steel")
    p.tube((x, y, z + 0.005), (x, y, z + 0.032), size, mat, 14, size * 0.874)
    p.tube((x, y, z + 0.032), (x, y, z + 0.033), size * 0.701, "Vinyl", 14)
    a = 1.84 * sin(x * 37 + y * 29)
    p.tube((x, y, z + 0.034), (x + size * cos(a), y + size * sin(a), z + 0.034), 0.0013, "Yoke", 6)


def switch(p, x, y, z, angle=0.013):
    p.tube((x, y, z), (x, y, z + 0.008), 0.011, "Oxide", 6)
    p.tube((x, y, z + 0.006), (x, y + angle, z + 0.028), 0.0036, "Chrome", 8, 0.0047)
    p.tube((x, y + angle, z + 0.025), (x, y + angle * 1.18, z + 0.036), 0.005, "Yoke", 8)


def dial(p, x, y, r, idx):
    z = PANEL_Z + 0.006
    p.box((x, y, z), (2.236 * r, 2.236 * r, 0.013), "Panel", 0.005)
    profile = [(0.004, 1.062), (0.015, 1.067), (0.026, 0.996), (0.023, 0.931), (0.014, 0.909)]
    lathe(p, (x, y, z), [(s, d * r) for s, d in profile], ["Oxide", "Vinyl", "Seals", "Steel"], 36)
    row = []
    uv = []
    for i in range(36):
        a = TAU * i / 36
        row.append((x + cos(a) * r * 0.944, y + sin(a) * r * 0.944, z + 0.016))
        uv.append(((idx % 4 + 0.5 + 0.488 * cos(a)) / 4, 1 - (idx // 4 + 0.5 - 0.488 * sin(a)) / 3))
    sheet(p, row, "Gauges", uv=uv)
    for i in [-1, 1]:
        for j in [-1, 1]:
            u = x + r * i * 0.937
            v = y + r * j * 0.937
            p.tube((u, v, z + 0.006), (u, v, z + 0.01), 0.0039, "Steel", 8)
    if r > 0.057:
        knob(p, x + r * 0.742, y - r * 0.736, z + 0.009, 0.0096)


def instruments(p):
    z = PANEL_Z
    p.box((0, 2.669, z - 0.103), (2.93, 0.721, 0.199), "Vinyl", 0.036)
    p.box((0, 2.631, z - 0.02), (2.858, 0.613, 0.04), "Panel", 0.017)
    for side, _ in SIDES:
        x = 0.654 * side
        p.box((x, 2.639, z), (0.732, 0.566, 0.007), "Panel", 0.003)
        patch(p, "Stencils", (x, 2.639, z + 0.004), (0.732, 0.566), (0, 0, 0.5, 0.75))
        for offset, y, r, idx in [
            (-0.249, 2.786, 0.076, 0),
            (-0.044, 2.786, 0.102, 1),
            (0.173, 2.803, 0.079, 2),
            (0.173, 2.606, 0.077, 3),
            (-0.045, 2.536, 0.098, 4),
            (-0.242, 2.587, 0.064, 5),
            (0.276, 2.456, 0.049, 6),
        ]:
            dial(p, x + offset, y, r, idx)
        for i in range(3):
            knob(p, x - 0.277 + i * 0.061, 2.434, z + 0.008)
        for i in range(4):
            switch(p, x + 0.081 + i * 0.037, 2.464, z + 0.006, 0.009 if i < 3 else -0.009)
        for i in range(2):
            for j in range(3):
                p.box(
                    (x + 0.304, 2.872 - 0.045 * j - 0.176 * i, z + 0.018),
                    (0.043, 0.034, 0.024),
                    "Vinyl",
                    0.006,
                )
        x = 1.196 * side
        p.box((x, 2.627, z), (0.338, 0.583, 0.009), "Fairing", 0.004)
        patch(p, "Stencils", (x, 2.636, z + 0.005), (0.327, 0.561), (0.508, 0, 0.242, 0.75))
        for i in range(3):
            for j in range(4):
                switch(
                    p,
                    x - 0.107 + j * 0.071,
                    2.876 - i * 0.061,
                    z + 0.009,
                    0.015 if (i + j) % 3 else -0.014,
                )
        for i in range(2):
            dial(p, x + 0.082 * (i * 2 - 1), 2.604, 0.059, 6 + i)
        for j in range(4):
            knob(p, x - 0.101 + j * 0.066, 2.452, z + 0.009, 0.018, "Yoke")
        p.box((0.818 * side, 2.967, 7.033), (1.052, 0.121, 0.46), "Vinyl", 0.049)
        p.box((0.818 * side, 2.931, 7.26), (1.024, 0.032, 0.019), "Seals", 0.007)
        patch(p, "Stencils", (0.803 * side, 2.971, 7.267), (0.897, 0.059), (0, 0.78, 0.739, 0.084))
    p.box((0, 2.643, z), (0.545, 0.548, 0.013), "Panel", 0.005)
    patch(p, "Stencils", (0, 2.643, z + 0.008), (0.544, 0.54), (0.75, 0, 0.25, 0.75))
    dial(p, -0.191, 2.762, 0.053, 1)
    dial(p, -0.191, 2.602, 0.053, 2)
    for i in range(2):
        x = -0.058 + i * 0.133
        p.box((x, 2.779, z + 0.016), (0.122, 0.219, 0.028), "Vinyl", 0.01)
        patch(
            p,
            "Gauges",
            (x, 2.779, z + 0.031),
            (0.108, 0.192),
            ((i + 0.013) / 4, 2 / 3, 0.244, 1 / 3),
        )
        p.box((x, 2.603, z + 0.014), (0.121, 0.093, 0.018), "Seals", 0.006)
        patch(
            p,
            "Gauges",
            (x, 2.603, z + 0.024),
            (0.112, 0.077),
            ((i + 2.013) / 4, 2 / 3, 0.244, 1 / 3),
        )
    p.box((0.202, 2.735, z + 0.036), (0.049, 0.046, 0.073), "Guard", 0.008)
    p.tube((0.202, 2.735, z + 0.052), (0.202, 2.776, z + 0.141), 0.008, "Chrome")
    p.tube((0.186, 2.776, z + 0.141), (0.217, 2.776, z + 0.141), 0.029, "Seals", 24)
    p.box((0, 2.969, 7.079), (0.59, 0.104, 0.282), "Vinyl", 0.023)
    patch(p, "Stencils", (0, 2.971, 7.222), (0.555, 0.082), (0, 0.874, 0.704, 0.122))
    for i in range(7):
        knob(p, 0.077 * (i - 3), 2.962, 7.224, 0.019, "Oxide")


def column(parent, side, key):
    x = side * 0.654
    y = 2.678
    z = 7.513
    p = Mriya("Column" + key, (x, y, z))
    p.tube((x, 2.065, z + 0.052), (x, y, z), 0.05, "Oxide", 20, 0.036)
    p.tube((x, y, z - 0.143), (x, y, z + 0.009), 0.067, "Oxide", 24, 0.057)
    p.box((x, y + 0.017, z + 0.012), (0.142, 0.183, 0.074), "Oxide", 0.036)
    p.box((x, y + 0.019, z + 0.042), (0.126, 0.161, 0.033), "Seals", 0.016)
    patch(p, "Stencils", (x, y + 0.021, z + 0.06), (0.11, 0.059), (0.75, 0.782, 0.249, 0.212))
    for sign, _ in SIDES:
        for h in [-0.039, 0.078]:
            u = x + sign * 0.043
            p.tube((u, y + h, z + 0.057), (u, y + h, z + 0.061), 0.0046, "Steel", 8)
        rings = []
        for j in range(16):
            a = TAU * j / 60
            u = 0.206 * sin(a)
            h = 0.07 - 0.112 * cos(a)
            rings.append(
                [
                    (
                        x + sign * (u + 0.026 * sin(a) * cos(b * TAU / 16)),
                        y + h - 0.026 * cos(a) * cos(b * TAU / 16),
                        z + 0.024 * sin(b * TAU / 16) + 0.012 * sin(a),
                    )
                    for b in range(16)
                ]
            )
        p.loft(rings, "Oxide", reverse=sign > 0)
        a = (x + sign * 0.206, y + 0.069, z + 0.012)
        b = (x + sign * 0.198, y + 0.203, z + 0.047)
        p.tube(a, b, 0.026, "Vinyl" if sign == side else "Yoke", 20, 0.029)
        p.tube(a, (a[0], a[1] + 0.01, a[2] + 0.003), 0.0268, "Steel", 20)
        if sign == side:
            u = x + sign * 0.181
            p.box((u, y + 0.204, z + 0.047), (0.102, 0.054, 0.069), "Seals", 0.022)
            p.box((u, y + 0.207, z + 0.083), (0.019, 0.033, 0.013), "Steel", 0.005)
            p.tube(
                (u - sign * 0.026, y + 0.201, z + 0.069),
                (u - sign * 0.026, y + 0.201, z + 0.087),
                0.009,
                "Yoke",
                10,
            )
            p.tube(
                (a[0], y + 0.12, z + 0.024),
                (x + sign * 0.161, y + 0.143, z + 0.029),
                0.018,
                "Seals",
                14,
                0.015,
            )
            p.tube(
                (x + sign * 0.165, y + 0.141, z + 0.029),
                (x + sign * 0.157, y + 0.145, z + 0.03),
                0.013,
                "Guard",
                14,
            )
        else:
            p.tube(b, (b[0], b[1] + 0.009, b[2] + 0.002), 0.028, "Steel", 20)
            p.tube(
                (b[0], b[1] + 0.006, b[2] + 0.001),
                (b[0], b[1] + 0.018, b[2] + 0.004),
                0.028,
                "Yoke",
                20,
            )
            p.box((b[0] - sign * 0.034, y + 0.16, z + 0.034), (0.046, 0.012, 0.049), "Yoke", 0.006)
    p.build(parent)


def pedestal(parent, p):
    p.box((0, 2.24, 7.857), (0.582, 0.538, 1.449), "Vinyl", 0.044)
    p.box((0, 2.482, 7.943), (0.56, 0.092, 1.154), "Panel", 0.018)
    p.box((0, 2.536, 7.562), (0.411, 0.126, 0.355), "Oxide", 0.04)
    t = Mriya("ThrustLevers", (0, 2.479, 7.671))
    for i in range(6):
        x = (i - 2.5) * 0.051
        h = 2.823 if 0 < i < 5 else 2.764
        p.box((x, 2.598, 7.586), (0.031, 0.013, 0.226), "Recess", 0.005)
        t.box((x, 2.619, 7.671), (0.011, 0.293, 0.061), "Steel", 0.005)
        t.box((x, h - 0.032, 7.671), (0.014, 0.079, 0.053), "Oxide", 0.005)
        lathe(
            t,
            (x, h, 7.671),
            [
                (-0.023, 0.001),
                (-0.023, 0.039),
                (-0.02, 0.044),
                (0.02, 0.044),
                (0.023, 0.039),
                (0.023, 0.001),
            ],
            "Levers",
            28,
            axis=0,
        )
        for j in range(8):
            a, b = (j - 4) * 0.165, (j - 3) * 0.165
            sheet(
                t,
                [
                    (x + u, h + 0.0446 * sin(theta), 7.671 + 0.0446 * cos(theta))
                    for u, theta in [(-0.02, a), (0.02, a), (0.02, b), (-0.02, b)]
                ],
                "Placards",
                uv=[
                    ((128 * i + v) / 1024, 0.0625 + 0.175 * k / 8)
                    for v, k in [(4, j), (124, j), (124, j + 1), (4, j + 1)]
                ],
            )
        for height in [2.687, 2.734]:
            t.tube((x - 0.009, height, 7.675), (x + 0.009, height, 7.675), 0.01, "Steel", 8)
        for j in range(7):
            p.box(
                (x - 0.02, 2.604, 7.493 + 0.027 * j),
                (0.006, 0.006, 0.005 if j % 3 else 0.012),
                "Liner",
            )
    t.build(parent)
    for i in range(7):
        for j in range(4):
            x = 0.048 * i - 0.145
            p.box((x, 2.54, 7.912 + j * 0.046), (0.038, 0.022, 0.035), "Seals", 0.004)
    for side, _ in SIDES:
        for i in range(5):
            x = side * 0.225
            p.tube((x, 2.529, 7.749 + i * 0.105), (x, 2.566, 7.749 + i * 0.105), 0.022, "Yoke", 14)


def deck():
    root = group("FlightDeck", Mriya.centre)
    group("Pilot_Eye_Anchor", Mriya.centre, EYE, root)
    base = Mriya("PilotStation")
    windows(base)
    instruments(base)
    pedestal(root, base)
    for side, key in SIDES:
        column(root, side, key)
    base.build(root)
    return root
