"""One reusable relief bundle. Coordinates are relative to its contact with the deck."""

from math import cos, exp, pi, sin

from _shared.airframe import TAU
from airlift import CENTRE, Part, empty

EXTENT = 0.893
BASE = 0.415
TOP = 1.886
TIES = (-0.771, -0.504, -0.223, 0.223, 0.504, 0.771)
BELTS = (0.149, 0.472, 0.793)


def point(side, u, y, v):
    a = side * pi / 2
    return u * cos(a) + v * sin(a), y, CENTRE + v * cos(a) - u * sin(a)


def tie(u, t):
    return u + 0.022 * sin(t * 4 + 3 * u) + 0.016 * sin(t * 8) * u


def belt(t, u):
    return t + 0.011 * sin(u * 2 * pi + t * 3) + 0.005 * sin(u * 5 * pi + t * 11)


def cloth(side, u, t, gap=0):
    tension = 1 - 0.86 * max(exp(-(((u - tie(b, t)) / 0.061) ** 2)) for b in TIES)
    tension *= 1 - 0.89 * max(exp(-(((t - belt(b, u)) / 0.041) ** 2)) for b in BELTS)
    x = u * EXTENT
    phase = 2.623 * side
    fold = (
        0.019 * sin(33 * u + 5 * t + phase) * cos(8 * t - 4 * u)
        + 0.013 * sin(51 * t - 11 * u + phase)
        + 0.022 * sin(t * 9 + 6 * u + phase) * cos(12 * u)
        + 0.007 * cos(56 * u + 24 * t)
    )
    v = EXTENT + tension * (0.037 + 0.829 * fold) * min(1, (1 - abs(u)) * 8) + gap
    seam = 0.058 * max(0, (abs(t - 0.5) - 0.419) / 0.081) ** 1.6
    corner = 0.049 * abs(u) ** 19
    v -= seam + corner
    x *= 1 - (seam + corner) / EXTENT
    x += gap * u**15
    return point(side, x, BASE + t * (TOP - BASE), v)


