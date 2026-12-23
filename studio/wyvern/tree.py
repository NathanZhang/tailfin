"""Carved saddle tree with a swept cantle and a heel-down pair of hanging irons."""

from math import cos, sin

from _shared.skinning import TAU, X, Y, Z, color, ease, spline, sweep
from mathutils import Vector

SUEDE = color("6b4230")
WAX = color("a37e59")
EDGE = color("3a231b")
BRONZE = color("805b35")
IRON = color("504939")


def carve(leather, metal, seat, origin):
    sections = [
        (0, 0.617, 0.785, -0.754),
        (1, 0.675, 0.816, -0.695),
        (2, 0.663, 0.792, -0.647),
        (3, 0.46, 0.722, -0.629),
        (4, 0.305, 0.63, -0.566),
        (5, 0.255, 0.568, -0.412),
        (6, 0.244, 0.529, -0.278),
        (7, 0.183, 0.477, -0.136),
        (8, 0.14, 0.424, -0.068),
        (9, 0.071, 0.352, -0.023),
        (10, 0.001, 0.312, 0),
    ]

    def tree(u, v):
        r, length, z = spline(sections, u * 10)
        a = v * TAU
        y = length * cos(a) + 0.051
        rear = ease(-0.092, -0.321, y)
        front = ease(0.156, 0.381, y)
        width = 1 + 0.32 * rear - 0.204 * front
        p = origin + Vector((sin(a) * r * width, y, z))
        rise = 0.184 * rear + 0.115 * front + 0.025 * (1 - cos(a) ** 2)
        p.z += ease(0.42, 0.92, u) * rise
        tint = EDGE if u < 0.25 else color("4b2b20") if u < 0.65 else SUEDE
        return p, tint * (0.87 + 0.09 * sin(a * 13 + u * 41)), seat, (v * 4, u * 2)

    leather.grid(45, 72, tree, closed=True, caps=True)
    for t in [0.12, 0.214, 0.556, 0.666, 0.733, 0.882]:
        line = [tree(t, i / 80)[0] for i in range(81)]
        tube = 0.011 if t < 0.25 else 0.005
        shade = BRONZE if t == 0.12 else EDGE
        sweep(
            metal if shade == BRONZE else leather,
            line,
            [tube] * len(line),
            shade,
            seat,
            steps=80,
            sides=7,
        )
    for t in [0.71, 0.858]:
        for j in range(94):
            p = tree(t, j / 94)[0]
            end = tree(t, (j + 0.58) / 94)[0]
            sweep(leather, [p, end], [0.0021, 0.0021], WAX, seat, steps=1, sides=4)
    for sign in [-1, 1]:

        def flap(t, v, sign=sign):
            offset = (v - 0.5) * 0.153
            a = 0.915 + offset * 1.26
            pos, _, _, _ = tree(0.742 - 0.497 * t, sign * a / TAU)
            out = Vector((sign * sin(a), cos(a), 0.18)).normalized()
            pos += out * (0.009 + 0.006 * sin(v * 3.14))
            return pos, EDGE.lerp(SUEDE, 0.42 - 0.32 * t), seat, (v, t * 2)

        leather.grid(24, 12, flap, flip=sign < 0)
        for edge in [0.055, 0.945]:
            line = [flap(i / 26, edge)[0] for i in range(27)]
            sweep(leather, line, [0.0038] * len(line), EDGE, seat, steps=26, sides=6)
            for j in range(27):
                a = flap((j + 0.14) / 27, edge + 0.09 * (1 - 2 * edge))[0]
                b = flap((j + 0.69) / 27, edge + 0.09 * (1 - 2 * edge))[0]
                sweep(leather, [a, b], [0.0015, 0.0015], WAX, seat, steps=1, sides=4)


def stirrup(drake, metal, leather, pos, seat, side, suffix):
    rest = pos(0.411, 0.105, -0.598)
    drake.joint("Step" + suffix, rest, seat)
    u = Vector((cos(0.13), -side * sin(0.13), 0))
    v = Vector((side * sin(0.13) * cos(0.078), cos(0.13) * cos(0.078), sin(0.078)))
    n = u.cross(v)

    def tread(t, s):
        along = (t - 0.5) * 0.192
        a = s * TAU
        p = rest + u * along + v * (0.032 * cos(a)) + n * (0.009 * sin(a) - 0.009)
        return p, IRON, seat, (s, t)

    metal.grid(6, 18, tread, closed=True, caps=True, flip=True)
    for i in range(-6, 7):
        p = rest + i * u * 0.013 - n * 0.005
        sweep(
            metal, [p - v * 0.028, p + v * 0.028], [0.0043, 0.0043], BRONZE, seat, steps=1, sides=7
        )
    arc = [
        rest + x * u + z * n
        for x, z in [
            (-0.093, -0.002),
            (-0.097, 0.076),
            (-0.071, 0.14),
            (0, 0.152),
            (0.071, 0.14),
            (0.097, 0.076),
            (0.093, -0.002),
        ]
    ]
    sweep(
        metal,
        arc,
        [0.011, 0.01, 0.013, 0.014, 0.013, 0.01, 0.011],
        IRON,
        seat,
        steps=36,
        sides=9,
        ref=v,
        ratio=1.28,
    )
    anchor = arc[1 if side == 1 else -2]
    top = anchor + Z * 0.042 - X * side * 0.007
    sweep(metal, [anchor, top], [0.012, 0.013], IRON, seat, steps=4, sides=10)
    sweep(
        metal, [top - v * 0.033, top + v * 0.033], [0.009, 0.009], BRONZE, seat, steps=2, sides=12
    )
    path = [
        top - Z * 0.007,
        top + Z * 0.021,
        pos(0.289, 0.111, -0.349),
        pos(0.244, 0.12, -0.213),
        pos(0.199, 0.116, -0.137),
        pos(0.153, 0.109, -0.113),
    ]
    sweep(
        leather,
        path,
        [0.024, 0.025, 0.023, 0.023, 0.022, 0.023],
        EDGE,
        seat,
        steps=35,
        ref=X,
        ratio=0.293,
        sides=12,
    )
    for edge in (-1, 1):
        line = [p + Y * (0.017 * edge) for p in path]
        sweep(leather, line, [0.004] * len(path), SUEDE, seat, steps=32, sides=6)
