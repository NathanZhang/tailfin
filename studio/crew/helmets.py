"""Cut lines, edge seals and separate optical surfaces for two helmet assemblies."""

from math import cos, exp, pi, sin

from _shared.skinning import TAU, X, Y, Z, color, ease, lens
from hardware import ALLOY, GRAPHITE, IVORY, RUBBER, STEEL, bead, cord, disc, plate
from mathutils import Vector
from rig import TEMPLE

HEAD = "Helmet"


def grid_edge(panel, fn, u, r, tone, joint, steps=48):
    cord(panel, [fn(u, i / steps)[0] for i in range(steps + 1)], r, tone, joint, sides=7)


def helmet(actor):
    if actor.eva:
        pressure(actor)
        return
    from oxygen import mask

    fighter(actor)
    mask(actor)


def fighter(actor):
    shell = actor.polymer
    gasket = actor.seal
    alloy = actor.metal
    warm = color("adaeaa")
    temple = TEMPLE - Y * 0.024
    lens(gasket, temple - Z * 0.083, (X, Y, Z), (0.092, 0.099, 0.137), color("262426"), "Nape", 32)
    lens(gasket, temple, (X, Y, Z), (0.114, 0.13, 0.139), color("1c1d1e"), HEAD, 42)

    def shape(phi, a, thickness=0):
        x = sin(a) * (0.128 + thickness) * sin(phi)
        y = cos(a) * (0.143 + thickness) * sin(phi)
        z = cos(phi) * (0.155 + thickness)
        return temple + Vector((x, y, z)) - Y * (0.014 * ease(1.213, 0.114, phi))

    def shell_point(u, v):
        a = TAU * (v - 0.5)
        limit = (
            1.082 + 0.995 * ease(0.81, 1.12, abs(a)) + 0.382 * exp(-(((abs(a) - 1.63) / 0.55) ** 2))
        )
        phi = 0.002 + u * limit
        silver = 0.90 + 0.06 * ease(1, 0.72, u)
        return shape(phi, a), warm * silver, HEAD, (v * 4, 1.55 * u)

    shell.grid(37, 100, shell_point, closed=True, caps=False, flip=True)
    grid_edge(gasket, shell_point, 1, 0.0052, RUBBER, HEAD, 112)
    grid_edge(shell, shell_point, 0.968, 0.0018, color("777974"), HEAD, 112)
    for sign in [-1, 1]:

        def patch(u, v, sign=sign):
            a = (1.049 + 0.985 * v - 0.071 * sin(pi * u)) * sign
            phi = 0.548 + 0.331 * (v - 0.48) ** 2 + u * (1.143 - 0.25 * abs(v - 0.5))
            return shape(phi, a, 0.0011), color("777c7f"), HEAD, (v, u)

        shell.grid(12, 22, patch, flip=sign > 0)

        def tape(u, v, sign=sign):
            phi = -2.035 + 3.042 * u
            offset = 0.164 + (v - 0.5) * 0.141
            a = offset * sign
            p = Vector((0.1295 * sin(a), 0.1445 * sin(phi) * cos(a), 0.1565 * cos(phi) * cos(a)))
            return (
                temple + p - Y * (0.014 * ease(1.213, 0.114, abs(phi))),
                color("dad8d0"),
                HEAD,
                (v, u),
            )

        shell.grid(43, 4, tape)
        p = temple + X * sign * 0.125
        ear = p - Z * 0.026
        disc(gasket, ear - X * 0.008 * sign, X, 0.041, 0.015, GRAPHITE, HEAD, 28)
        disc(alloy, ear + X * 0.001 * sign, X, 0.017, 0.008, STEEL, HEAD)
        disc(alloy, ear + X * 0.006 * sign, X, 0.008, 0.005, ALLOY, HEAD)
        rail = p + Y * 0.002 + Z * 0.017
        cord(
            actor.webbing,
            [rail - Y * 0.041, rail, rail + Y * 0.044, rail - X * 0.018 * sign + Y * 0.085],
            0.014,
            RUBBER,
            HEAD,
            steps=13,
            sides=10,
            ratio=0.239,
            ref=X,
        )
        plate(
            alloy, rail + X * 0.003 * sign, (0.019, 0.009, 0.028), GRAPHITE, HEAD, basis=(Y, X, Z)
        )
        for j in [-1, 1]:
            disc(alloy, rail + X * 0.009 * sign + Z * 0.008 * j, X, 0.0024, 0.002, ALLOY, HEAD, 10)
        for a in [1.28, 2.103, 2.79]:
            axis = Vector((sin(a) * sign, cos(a), 0.05))
            disc(alloy, shape(1.89, a * sign, 0.001), axis, 0.0042, 0.004, STEEL, HEAD, 10)
        buckle = ear - Z * 0.028 + Y * 0.041
        basis = (Y * 0.76 - Z * 0.65, X * sign, Y * 0.65 + Z * 0.76)
        plate(alloy, buckle, (0.053, 0.012, 0.023), ALLOY, HEAD, bevel=0.005, basis=basis)
        disc(alloy, buckle + X * sign * 0.007, X, 0.005, 0.004, STEEL, HEAD, 10)
        for a in [1.147, 2.575]:
            tab = shape(0.565, a * sign, 0.001)
            n = (tab - temple).normalized()
            x = Vector((cos(a), -sign * sin(a), 0))
            plate(shell, tab, (0.013, 0.006, 0.036), STEEL, HEAD, basis=(x, n, x.cross(n)))

    def lens_cut(u, v):
        a = (v - 0.5) * 2.395
        slope = abs(a) / 1.198
        upper = 1.038 + 0.144 * slope**3
        lower = 2.033 - 0.338 * exp(-((a / 0.247) ** 2)) - 0.234 * slope**4
        theta = upper * (1 - u) + lower * u
        p = temple + Vector(
            (
                0.144 * sin(a) * sin(theta),
                0.161 * cos(a) * sin(theta) + 0.022,
                0.144 * cos(theta) + 0.012,
            )
        )
        return p, color("151b21"), HEAD, (v, u)

    actor.visor.grid(31, 70, lens_cut, flip=True)

    def seal(u, v):
        p = lens_cut(0, v)[0]
        angle = (v - 0.5) * 2.36
        inner = shape(0.916 + 0.362 * abs(2 * v - 1), angle)
        return p.lerp(inner, u) + Z * 0.005 * sin(pi * u), GRAPHITE, HEAD, (v, u)

    gasket.grid(7, 70, seal)
    for i in [0, 1]:

        def sidewall(u, v, i=i):
            p = lens_cut(u, i)[0]
            inside = shape(1.18 + 0.661 * u, (i * 2 - 1) * 1.203)
            return p.lerp(inside, v), GRAPHITE, HEAD, (v, u)

        gasket.grid(16, 6, sidewall)
    for i in [0, 1]:
        grid_edge(gasket, lens_cut, i, 0.0052 if i == 0 else 0.0035, RUBBER, HEAD, 74)
        cord(gasket, [lens_cut(j / 28, i)[0] for j in range(29)], 0.0068, GRAPHITE, HEAD)
        side = i * 2 - 1
        rail = lens_cut(0.52, i)[0]
        plate(gasket, rail, (0.032, 0.011, 0.05), RUBBER, HEAD, basis=(Y, X, Z), bevel=0.005)
        disc(alloy, rail + X * 0.008 * side, X, 0.005, 0.005, STEEL, HEAD)


