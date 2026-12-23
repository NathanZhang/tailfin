"""Split glare shields, electronic flight instruments and combiner frames."""

from math import cos, pi, sin

from _shared.airframe import TAU
from airlift import SIDES, Part, empty

EYE = (-0.688, 1.551, 3.949)


def display(p, mat, x, y, s, w, h, index=0, cols=1, angle=0, region=None):
    pts = p.row(
        [
            (x + u * w, y + v * h * cos(angle), s + v * h * sin(angle))
            for u, v in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5))
        ]
    )
    a, b, c, d = index / cols, 0, (index + 1) / cols, 1
    if region:
        u, v, width, height = region
        a, c = (u + 2) / 1024, (u + width - 2) / 1024
        b, d = 1 - (v + height - 2) / 1024, 1 - (v + 2) / 1024
    p.face(pts, mat, False, [(a, b), (c, b), (c, d), (a, d)])


def rotary(p, x, h, s, size=0.014):
    p.tube((x, h, s), (x, h, s + 0.008), size * 1.28, "Grip", 16)
    p.tube((x, h, s + 0.008), (x, h, s + 0.029), size, "Graphite", 20, size * 0.881)
    for i in range(12):
        a = i * TAU / 12
        dx, dy = size * cos(a), size * sin(a)
        p.tube(
            (x + dx, h + dy, s + 0.009),
            (x + dx * 0.867, h + dy * 0.867, s + 0.028),
            0.0011,
            "Switch",
            5,
        )
    p.tube((x, h, s + 0.029), (x, h, s + 0.031), size * 0.746, "Console", 12)
    a = 1.236 * sin(x * 13 + h * 27)
    p.tube(
        (x, h, s + 0.031), (x + size * sin(a), h + size * cos(a), s + 0.031), 0.0013, "Legend", 6
    )


def mfd(p, x, y, index):
    z = 2.901
    p.box((x, y, z), (0.323, 0.329, 0.064), "Grip", 0.01)
    p.box((x, y, z + 0.033), (0.29, 0.286, 0.009), "Console", 0.004)
    display(p, "Scope", x, y, z + 0.039, 0.279, 0.273, index, 6)
    for side, _ in SIDES:
        for i in range(6):
            offset = 0.041 * (i - 2.5)
            p.box((x + offset, y + side * 0.153, z + 0.036), (0.021, 0.013, 0.01), "Console", 0.003)
            p.box((x + side * 0.151, y + offset, z + 0.036), (0.012, 0.021, 0.01), "Console", 0.002)
        p.tube(
            (x + side * 0.149, y - 0.151, z + 0.029),
            (x + side * 0.149, y - 0.151, z + 0.04),
            0.005,
            "Alloy",
            7,
        )
    p.box((x - 0.129, y - 0.153, z + 0.034), (0.008, 0.004, 0.006), "GreenLamp")


def standby(p, x, h, s, r, index):
    p.box((x, h, s), (r * 2.4, r * 2.4, 0.038), "Case", 0.005)
    p.tube((x, h, s + 0.019), (x, h, s + 0.029), r, "Console", 24)
    p.tube((x, h, s + 0.029), (x, h, s + 0.031), r * 0.898, "Grip", 24)
    ring = p.row(
        [
            (x + r * 0.876 * cos(i * TAU / 32), h + r * 0.876 * sin(i * TAU / 32), s + 0.032)
            for i in range(32)
        ]
    )
    p.face(
        ring,
        "Standby",
        False,
        [
            ((index + 0.5 + 0.5 * cos(i * TAU / 32)) / 4, 0.5 + 0.5 * sin(i * TAU / 32))
            for i in range(32)
        ],
    )
    for i in (-1, 1):
        for j in (-1, 1):
            p.tube(
                (x + i * r * 0.981, h + j * r * 0.981, s + 0.019),
                (x + i * r * 0.981, h + j * r * 0.981, s + 0.023),
                0.004,
                "Titanium",
                7,
            )


