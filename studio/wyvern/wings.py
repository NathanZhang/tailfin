"""Hand bones, leading edge muscles and scalloped, tensioned flight membranes."""

from math import cos, pi, sin

from _shared.skinning import TAU, X, Y, Z, blend, color, ease, sat, spline, sweep
from form import BASALT, CHITIN, IRON, PEARL, PLATE, RIDGE, core, horn, scute, spine_weights
from mathutils import Vector

FINGERS = [
    [(13.16, 3.76, 1.694), (16.74, 2.67, 1.22), (19.91, -0.11, 0.33)],
    [(12.53, 2.24, 1.37), (15.95, -0.553, 0.739), (18.22, -4.873, -0.445)],
    [(11.88, 0.16, 1.09), (13.89, -3.253, 0.595), (14.76, -7.84, -0.632)],
    [(9.82, -0.573, 1.04), (10.66, -4.737, 0.475), (10.25, -9.378, -0.94)],
]
EMBER = color("966043")
SAFFRON = color("be936a")
WINE = color("5b3430")
BLOOD = color("704033")


def limb(drake, landmarks, bone, *, ref, steps=28, sides=22):
    keys = [(i, *p, w, h) for i, (p, w, h) in enumerate(landmarks)]
    length = sum((p[0] - q[0]).length for p, q in zip(landmarks[:-1], landmarks[1:], strict=True))
    rings = []
    for i in range(steps + 1):
        t = i / steps * (len(keys) - 1)
        *p, w, h = spline(keys, t)
        tangent = (
            Vector(spline(keys, t + 0.01)[:3]) - Vector(spline(keys, t - 0.01)[:3])
        ).normalized()
        across = (ref - tangent * tangent.dot(ref)).normalized()
        rings.append((Vector(p), across * w, across.cross(tangent) * h))

    def muscle(t, a):
        p, along, across = rings[round(t * steps)]
        phi = a * TAU
        tendon = sin(phi * 2.98 - t * 2.7) ** 4 * sin(pi * t)
        vein = sin(phi * 7 + t * 8 + sin(phi + t * 3))
        outline = (along * cos(phi) + across * sin(phi)) * (0.97 + 0.13 * tendon + 0.023 * vein)
        tint = BASALT.lerp(PLATE, sat(0.22 + 0.48 * tendon + 0.13 * vein))
        return p + outline, tint, bone(t), (a * 2, t * length * 0.67)

    drake.hide.grid(steps, sides, muscle, closed=True, caps=True, wrap=2)
    return muscle


