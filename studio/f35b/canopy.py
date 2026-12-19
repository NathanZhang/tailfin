"""F-35B canopy interior. Section tables in mm relative to Pilot_Eye_Anchor."""

from math import cos, dist, hypot, sin

from _shared.airframe import TAU, interp, subdivide

# Outer skin along the centre of the original FlightGear bow, crown to sill.
# The lower legs sweep aft, following the windshield rather than a planar arc.
BOW = [
    (0, 270, -267),
    (114, 262, -266),
    (225, 232, -263),
    (331, 171, -258),
    (430, 77, -249),
    (521, -55, -237),
    (603, -223, -221),
    (631, -305, -214),
]

# Station, half-width and height along the *top* of the imported perimeter.
# The bottom of the glazing extends behind this lip and the pressure seal.
SILL = [
    (-1023, 0, -150),
    (-985, 107, -142),
    (-972, 302, -212),
    (-959, 330, -226),
    (-875, 394, -233),
    (-755, 455, -243),
    (-683, 491, -248),
    (-544, 539, -259),
    (-377, 592, -273),
    (-239, 621, -284),
    (-145, 641, -291),
    (42, 670, -300),
    (224, 683, -272),
    (407, 695, -243),
    (598, 707, -213),
]


def fastener(p, at, r=4):
    """Dark counterbore, chamfered head and hex socket, along the local normal."""
    p.tube(at(-1), at(0.7), (r + 1) / 1000, "Gasket", 12)
    p.tube(at(0.6), at(1.6), r / 1000, "Machined", 12, r * 0.00081)
    p.tube(at(1.5), at(1.9), r * 0.00041, "Gasket", 6)


def bow(p):
    # Resample by arc length so the bevels and fasteners keep their size at
    # the shoulders and the section follows the tangent down to the feet.
    path = [(0, *BOW[0])]
    for a, b in zip(BOW, BOW[1:], strict=False):
        path.append((path[-1][0] + dist(a, b), *b))
    path = [(-t, -x, h, s) for t, x, h, s in path[:0:-1]] + path

    def section(t):
        x, h, s = interp(t, path)
        x0, h0, _ = interp(t - 1, path)
        x1, h1, _ = interp(t + 1, path)
        dx, dy = x1 - x0, h1 - h0
        length = hypot(dx, dy)

        def at(z, depth):
            return (
                (x + depth * dy / length) / 1000,
                (h - depth * dx / length) / 1000,
                (s + z) / 1000,
            )

        return at

    stations = [section(t) for t in subdivide(path, 15)]
    # Folded glazing retainer, recessed web and rolled edges. Short flats
    # either side of each radius keep the central land flat under raking light.
    for material, profile in (
        ("Chassis", [(-19, 0), (19, 0), (20, 1), (20, 4), (19, 5), (-19, 5), (-20, 4), (-20, 1)]),
        (
            "Grip",
            [
                (-16, 4),
                (16, 4),
                (16, 6),
                (16, 14),
                (15, 17),
                (13, 19),
                (10, 20),
                (8, 20),
                (7, 19),
                (-7, 19),
                (-8, 20),
                (-10, 20),
                (-13, 19),
                (-15, 17),
                (-16, 14),
                (-16, 6),
            ],
        ),
        ("Console", [(-6, 18), (6, 18), (6, 19.6), (5, 20.4), (-5, 20.4), (-6, 19.6)]),
    ):
        p.loft([[at(*v) for v in profile] for at in stations], material)
    for side in (-1, 1):
        p.loft(
            [
                [
                    at(side * 16 + 2.5 * cos(i * TAU / 10), 7 + 3 * sin(i * TAU / 10))
                    for i in range(10)
                ]
                for at in stations
            ],
            "Gasket",
        )
        for t in range(60, 900, 120):
            at = section(side * t)
            fastener(p, lambda d, at=at: at(0, 20.4 + d), 3.5)


def tuck(x):
    # The lower rail and its backing must turn in together at the rear.
    return max(0, x - 637)


