"""Buran 1.01, with a tiled lifting body, split cargo doors and twin propulsion pods."""

from math import copysign, cos, sin

from _shared.airframe import TAU, group, interp, subdivide
from assembly import SADDLE, SIDES, Buran, Mriya, glazing, lathe, seam, skin_uv
from planes import delta

FRAMES = [
    (0, 0.05, 2.33, 2.228, 2.29, 2),
    (0.058, 0.376, 2.521, 2.055, 2.311, 2),
    (0.22, 0.655, 2.774, 1.741, 2.333, 2.05),
    (0.64, 1.005, 3.112, 1.352, 2.367, 2.08),
    (1.4, 1.306, 3.45, 1.044, 2.412, 2.16),
    (2.81, 1.735, 3.929, 0.75, 2.483, 2.29),
    (4.16, 2.011, 4.394, 0.519, 2.524, 2.61),
    (5.1, 2.216, 4.738, 0.363, 2.574, 2.84),
    (6.398, 2.448, 5.181, 0.218, 2.618, 3.12),
    (7.843, 2.618, 5.621, 0.088, 2.736, 3.48),
    (9.122, 2.74, 5.991, 0.043, 2.958, 3.81),
    (10.69, 2.75, 6.034, 0.028, 3.039, 4.14),
    (19.92, 2.75, 6.034, 0, 3.039, 4.14),
    (26.717, 2.75, 6.034, 0.023, 3.039, 4.2),
    (27.114, 2.75, 6.033, 0.028, 3.032, 4.23),
    (29.518, 2.745, 5.778, 0.129, 2.953, 4.14),
    (30.722, 2.74, 5.545, 0.431, 2.846, 3.914),
    (30.85, 2.695, 5.473, 0.465, 2.84, 3.88),
]


def lift(s, x):
    start = 5.461 + 0.528 * x * x
    t = min(1, max(0, (s - start + 0.123) / 1.064))
    return (
        0.663
        * t
        * t
        * (3 - 2 * t)
        * min(1, max(0, (9.213 - s) / 2.228))
        * min(1, max(0, (1.918 - abs(x)) / 0.732))
    )


def top(s, x):
    w, y, _, c, _ = interp(s, FRAMES)
    return c + (y - c) * max(0, 1 - (abs(x) / w) ** 2.28) ** (1 / 2.28) + lift(s, x)


def port(s, h):
    w, y, b, c, p = interp(s, FRAMES)
    return w * max(
        0, 1 - abs((h - c) / ((y - c) if h > c else (b - c))) ** (2.28 if h > c else p)
    ) ** (1 / (2.28 if h > c else p))


def section(s):
    w, _, b, c, p = interp(s, FRAMES)
    ring = []
    for i in range(80):
        a = TAU * i / 80
        x = w * copysign(abs(cos(a)) ** (2 / (2.28 if i <= 40 else p)), cos(a))
        h = top(s, x) if i <= 40 else c - (c - b) * abs(sin(a)) ** (2 / p)
        ring.append((x, h, s))
    return ring


def pane(body, side, start, end):
    def glass(u, v, pad=0):
        a = start + (end - start) * u
        if start < 0.2:
            a += (1 - u) * v * 0.101
        h = 4.941 + 0.791 * v - 0.124 * a * a
        lo, hi = 0, 3.5
        for _ in range(16):
            r = (lo + hi) * 0.5
            x, s = r * sin(a), 7.923 - r * cos(a)
            if top(s, x) > h:
                lo = r
            else:
                hi = r
        pad += 0.033
        return side * (x + sin(a) * pad), h + 0.013, s - cos(a) * pad

    glazing(body, side, glass, "Quartz")
    for u in [0, 1]:
        seam(body, [glass(u, j / 6, 0.006) for j in range(7)], 0.028, "Carbon")
    for v in [0, 1]:
        seam(body, [glass(i / 8, v, 0.006) for i in range(9)], 0.023, "Carbon")


def thruster(body, project, reverse=False):
    prev = None
    for r, inset, finish in [
        (1, 0.011, "Carbon"),
        (0.939, 0.019, "Carbon"),
        (0.86, 0.021, "Titanium"),
        (0.73, 0.012, "Composite"),
        (0.39, 0.011, "Recess"),
    ]:
        ring = body.row(
            [project(r * cos(i * TAU / 24), r * sin(i * TAU / 24), inset) for i in range(24)]
        )
        if prev:
            body.bridge(prev, ring, finish, reverse=reverse)
        prev = ring
    body.face(prev, "Recess", reverse=reverse)


