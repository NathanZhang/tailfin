"""Cut wheel bays from the pressure shell. Each door reuses its exact seam vertices."""

from math import cos, sin

from _shared.airframe import TAU
from assembly import SIDES, Mriya, lathe, seam, skin_uv

GROUND = -5.9
BAYS = (("Nose", 8.72, 11.35, 66, 72), ("Main", 31.35, 44.195, 74, 80))
UV = skin_uv(80, 10.4)


def door(root, kind, side, key, loops, segment="Leg"):
    a, b = loops[0][0], loops[-1][0]
    leaf = Mriya(f"Door{kind}{segment}{key}", a)
    prev = None
    n = len(loops[0])
    for loop in loops:
        inner = [(x - side * 0.041, h + 0.059, z) for x, h, z in reversed(loop)]
        row = leaf.row(loop + inner)
        if not prev:
            leaf.face(row, "Oxide", False, reverse=side < 0)
        else:
            leaf.bridge(
                prev,
                row,
                lambda j: (
                    "Skin" if j < n - 1 else "Seals" if j in [n - 1, 2 * n - 1] else "Fairing"
                ),
                reverse=side > 0,
                mapper=UV,
            )
        prev = row
    leaf.face(prev, "Oxide", False, reverse=side > 0)
    panels = 7 if kind == "Main" else 1
    for k in range(1, panels):
        target = a[2] + (b[2] - a[2]) * k / panels
        idx = min(range(len(loops)), key=lambda i: abs(loops[i][0][2] - target))
        seam(leaf, [(x + 0.006 * side, y - 0.007, s) for x, y, s in loops[idx]], 0.009, "Oxide")
        seam(leaf, [(x - 0.052 * side, y + 0.065, s) for x, y, s in loops[idx]], 0.032, "Enamel")
    for row in [loops[0], loops[-1]]:
        seam(leaf, [(x + side * 0.004, y - 0.005, z) for x, y, z in row], 0.008, "Seals")
    obj = leaf.build(root)
    obj["doorAxis"] = [j - i for i, j in zip(a, b, strict=True)]
    obj["doorSwing"] = side * (1.847 if kind == "Main" else 2.527)
    obj["legDoor"] = segment == "Leg"


def wheel_wells(root, part, stations, section):
    for kind, a, b, _, _ in BAYS:
        n = 21 if kind == "Main" else 8
        stations.extend(a + (b - a) * i / n for i in range(n + 1))
        stations.extend([a, b])
    grid = [section(z) for z in sorted(set(round(z, 7) for z in stations))]
    rows = [part.row(loop) for loop in grid]
    part.face(rows[0], "Seals", False, reverse=True)
    part.face(rows[-1], "Enamel", False)
    for i, (a, b) in enumerate(zip(rows, rows[1:], strict=False)):
        s = grid[i][0][2]
        for _, start, end, lo, hi in BAYS:
            if start <= s < end:
                keep = a[hi:] + a[: 133 - hi]
                part.bridge(keep, b[hi:] + b[: 133 - hi], "Skin", closed=False, mapper=UV)
                if lo > 66:
                    part.bridge(
                        a[132 - lo : lo + 1], b[132 - lo : lo + 1], "Skin", closed=False, mapper=UV
                    )
                break
        else:
            part.bridge(a, b, "Skin", mapper=UV)
    for kind, start, end, lo, hi in BAYS:
        for side, key in SIDES:
            ids = [66 + side * (i - 66) for i in range(hi, lo - 1, -1)]
            loops = [[loop[j] for j in ids] for loop in grid if start <= loop[0][2] <= end]
            if kind == "Main":
                door(root, kind, side, key, loops)
            else:
                first, last = [
                    min(range(len(loops)), key=lambda j, t=t: abs(loops[j][0][2] - t))
                    for t in (9.398, 10.76)
                ]
                door(root, kind, side, key, loops[: first + 1], "Front")
                door(root, kind, side, key, loops[first : last + 1])
                door(root, kind, side, key, loops[last:], "Aft")
            rim = [
                *loops[0],
                *[line[-1] for line in loops[1:]],
                *loops[-1][-2::-1],
                *[line[0] for line in loops[-2:0:-1]],
            ]
            if kind == "Main":
                roof = [(side * (2.025 + (abs(x) - 3.1) * 1.11), -0.328, s) for x, _, s in rim]
            else:
                roof = [(x * 0.939, -0.936, s) for x, _, s in rim]
            edge = part.row(rim)
            ceiling = part.row(roof)
            part.bridge(edge, ceiling, "Recess", False, reverse=side > 0)
            part.face(ceiling, "Recess", False, reverse=side > 0)


