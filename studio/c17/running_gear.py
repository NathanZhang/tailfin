"""Continuous gear housings with cut-out door skins, wheels and shock struts."""

from math import asin, cos, sin

from _shared.airframe import TAU, interp, subdivide
from airlift import SIDES, Part
from hull import NOSE_END, NOSE_START, bottom, port_uv, signed

SPONSON = [
    (12.69, 2.553, -1.635, 0.399, 0.501),
    (13.601, 2.782, -1.694, 0.604, 0.833),
    (16.506, 3.054, -1.836, 1.211, 1.332),
    (18.241, 3.259, -1.919, 1.575, 1.53),
    (19.388, 3.413, -1.961, 1.727, 1.604),
    (24.936, 3.413, -1.961, 1.727, 1.604),
    (26.919, 3.216, -1.926, 1.442, 1.398),
    (29.792, 2.773, -1.725, 0.838, 0.932),
    (31.117, 2.636, -1.291, 0.559, 0.532),
]
GROUND = -4.211


def blister(part, side):
    angle = asin((1.062 / 1.727) ** (1 / 0.78))
    prev = None
    door = []
    for s in subdivide(SPONSON, 0.359):
        x, y, rx, ry = interp(s, SPONSON)
        points = [
            (side * (x + rx * signed(sin(a), 0.78)), y - ry * signed(cos(a), 0.78), s)
            for a in [
                *((i / 8 - 1) * angle for i in range(16)),
                *(angle + (TAU - 2 * angle) * i / 44 for i in range(44)),
            ]
        ]
        for index, (u, h, z) in enumerate(points):
            limit = 2.851 - 0.79 * max(0, -2.077 - h)
            if abs(u) < limit:
                points[index] = (side * (limit + 0.056 * (abs(u) - limit)), h, z)
        row = part.row(points)
        if prev:
            if 19.388 < s <= 24.936:
                part.bridge(
                    prev[16:] + prev[:1],
                    row[16:] + row[:1],
                    "Skin",
                    reverse=side < 0,
                    closed=False,
                    mapper=port_uv,
                )
            else:
                part.bridge(prev, row, "Skin", reverse=side < 0, mapper=port_uv)
        else:
            part.face(row, "Fairing", False, reverse=side > 0)
        if 19.388 <= s <= 24.936:
            door.append(points[:17])
        prev = row
    part.face(prev, "Fairing", False, reverse=side < 0)
    return door


def access(parent, name, loops, sign, swing):
    pivot = loops[0][0]
    door = Part(name, pivot)
    last = loops[-1][0]
    prev = None
    count = len(loops[0])

    def finish(i):
        if i < count - 1:
            return "Skin"
        return "Graphite" if i in (count - 1, 2 * count - 1) else "Ivory"

    for loop in loops:
        inner = [(x, h + 0.073, s) for x, h, s in reversed(loop)]
        row = door.row(loop + inner)
        if prev:
            door.bridge(prev, row, finish, reverse=sign < 0, mapper=port_uv)
        else:
            door.face(row, "Graphite", False, reverse=sign > 0)
        prev = row
    door.face(prev, "Graphite", False, reverse=sign < 0)
    obj = door.build(parent)
    obj["doorAxis"] = [b - a for a, b in zip(pivot, last, strict=True)]
    obj["doorSwing"] = -sign * swing
    obj["legDoor"] = True


def wheel(part, x, y, s, r, w):
    def loop(t, radius):
        return [
            (x + t * w, y + cos(TAU * i / 30) * radius * r, s + sin(TAU * i / 30) * radius * r)
            for i in range(30)
        ]

    profile = [(-0.89, 0.456), (-1, 0.681), (-0.944, 0.864), (-0.833, 0.957), (-0.735, 0.999)]
    for center in (-0.546, -0.19, 0.19, 0.546):
        profile.extend([(center - 0.035, 1), (center, 0.975), (center + 0.035, 1)])
    profile.extend([(0.735, 0.999), (0.833, 0.957), (0.944, 0.864), (1, 0.681), (0.89, 0.456)])
    part.loft([loop(t, a) for t, a in profile], "Rubber", cap=False)
    part.loft(
        [
            loop(t, a)
            for t, a in [
                (-0.938, 0.52),
                (-0.988, 0.55),
                (-0.967, 0.572),
                (0.967, 0.572),
                (0.988, 0.55),
                (0.938, 0.52),
            ]
        ],
        "Ivory",
    )
    for side, _ in SIDES:
        pos = x + side * w * 0.929
        part.tube((pos, y, s), (pos + side * 0.031, y, s), r * 0.452, "Titanium", 18)
        part.tube(
            (pos + side * 0.027, y, s),
            (pos + side * 0.089, y, s),
            r * 0.259,
            "Alloy",
            16,
            r * 0.193,
        )
        for k in range(8):
            angle = TAU * k / 8
            h = y + sin(angle) * r * 0.342
            z = s + cos(angle) * r * 0.342
            part.tube((pos + side * 0.021, h, z), (pos + side * 0.048, h, z), 0.028, "Ivory", 6)