def bow(body):
    for side, _ in SIDES:
        for a, b in [(0.057, 0.554), (0.583, 0.974), (1.036, 1.413)]:
            pane(body, side, a, b)
        for s, h, r in [
            (2.227, 2.733, 0.173),
            (2.773, 2.771, 0.166),
            (3.215, 2.961, 0.108),
            (3.215, 2.611, 0.108),
            (7.13, 2.457, 0.13),
        ]:

            def lateral(u, v, pad, s=s, h=h, r=r, side=side):
                y = h + v * r
                z = s + u * r * 1.061
                return side * (port(z, y) + pad), y, z

            thruster(body, lateral, side > 0)
        for s in [2.13, 2.636]:
            for x in [0, 0.418] if side > 0 else [-0.418]:

                def upper(u, v, pad, x=x, s=s):
                    a, b = x + u * 0.146, s - v * 0.168
                    return a, top(b, a) + pad, b

                thruster(body, upper)
        body.ellipsoid((side * 0.944, top(4.205, 0.944), 4.205), (0.06, 0.031, 0.173), "Oxide")
        for s in [9.43, 13.24, 18.11, 22.693, 26.66]:
            body.box((side * 2.748, 3.911, s), (0.05, 0.096, 0.312), "Oxide", 0.01)
    body.ellipsoid((0, 2.25, 0.006), (0.043, 0.041, 0.022), "Oxide")


def payload_bay(body):
    for s in [8.671, 13.294, 17.939, 22.581, 27.201]:
        seam(
            body,
            [(2.75 * x / 27, top(s, 2.75 * x / 27) + 0.012, s) for x in range(-26, 27)],
            0.018,
            "Oxide",
        )
    seam(
        body,
        [(0, top(s, 0) + 0.01, s) for s in [8.153, 8.674, 9.251, 10.696, 26.967]],
        0.028,
        "Seals",
    )
    for side, _ in SIDES:
        seam(
            body,
            [
                (side * 0.064, top(s, 0.064) + 0.016, s)
                for s in [8.153, 8.674, 9.251, 10.696, 26.967]
            ],
            0.026,
            "Ceramic",
        )
        for s in [8.38, 9.12]:
            body.box(
                (0.446 * side, top(s, 0.446) + 0.015, s), (0.558, 0.047, 0.622), "Ceramic", 0.01
            )
            body.box(
                (0.446 * side, top(s, 0.446) + 0.041, s), (0.462, 0.026, 0.503), "Quartz", 0.009
            )


def vent(body, point, radius, side=0):
    x, y, s = point
    for a, b, u, v, mat in [
        (-0.051, 0.004, 1.132, 1.11, "Composite"),
        (0.004, 0.017, 1.089, 1.001, "Steel"),
        (0.017, 0.044, 0.998, 0.924, "Carbon"),
        (0.022, 0.048, 0.854, 0.82, "Recess"),
    ]:

        def p(offset):
            return (x + side * offset, y, s) if side else (x, y, s + offset)

        body.tube(p(a), p(b), radius * u, mat, 20, radius * v)