def pressure(actor):
    head = HEAD
    shell = actor.polymer
    gasket = actor.seal
    center = Vector((0, 0.025, 1.711))
    lining = color("c0beb2")
    lens(shell, center, (X, Y, Z), (0.177, 0.18, 0.197), IVORY, head, 58)

    def bubble(u, v):
        a = v * TAU
        r = 1.046 * u + 0.00008
        return (
            center
            + Vector((0.173 * sin(r) * cos(a), 0.057 + 0.187 * cos(r), 0.154 * sin(r) * sin(a))),
            color("684316"),
            head,
            (v, u),
        )

    actor.visor.material.node_tree.nodes.get("Principled BSDF").inputs[
        "Metallic"
    ].default_value = 0.94
    actor.visor.grid(31, 78, bubble, closed=True, flip=True)

    def seal(u, v):
        a = v * TAU
        p = Vector(((0.15 + 0.005 * u) * cos(a), 0.151 - u * 0.072, (0.134 + 0.021 * u) * sin(a)))
        return center + p, GRAPHITE if u < 0.19 else lining, head, (v * 3, u)

    gasket.grid(12, 78, seal, closed=True, flip=True)
    for i in range(3):
        bead(
            gasket,
            center + Y * (0.153 - 0.014 * i),
            X,
            Z,
            0.149 + 0.006 * i,
            0.133 + 0.006 * i,
            0.007,
            RUBBER if i != 1 else STEEL,
            head,
            67,
        )

    def frame(u, v):
        a = (0.033 + v * 0.934) * pi
        phi = 1.039 + (0.969 + 0.17 * sin(a)) * u
        p = Vector((0.189 * sin(phi) * cos(a), 0.038 + 0.204 * cos(phi), 0.181 * sin(phi) * sin(a)))
        return center + p, IVORY if u < 0.94 else lining, head, (v * 3, u)

    shell.grid(24, 53, frame, flip=True)
    for t in [0.025, 0.956]:
        grid_edge(gasket, frame, t, 0.0038, lining, head, 58)
    for s in [-1, 1]:
        p = center + Vector((s * 0.172, 0.066, 0.015))
        tilt = Vector((s * 0.24, 0.971, 0.0)).normalized()
        tangent = tilt.cross(Z)
        basis = tangent, tilt, Z
        disc(gasket, p - Y * 0.064, X, 0.065, 0.036, STEEL, head, 36)
        disc(shell, p - Y * 0.064 + X * s * 0.012, X, 0.042, 0.021, IVORY, head, 32)
        plate(shell, p, (0.072, 0.139, 0.151), lining, head, basis=basis, bevel=0.017)
        plate(shell, p + tilt * 0.027, (0.079, 0.113, 0.129), IVORY, head, basis=basis, bevel=0.015)
        panel = p + 0.081 * tilt
        plate(actor.metal, panel, (0.067, 0.014, 0.116), STEEL, head, basis=basis, bevel=0.008)
        plate(
            gasket,
            panel + tilt * 0.007,
            (0.055, 0.006, 0.105),
            GRAPHITE,
            head,
            basis=basis,
            bevel=0.007,
        )
        for dz in [-0.024, 0.024]:
            ring = panel + tilt * 0.012 + Z * dz
            disc(actor.metal, ring, tilt, 0.022, 0.014, ALLOY, head, 24)
            disc(gasket, ring + tilt * 0.008, tilt, 0.018, 0.004, GRAPHITE, head, 21)
            up = (tilt, Z, tangent)
            lens(
                actor.metal,
                ring + tilt * 0.011,
                up,
                (0.006, 0.014, 0.014),
                color("b9c7c7"),
                head,
                18,
            )
        for i in [-1, 1]:
            for j in [-1, 1]:
                rivet = panel + tilt * 0.013 + tangent * 0.026 * i + Z * 0.048 * j
                disc(actor.metal, rivet, tilt, 0.0027, 0.004, ALLOY, head, 9)
        eyelet = p - Y * 0.045 + Z * 0.078
        plate(actor.metal, eyelet, (0.028, 0.064, 0.047), STEEL, head, basis=basis, bevel=0.004)
        cord(
            gasket,
            [
                eyelet,
                eyelet + Z * 0.035,
                eyelet - X * s * 0.082 + Z * 0.054,
                eyelet - X * s * 0.098 + Z * 0.047,
            ],
            0.004,
            RUBBER,
            head,
            steps=13,
        )
    chin = center + Vector((0, 0.103, -0.136))
    plate(shell, chin, (0.139, 0.047, 0.037), lining, head, bevel=0.008)
    for i in [-1, 1]:
        disc(actor.metal, chin + X * i * 0.055 + Y * 0.023, Y, 0.0045, 0.003, STEEL, head)
    plate(shell, chin + 0.023 * Y, (0.054, 0.018, 0.026), IVORY, head, bevel=0.004)
    neck = Vector((0, 0.018, 1.549))
    for i, (r, hue) in enumerate(
        [(0.181, IVORY), (0.175, STEEL), (0.17, GRAPHITE), (0.163, ALLOY), (0.156, IVORY)]
    ):
        disc(
            shell if i % 2 == 0 else actor.metal,
            neck + Z * (i * 0.012),
            Z,
            r,
            0.015,
            hue,
            "Chest" if i < 2 else "Nape",
            64,
        )