def strut(part, x, y, s, travel):
    part.tube((x, y, s), (x, y + travel, s), 0.106, "Nickel", 12)
    part.tube((x, y + 0.608, s), (x, y + travel + 0.467, s), 0.15, "Ivory")
    for h in (y + 0.618, y + 0.746, y + travel):
        part.tube((x, h, s), (x, h + 0.057, s), 0.172, "Alloy", 12)
    part.cable([(x, y + 0.153, s), (x, y + 0.41, s + 0.377), (x, y + 0.792, s)], 0.055, "Ivory")
    part.cable(
        [
            (x + 0.118, y + 0.07, s),
            (x + 0.158, y + 0.482, s - 0.156),
            (x + 0.158, y + 0.818, s - 0.121),
            (x + 0.157, y + travel, s),
        ],
        0.018,
        "Carbon",
    )


def running_gear(root):
    body = Part("Sponsons")
    wells = Part("WheelWells")
    nose = Part("Gear_Nose")
    nose_rows = [bottom(s, 0.609) for s in subdivide([(NOSE_START,), (NOSE_END,)], 0.231)]
    y = GROUND + 0.492
    for side, label in SIDES:
        access(
            root,
            "DoorNose" + label,
            [r[12 + side * 12 : 12 : -side] + [r[12]] for r in nose_rows],
            -side,
            1.603,
        )
        wheel(nose, side * 0.269, y, 3.656, 0.492, 0.151)
        nose.ellipsoid((side * 0.159, y + 0.823, 3.519), (0.123, 0.126, 0.124), "Titanium", 14)
        nose.ellipsoid(
            (side * 0.159, y + 0.823, 3.428), (0.096, 0.096, 0.071), "Mat_LandingBeam", 14
        )
        for a, b in zip(nose_rows, nose_rows[1:], strict=False):
            x, h, s = a[0 if side < 0 else -1]
            _, k, z = b[0 if side < 0 else -1]
            wells.face(
                wells.row([(x, h + 0.016, s), (x, k + 0.016, z), (x, -1.37, z), (x, -1.37, s)]),
                "Track",
                False,
                reverse=side < 0,
            )
        rows = blister(body, side)
        access(root, "DoorMainOuter" + label, [r[16:7:-1] for r in rows], -side, 2.913)
        access(root, "DoorMainInner" + label, [r[:9] for r in rows], side, 2.857)
        wells.box((side * 3.413, -1.459, 22.162), (2.182, 0.084, 5.553), "Track")
        for dx in (-1.061, 1.061):
            wells.box((side * (3.413 + dx), -2.337, 22.162), (0.075, 1.783, 5.551), "Graphite")
        main = Part("Gear_Main" + label)
        for s in (20.942, 23.474):
            h = GROUND + 0.594
            for x in (3.081, 3.493, 4.157):
                wheel(main, side * x, h, s, 0.594, 0.188)
            main.tube((side * 2.951, h, s), (side * 4.239, h, s), 0.116, "Alloy", 12)
            strut(main, side * 3.819, h, s, 1.28)
            main.tube(
                (side * 3.819, h + 0.833, s), (side * 3.488, h + 1.352, s - 0.84), 0.091, "Ivory", 8
            )
        main.build(root)["retractM"] = 0.991
    strut(nose, 0, y, 3.656, 1.869)
    nose.tube((-0.252, y, 3.656), (0.252, y, 3.656), 0.107, "Alloy")
    nose.tube((0, y + 0.951, 3.656), (0, y + 1.553, 4.631), 0.072, "Ivory", 10)
    nose.build(root)["retractM"] = 1.722
    wells.box((0, -1.374, 3.793), (1.201, 0.071, 2.33), "Track")
    for station in (NOSE_START, NOSE_END):
        front = bottom(station, 0.609, -0.019)
        wells.face(
            wells.row([*front, (0.609, -1.37, station), (-0.609, -1.37, station)]),
            "Track",
            False,
            reverse=station == NOSE_END,
        )
    body.build(root)
    wells.build(root)