def glare(p, side):
    x = side * 0.688
    for z, h, thick, width in [(2.556, 1.203, 0.173, 1.239), (2.934, 1.232, 0.114, 0.657)]:
        p.box(
            (side * width / 2, h, z),
            (width, 0.537 if z < 2.63 else 0.091, thick),
            "Grip",
            0.014,
            pi / 2,
        )
    p.box((side * 0.889, 1.234, 2.851), (0.567, 0.079, 0.378), "Case", 0.021)
    p.box((x, 1.242, 3.004), (0.356, 0.126, 0.256), "Grip", 0.021)
    p.box((x, 1.298, 3.004), (0.31, 0.024, 0.176), "Case", 0.011)
    p.box((x, 1.311, 3.008), (0.259, 0.006, 0.128), "Lens", 0.003)
    p.box((x, 1.264, 3.121), (0.219, 0.064, 0.026), "Case", 0.006)
    display(p, "Engraving", x, 1.264, 3.135, 0.21, 0.057, region=(0, 0, 512, 156))
    for sign, _ in SIDES:
        xx = x + sign * 0.193
        p.box((xx, 1.304, 2.989), (0.042, 0.107, 0.196), "Grip", 0.012)
        pivots = [(1.336, 2.928), (1.449, 2.983), (1.574, 3.047), (1.717, 3.085)]
        for dx, dz, radius in [(0, 0, 0.012), (0.01 * sign, -0.056, 0.009)]:
            p.cable([(xx + dx, y, z + dz) for y, z in pivots], radius, "Grip", 10)
        for y, z in pivots:
            p.tube((xx, y, z - 0.062), (xx, y, z), 0.012, "Case", 9)
            p.tube((xx - 0.016, y, z), (xx + 0.016, y, z), 0.018, "Grip", 18)
            p.tube((xx - 0.018, y, z), (xx + 0.018, y, z), 0.008, "Titanium", 12)
            p.tube((xx, y, z + 0.017), (xx, y, z + 0.021), 0.0054, "Alloy", 7)
        p.tube((xx, 1.338, 3.067), (xx, 1.45, 2.983), 0.011, "Bezel", 9)
        p.tube((xx, 1.576, 2.99), (xx, 1.717, 3.086), 0.008, "Case", 10)
        p.box((x + 0.134 * sign, 1.249, 3.139), (0.024, 0.038, 0.018), "Switch", 0.004)
    p.tube((x + 0.208, 1.449, 2.983), (x + 0.276, 1.449, 2.983), 0.009, "Grip", 14)
    p.tube((x + 0.267, 1.449, 2.983), (x + 0.278, 1.449, 2.983), 0.011, "Bezel", 12)
    display(p, "Optic", x, 1.546, 3.006, 0.377, 0.372, angle=0.381)
    display(p, "Combiner", x, 1.546, 3.009, 0.377, 0.372, angle=0.381)
    display(p, "Optic", x, 1.542, 2.957, 0.376, 0.355, angle=0.381)
    p.box((x, 1.372, 2.944), (0.387, 0.012, 0.021), "Grip", 0.004)
    p.box((x, 1.721, 3.078), (0.384, 0.007, 0.012), "Console", 0.002)
    p.box((x, 1.707, 3.023), (0.384, 0.004, 0.006), "Moulding", 0.001)
    for dx in (-0.054, 0.0, 0.054):
        rotary(p, x + dx, 1.26, 3.134, 0.009)
    p.box((side * 0.423, 1.206, 3.024), (0.139, 0.181, 0.184), "Grip", 0.013)
    display(p, "Scope", side * 0.423, 1.212, 3.117, 0.12, 0.119, 5, 6)
    rotary(p, side * 0.423, 1.137, 3.116, 0.011)
    p.box((side * 1.053, 1.241, 3.037), (0.253, 0.091, 0.034), "Grip", 0.006)
    display(p, "Engraving", side * 1.053, 1.241, 3.055, 0.244, 0.082, region=(512, 0, 512, 156))
    for i in range(3):
        rotary(p, side * (0.971 + i * 0.082), 1.237, 3.055, 0.014)