def pod(body, side):
    outline = [
        (2.736, 4.441),
        (2.707, 4.631),
        (2.627, 4.737),
        (2.483, 4.786),
        (1.81, 4.891),
        (1.557, 4.798),
        (1.509, 4.691),
        (1.578, 4.559),
        (2.391, 3.695),
        (2.559, 3.626),
        (2.663, 3.658),
        (2.716, 3.769),
        (2.736, 3.929),
    ]
    sections = []
    for s, amount, dy in [
        (26.855, 0.071, -0.304),
        (27.794, 0.311, -0.251),
        (29.443, 0.884, -0.082),
        (30.28, 1, -0.019),
        (32.547, 1, 0),
        (32.758, 1, 0.004),
        (32.837, 0.948, 0),
    ]:
        sections.append(
            [
                (side * (2.704 + (x - 2.704) * amount), 4.23 + (y - 4.23) * amount + dy, s)
                for x, y in outline
            ]
        )

    def coat(i):
        if i < 0:
            return "Blanket"
        return lambda j: "Ceramic" if 6 <= j <= 9 else "Blanket"

    body.loft(sections, coat, reverse=side < 0)
    for i in range(4):
        z = 30.79 + 0.507 * i
        vent(body, (side * 2.734, 4.231, z), 0.169, side)
        body.ellipsoid((side * 2.179, 4.837, z), (0.188, 0.071, 0.176), "Titanium")
        body.ellipsoid((side * 2.179, 4.863, z), (0.149, 0.059, 0.151), "Recess")
    for x, y in [(2.467, 4.098), (2.143, 4.535)]:
        vent(body, (side * x, y, 32.843), 0.171)
    vent(body, (side * 2.743, 4.087, 29.685), 0.116, side)
    seam(body, [(side * x, y + 0.004, 32.728) for x, y in outline[:7]], 0.011, "Titanium")
    seam(
        body,
        [(side * 2.749, h, s) for s, h in [(28.67, 3.676), (29.716, 3.682), (30.76, 3.82)]],
        0.031,
        "Carbon",
    )
    body.box((side * 2.579, 3.594, 31.211), (0.25, 0.094, 2.557), "Ceramic", 0.041)
    for y in [1.718, 2.077, 2.427, 2.784, 3.109]:
        body.tube((2.383 * side, y, 30.893), (2.521 * side, y, 30.971), 0.057, "Oxide", 10)
    for z in [28.416, 29.104]:
        body.ellipsoid((side * 2.732, 3.438, z), (0.041, 0.09, 0.093), "Composite")
    for y in [3.894, 4.552]:
        for i in range(5):
            body.tube(
                (2.713 * side, y, 30.552 + i * 0.51),
                (2.75 * side, y, 30.552 + i * 0.51),
                0.019,
                "Titanium",
                7,
            )


def nozzle(root, body, side, key):
    pos = (1.018 * side, 2.53, 30.74)
    lathe(
        body,
        pos,
        [
            (0, 1.053),
            (0.169, 1.008),
            (0.346, 0.864),
            (0.423, 0.742),
            (0.422, 0.508),
            (0.578, 0.454),
            (0.696, 0.365),
        ],
        ["Titanium", "Carbon", "Titanium", "Seals", "Oxide", "Bell"],
        48,
    )
    lathe(
        body,
        pos,
        [
            (0.606, 0.201),
            (0.788, 0.244),
            (1.056, 0.357),
            (1.367, 0.477),
            (1.716, 0.576),
            (1.991, 0.626),
            (2.111, 0.653),
            (2.134, 0.646),
            (2.134, 0.607),
            (1.946, 0.572),
            (1.527, 0.497),
            (1.042, 0.321),
            (0.803, 0.188),
            (0.771, 0.012),
        ],
        [
            "Steel",
            "Bell",
            "Bell",
            "Bell",
            "Bell",
            "Titanium",
            "Steel",
            "Steel",
            "Titanium",
            "Titanium",
            "Bell",
            "Bell",
            "Core",
        ],
        48,
    )
    for s, r in [(0.866, 0.283), (1.149, 0.395), (1.392, 0.494), (1.847, 0.607), (2.052, 0.654)]:
        lathe(
            body,
            pos,
            [(s - 0.02, r - 0.022), (s, r + 0.011), (s + 0.029, r + 0.008), (s + 0.036, r - 0.013)],
            "Steel" if s < 1 else "Titanium",
            40,
        )
    for i in range(16):
        t = i * TAU / 16
        x = pos[0] + cos(t) * 0.623
        y = pos[1] + sin(t) * 0.623
        body.tube((x, y, 31.102), (x, y, 31.264), 0.045, "Steel", 7)
        if i % 2 == 0:
            seam(
                body,
                [
                    (pos[0] + cos(t) * r, pos[1] + sin(t) * r, pos[2] + s)
                    for r, s in [(0.26, 0.79), (0.486, 1.367), (0.592, 1.736), (0.647, 2.073)]
                ],
                0.014,
                "Oxide",
            )
    group("Exhaust" + key, Buran.centre, (pos[0], pos[1], pos[2] + 2.122), root)


