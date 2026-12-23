"""Twin turbofans with a rolled inlet, independent swept rotors and concentric exhausts."""

from math import cos, sin

from widebody_mesh import TAU, Part

POD_STATIONS = [
    (0.085, 1.537, "Seal"),
    (0.016, 1.603, "Titanium"),
    (-0.018, 1.699, "Titanium"),
    (0.043, 1.781, "Titanium"),
    (0.168, 1.837, "Titanium"),
    (0.286, 1.868, "Titanium"),
    (0.298, 1.87, "Seal"),
    (0.33, 1.875, "Porcelain"),
    (0.484, 1.891, "Gold"),
    (0.589, 1.903, "Nacelle"),
    (1.048, 1.94, "Nacelle"),
    (1.073, 1.94, "Seal"),
    (1.284, 1.945, "Nacelle"),
    (2.54, 1.931, "Nacelle"),
    (2.57, 1.929, "Seal"),
    (3.56, 1.87, "Nacelle"),
    (3.601, 1.863, "Seal"),
    (3.804, 1.848, "Nacelle"),
    (4.511, 1.754, "Nacelle"),
    (4.536, 1.752, "Seal"),
    (4.92, 1.707, "Nacelle"),
    (5.08, 1.684, "Titanium"),
    (5.095, 1.65, "Titanium"),
    (4.188, 1.557, "Seal"),
    (3.48, 1.502, "Seal"),
    (2.11, 1.51, "Rubber"),
    (1.37, 1.529, "Rubber"),
    (0.65, 1.508, "Seal"),
    (0.346, 1.509, "Seal"),
    (0.16, 1.521, "Seal"),
    (0.085, 1.537, "Titanium"),
]


def ring(x, h, s, rad, tilt=0, n=80):
    return [
        (x + cos(i * TAU / n) * rad, h + sin(i * TAU / n) * rad, s - tilt * sin(i * TAU / n) * rad)
        for i in range(n)
    ]


def engine(side, parent):
    label = "R" if side == 1 else "L"
    x, h, s = side * 9.62, -2.794, 25.78
    pod = Part("Trent_" + label)
    nacelle = [
        ring(x, h - 0.026 * z, s + z, r, 0.112 * max(0, 1 - z / 4.05)) for z, r, _ in POD_STATIONS
    ]
    pod.loft(nacelle, lambda i: POD_STATIONS[i + 1][2], cap=False)
    pod.loft(
        [
            ring(x, h - 0.026 * z, s + z, r)
            for z, r in [
                (2, 1.47),
                (3.733, 1.29),
                (4.97, 1.2),
                (5.31, 1.14),
                (5.624, 1.066),
                (6.42, 0.871),
                (6.451, 0.817),
                (5.761, 0.772),
            ]
        ],
        lambda i: ["Seal", "Alloy", "Alloy", "Seal", "Thermal", "Titanium", "Rubber", "Rubber"][i],
    )
    pod.loft(
        [
            ring(x, h - 0.158, s + z, r, n=44)
            for z, r in [
                (5.95, 0.715),
                (6.563, 0.707),
                (6.835, 0.647),
                (7.739, 0.226),
                (7.921, 0.103),
                (7.94, 0.064),
            ]
        ],
        lambda i: "Thermal" if i in (0, 1, 4) else "Vane",
    )
    pod.loft([ring(x, h, s + z, r, n=64) for z, r in [(1.68, 1.537), (2.1, 1.52)]], "Rubber")
    for i in range(42):
        a = TAU * i / 42
        pod.tube(
            (x + 0.32 * cos(a + 0.09), h + 0.32 * sin(a + 0.09), s + 1.71),
            (x + 1.52 * cos(a), h + 1.52 * sin(a), s + 1.61),
            0.034,
            "Vane",
            7,
        )
    for i in range(18):
        a = TAU * i / 18
        if sin(a) > 0.68:
            continue
        rx = cos(a)
        rh = sin(a)
        for z, r in ((1.084, 1.941), (2.584, 1.93)):
            pod.tube(
                (x + rx * r, h - 0.026 * z + rh * r, s + z),
                (x + rx * (r + 0.008), h - 0.026 * z + rh * (r + 0.008), s + z),
                0.035,
                "Alloy",
                8,
            )
    for sign in (-1, 1):
        pod.loft(
            [
                [
                    (x + sign * w, h + y, s + st)
                    for st, y in [(1.146, 0.672), (1.859, 0.685), (2.174, 0.78), (2.09, 0.862)]
                ]
                for w in (1.718, 2.118)
            ],
            "Titanium",
            sign < 0,
            smooth=False,
        )
    pylon = [
        (1.2, 1.759, 0.037, 0.05),
        (1.56, 1.894, 0.13, 0.148),
        (2.18, 2.055, 0.182, 0.263),
        (3.5, 2.158, 0.229, 0.538),
        (4.662, 2.159, 0.276, 0.82),
        (5.932, 1.979, 0.351, 0.967),
        (6.971, 1.782, 0.33, 1.074),
        (7.845, 1.577, 0.289, 1.027),
        (9.073, 1.233, 0.213, 0.878),
        (10.335, 1.484, 0.144, 0.434),
        (11.132, 1.649, 0.058, 0.284),
    ]
    pod.loft(
        [
            [
                (x + w * cos(i * TAU / 28), h + offset + ry * sin(i * TAU / 28), s + z)
                for i in range(28)
            ]
            for z, offset, w, ry in pylon
        ],
        lambda i: "Alloy" if i > 6 else "Porcelain",
    )
    pod.build(parent)
    fan = Part("Rotor_" + label, (x, h, s + 1.334))
    fan.loft(
        [
            ring(x, h, s + z, r, n=56)
            for z, r in [
                (0.562, 0.032),
                (0.601, 0.156),
                (0.731, 0.265),
                (1.01, 0.369),
                (1.41, 0.405),
                (1.65, 0.41),
            ]
        ],
        "Seal",
    )
    for i in range(22):
        a = i * TAU / 22
        rings = []
        for j in range(16):
            t = j / 15
            rad = 0.345 + t * 1.167
            theta = a + 0.023 + 0.237 * t - 0.392 * t**3
            profile = []
            for k in range(14):
                b = k * TAU / 14
                sweep = cos(b) * (0.144 + 0.033 * t)
                y = theta + sweep
                fore = 0.201 * (1 - t * 0.62) * cos(b) + 0.023 * sin(b)
                profile.append(
                    (
                        x + rad * cos(y),
                        h + rad * sin(y),
                        s + 1.273 + 0.145 * t + fore - 0.082 * sin(b) ** 2,
                    )
                )
            rings.append(profile)
        fan.loft(
            rings,
            lambda k: (lambda edge: "Alloy" if edge in (6, 7) else "Vane") if k >= 0 else "Seal",
        )
    for i in range(24):
        a = i * 0.26
        pts = []
        for j in (i, i + 1):
            angle = j * 0.26
            r = 0.038 + j * 0.0083
            pts.append(
                (x + r * cos(angle), h + r * sin(angle), s + 0.54 + 0.131 * (r / 0.244) ** 2)
            )
        fan.tube(*pts, 0.018, "Porcelain", 7)
    fan.build(parent)
