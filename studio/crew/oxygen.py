"""Rigid face seal and chest fittings joined by a ribbed, articulated breathing hose."""

from bisect import bisect_left
from math import cos, sin

from _shared.skinning import TAU, X, Y, Z, chain, color, spline
from hardware import ALLOY, GRAPHITE, RUBBER, STEEL, bead, cord, disc, plate
from mathutils import Vector


def mask(actor):
    head = "Helmet"
    shell = actor.polymer
    seal = actor.seal
    silver = color("898e85")
    sections = [
        (0, 1.566, 0.034, 0.168, 0.100),
        (1, 1.58, 0.051, 0.186, 0.079),
        (2, 1.618, 0.065, 0.203, 0.082),
        (3, 1.651, 0.06, 0.20, 0.102),
        (4, 1.679, 0.036, 0.192, 0.121),
        (5, 1.717, 0.018, 0.181, 0.142),
        (6, 1.724, 0.006, 0.173, 0.163),
    ]

    def cup(u, v):
        z, w, front, rear = spline(sections, u * 6)
        x = sin(v * TAU)
        c = cos(v * TAU)
        y = (front + rear + (front - rear) * c) * 0.5
        point = Vector((x * w, y, z + 0.009 * x * x))
        return point, silver * (0.825 + 0.115 * c), head, (v, u)

    shell.grid(29, 44, cup, closed=True, caps=True)
    for s in [-1, 1]:
        point = Vector((s * 0.054, 0.152, 1.648))
        rail = Vector((s * 0.122, 0.061, 1.642))
        connector = Vector((s * 0.104, 0.087, 1.596))
        cord(
            seal,
            [
                point,
                point + Y * 0.005,
                Vector((s * 0.038, 0.18, 1.684)),
                Vector((s * 0.012, 0.179, 1.721)),
                Vector((0, 0.176, 1.723)),
            ],
            0.0052,
            RUBBER,
            head,
            steps=14,
        )
        for p in (rail, connector):
            cord(
                actor.webbing,
                [point, point.lerp(p, 0.57) + Y * 0.012, p],
                0.0123,
                GRAPHITE,
                head,
                ratio=0.239,
                ref=Vector((s, 1, 0)),
                steps=12,
                sides=12,
            )
            disc(actor.metal, p, Vector((s, 0.55, 0)), 0.007, 0.007, STEEL, head)
        disc(seal, point, X * s, 0.014, 0.016, RUBBER, head)
        disc(actor.metal, point + X * 0.009 * s, X * s, 0.006, 0.006, ALLOY, head)
        disc(seal, point + X * 0.013 * s, X * s, 0.002, 0.001, GRAPHITE, head, 8)
    panel = Vector((-0.024, 0.193, 1.617))
    axis = Vector((-0.443, 0.86, -0.26)).normalized()
    disc(seal, panel, axis, 0.028, 0.023, GRAPHITE, head, 30)
    disc(actor.metal, panel + 0.012 * axis, axis, 0.023, 0.005, STEEL, head, 26)
    disc(seal, panel + 0.015 * axis, axis, 0.019, 0.004, RUBBER, head, 26)
    along = axis.cross(Z).normalized()
    for i in range(-2, 3):
        point = panel + 0.019 * axis + along.cross(axis) * (0.005 * i)
        plate(
            shell,
            point,
            (0.029 - abs(i) * 0.004, 0.002, 0.002),
            STEEL,
            head,
            basis=(along, axis, along.cross(axis)),
            steps=2,
        )
    for i in range(4):
        plate(
            seal,
            Vector((0, 0.200 - i * 0.0019, 1.656 + i * 0.0064)),
            (0.035 - 0.003 * i, 0.003, 0.003),
            GRAPHITE,
            head,
            steps=2,
        )
    a = Vector((0.032, 0.205, 1.595))
    b = Vector((0.035, 0.306, 1.522))
    c = Vector((0, 0.411, 1.463))
    d = Vector((0, 0.239, 1.394))
    mount = d - Y * 0.039
    plate(
        actor.webbing,
        mount - Y * 0.016,
        (0.087, 0.038, 0.097),
        color("484939"),
        "Chest",
        bevel=0.012,
    )
    disc(seal, mount, Y, 0.038, 0.035, GRAPHITE, "Chest", 26)
    bead(actor.metal, mount + Y * 0.017, X, Z, 0.031, 0.031, 0.0034, ALLOY, "Chest")
    actor.joint("MaskPort", a, head)
    actor.joint("MaskGuide", b, head)
    actor.joint("VestGuide", c, "Chest")
    actor.joint("VestPort", d, "Chest")
    for p, normal, bone in ((a, (b - a).normalized(), head), (d, (c - d).normalized(), "Chest")):
        disc(seal, p - normal * 0.018, normal, 0.026, 0.047, RUBBER, bone, 24)
        disc(shell, p - normal * 0.009, normal, 0.0235, 0.019, GRAPHITE, bone, 24)
        disc(actor.metal, p, normal, 0.0237, 0.007, ALLOY, bone, 24)

    def cubic(t):
        u = 1 - t
        return (
            a * (u**3)
            + a.lerp(b, 1.647) * (3 * t * u * u)
            + d.lerp(c, 1.647) * (3 * u * t * t)
            + d * (t**3)
        )

    knots = [cubic(i / 384) for i in range(385)]
    lengths = [0]
    for start, end in zip(knots[:-1], knots[1:], strict=True):
        lengths.append(lengths[-1] + (end - start).length)

    def path(t):
        length = t * lengths[-1]
        j = max(1, min(len(knots) - 1, bisect_left(lengths, length)))
        u = (length - lengths[j - 1]) / (lengths[j] - lengths[j - 1])
        return knots[j - 1].lerp(knots[j], u)

    bones = [actor.joint("Hose" + str(i), path(i / 10), "Chest") for i in range(11)]

    def ribs(u, v):
        pos = path(u)
        axis = (path(u + 0.001) - path(u - 0.001)).normalized()
        n = axis.cross(X).normalized()
        m = n.cross(axis)
        high = (0.5 + 0.5 * cos(35 * TAU * u)) ** 1.34
        edge = (n * cos(TAU * v) + m * sin(TAU * v)) * (0.0166 + 0.0038 * high)
        return (
            pos + edge,
            color("626559") * (0.49 + 0.48 * high),
            chain(bones, u),
            (v * 0.5, u * 2.1),
        )

    seal.grid(230, 22, ribs, closed=True, wrap=0.5)
    wire = [ribs(j / 196, j / 196 * 4)[0] for j in range(197)]
    cord(seal, wire, 0.00187, RUBBER, lambda t: chain(bones, t), sides=5)
    line = [
        a,
        Vector((0.104, 0.143, 1.548)),
        Vector((0.121, 0.078, 1.574)),
        Vector((0.102, 0.013, 1.601)),
    ]
    cord(seal, line, 0.00355, GRAPHITE, head, steps=17, sides=7)
