"""Four swept pylons, fan stages, nacelles, exhaust cones and internal shells."""

from math import atan2, cos, sin

from _shared.airframe import TAU
from airlift import SIDES, Part, ring

COWL = [
    (1.44, 1.116, "Carbon"),
    (0.751, 1.116, "Seal"),
    (0.698, 1.117, "Titanium"),
    (0.641, 1.117, "Carbon"),
    (0.244, 1.128, "Alloy"),
    (0.127, 1.16, "Alloy"),
    (0.059, 1.207, "Alloy"),
    (0.009, 1.267, "Alloy"),
    (0.0, 1.319, "Alloy"),
    (0.041, 1.364, "Alloy"),
    (0.108, 1.391, "Alloy"),
    (0.211, 1.41, "Cowl"),
    (0.681, 1.453, "Cowl"),
    (1.114, 1.471, "Graphite"),
    (1.13, 1.471, "Cowl"),
    (2.06, 1.471, "Seal"),
    (2.082, 1.47, "Cowl"),
    (2.831, 1.44, "Cowl"),
    (3.278, 1.403, "Graphite"),
    (3.303, 1.398, "Cowl"),
    (3.844, 1.324, "Cowl"),
    (4.326, 1.215, "Titanium"),
    (4.383, 1.197, "Alloy"),
    (4.438, 1.164, "Titanium"),
    (4.433, 1.129, "Carbon"),
    (3.694, 1.121, "Carbon"),
    (3.439, 1.103, "Carbon"),
]
CORE = [
    (3.423, 0.926, "Graphite"),
    (4.06, 0.893, "Graphite"),
    (4.49, 0.856, "Titanium"),
    (4.701, 0.826, "Alloy"),
    (4.847, 0.794, "Thermal"),
    (5.177, 0.749, "Titanium"),
    (5.681, 0.686, "Thermal"),
    (6.078, 0.605, "Alloy"),
    (6.208, 0.572, "Titanium"),
    (6.257, 0.535, "Carbon"),
    (5.786, 0.539, "Carbon"),
]


def rotor(parent, x, y, s, name):
    fan = Part("Rotor_" + name, (x, y, s + 1.322))
    fan.loft(
        [
            ring(x, y, s + z, r, r, 36)
            for z, r in [
                (0.602, 0.018),
                (0.646, 0.074),
                (0.772, 0.19),
                (1.032, 0.27),
                (1.314, 0.292),
                (1.431, 0.334),
            ]
        ],
        lambda i: "Titanium" if i == 3 else "Carbon",
    )
    for i in range(34):
        angle = i * TAU / 34
        prev = None
        for k in range(7):
            t = k / 6
            r = 0.288 + 0.821 * t
            a = angle - 0.117 * t + 0.124 * t * t
            blade = []
            for j in range(4):
                offset = j / 3
                theta = a + (0.124 + 0.078 * t) * offset
                z = (
                    s
                    + 1.154
                    + 0.197 * (1 - t) ** 2
                    + offset * (0.18 - 0.103 * t)
                    - 0.032 * sin(offset * 3.14159)
                )
                blade.append((x + cos(theta) * r, y + sin(theta) * r, z))
            row = fan.row(blade)
            if prev:
                fan.bridge(prev, row, lambda j: "FanEdge" if not j else "FanBlade", closed=False)
            prev = row
    fan.build(parent)


def turbofans(parent):
    engine = Part("Nacelles")
    for side, label in SIDES:
        for index, (radius, y, s, base) in enumerate(
            [(7.61, 0.102, 10.651, 2.576), (14.27, -0.369, 14.608, 1.96)]
        ):
            x = radius * side

            def unwrap(points, x=x, y=y, s=s):
                turns = [atan2(b - y, a - x) / TAU + 0.5 for a, b, _ in points]
                if max(turns) - min(turns) > 0.5:
                    turns = [t if t > 0.5 else t + 1 for t in turns]
                return [((pt[2] - s) / 4.5, t) for pt, t in zip(points, turns, strict=True)]

            for profile in (COWL, CORE):
                engine.loft(
                    [ring(x, y, s + z, r, r, 56) for z, r, _ in profile],
                    lambda i, profile=profile: profile[i][2],
                    cap=False,
                    mapper=unwrap,
                )
            engine.tube((x, y, s + 1.42), (x, y, s + 3.439), 1.112, "Rubber", 40)
            engine.loft(
                [
                    ring(x, y, s + z, r, r, 32)
                    for z, r in [(5.764, 0.365), (6.1, 0.346), (6.413, 0.257), (6.968, 0.064)]
                ],
                lambda i: "Thermal" if i == 1 else "Titanium",
            )
            loop = [
                (x - side * dx, y + dy, s + z)
                for dx, dy, z in [
                    (1.274, 0.61, 0.224),
                    (1.639, 0.726, 0.618),
                    (1.93, 0.766, 1.341),
                    (1.289, 0.68, 1.572),
                ]
            ]
            r1 = engine.row(loop)
            r2 = engine.row([(a, b + 0.031, c) for a, b, c in loop])
            engine.bridge(r1, r2, "Graphite", smooth=False, reverse=side < 0)
            engine.face(r1, "Dove", False, reverse=side > 0)
            engine.face(r2, "Dove", False, reverse=side < 0)

            pylon = []
            for z, w, low, high in [
                (0.777, 0.092, 1.309, 1.493),
                (1.481, 0.23, 1.331, 1.621),
                (3.21, 0.299, 1.256, 1.861),
                (4.551, 0.347, 0.883, 2.073),
                (5.771, 0.345, 0.652, base - y + 0.002),
                (6.09, 0.342, 0.623, base - y + 0.143),
                (7.224, 0.247, 0.886, base - y + 0.05),
                (8.573, 0.116, base - y - 0.35, base - y + 0.023),
                (9.266, 0.041, base - y - 0.196, base - y),
            ]:
                pylon.append(
                    [
                        (x + w * dx, y + low + t * (high - low), s + z)
                        for dx, t in [
                            (1, 0.19),
                            (1, 0.68),
                            (0.88, 0.944),
                            (0.55, 1),
                            (-0.55, 1),
                            (-0.88, 0.944),
                            (-1, 0.68),
                            (-1, 0.19),
                            (-0.73, 0.038),
                            (0, 0),
                            (0.73, 0.038),
                        ]
                    ]
                )

            def mount_uv(vs, y=y, s=s):
                return [((z - s) / 10, (h - y) / 3) for _, h, z in vs]

            engine.loft(pylon, "Pylon", mapper=mount_uv)
            for sign in (-1, 1):
                engine.ellipsoid(
                    (x + sign * 1.304, y - 0.245, s + 3.783), (0.079, 0.098, 0.278), "Dove", 12, 5
                )
            rotor(parent, x, y, s, label + str(index + 1))
    engine.build(parent)
