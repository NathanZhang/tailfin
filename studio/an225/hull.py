"""An-225 pressure shell with integral undercarriage blisters and a raised pilot station."""

from math import copysign, cos, exp, sin

from _shared.airframe import TAU, interp, subdivide
from assembly import SIDES, Mriya, glazing, seam, sheet
from bogies import wheel_wells

FRAMES = (
    (0.0, 0.045, -1.051, -1.139, 2),
    (0.065, 0.415, -0.857, -1.262, 2),
    (0.23, 0.763, -0.564, -1.485, 2),
    (0.68, 1.285, -0.114, -1.958, 2),
    (1.42, 1.855, 0.464, -2.52, 2.03),
    (2.48, 2.367, 1.12, -2.897, 2.06),
    (4.02, 2.892, 1.92, -3.109, 2.13),
    (5.5, 3.278, 2.507, -3.314, 2.14),
    (6.26, 3.401, 2.801, -3.41, 2.18),
    (7.01, 3.521, 2.986, -3.524, 2.18),
    (8.56, 3.678, 3.251, -3.69, 2.2),
    (10.45, 3.765, 3.575, -3.863, 2.23),
    (13.96, 3.837, 3.959, -3.973, 2.23),
    (17.0, 3.84, 4.023, -4.017, 2.21),
    (21.6, 3.84, 4.03, -4.04, 2.21),
    (27.55, 3.84, 4.174, -4.04, 2.21),
    (31.5, 3.84, 4.21, -4.04, 2.21),
    (42.75, 3.84, 4.077, -4.04, 2.21),
    (47, 3.84, 4.062, -4.04, 2.21),
    (51.4, 3.822, 4.049, -3.902, 2.18),
    (54.56, 3.752, 4.036, -3.467, 2.12),
    (59.2, 3.42, 4.04, -2.597, 2.1),
    (64.7, 2.821, 4.145, -1.213, 2.05),
    (69.95, 2.107, 4.392, 0.574, 2),
    (73.8, 1.518, 4.552, 2.067, 2),
    (75.61, 1.308, 4.633, 2.714, 2),
    (77.15, 0.756, 4.397, 3.272, 2),
    (78.02, 0.333, 4.134, 3.666, 2),
    (78.24, 0.043, 3.984, 3.863, 2),
)


def ramp(x, a, b):
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def blister(s, h):
    length = ramp(s, 19.9, 32) * ramp(s, 52.22, 43.71)
    return length * (1.26 * exp(-(((h + 2.32) / 1.48) ** 2)) + 0.191 * ramp(h, 0.7, -1.55))


def crown(x, s):
    w, top, base, p = interp(s, FRAMES)
    y = (top + base) / 2 + (top - base) / 2 * max(0, 1 - abs(x / w) ** p) ** (1 / p)
    nose = 6.131 + 0.333 * x * x
    lift = ramp(s, nose - 0.25, nose + 0.92) * ramp(s, 15.55, 7.49)
    return y + lift * (1.005 - 0.06 * x * x) * ramp(abs(x), 2.04, 1.07)


def beam(y, s):
    w, top, base, p = interp(s, FRAMES)
    return w * max(0, 1 - abs((2 * y - top - base) / (top - base)) ** p) ** (1 / p) + blister(s, y)


def section(s):
    w, top, base, p = interp(s, FRAMES)
    pts = []
    for i in range(88):
        a = TAU * i / 88
        x = w * copysign(abs(cos(a)) ** (2 / p), cos(a))
        y = (top + base) / 2 + (top - base) / 2 * copysign(abs(sin(a)) ** (2 / p), sin(a))
        if 5.5 <= s <= 16 and sin(a) > 0:
            y = crown(x, s)
        pts.append((x + copysign(blister(s, y) * ramp(abs(x), 0, 1.561), x), y, s))
    return pts


def windscreen(part):
    for side, _ in SIDES:
        for j, (a, b) in enumerate(
            [(0.035, 0.439), (0.483, 0.851), (0.906, 1.221), (1.268, 1.607)]
        ):
            pane(part, side, j, a, b)