def pedestal(p, root):
    p.box((0, 0.579, 3.526), (0.654, 0.356, 1.632), "Case", 0.057)
    p.box((0, 0.731, 3.516), (0.606, 0.067, 1.372), "Console", 0.012)
    for sign, _ in SIDES:
        x = sign * 0.203
        p.box((x, 0.766, 3.263), (0.178, 0.043, 0.503), "Grip", 0.009)
        display(p, "Scope", x, 0.789, 3.157, 0.152, 0.174, 4, 6, -pi / 2)
        for j in range(7):
            for k in range(6):
                p.box(
                    (x + (k - 2.5) * 0.023, 0.791, 3.283 + j * 0.026),
                    (0.017, 0.012, 0.018),
                    "Console" if j else "Graphite",
                    0.002,
                )
                display(
                    p,
                    "Engraving",
                    x + (k - 2.5) * 0.023,
                    0.7978,
                    3.283 + j * 0.026,
                    0.014,
                    0.015,
                    angle=-pi / 2,
                    region=(k * 64, 164 + j * 64, 64, 64),
                )
    p.box((0, 0.78, 3.339), (0.193, 0.079, 0.584), "Grip", 0.009)
    handles = Part("ThrustLevers", (0, 0.818, 3.403))
    for i in range(4):
        x = (i - 1.5) * 0.041
        p.box((x, 0.819, 3.336), (0.023, 0.011, 0.379), "Carbon")
        for d in (-1, 1):
            p.box((x + d * 0.0135, 0.823, 3.336), (0.003, 0.005, 0.384), "Titanium", 0.001)
        handles.box((x, 0.91, 3.403), (0.014, 0.191, 0.022), "Alloy", 0.005)
        handles.tube((x - 0.013, 0.951, 3.403), (x + 0.013, 0.951, 3.403), 0.012, "Titanium", 12)
        handles.box((x, 0.946, 3.363), (0.024, 0.023, 0.088), "Grip", 0.006, 0.152)
        handles.box((x, 0.997, 3.396), (0.039, 0.053, 0.091), "Grip", 0.011)
        handles.box((x, 1.023, 3.386), (0.026, 0.005, 0.037), "Bezel", 0.002)
        display(
            handles,
            "Engraving",
            x,
            1.026,
            3.386,
            0.021,
            0.027,
            angle=-pi / 2,
            region=(384 + i * 80, 296, 80, 80),
        )
        for j in range(5):
            handles.tube(
                (x - 0.013, 0.983 + j * 0.007, 3.441),
                (x + 0.013, 0.983 + j * 0.007, 3.441),
                0.0014,
                "Console",
                6,
            )
    handles.build(root)


def side_console(p, side, root, label):
    x = side * 0.688
    p.box((side * 1.478, 0.392, 3.848), (0.619, 0.761, 2.484), "Console", 0.078)
    side_panel(p, side)
    p.box((x, 0.376, 2.773), (0.177, 0.688, 0.186), "Case", 0.022)
    for i in (-1, 1):
        p.box((x + i * 0.153, 0.328, 2.944), (0.141, 0.224, 0.054), "Grip", 0.014, -0.27)
    stick = Part("Column" + label, (x, 0.366, 3.31))
    stick.tube((x, 0.356, 3.31), (x, 0.831, 3.513), 0.036, "Carbon", 16, 0.056)
    stick.box((x, 0.879, 3.508), (0.116, 0.129, 0.123), "Case", 0.029)
    stick.tube((x, 0.903, 3.476), (x, 1.033, 3.472), 0.031, "Grip", 14, 0.023)
    stick.box((x, 1.029, 3.476), (0.082, 0.047, 0.046), "Grip", 0.01)
    stick.ellipsoid((x + side * 0.024, 1.049, 3.474), (0.011, 0.014, 0.015), "Service", 9, 4)
    stick.ellipsoid((x, 1.034, 3.503), (0.04, 0.034, 0.025), "Grip", 12, 6)
    stick.tube(
        (x - side * 0.012, 1.046, 3.517), (x - side * 0.012, 1.046, 3.535), 0.013, "Switch", 10
    )
    stick.tube((x, 0.886, 3.553), (x, 0.886, 3.582), 0.039, "Bezel", 12)
    stick.build(root).location.y += 0.131
    p.box((x, 0.647, 4.214), (0.601, 0.221, 0.716), "Seat", 0.08)
    p.box((x, 1.093, 4.455), (0.552, 0.84, 0.209), "Seat", 0.083, 0.17)
    p.box((x, 1.591, 4.512), (0.377, 0.227, 0.212), "Seat", 0.061)
    p.box((x + side * 0.307, 0.941, 4.124), (0.098, 0.092, 0.417), "Grip", 0.041)