def liner(p, side, stations):
    # The legacy tub narrows below the rail. Follow it inboard before
    # descending to the edge of the console, including behind the pilot.
    def extent(s):
        x, h = interp(s, SILL)
        return max(0, x - 52 - tuck(x)), h - 108, min(465, 0.8 * x)

    ribs = []
    for s in [row[0] for row in SILL[:3]] + stations:
        x, h = interp(s, SILL)
        u, top, w = extent(s)
        ribs.append(
            p.row(
                [
                    (side * a / 1000, b / 1000, s / 1000)
                    for a, b in (
                        (x, h),
                        (max(0, x - 32), h - 58),
                        (u, top),
                        (w, -600),
                        (w * 0.98, -895),
                        (0, -895),
                    )
                ]
            )
        )
    finishes = ("Glare", "Gasket", "Console", "Gasket", "Gasket")
    for a, b in zip(ribs, ribs[1:], strict=False):
        p.bridge(a, b, finishes.__getitem__, reverse=side < 0, closed=False)

    # Pressed liners follow the slope of the tub. Keep a raised perimeter,
    # clipped corners and a dark joint between the removable panels.
    def panel(s, t, depth):
        u, top, w = extent(s)
        return (side * (u + (w - u) * t - depth) / 1000, (top - (600 + top) * t) / 1000, s / 1000)

    for a, b in ((-540, -188), (-183, 123), (128, 390), (395, 567)):
        steps = [s for s in stations if a + 36 < s < b - 36]

        def ring(margin, depth, a=a, b=b, middle=steps):
            left, right = a + margin, b - margin
            hi, lo = 0.07 + margin / 230, 0.94 - margin / 230
            return [
                panel(s, t, depth)
                for s, t in (
                    (left, hi + 0.06),
                    (left + 14, hi),
                    *[(s, hi) for s in middle],
                    (right - 14, hi),
                    (right, hi + 0.06),
                    (right, lo - 0.06),
                    (right - 14, lo),
                    *[(s, lo) for s in reversed(middle)],
                    (left + 14, lo),
                    (left, lo - 0.06),
                )
            ]

        # Use the same stations for every ring, including the recessed face.
        rings = [p.row(ring(m, d)) for m, d in ((0, 0), (0, 6), (3, 10), (16, 10), (21, 6))]
        for outer, inner in zip(rings, rings[1:], strict=False):
            p.bridge(outer, inner, "Casting", False, reverse=side > 0)
        face = rings[-1]
        for j in range(len(face) // 2 - 1):
            p.face([face[j], face[j + 1], face[-2 - j], face[-1 - j]], "Casting", reverse=side > 0)
        for s in (a + 10, b - 10):
            for t in (0.23, 0.78):
                fastener(p, lambda d, s=s, t=t: panel(s, t, 10 + d), 3.5)

    # Clipped loom along the upper wall, clear of the throttle and stick.
    def cable(s, d):
        return panel(s, 0.068, d)

    route = [-479, -468, *[s for s in stations if -450 < s < 420], 432, 446]
    p.loft(
        [
            [
                panel(
                    s,
                    0.068 + 0.024 * sin(i * TAU / 12),
                    (-2 if s in (route[0], route[-1]) else 16) + 6 * cos(i * TAU / 12),
                )
                for i in range(12)
            ]
            for s in route
        ],
        "Gasket",
        reverse=side < 0,
    )
    for s in (-475, 442):
        p.tube(cable(s, 0), cable(s, 10), 0.012, "Grip", 16, 0.010)
        p.tube(cable(s, 10), cable(s, 14), 0.010, "Chassis", 16, 0.009)
    for s in (-396, -198, 10, 145, 343):
        p.tube(cable(s - 6, 16), cable(s + 6, 16), 0.008, "Chassis", 16)
        p.tube(cable(s, 0), cable(s, 14), 0.006, "Grip", 12)


def sidewall(p, side):
    def at(s, inset, drop):
        x, h = interp(s, SILL)
        inset += tuck(x) * max(0, drop - 58) / 50
        return (side * (x - inset) / 1000, (h - drop) / 1000, s / 1000)

    def sweep(stations, profile, finish):
        p.loft([[at(s, *v) for v in profile] for s in stations], finish, reverse=side < 0)

    # Wrap the exposed rim. Leave the outside on the original livery atlas.
    stations = subdivide(SILL[3:], 32)
    sweep(
        stations,
        [(-2, 9), (-2, -1), (1, -4), (26, -4), (31, -2), (34, 2), (34, 58), (31, 62), (10, 62)],
        "Glare",
    )
    sweep(stations, [(7, -3), (8, -7), (11, -9), (16, -9), (19, -7), (20, -3)], "Gasket")
    sweep(stations, [(31, 8), (35, 8), (37, 10), (37, 13), (35, 15), (31, 15)], "Chassis")

    liner(p, side, stations)

    # Removable inner rail sections, separated by narrow expansion joints.
    for start, end in (
        (-855, -540),
        (-537, -276),
        (-273, -148),
        (-145, 122),
        (125, 388),
        (391, 590),
    ):
        span = [start, *[s for s in stations if start < s < end], end]
        sweep(
            span, [(27, 57), (34, 57), (38, 60), (57, 102), (57, 112), (54, 115), (43, 115)], "Grip"
        )
        if end - start < 180:
            continue  # The centre section is fastened through the bow shoe.
        for s in (start + 23, end - 23):
            fastener(p, lambda d, s=s: at(s, 34 + d, 34))

        # Annular trim and dark plug follow the local sweep of the rail.
        s = (start + end) / 2
        p.loft(
            [
                [at(s + r * cos(i * TAU / 24), d, 35 + r * sin(i * TAU / 24)) for i in range(24)]
                for d, r in ((33, 15), (36, 15), (37, 13), (37, 12), (35, 10.5))
            ],
            lambda i: "Gasket" if i in (3, -1) else "Chassis",
            reverse=side > 0,
        )

    # Flared bow shoe transfers the arch into the sill at the original joint.
    p.loft(
        [
            [
                at(s, inset, drop)
                for s, inset in (
                    (-215 - w, 0),
                    (-215 + w, 0),
                    (-215 + w, depth - 4),
                    (-219 + w, depth),
                    (-211 - w, depth),
                    (-215 - w, depth - 4),
                )
            ]
            for drop, w, depth in (
                (-70, 15, 28),
                (-31, 20, 33),
                (-12, 36, 37),
                (0, 53, 41),
                (42, 53, 41),
                (50, 45, 38),
            )
        ],
        "Glare",
        reverse=side < 0,
    )
    for s in (-252, -178):
        fastener(p, lambda d, s=s: at(s, 41 + d, 24), 5)


def build_surround(p):
    bow(p)
    for side in (-1, 1):
        sidewall(p, side)