def pane(part, side, j, start, end):
    def glass(u, v, pad=0):
        angle = start + (end - start) * u
        h = 2.947 + 0.704 * v - 0.036 * angle
        lo, hi = 0, 3.67
        for _ in range(15):
            r = (lo + hi) * 0.5
            x = r * sin(angle)
            s = 8.704 - r * cos(angle)
            if crown(x, s) > h:
                lo = r
            else:
                hi = r
        return (side * (x + sin(angle) * (0.032 + pad)), h + 0.017, s - cos(angle) * (0.032 + pad))

    if j == 0:
        prev = None
        for i in range(45):
            a = 1.117 * i / 44
            depth = 0.051 + 0.444 * max(0, 1 - (a / 1.117) ** 2) ** 0.786
            rail = part.row(
                [
                    glass((a - start) / (end - start), -depth + k * (depth - 0.025) / 7, -0.01)
                    for k in range(8)
                ]
            )
            if prev:
                part.bridge(prev, rail, "Seals", reverse=side < 0, closed=False)
            prev = rail
    glazing(part, side, glass)
    seam(part, [glass(i / 8, 0, 0.006) for i in range(9)], 0.017, "Steel")
    for v in (0.018, 0.982):
        for u in (0.12, 0.31, 0.5, 0.69, 0.88):
            part.ellipsoid(glass(u, v, 0.018), (0.009, 0.009, 0.009), "Steel", 6, 4)
    if j == 0:
        seam(
            part,
            [glass(0.92, -0.09, 0.057), glass(0.51, 0.11, 0.059), glass(0.14, 0.17, 0.062)],
            0.018,
        )
        part.ellipsoid(glass(0.92, -0.09, 0.054), (0.037, 0.039, 0.052), "Steel")
        seam(part, [glass(i / 12, 0.21 - i / 139, 0.065) for i in range(1, 10)], 0.021)
        seam(part, [glass(0.92, -0.09, 0.088), glass(0.51, 0.161, 0.09)], 0.012, "Oxide")


def details(part):
    for s, rise, r, color in [(5.388, 0.024, 0.046, "Oxide"), (5.343, 0.049, 0.026, "Recess")]:
        lip = [(x / 30, crown(x / 30, s) + rise, s) for x in range(-12, 13, 2)]
        seam(part, lip, r, color)
    for side, _ in SIDES:
        for s, y, r in [
            (12.04, 3.143, 0.108),
            (18.44, 2.178, 0.096),
            (50.22, 2.441, 0.14),
            (56.25, 2.223, 0.104),
        ]:
            x = beam(y, s)
            part.ellipsoid((side * x, y, s), (0.051, r + 0.031, r + 0.037), "Steel")
            part.ellipsoid((side * (x + 0.035), y, s), (0.025, r, r), "Glass")
        for s, y in [(4.54, -0.42), (5.001, -0.76), (8.75, 1.74)]:
            x = beam(y, s)
            seam(
                part,
                [
                    (side * x, y, s),
                    (side * (x + 0.235), y, s - 0.112),
                    (side * (x + 0.235), y, s - 0.426),
                ],
                0.028,
                "Steel",
            )
        for s in [16.21, 52.2, 53.04]:
            y = 3.38 if s > 50 else 2.17
            part.ellipsoid((side * beam(y, s), y, s), (0.102, 0.117, 0.29), "Enamel")
        part.ellipsoid((side * 0.79, 3.942, 62.53), (0.41, 0.328, 1.033), "Enamel", 20, 10)
        part.ellipsoid((side * 2.168, -3.341, 15.938), (0.232, 0.155, 0.468), "Fairing")
        part.ellipsoid((side * 2.168, -3.38, 15.693), (0.186, 0.128, 0.134), "Mat_LandingBeam")
    for s in [10.8, 18.31, 53.8, 58.67]:
        h = crown(0, s)
        part.ellipsoid((0, h - 0.016, s), (0.133, 0.074, 0.347), "Enamel")
        for side, _ in SIDES:
            sheet(
                part,
                [
                    (0.023 * side, h, s - 0.165),
                    (0.016 * side, h + 0.348, s + 0.062),
                    (0.016 * side, h + 0.348, s + 0.218),
                    (0.023 * side, h, s + 0.129),
                ],
                "Fairing",
                side < 0,
            )
    part.ellipsoid((0, crown(0, 55.77), 55.77), (0.427, 0.238, 1.077), "Enamel", 24, 10)
    for h, s in [(crown(0, 13.7), 13.7), (-4.017, 32.5)]:
        part.ellipsoid((0, h, s), (0.138, 0.082, 0.148), "Steel")
        part.ellipsoid((0, h * 1.018, s), (0.101, 0.076, 0.121), "Beacon")
    part.ellipsoid((0, 3.923, 78.198), (0.076, 0.08, 0.098), "Mat_NavWhite")


def fuselage(parent):
    part = Mriya("PressureShell")
    stations = subdivide(FRAMES, 0.86) + [5.5 + i * 0.125 for i in range(38)]
    wheel_wells(parent, part, stations, section)
    windscreen(part)
    details(part)
    part.build(parent)