def frame(p):
    p.box((0, 0.044, 3.512), (3.48, 0.12, 3.881), "Grip")
    p.box((0, 1.071, 5.185), (3.445, 2.211, 0.147), "Console", 0.031)
    p.box((0, 2.163, 3.61), (3.524, 0.242, 2.592), "Console", 0.07)
    p.box((0, 2.017, 3.501), (1.156, 0.117, 1.341), "Case", 0.032)
    p.box((0, 1.159, 2.026), (2.45, 0.136, 0.94), "Grip", 0.047)
    for side, _ in SIDES:
        for j in range(5):
            for k in range(7):
                x = side * (0.057 + 0.102 * j)
                z = 2.964 + k * 0.158
                p.box((x, 1.956, z), (0.096, 0.013, 0.149), "Grip", 0.004)
                display(
                    p,
                    "Engraving",
                    x,
                    1.9485,
                    z,
                    0.089,
                    0.142,
                    angle=pi / 2,
                    region=(384 + j * 124, 384, 124, 216),
                )
                if (k + j) % 3 == 0:
                    p.tube((x, 1.959, z), (x, 1.931, z), 0.018, "Console", 14)
                    p.tube((x, 1.931, z), (x, 1.914, z), 0.015, "Switch", 12, 0.013)
                    p.box((x, 1.914, z), (0.005, 0.003, 0.019), "Carbon")
                else:
                    for d in (-1, 1):
                        px = x + d * 0.02
                        p.tube((px, 1.951, z), (px, 1.937, z), 0.01, "Titanium", 8)
                        p.tube((px, 1.94, z), (px, 1.909, z + d * 0.008), 0.003, "Alloy", 7, 0.004)
                        p.tube(
                            (px, 1.918, z + d * 0.006), (px, 1.903, z + d * 0.009), 0.006, "Grip", 7
                        )
                p.box(
                    (x, 1.947, z - 0.04), (0.021, 0.01, 0.009), "GreenLamp" if k == 1 else "Legend"
                )
        p.cable(
            [
                (0.018 * side, 1.118, 1.537),
                (0.018 * side, 1.983, 2.449),
                (1.128 * side, 1.982, 2.853),
                (1.424 * side, 1.941, 3.177),
                (1.711 * side, 1.9, 4.127),
                (1.723 * side, 1.86, 4.96),
            ],
            0.059,
            "Console",
            10,
        )
        windshield(p, side)
        p.box((side * 1.711, 1.672, 4.711), (0.19, 1.412, 1.262), "Console", 0.041)


