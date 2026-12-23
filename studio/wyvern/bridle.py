"""A bitless bridle. A sliding guide either side of the crest leads to a padded upper collar."""

from math import cos, pi, sin

from _shared.skinning import TAU, Y, color, ease, lens, sweep
from form import ADULT_SCALE, spine_weights, trunk
from mathutils import Vector

WAX = color("b58a59")
WELT = color("643b28")
LEATHER = color("47231b")
BRONZE = color("966c43")
OXIDE = color("534337")


def stations(drake, leather, metal):
    collar(drake, leather, metal, 3.846, 0.103, "Neck1", True)
    collar(drake, leather, metal, 7.147, 0.184, "Neck4", False)


def collar(drake, leather, metal, station, width, parent, guide):
    angle = 0.886 if guide else 1.162

    def band(u, v):
        a = TAU * u - pi
        y = station + (v - 0.5) * width * (1 - 0.32 * cos(a)) / ADULT_SCALE
        normal = Vector((sin(a), 0, cos(a)))
        rim = ease(0, 0.14, min(v, 1 - v))
        height = 0.039 + rim * 0.052 + 0.031 * max(0, -cos(a))
        p = trunk(y, a) * ADULT_SCALE + normal * height
        tint = WELT.lerp(LEATHER, rim) * (0.79 + 0.169 * sin(a * 13) ** 2)
        return p, tint, spine_weights(y), (u * 6, v)

    leather.grid(88, 10, band)
    for v in [0.14, 0.86]:
        for i in range(88):
            p, _, weights, _ = band((i + 0.047) / 88, v)
            q = band((i + 0.693) / 88, v)[0]
            sweep(leather, [p, q], [0.0024, 0.0024], WAX, weights, steps=1, sides=4, ref=Y)

    for side in [-1, 1]:
        suffix = "R" if side > 0 else "L"
        n = Vector((sin(angle * side), 0, cos(angle)))
        tangent = n.cross(Y)
        base = band(0.5 + side * angle / TAU, 0.5)[0]
        center = base + n * (0.134 if guide else 0.105)
        pivot = drake.joint(("ReinGuide" if guide else "ReinRing") + suffix, center, parent)
        axis = tangent if guide else Y
        radius = 0.067 if guide else 0.087
        rail = [
            center + radius * (cos(i * TAU / 32) * n + sin(i * TAU / 32) * axis) for i in range(33)
        ]
        sweep(metal, rail, [0.013] * 33, BRONZE, pivot, steps=32, sides=9, ref=n.cross(axis))
        for sign in [-1, 1]:
            top = center - radius * n
            across = Y if guide else tangent
            path = [
                base + tangent * 0.158 * sign - n * 0.036,
                base + tangent * 0.114 * sign + n * 0.006,
                base + tangent * 0.052 * sign + n * 0.013,
                top + n * 0.017 + tangent * sign * 0.016,
                top + n * 0.017,
            ]
            sweep(
                leather,
                path,
                [0.029, 0.045, 0.047, 0.041, 0.041],
                WELT,
                pivot,
                sides=10,
                steps=15,
                ref=across,
                ratio=0.197,
            )
            for off in (0.076, 0.121):
                p = base + tangent * sign * off + n * (0.018 if off < 0.1 else 0.007)
                lens(metal, p, (tangent, n, Y), (0.015, 0.007, 0.015), OXIDE, pivot, 8)