def wheel(p, x, y, s, r, w, face, nose):
    def sidewall(points):
        return [(0.5 + (z - s) / (2.023 * r), 0.5 + (h - y) / (2.023 * r)) for _, h, z in points]

    profile = [
        (-0.91, 0.49),
        (-0.973, 0.605),
        (-1, 0.733),
        (-0.98, 0.84),
        (-0.94, 0.905),
        (-0.854, 0.955),
        (-0.76, 0.984),
        (-0.61, 1),
    ]
    for i in [-0.413, -0.136, 0.136, 0.413]:
        profile.extend([(i - 0.039, 1), (i, 0.974), (i + 0.039, 1)])
    profile.extend(
        [
            (0.61, 1),
            (0.76, 0.984),
            (0.854, 0.955),
            (0.94, 0.905),
            (0.98, 0.84),
            (1, 0.733),
            (0.973, 0.605),
            (0.91, 0.49),
        ]
    )
    lathe(p, (x, y, s), [(u * w, v * r) for u, v in profile], "Rubber", 32, axis=0, mapper=sidewall)
    p.tube((x - w * face * 0.97, y, s), (x + w * face * 0.163, y, s), r * 0.535, "Oxide", 28)
    a = x + w * face * 0.963

    def cast(profile, materials, n=28):
        lathe(
            p,
            (a, y, s),
            [(u * w * face, v * r) for u, v in profile],
            materials,
            n,
            axis=0,
            reverse=face < 0,
            mapper=sidewall,
        )

    cast(
        [
            (-0.29, 0.525),
            (-0.035, 0.553),
            (0.032, 0.551),
            (0.062, 0.535),
            (0.045, 0.511),
            (-0.037, 0.503),
            (-0.346, 0.472),
            (-0.557, 0.405),
            (-0.56, 0.351),
            (-0.489, 0.269),
            (-0.194, 0.222),
            (0.026, 0.209),
            (0.084, 0.19),
            (0.103, 0.155),
            (0.103, 0.008),
        ],
        [
            "Oxide",
            "Steel",
            "Fairing",
            "Steel",
            "Titanium",
            "Titanium",
            "Oxide",
            "Oxide",
            "Fairing",
            "Oxide",
            "Fairing",
            "Hub",
            "Hub",
            "Hub",
        ],
    )
    if nose:
        cast(
            [(0.116, 0.181), (0.132, 0.179), (0.133, 0.145), (0.119, 0.121), (0.118, 0.005)],
            ["Steel", "Chrome", "Oxide", "Recess"],
            24,
        )
    else:
        cast(
            [(0.104, 0.071), (0.125, 0.056), (0.129, 0.036), (0.129, 0.004)],
            ["Steel", "Oxide", "Titanium"],
            18,
        )
    for i in range(16):
        theta = i * TAU / 16
        h = y + 0.367 * r * cos(theta)
        d = s + 0.367 * r * sin(theta)
        p.tube((a - face * w * 0.6, h, d), (a - face * w * 0.452, h, d), 0.014, "Steel", 6)
    p.tube(
        (a - face * 0.082, y + 0.262 * r, s + 0.369 * r),
        (a - face * 0.015, y + 0.311 * r, s + 0.356 * r),
        0.009,
        "Seals",
        6,
    )