def wing(drake, sign):
    def point(x, y, z):
        return Vector((x * sign, y, z))

    side = "R" if sign > 0 else "L"
    shoulder = point(1.027, 0.913, 0.265)
    elbow = point(5.196, -0.857, 0.872)
    wrist = point(9.28, 3.461, 1.614)
    arm = drake.joint("Humerus" + side, shoulder, "Chest")
    radius = drake.joint("Radius" + side, elbow, arm)
    hand = drake.joint("Carpus" + side, wrist, radius)

    def forearm(t):
        return blend(blend(arm, radius, ease(-0.13, 0.14, t)), hand, ease(0.87, 1.09, t))

    def upper(t):
        return blend(blend("Chest", arm, ease(-0.115, 0.263, t)), radius, ease(0.86, 1.14, t))

    shoulder_skin = limb(
        drake,
        [
            (point(0.67, 1.16, 0.051), 1.14, 0.789),
            (point(1.672, 0.902, 0.347), 1.042, 0.805),
            (point(2.865, 0.434, 0.537), 0.81, 0.622),
            (point(4.115, -0.349, 0.703), 0.438, 0.343),
            (elbow, 0.422, 0.329),
            (elbow + point(0.341, -0.176, 0.028), 0.036, 0.032),
        ],
        lambda t: upper(t * 1.25),
        ref=Y,
    )
    forearm_skin = limb(
        drake,
        [
            (elbow - point(0.22, 0.249, 0.076), 0.261, 0.23),
            (elbow, 0.474, 0.383),
            (point(6.063, 0.144, 1.172), 0.535, 0.344),
            (point(7.649, 1.76, 1.446), 0.288, 0.206),
            (point(8.798, 3.112, 1.568), 0.211, 0.17),
            (wrist, 0.331, 0.286),
            (wrist + point(0.263, 0.098, 0), 0.064, 0.096),
        ],
        lambda t: forearm((t * 6 - 1) / 4),
        ref=Y,
    )
    for skin, start, stop, size, n in [
        (shoulder_skin, 0.164, 0.8, 0.347, 9),
        (forearm_skin, 0.162, 0.821, 0.185, 14),
    ]:
        for j in range(-3, 4):
            for i in range(n):
                t = (i + 0.268 * (j % 2)) / n
                u = start + (stop - start) * t
                a = (-0.25 - j * 0.078) * sign
                p, _, w, _ = skin(u, a)
                out = (p - skin(u, a + 0.5)[0]).normalized()
                end = skin(min(0.952, u + (stop - start) * 1.656 / n), a - 0.027 * sign)[0]
                r = size * (1 - 0.59 * t) * (0.938 + 0.122 * sin(i * 2.577 + j))
                scale = PLATE.lerp(RIDGE, 0.47 if j > 1 else 0.12)
                scute(
                    drake.scales,
                    p,
                    end - p + out * 0.216 * r,
                    out,
                    r,
                    w,
                    scale,
                    chip=0.046 * sin(t * 15 + j),
                    tall=0.026,
                )
                if j == 2 and i % 2 == 0 and skin is shoulder_skin:
                    hook = point(0.661, 0.049, 0.438) * r
                    horn(
                        drake,
                        [p - out * 0.102, p + hook, p + hook * 2.22 - Y * 0.229],
                        [0.62 * r, 0.456 * r, 0.002],
                        w,
                        tip=RIDGE,
                        steps=9,
                    )
    horn(
        drake,
        [elbow, elbow + point(0.09, -0.392, 0.16), elbow + point(0.008, -1.03, 0.573)],
        [0.27, 0.217, 0.005],
        arm,
        tip=RIDGE,
        ref=X,
    )
    horn(
        drake,
        [
            wrist,
            wrist + point(0.205, 0.596, 0.08),
            wrist + point(0.156, 1.188, 0.321),
            wrist + point(-0.094, 1.492, 0.444),
            wrist + point(-0.276, 1.61, 0.323),
        ],
        [0.242, 0.187, 0.111, 0.065, 0.002],
        hand,
        0.911,
        tip=PEARL,
        ref=X,
        steps=24,
        sides=13,
    )
    for i in range(3):
        p = wrist + point(i * 0.231, -0.076, 0)
        horn(
            drake,
            [p, p + point(0.155, 0.155, 0.279), p + point(0.305, 0.052, 0.671 - i * 0.162)],
            [0.187, 0.101, 0.003],
            hand,
            tip=RIDGE,
            ref=X,
        )
    spars = []
    for index, stations in enumerate(FINGERS):
        joints = [wrist] + [point(*v) for v in stations]
        prefix = f"Digit{index + 1}"
        proximal = drake.joint(prefix + "A" + side, wrist, hand)
        middle = drake.joint(prefix + "B" + side, joints[1], proximal)
        distal = drake.joint(prefix + "C" + side, joints[2], middle)

        def weights(u, a=proximal, b=middle, c=distal):
            return blend(
                blend(blend(hand, a, ease(0, 0.108, u)), b, ease(0.272, 0.388, u)),
                c,
                ease(0.586, 0.747, u),
            )

        length = 0.245 if index == 0 else 0.129
        sweep(
            drake.hide,
            joints,
            [length, 0.66 * length, 0.395 * length, 0.024],
            BASALT,
            weights,
            ratio=1.21,
            flutes=0.061,
            steps=39,
            sides=14,
        )
        for k, p in enumerate(joints[1:]):
            axis = (p - joints[k]).normalized()
            w = length * (0.74 - k * 0.209)
            sweep(
                drake.scales,
                [p - axis * w * 1.8, p, p + axis * w * 0.86],
                [0.79 * w, 1.36 * w, 0.331 * w],
                PLATE,
                weights((k + 1) / 3),
                flutes=0.116,
                sides=12,
                steps=7,
            )
        end = joints[-1]
        hook = (end - joints[-2]).normalized()
        horn(
            drake,
            [end - hook * 0.105, end + hook * 0.091, end + hook * 0.293 - Z * 0.086],
            [0.068, 0.062, 0.002],
            distal,
            root=CHITIN,
            steps=7,
        )
        keys = [(i, *p) for i, p in enumerate(joints)]

        def beam(u, keys=keys, weights=weights):
            return Vector(spline(keys, u * 3)), weights(u)

        spars.append(beam)

    spur_tip = point(5.853, -8.376, -0.759)
    spur = drake.joint("Spur" + side, elbow, arm)
    spur_points = [elbow, point(5.721, -3.74, 0.423), point(5.963, -6.314, -0.101), spur_tip]

    def spur_w(u):
        return blend(upper(1), spur, ease(0, 0.186, u))

    sweep(drake.hide, spur_points, [0.269, 0.098, 0.056, 0.012], BASALT, spur_w, steps=32, sides=11)

    def inside(u):
        return Vector(spline([(i, *p) for i, p in enumerate(spur_points)], u * 3)), spur_w(u)

    def hind_edge(u):
        if u < 0.42:
            return wrist.lerp(elbow, u / 0.42), forearm(1 - u / 0.42)
        return inside((u - 0.42) / 0.58)

    def flank(u):
        y = 0.955 - u * 8.275
        p, w, h, _ = core(y)
        return p + point(w * 0.656, 0, h * 0.366), spine_weights(y)

    spars.append(hind_edge)

    for i, (a, b, cut) in enumerate(
        zip(spars[:-1], spars[1:], [1.39, 1.98, 1.65, 1.87], strict=True)
    ):
        membrane(drake, a, b, sign, cut, i)
    membrane(drake, inside, flank, sign, 1.313, 4)