def body_flap(body):
    sections = []
    for z, width, h, r in [
        (30.498, 2.054, 0.493, 0.273),
        (30.812, 2.496, 0.479, 0.318),
        (31.267, 2.47, 0.451, 0.282),
        (32.536, 2.413, 0.423, 0.172),
        (33.226, 2.37, 0.401, 0.076),
        (33.322, 2.331, 0.395, 0.052),
    ]:
        sections.append(
            [
                (width, h, z),
                (width - 0.064, h + r * 0.796, z),
                (width - 0.164, h + r, z),
                (-width + 0.164, h + r, z),
                (-width + 0.064, h + r * 0.796, z),
                (-width, h, z),
                (-width + 0.047, h - r * 0.863, z),
                (-width + 0.104, h - r, z),
                (width - 0.104, h - r, z),
                (width - 0.047, h - r * 0.863, z),
            ]
        )

    def coat(i):
        if i < 0:
            return "Ceramic"
        return lambda j: "Blanket" if i < 4 and j == 2 else "Belly" if j >= 5 else "Ceramic"

    body.loft(sections, coat)
    for x in [-1.63, -0.772, 0, 0.772, 1.63]:
        seam(
            body,
            [
                (x, h, z)
                for z, h in [(30.914, 0.791), (31.267, 0.748), (32.536, 0.605), (33.213, 0.48)]
            ],
            0.012,
            "Composite",
        )
    for x in [-1.882, -0.883, 0.883, 1.882]:
        body.tube((x - 0.204, 0.81, 31.121), (x + 0.204, 0.81, 31.121), 0.094, "Titanium", 14)
        body.tube((x - 0.123, 0.812, 31.121), (x + 0.123, 0.812, 31.121), 0.097, "Oxide", 14)
        body.tube((x, 0.834, 31.114), (x, 0.61, 32.109), 0.033, "Steel", 10)


def aft(root, body):
    body.box((0, 2.507, 30.827), (4.383, 3.271, 0.191), "Ceramic", 0.082)
    body.tube((0, 5.375, 30.117), (0, 5.21, 32.267), 0.326, "Ceramic", 28, 0.242)
    body.tube((0, 5.21, 32.254), (0, 5.211, 32.36), 0.241, "Composite", 28, 0.219)
    body.tube((0, 5.21, 32.342), (0, 5.211, 32.368), 0.182, "Recess", 28)
    for side, key in SIDES:
        pod(body, side)
        nozzle(root, body, side, key)
        for i in range(3):
            x = side * (0.693 + i * 0.468)
            body.box((x, 4.329 - 0.112 * i, 30.902), (0.441, 0.526, 0.216), "Ceramic", 0.041)
            for j in range(4):
                body.tube(
                    (x - 0.149, 4.177 - 0.112 * i + 0.095 * j, 31.011),
                    (x + 0.149, 4.177 - 0.112 * i + 0.095 * j, 31.011),
                    0.022,
                    "Composite",
                    7,
                )
        for i, y in enumerate([1.245, 1.669, 2.181, 2.642, 3.063]):
            pos = (side * (2.106 + 0.19 * sin(i * 0.93)), y, 30.967)
            vent(body, pos, 0.135 if i in (1, 2) else 0.084)
        for x in [0.291, 0.517, 1.46]:
            seam(
                body,
                [
                    (side * x, 1.053, 30.943),
                    (side * x, 1.212, 31.068),
                    (side * (x + 0.106), 1.506, 31.037),
                ],
                0.043,
                "Oxide",
            )
        seam(
            body,
            [(0, 4.772, 30.949), (0.612 * side, 3.702, 31.057), (0, 3.756, 31.057)],
            0.043,
            "Composite",
        )
        body.ellipsoid((0.171 * side, 4.091, 30.998), (0.096, 0.096, 0.106), "Steel")
    body_flap(body)


def orbiter(parent):
    root = group("Buran", Mriya.centre, SADDLE, parent)
    body = Buran("Orbiter101")
    stations = sorted(set(subdivide(FRAMES, 0.53) + [5 + i * 0.12 for i in range(32)]))

    def surface(i):
        if i < 0:
            return "Ceramic"
        return lambda j: "Belly" if 46 <= j < 74 else "Thermal"

    body.loft([section(s) for s in stations], surface, mapper=skin_uv(34, 7.1, 3))
    bow(body)
    payload_bay(body)
    delta(body)
    aft(root, body)
    body.build(root)
    return root