def strut(p, side, x, s, nose):
    radius = 0.549 if nose else 0.689
    center = GROUND + radius
    z = s - 0.135
    for d in [-1, 1]:
        wheel(
            p,
            x + d * (0.241 if nose else 0.313),
            center,
            s,
            radius,
            0.172 if nose else 0.202,
            d,
            nose,
        )
    p.tube((x - 0.352, center, s), (x + 0.352, center, s), 0.145, "Steel")
    p.tube((x, center, s), (x, center + 0.64, z), 0.108, "Steel")
    p.box(
        (x, center + 0.226, s - 0.066),
        (0.139 if nose else 0.213, 0.69, 0.317),
        "Fairing",
        0.041,
        -0.203,
    )
    for a in (-1, 1):
        u = x + (0.055 if nose else 0.083) * a
        seam(
            p,
            [
                (u, center + 0.119, s + 0.105),
                (u, center + 0.352, s + 0.181),
                (u, center + 0.645, z + 0.092),
            ],
            0.028,
            "Oxide",
            8,
        )
        v = x + a * (0.079 if nose else 0.118)
        seam(
            p,
            [
                (v, center + 0.259, z - 0.056),
                (v, center + 0.617, z - 0.176),
                (v, center + 0.864, z - 0.185),
                (v, center + 1.311, z - 0.184),
            ],
            0.013,
            "Seals",
            7,
        )
        p.tube(
            (u, center + 0.361, s + 0.132),
            (u + a * 0.032, center + 0.361, s + 0.132),
            0.055,
            "Steel",
            10,
        )
    if not nose:
        p.tube((x, center + 0.72, z), (x, center + 1.052, z), 0.152, "Fairing", 16, 0.192)
        p.box((x, center + 1.562, z), (0.362, 0.606, 0.37), "Fairing", 0.031)
        p.tube((x - 0.221, center + 1.433, z), (x + 0.221, center + 1.433, z), 0.118, "Steel", 16)
        for a in (-1, 1):
            p.tube(
                (x + 0.2 * a, center + 1.433, z),
                (x + 0.237 * a, center + 1.433, z),
                0.094,
                "Oxide",
                14,
                0.081,
            )
            p.tube(
                (x + 0.23 * a, center + 1.433, z),
                (x + 0.256 * a, center + 1.433, z),
                0.049,
                "Steel",
                8,
            )
        seam(
            p,
            [
                (x + side * 0.203, center + 0.896, z + 0.094),
                (x + side * 0.211, center + 1.267, z + 0.139),
                (x + side * 0.235, center + 1.491, z + 0.157),
                (x + side * 0.223, center + 1.67, z + 0.112),
                (x + side * 0.212, center + 1.987, z - 0.085),
            ],
            0.018,
            "Seals",
        )
        p.tube(
            (x, center + 1.819, z),
            (x + side * 0.161, center + 2.375, z),
            0.183,
            "Fairing",
            12,
            0.284,
        )
        p.tube(
            (x + side * 0.16, center + 2.335, z),
            (x - side * 0.126, -1.797, z),
            0.274,
            "Fairing",
            16,
            0.198,
        )
        p.tube((x - 0.421, -1.964, z), (x + 0.328, -1.964, z), 0.164, "Oxide", 12)
        p.tube((x, -2.073, z), (x - side * 0.443, -0.301, z), 0.214, "Titanium")
    else:
        p.tube((x, -2.127, z), (x, -0.904, z), 0.216, "Oxide")
    p.tube((x, center + 0.426, z), (x, -2.013, z), 0.117, "Chrome")
    p.tube((x, center + 0.853, z), (x, -2.018, z), 0.171, "Fairing")
    for offset in [0.417, 0.876, 1.043, 1.521]:
        p.tube(
            (x, center + offset, z),
            (x, center + offset + 0.063, z),
            0.202 if offset > 0.5 else 0.142,
            "Oxide",
        )
    elbow = (x, center + 0.566, s + 0.391)
    seam(p, [(x, center + 0.29, s), elbow, (x, center + 1.125, z)], 0.057, "Fairing")
    p.tube((x - 0.112, elbow[1], elbow[2]), (x + 0.112, elbow[1], elbow[2]), 0.088, "Steel")
    p.tube(
        (x, center + 1.059, z),
        (x - side * (0.25 if nose else 1.087), -2.23, z + 0.454),
        0.062,
        "Oxide",
    )
    p.tube((x, center + 1.299, z), (x, -2.108, z - 0.594), 0.061, "Enamel")
    p.tube((x, -2.108, z - 0.599), (x, -2.108, z + 0.048), 0.076, "Oxide")
    p.tube((x - 0.104, -2.108, z - 0.594), (x + 0.104, -2.108, z - 0.594), 0.091, "Steel", 8)
    seam(
        p,
        [
            (x + 0.112 * side, center + 0.33, s),
            (x + 0.177 * side, center + 0.728, z - 0.087),
            (x + 0.188 * side, -2.7, z - 0.138),
        ],
        0.018,
    )
    if nose:
        p.tube((x, -4.331, z), (x, -4.331, z - 0.233), 0.129, "Fairing", 18)
        p.tube((x, -4.331, z - 0.208), (x, -4.331, z - 0.247), 0.119, "Steel", 20, 0.112)
        p.ellipsoid((x, -4.331, z - 0.239), (0.096, 0.096, 0.024), "Mat_LandingBeam")
        p.tube((x, -4.196, z), (x, -2.474, z + 1.02), 0.079, "Fairing")
        p.tube((x, -2.474, z + 1.02), (x, -0.896, z + 1.02), 0.122, "Oxide")
        p.tube((x, -2.493, z), (x, -2.474, z + 1.02), 0.119, "Oxide")


def undercarriage(root):
    for side, key in SIDES:
        for nose in [True, False]:
            x = side * (0.854 if nose else 3.866)
            ss = [10.081] if nose else [32.267 + 1.835 * i for i in range(7)]
            leg = Mriya(("NoseGear" if nose else "MainGear") + key, (x, -2.304, ss[0]))
            for s in ss:
                strut(leg, side, x, s, nose)
            obj = leg.build(root)
            obj["retractM"] = 3.468 if nose else 3.821
            obj["tuckM"] = 0 if nose else -side * 0.731