def flight_deck(root):
    empty("Pilot_Eye_Anchor", EYE, root)
    p = Part("FlightInstruments")
    frame(p)
    p.box((0, 0.821, 2.532), (2.414, 0.672, 0.666), "Console", 0.052)
    display(p, "Placards", 0, 0.901, 2.866, 2.348, 0.477)
    for i, x in enumerate((-0.688, -0.174, 0.174, 0.688)):
        mfd(p, x, 0.943, i)
    for side, label in SIDES:
        side_console(p, side, root, label)
        glare(p, side)
        for index, (x, h, r) in enumerate(
            [
                (0.432, 0.866, 0.052),
                (0.432, 1.021, 0.062),
                (0.966, 0.919, 0.061),
                (0.957, 1.049, 0.041),
            ]
        ):
            standby(p, x * side, h, 2.887, r, index)
        for i in range(5):
            rotary(p, side * 1.108, 0.812 + i * 0.068, 2.869)
    p.box((0, 1.209, 2.944), (0.711, 0.173, 0.159), "Case", 0.013)
    display(p, "Guidance", 0, 1.209, 3.026, 0.683, 0.155)
    for i in range(7):
        rotary(p, (i - 3) * 0.098, 1.185, 3.029, 0.016)
        for j, dx in enumerate((-0.026, 0.026)):
            p.box(((i - 3) * 0.098 + dx, 1.148, 3.031), (0.031, 0.016, 0.013), "Console", 0.003)
            display(
                p,
                "Engraving",
                (i - 3) * 0.098 + dx,
                1.148,
                3.038,
                0.026,
                0.012,
                region=(384 + i * 90, 164 + j * 56, 90, 56),
            )
    pedestal(p, root)
    p.build(root)


def side_panel(p, side):
    yaw = -side * 0.708
    rake = -0.373

    def at(u, v, d=0):
        z = v * sin(rake) + d * cos(rake)
        return (
            side * 1.327 + u * cos(yaw) + z * sin(yaw),
            1.025 + v * cos(rake) - d * sin(rake),
            3.233 - u * sin(yaw) + z * cos(yaw),
        )

    def plate(w, h, depth, mat, uv=None, center=0):
        verts = [
            at(u * w, v * h + center, depth)
            for u, v in [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)]
        ]
        p.face(p.row(verts), mat, False, uv)

    plate(0.263, 0.343, 0, "Grip")
    plate(0.244, 0.324, 0.003, "Moulding")
    plate(0.232, 0.313, 0.006, "SideSheet", [(0, 0), (1, 0), (1, 1), (0, 1)])
    plate(0.113, 0.041, 0.009, "Bezel", center=0.149)
    p.tube(at(-0.059, 0.161, 0.016), at(0.059, 0.161, 0.016), 0.008, "Alloy", 10)
    for u in (-0.037, 0.037):
        p.tube(at(u, 0.14, 0.009), at(u, 0.14, 0.019), 0.005, "Alloy", 9)
    p.tube(at(0, -0.171), at(0, -0.216), 0.018, "Case", 8)
    p.tube(at(0, -0.216), (side * 1.34, 0.718, 3.417), 0.02, "Case", 8)

    p.box((side * 1.427, 0.791, 3.567), (0.453, 0.089, 1.204), "Case", 0.015)
    for j in range(4):
        z = 3.331 + 0.132 * j
        p.box((side * 1.402, 0.844, z), (0.227, 0.021, 0.127), "Grip", 0.004)
        for i in (-1, 0, 1):
            x = side * (1.402 + i * 0.068)
            p.tube((x, 0.852, z), (x, 0.859, z), 0.024, "Bezel", 14)
            p.tube((x, 0.86, z), (x, 0.894, z + 0.006), 0.016, "Switch", 12, 0.013)
            p.box((x, 0.893, z), (0.003, 0.004, 0.014), "Grip")
    p.box((side * 1.687, 0.969, 3.58), (0.127, 0.424, 1.87), "Moulding", 0.039)
    for x, h, r, material in [
        (1.643, 1.129, 0.022, "Grip"),
        (1.625, 1.083, 0.008, "Nickel"),
        (1.631, 1.052, 0.013, "Bezel"),
    ]:
        p.tube((side * x, h, 2.744), (side * x, h, 4.197), r, material)
    for z in [2.941, 3.14, 3.369, 3.838, 4.028]:
        p.tube((side * 1.628, 1.008, z), (side * 1.615, 1.008, z), 0.009, "Alloy", 9)
    p.cable(
        [
            (side * x, y, z)
            for x, y, z in [
                (1.628, 1.008, 3.382),
                (1.57, 1.008, 3.41),
                (1.57, 1.008, 3.605),
                (1.628, 1.008, 3.641),
            ]
        ],
        0.015,
        "Grip",
        9,
    )
    p.tube((side * 1.611, 0.918, 3.656), (side * 1.535, 0.964, 3.637), 0.037, "Bezel", 16)
    p.tube((side * 1.536, 0.964, 3.637), (side * 1.503, 0.981, 3.629), 0.046, "Grip", 16, 0.038)