def coordinates(u, v, panel):
    return ((panel % 2 + 0.018 + 0.964 * v) * 0.5, (panel // 2 + 0.018 + 0.964 * u) * 0.5)


def membrane(drake, outer, inner, sign, cut, index):
    def sample(u, v):
        a, b = outer(u), inner(u)
        p = a[0].lerp(b[0], v)
        arc = sin(pi * v)
        distance = (b[0] - a[0]).length
        taut = arc * ease(0, 0.49, distance)
        scallop = taut**0.752
        crease = sin(v * TAU * 4 + u * 1.8 + index) + sin(v * TAU * 8 + u * 3.9) * 0.37
        fray = sin((33 + index * 2) * v * TAU + index * 4) + 0.414 * sin(v * 17 * TAU - sign)
        wear = abs(sin(v * TAU * (1.46 + index * 0.21) + index * 3.42 + sign)) ** 16
        nick = abs(cos(v * TAU * (3.61 + index * 0.613) + sign * index)) ** 23 * abs(
            sin(v * TAU * 6.6 + sign * 2.1 + index)
        )
        p.y += scallop * (
            cut * u**5.4 + (0.45 * nick**2 + 0.21 * wear) * u**21 + 0.032 * fray * u**26
        )
        p.z += taut * (
            distance * (0.048 + 0.052 * sin(u * 4.53)) + 0.067 * crease + 0.034 * fray * u**15
        )
        margin = ease(0.002, 0.388, taut) * ease(0, 0.19, u + 0.164 * (index == 4))
        wear_tone = sat(0.095 + 0.873 * u + 0.082 * sin(v * 18 + u * 3.71 + sign) + 0.057 * crease)
        shade = WINE.lerp(EMBER, wear_tone**2 * 0.716)
        shade = shade.lerp(SAFFRON, ease(0.896, 0.981, u) * 0.34)
        tint = IRON.lerp(shade, margin) * (0.865 + 0.157 * taut + 0.079 * crease)
        tint *= 1 - 0.69 * ease(0.967, 1, u)
        panel = (index + (2 if sign < 0 else 0)) % 4
        return p, tint, blend(a[1], b[1], v), coordinates(u, 1 - v if sign < 0 else v, panel)

    drake.membrane.grid(63, 108, sample, flip=sign > 0)


def rudder(drake):
    for side in [-1, 1]:

        def sail(u, v, side=side):
            y = -12.41 - 3.856 * u
            p, w, h, _ = core(y)
            arc = sin(pi * min(0.9995, u)) ** 0.751
            p.x += side * v * (w * 0.68 + arc * (0.234 + 0.575 * u + 0.19 * sin(u * pi * 3) ** 2))
            p.z += h * 0.43 + v * arc * (0.154 + 0.128 * sin(u * 17))
            p.y -= v * arc * (0.31 + u * 0.59)
            shade = IRON.lerp(BLOOD, arc * sin(v * pi) * 0.842)
            return p, shade, spine_weights(p.y), coordinates(u, v, 2)

        drake.membrane.grid(46, 12, sail, flip=side < 0)
        path = [sail(i / 38, 1)[0] for i in range(39)]
        sweep(
            drake.scales,
            path,
            [0.011 + 0.034 * sin(i / 38 * pi) for i in range(39)],
            RIDGE,
            lambda t, p=path: spine_weights(p[round(t * 38)].y),
            steps=38,
            sides=6,
        )