def wrap(panel, side):
    def tex(i, t):
        return ((side % 2 + i / 48) / 2, (1 - side // 2 + t) / 2)

    last = None
    for j in range(33):
        v = j / 32
        row = panel.row([cloth(side, (i - 24) / 24, v) for i in range(49)])
        if last:
            for i in range(48):
                panel.face(
                    [last[i], last[i + 1], row[i + 1], row[i]],
                    "Canvas",
                    uv=[
                        tex(i, v - 1 / 32),
                        tex(i + 1, v - 1 / 32),
                        tex(i + 1, v),
                        tex(i, v),
                    ],
                )
        last = row
    for k, b in enumerate(TIES):
        u = tie(b, 0) * EXTENT
        path = [
            [point(side, u + d, h, v) for d in (-0.027, 0.027)]
            for h, v in [
                (0.028, 0.992),
                (0.071, 0.988),
                (0.104, 0.964),
                (BASE - 0.023, 0.966),
                (BASE + 0.008, 0.915),
            ]
        ]
        for i in range(33):
            v = i / 32
            u = tie(b, v)
            path.append([cloth(side, u + d, v, 0.018) for d in (-0.032, 0.032)])
        u = tie(b, 1) * EXTENT
        path.extend(
            [
                [point(side, u + d, h, v) for d in (-0.027, 0.027)]
                for h, v in [(TOP + 0.013, 0.816), (TOP + 0.027, 0.779), (TOP + 0.031, 0.691)]
            ]
        )
        panel.strip(path, "Tape" if k in (0, 2, 3, 5) or side == 1 else "Webbing")
        if k in (0, 2, 3, 5):
            level = 0.788 + sin(17 * k + side * 1.56) * 0.024
            latch = tie(b, level) * EXTENT
            pos = point(side, latch, BASE + level * (TOP - BASE), 0.932)
            panel.box(
                pos,
                (0.099, 0.112, 0.038) if side % 2 == 0 else (0.038, 0.112, 0.099),
                "Titanium",
                0.008,
            )
            panel.box(
                point(side, latch, pos[1], 0.952),
                (0.055, 0.058, 0.008) if side % 2 == 0 else (0.008, 0.058, 0.055),
                "Webbing",
            )
            for offset in (-0.041, 0.011):
                panel.tube(
                    point(side, latch - 0.05, pos[1] + offset, 0.957),
                    point(side, latch + 0.05, pos[1] + offset, 0.957),
                    0.009,
                    "Nickel",
                    8,
                )
            for d in (-0.038, 0.038):
                panel.tube(
                    point(side, latch + d, pos[1] + 0.036, 0.951),
                    point(side, latch + d, pos[1] + 0.036, 0.958),
                    0.007,
                    "Alloy",
                    6,
                )
    for j, t in enumerate(BELTS):
        panel.strip(
            [
                [cloth(side, u, belt(t, u) + d, 0.029) for d in (0.018, -0.018)]
                for i in range(57)
                for u in [(i - 28) / 28]
            ],
            "Tape" if j == 1 or (side == 3 and j == 2) else "Webbing",
        )
    for k in (-1, 1):
        for n in (-1, 1):
            panel.strip(
                [
                    [point(side, k * 0.43 + n * u + du, h, v) for du in (-0.009, 0.009)]
                    for u, h, v in [
                        (-0.229, 0.038, 1.005),
                        (-0.198, 0.122, 0.99),
                        (0.031, BASE, 0.981),
                        (0.249, BASE + 0.214, 0.952),
                    ]
                ],
                "Ivory",
            )
        for y, v in ((0.086, 0.982), (0.27, 0.968)):
            panel.box(
                point(side, k * 0.69, y, v),
                (0.087, 0.038, 0.024) if side % 2 == 0 else (0.024, 0.038, 0.087),
                "Pallet",
            )
        panel.strip(
            [
                [
                    cloth(side, tie(k * 0.77, t) + d, t, 0.047 + 0.021 * sin(18 * t))
                    for d in (-0.026, 0.026)
                ]
                for t in (0.753, 0.724, 0.695, 0.656, 0.593 + 0.023 * sin(side * 5 + k))
            ],
            "Tape",
        )


def cushion(panel):
    panel.box((0, 0.031, CENTRE), (1.962, 0.062, 1.962), "Pallet", 0.008)
    for i in range(4):
        h = 0.108 + i * 0.085
        for side in range(4):
            u = 0.948 + 0.006 * sin(7 * i)
            corners = [(-u, h - 0.04), (u, h - 0.04), (u, h + 0.04), (-u, h + 0.04)]
            panel.face(
                panel.row([point(side, x, y, u) for x, y in corners]),
                "Honeycomb",
                False,
                [(0, 0), (1, 0), (1, 1), (0, 1)],
            )
        panel.box((0, h - 0.042, CENTRE), (1.918, 0.009, 1.918), "Kraft")
    panel.box((0, BASE - 0.009, CENTRE), (1.94, 0.018, 1.94), "Kraft")
    for s in (-1, 1):
        for i in range(6):
            x = (i - 2.5) * 0.321
            panel.box((x, 0.031, CENTRE + s * 0.985), (0.184, 0.038, 0.019), "Carbon")
        for x in (-0.79, 0.79):
            panel.box((x, 0.043, CENTRE + s * 0.981), (0.119, 0.085, 0.031), "Alloy", 0.007)


def deployment_bag(parent):
    p = Part("DeploymentBag", (0, TOP + 0.054, CENTRE))
    rings = []
    for y, scale in [
        (0, 0.81),
        (0.024, 0.962),
        (0.09, 1),
        (0.179, 0.994),
        (0.224, 0.874),
        (0.233, 0.54),
    ]:
        loop = []
        for i in range(72):
            a = i * TAU / 72
            r = scale * (1 + 0.021 * sin(17 * a + y * 5) + 0.036 * cos(9 * a - y * 8))
            x = 0.816 * r * abs(cos(a)) ** 0.354 * (1 if cos(a) > 0 else -1)
            z = 0.689 * r * abs(sin(a)) ** 0.354 * (1 if sin(a) > 0 else -1)
            loop.append((x, TOP + 0.054 + y + 0.009 * sin(9 * a + y), CENTRE + z))
        rings.append(loop)
    p.loft(rings, "Pack", reverse=True)
    for x in (-0.49, 0.49):
        p.box((x, TOP + 0.183, CENTRE), (0.081, 0.264, 1.413), "Webbing", 0.009)
        p.box((x, TOP + 0.315, CENTRE + 0.377), (0.135, 0.033, 0.168), "Alloy", 0.006)
    p.build(parent)


def pallet():
    root = empty("ReliefPallet")
    p = Part("Supplies")
    cushion(p)
    for side in range(4):
        wrap(p, side)
    p.box((0, TOP - 0.031, CENTRE), (1.708, 0.076, 1.708), "Pack", 0.023)
    for b in TIES:
        p.box((b * EXTENT, TOP + 0.023, CENTRE), (0.059, 0.029, 1.747), "Webbing")
        p.box((0, TOP + 0.039, CENTRE + b * EXTENT), (1.747, 0.026, 0.059), "Tape")
    for side in range(4):
        for k in (-1, 1):
            p.tube(
                point(side, 0.668 * k, TOP, 0.869),
                point(side, 0.671 * k, TOP + 0.069, 0.703),
                0.024,
                "Ivory",
                7,
            )
    p.build(root)
    deployment_bag(root)
    distant(root)
    return root


def distant(root):
    proxy = Part("DistantSupplies")
    proxy.box((0, 0.047, CENTRE), (1.96, 0.094, 1.96), "Pallet")
    proxy.box((0, 0.251, CENTRE), (1.917, 0.316, 1.917), "Honeycomb")
    proxy.box((0, TOP - 0.033, CENTRE), (1.73, 0.083, 1.73), "Pack")
    for side in range(4):
        prev = None
        for t in (0, 0.058, 0.28, 0.73, 0.869, 0.927, 0.96, 1):
            row = proxy.row(
                [cloth(side, u, t) for u in (-1, -0.89, -0.7, -0.35, 0, 0.35, 0.7, 0.89, 1)]
            )
            if prev:
                proxy.bridge(prev, row, "Orange" if t == 0.927 else "Canvas", closed=False)
            prev = row
        for k, b in enumerate(TIES):
            proxy.strip(
                [
                    [cloth(side, b + d, t, 0.046) for d in (-0.032, 0.032)]
                    for t in (0, 0.078, 0.911, 1)
                ],
                "Tape" if k in (0, 2, 3, 5) or side == 1 else "Webbing",
            )
        for t in BELTS:
            proxy.strip(
                [
                    [cloth(side, u, t + d, 0.056) for d in (0.019, -0.019)]
                    for u in (-1, -0.84, 0, 0.84, 1)
                ],
                "Tape" if t == BELTS[1] or (side == 3 and t == BELTS[2]) else "Webbing",
            )

    finishes = proxy.finish
    proxy.finish = ["DistantFabric"] * len(finishes)
    mesh = proxy.build(root).data
    colors = mesh.color_attributes.new(name="Albedo", type="BYTE_COLOR", domain="CORNER")
    mesh.color_attributes.active_color_index = 0
    for face, name in zip(mesh.polygons, finishes, strict=True):
        value = proxy.palette[name][0]
        tint = tuple((int(value[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))
        for index in face.loop_indices:
            colors.data[index].color = (*tint, 1)