def windshield(p, side):
    for x, y, z, u, v, w, r in [
        (1.131, 1.166, 2.0, 1.108, 1.965, 2.89, 0.05),
        (1.65, 0.976, 2.54, 1.424, 1.946, 3.133, 0.064),
        (1.691, 0.97, 4.03, 1.709, 1.95, 4.14, 0.081),
    ]:
        start = (side * x, y, z)
        end = (side * u, v, w)
        p.tube(start, end, r, "Moulding", 20, r * 1.12)
        for d, material in ((r * 0.841, "Seal"), (-r * 0.856, "Seal"), (-r * 0.66, "Graphite")):
            p.tube(
                (side * (x + d), y, z + 0.017), (side * (u + d), v, w + 0.023), 0.013, material, 8
            )
        for t in (0.113, 0.17, 0.592, 0.829, 0.913):
            px = side * (x + t * (u - x))
            py = y + t * (v - y)
            pz = z + t * (w - z) + r * 1.309
            p.tube((px, py, pz - 0.023), (px, py, pz), 0.005, "Titanium", 7)
    p.box((side * 1.388, 1.04, 2.644), (0.514, 0.291, 0.609), "Moulding", 0.047)
    p.tube((side * 1.118, 1.178, 2.044), (side * 1.658, 1.138, 2.598), 0.048, "Grip", 12)
    p.tube((side * 1.652, 1.138, 2.598), (side * 1.693, 1.142, 4.07), 0.04, "Grip", 12)
    rail = [
        (0.019, 1.964, 2.449),
        (1.128, 1.965, 2.853),
        (1.424, 1.941, 3.177),
        (1.711, 1.9, 4.127),
        (1.723, 1.86, 4.96),
    ]
    for a, b in zip(rail, rail[1:], strict=False):
        x, y, z = a
        u, v, w = b
        p.tube((side * x, y, z), (side * u, v, w), 0.021, "Seal", 9)
        p.tube(
            (side * x, y + 0.04, z + 0.012), (side * u, v + 0.04, w + 0.012), 0.01, "Titanium", 8
        )
        verts = [(x, y, z), (u, v, w), (u, 2.204, w - 0.263), (x, 2.204, z - 0.263)]
        p.face(p.row([(side * i, j, k) for i, j, k in verts]), "Moulding", False, reverse=side < 0)
    p.cable(
        [
            (side * x, y, z)
            for x, y, z in [
                (0.628, 1.994, 2.699),
                (0.642, 1.942, 2.762),
                (0.861, 1.939, 2.819),
                (0.867, 2.001, 2.811),
            ]
        ],
        0.014,
        "Grip",
        9,
    )
    p.tube((side * 0.132, 1.256, 1.674), (side * 0.872, 1.299, 2.006), 0.009, "Seal", 8)
    p.cable(
        [
            (side * x, h, z)
            for x, h, z in [(0.185, 1.255, 1.702), (0.473, 1.299, 1.85), (0.78, 1.293, 1.96)]
        ],
        0.007,
        "Carbon",
        7,
    )
    p.cable(
        [
            (side * x, h, z)
            for x, h, z in [(0.054, 1.196, 1.602), (0.115, 1.242, 1.656), (0.473, 1.299, 1.85)]
        ],
        0.012,
        "Grip",
        9,
    )
    p.box((side * 0.473, 1.298, 1.85), (0.055, 0.033, 0.027), "Bezel", 0.006)
