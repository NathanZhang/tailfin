"""Common F-35 pilot station. Coordinates are metres right, up and aft of the pilot's eye."""

from math import cos, hypot, radians, sin

import bpy
from _shared.airframe import TAU, AirframePart, group
from c17.occlusion import bake
from f35.panels import lighting, pedestal, shoulders


class Part(AirframePart):
    centre = 0
    palette = {
        "Glare": ("26272b", 0.67, 0.04),
        "Casting": ("898983", 0.59, 0.12),
        "Satin": ("989994", 0.41, 0.26),
        "Lens": ("707c46", 0.24, 0.27),
        "Chassis": ("40474e", 0.61, 0.23),
        "Console": ("373737", 0.61, 0.16),
        "Machined": ("99968b", 0.32, 0.56),
        "Gasket": ("11151a", 0.78, 0.03),
        "Grip": ("242325", 0.54, 0.04),
        "Seat": ("353e3d", 0.89, 0.02),
        "Harness": ("6c705d", 0.81, 0.06),
        "Ivory": ("e3e5da", 0.44, 0.09),
        "Caution": ("ffcf32", 0.51, 0.05),
        "Guard": ("d53820", 0.32, 0.08),
        "Lettering": ("e8e8da", 0.55, 0.03),
        "PCD": ("070c11", 0.41, 0.07),
        "SFD": ("070c11", 0.41, 0.07),
    }

    def cable(self, path, radius, material, n=10):
        for a, b in zip(path, path[1:], strict=False):
            self.tube(a, b, radius, material, n)


class Panel:
    """Local horizontal, vertical and outward axes of an inclined instrument face."""

    def __init__(self, part, h, s, tilt):
        self.part, self.h, self.s, self.angle = part, h, s, radians(-tilt)

    def at(self, x, y, z=0):
        c, s = cos(self.angle), sin(self.angle)
        return (x, self.h + c * y - s * z, self.s + s * y + c * z)

    def block(self, x, y, z, w, h, d, material, bevel=0.002):
        self.part.box(self.at(x, y, z), (w, h, d), material, bevel, self.angle)

    def stud(self, x, y, z, r=0.004):
        self.part.tube(self.at(x, y, z), self.at(x, y, z + 0.0018), r, "Machined", 10, r * 0.82)
        self.part.tube(self.at(x, y, z + 0.0018), self.at(x, y, z + 0.002), r * 0.46, "Gasket", 6)

    def legend(self, x, y, z, text, size=0.008):
        # Bake the stencils into one shared material. No font or decal download in flight.
        font = bpy.data.curves.new("Stencil", "FONT")
        font.body, font.size, font.resolution_u = text, size, 3
        font.align_x, font.align_y = "CENTER", "CENTER"
        obj = bpy.data.objects.new("Stencil", font)
        bpy.context.collection.objects.link(obj)
        mesh = obj.to_mesh()
        points = self.part.row([self.at(x + v.co.x, y + v.co.y, z) for v in mesh.vertices])
        for face in mesh.loop_triangles:
            self.part.face([points[i] for i in face.vertices], "Lettering", False)
        obj.to_mesh_clear()
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.curves.remove(font)

    def screen(self, parent, name, x, w, h):
        # Isolate each screen so its UVs, emissive material and physical span survive batching.
        p = Part(name)
        corners = [
            self.at(x + u * w / 2, v * h / 2) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))
        ]
        p.face(p.row(corners), name, False, [(0, 0), (1, 0), (1, 1), (0, 1)])
        p.build(parent)


def instrument_panel(p, parent, stovl):
    main = Panel(p, -0.285, -0.518, 21)
    main.block(0, 0, -0.049, 0.568, 0.257, 0.078, "Console", 0.015)
    main.block(0, 0, -0.009, 0.552, 0.244, 0.016, "Gasket", 0.005)
    main.screen(parent, "PCD", 0, 0.508, 0.2032)
    for sign in (-1, 1):
        main.block(sign * 0.267, 0, 0.002, 0.024, 0.238, 0.009, "Grip")
        main.block(0, sign * 0.111, 0.002, 0.513, 0.016, 0.009, "Grip")
        main.block(sign * 0.258, 0, 0.005, 0.004, 0.202, 0.006, "Console")
        for y in (-0.108, -0.052, 0.052, 0.108):
            main.stud(sign * 0.269, y, 0.0065, 0.0033)
    gear = Part("Pivot_GearHandle", main.at(-0.33, -0.146, 0.043))
    shoulders(main, gear, parent, stovl)
    lighting(main)
    pedestal(Panel(p, -0.491, -0.407, 39), parent)
    # Rolled anti-glare hood, narrowing and falling away under the windscreen.
    rows = []
    for s, h, w in (
        (-0.917, -0.31, 0.205),
        (-0.778, -0.234, 0.248),
        (-0.632, -0.178, 0.281),
        (-0.55, -0.154, 0.291),
        (-0.506, -0.153, 0.294),
        (-0.5, -0.158, 0.294),
    ):
        rows.append(
            [
                (x, h + v, s)
                for x, v in (
                    (w, -0.137),
                    (w, -0.026),
                    (w - 0.004, -0.011),
                    (w - 0.011, -0.004),
                    (w - 0.025, 0),
                    (0, 0.003),
                    (-w + 0.025, 0),
                    (-w + 0.011, -0.004),
                    (-w + 0.004, -0.011),
                    (-w, -0.026),
                    (-w, -0.137),
                    (-w + 0.009, -0.137),
                    (-w + 0.009, -0.026),
                    (-w + 0.013, -0.016),
                    (-w + 0.025, -0.009),
                    (0, -0.006),
                    (w - 0.025, -0.009),
                    (w - 0.013, -0.016),
                    (w - 0.009, -0.026),
                    (w - 0.009, -0.137),
                )
            ]
        )
    p.loft(rows, "Glare")
    p.cable(rows[-1][:11], 0.005, "Grip")
    # Detachable top access panel, its anchor tabs and recessed fasteners.
    cap = Panel(p, -0.152, -0.549, 91)
    cap.block(0, 0, 0.003, 0.392, 0.077, 0.007, "Grip", 0.003)
    cap.block(0, 0, 0.007, 0.371, 0.06, 0.004, "Glare")
    for sign in (-1, 1):
        cap.block(0.164 * sign, 0, 0.009, 0.027, 0.054, 0.006, "Console")
        for y in (-0.016, 0.016):
            cap.stud(0.164 * sign, y, 0.012, 0.004)
        for i in range(4):
            cap.stud(sign * (0.05 + i * 0.032), -0.032, 0.007, 0.002)
    if stovl:
        # Bridge the low forward sill to the coaming. The FlightGear fuselage
        # has two exposed pillars below the bow when its original tub is removed.
        rows = []
        for station, top, width in [
            (-1.014, -0.173, 0.295),
            (-0.948, -0.156, 0.307),
            (-0.816, -0.146, 0.32),
            (-0.635, -0.154, 0.311),
            (-0.584, -0.178, 0.283),
        ]:
            rows.append(
                [
                    (x * width, top + y, station)
                    for x, y in (
                        (1, -0.19),
                        (1, -0.117),
                        (0.83, -0.067),
                        (0.57, -0.024),
                        (0.29, -0.004),
                        (0, 0),
                        (-0.29, -0.004),
                        (-0.57, -0.024),
                        (-0.83, -0.067),
                        (-1, -0.117),
                        (-1, -0.19),
                    )
                ]
            )
        p.loft(rows, "Glare")
        for side in (-1, 1):
            p.box((side * 0.084, -0.159, -0.817), (0.103, 0.025, 0.128), "Console", 0.006)
            for i in range(9):
                p.box(
                    (side * 0.084, -0.146, -0.869 + 0.013 * i),
                    (0.086, 0.003, 0.006),
                    "Gasket",
                    0.0015,
                )


# Sampled lower edges of the two source canopies (half-width, height, station).
B_SILL = [
    (0, -0.186, -1.09),
    (0.2, -0.213, -1.068),
    (0.29, -0.243, -1.042),
    (0.414, -0.314, -0.983),
    (0.521, -0.338, -0.741),
    (0.584, -0.359, -0.535),
    (0.63, -0.378, -0.335),
    (0.667, -0.399, -0.144),
    (0.698, -0.365, 0.216),
    (0.715, -0.348, 0.396),
    (0.747, -0.32, 0.658),
]
C_SILL = [
    (0, -0.47, -1.383),
    (0.117, -0.434, -1.308),
    (0.19, -0.44, -1.271),
    (0.282, -0.491, -1.208),
    (0.359, -0.5, -1.046),
    (0.443, -0.509, -0.787),
    (0.514, -0.517, -0.487),
    (0.545, -0.524, -0.31),
    (0.56, -0.449, -0.013),
    (0.55, -0.357, 0.321),
    (0.525, -0.292, 0.555),
    (0.49, -0.233, 0.788),
    (0.443, -0.161, 1.063),
    (0.399, -0.115, 1.255),
]


def canopy_bow(p):
    # C windscreen cross-section at 300 mm ahead of the eye. The B airframe
    # already supplies its own bow. Sweep the outer flange and the two seals
    # around the transparency along the measured section normals.
    heights = [
        163,
        161,
        160,
        155,
        150,
        143,
        134,
        123,
        110,
        96,
        75,
        52,
        23,
        -9,
        -45,
        -99,
        -153,
        -212,
        -277,
        -342,
        -406,
        -469,
        -534,
    ]
    rows = []
    for i in range(1 - len(heights), len(heights)):
        x, h = 0.025 * i, 0.001 * heights[abs(i)]
        slope = (
            heights[min(len(heights) - 1, abs(i + 1))] - heights[min(len(heights) - 1, abs(i - 1))]
        ) / 50
        length = hypot(1, slope)
        rows.append(
            [
                (x + d * slope / length, h - d / length, -0.3 + z)
                for d, z in (
                    (0.001, -0.02),
                    (0.019, -0.02),
                    (0.024, -0.016),
                    (0.024, 0.016),
                    (0.019, 0.02),
                    (-0.011, 0.02),
                    (-0.014, 0.016),
                    (-0.014, -0.016),
                    (-0.011, -0.02),
                )
            ]
        )
    p.loft(rows, "Grip", reverse=True, smooth=False)
    for k in (2, 3):
        p.cable([row[k] for row in rows], 0.0035, "Gasket")
    for row in rows[1::3]:
        a, b = row[3], row[4]
        x, h, _ = b
        p.tube((x, h, a[2]), (x, h, b[2] + 0.002), 0.0036, "Machined", 10)


def shell(p, stovl):
    edge = B_SILL if stovl else C_SILL
    for side in (-1, 1):
        # Skin the well continuously from the curved pressure seal down to the footwell.
        ribs = []
        for x, h, s in edge:
            w = min(x * 0.9, 0.465)
            ribs.append(
                [
                    (side * u, y, s)
                    for u, y in (
                        (x, h - 0.044),
                        (x, h),
                        (x * 0.976, h + 0.009),
                        (x * 0.935, h - 0.003),
                        (x * 0.923, h - 0.068),
                        (w, min(-0.612, h - 0.089)),
                        (w * 0.98, -0.895),
                        (0, -0.895),
                    )
                ]
            )
        indices = [p.row(rib) for rib in ribs]
        for a, b in zip(indices, indices[1:], strict=False):
            p.bridge(
                a,
                b,
                lambda i: ("Console", "Chassis", "Chassis", "Glare", "Console", "Gasket", "Gasket")[
                    i
                ],
                False,
                reverse=side < 0,
                closed=False,
            )
        p.cable([r[2] for r in ribs], 0.009, "Gasket", 14)
        p.cable([r[3] for r in ribs], 0.004, "Machined")
        if stovl:
            p.cable([(side * (x * 0.941), h + 0.012, s) for x, h, s in edge], 0.014, "Grip", 18)
            p.cable([(side * (x * 0.939), h + 0.024, s) for x, h, s in edge], 0.004, "Glare", 14)
        for a, b in zip(ribs[2:], ribs[3:], strict=False):
            for i in range(4):
                x, h, s = (u + (v - u) * (i + 0.5) / 4 for u, v in zip(a[3], b[3], strict=True))
                p.tube((x, h - 0.03, s), (x - side * 0.007, h - 0.03, s), 0.005, "Machined", 8)
        # Raised side consoles with inset switch panels, guarded toggles and vent louvers.
        x = side * 0.354
        p.box((x, -0.738, -0.041), (0.215, 0.3, 0.868), "Casting", 0.022)
        for s, length in ((-0.38, 0.154), (-0.105, 0.377), (0.235, 0.28)):
            p.box((x, -0.586, s), (0.191, 0.02, length), "Gasket", 0.006)
            p.box((x, -0.575, s), (0.183, 0.008, length - 0.008), "Console", 0.003)
            for dx in (-0.082, 0.082):
                for ds in (-1, 1):
                    p.tube(
                        (x + dx, -0.571, s + ds * (length / 2 - 0.014)),
                        (x + dx, -0.568, s + ds * (length / 2 - 0.014)),
                        0.004,
                        "Machined",
                        8,
                    )
        for i in range(9):
            p.box((x, -0.571, -0.42 + i * 0.011), (0.127, 0.006, 0.006), "Gasket", 0.002)
        for j in range(3):
            for k in range(3):
                u, s = x + (j - 1) * 0.049, 0.167 + k * 0.057
                p.tube((u, -0.571, s), (u, -0.562, s), 0.014, "Gasket", 8)
                p.tube((u, -0.562, s), (u, -0.558, s), 0.01, "Machined", 6)
                p.tube((u, -0.558, s), (u, -0.539, s - 0.009), 0.004, "Ivory", 8)
        # Looms and strain relief clips down the side of the footwell.
        for offset in range(4):
            u = side * (0.235 + 0.009 * offset)
            p.cable(
                [
                    (u, -0.389, -0.549),
                    (u, -0.447, -0.602),
                    (u, -0.715, -0.631),
                    (u, -0.818, -0.589),
                ],
                0.004,
                "Guard" if offset == 1 else "Grip",
            )
        for y in (-0.51, -0.562, -0.646):
            p.box(
                (side * 0.248, y, -0.61 - (-y - 0.51) * 0.11), (0.041, 0.009, 0.012), "Satin", 0.003
            )
        # Adjustable pedals and heel rails.
        u = side * 0.157
        p.box((u, -0.8, -0.682), (0.147, 0.15, 0.026), "Casting", 0.008, -0.38)
        for i in range(6):
            p.box(
                (u, -0.855 + i * 0.02, -0.64 - i * 0.008),
                (0.126, 0.009, 0.01),
                "Grip",
                0.003,
                -0.38,
            )
        for t in (-1, 1):
            p.tube(
                (u + 0.054 * t, -0.866, -0.76), (u + 0.054 * t, -0.866, -0.348), 0.011, "Chassis"
            )
    p.box((0, -0.682, -0.793), (0.65, 0.445, 0.073), "Gasket", 0.019)
    p.box((0, -0.64, 0.498), (0.897, 0.53, 0.153), "Console", 0.028)
    # Avionics shelf under the aft canopy.
    if not stovl:
        canopy_bow(p)
        p.box((0, -0.343, 0.874), (0.785, 0.131, 0.87), "Glare", 0.013, -0.19)
        for side in (-1, 1):
            p.box((side * 0.164, -0.193, 0.999), (0.255, 0.156, 0.359), "Chassis", 0.018)


def seat(p):
    p.box((0, -0.779, 0.006), (0.47, 0.187, 0.507), "Chassis", 0.027)
    p.box((0, -0.693, 0.007), (0.435, 0.119, 0.431), "Seat", 0.042)
    p.box((0, -0.372, 0.269), (0.437, 0.748, 0.134), "Chassis", 0.025, 0.236)
    p.box((0, -0.35, 0.178), (0.393, 0.617, 0.109), "Seat", 0.039, 0.236)
    p.box((0, 0.041, 0.327), (0.288, 0.242, 0.215), "Grip", 0.036, 0.12)
    p.box((0, 0.053, 0.222), (0.236, 0.173, 0.06), "Seat", 0.022, 0.12)
    for side in (-1, 1):
        x = side * 0.21
        p.box((x, -0.654, 0.022), (0.049, 0.109, 0.436), "Grip", 0.014)
        p.box((side * 0.112, -0.351, 0.11), (0.052, 0.587, 0.015), "Harness", 0.004, 0.236)
        p.box((side * 0.112, -0.334, 0.106), (0.067, 0.061, 0.028), "Machined", 0.006, 0.236)
        p.tube((x, -0.644, 0.276), (x, 0.109, 0.422), 0.017, "Machined")
    p.box((0, -0.634, -0.221), (0.087, 0.044, 0.055), "Gasket", 0.009)
    loop = [
        (0.049 * cos(i * TAU / 52), -0.57 + 0.075 * sin(i * TAU / 52), -0.217) for i in range(53)
    ]
    for i, (a, b) in enumerate(zip(loop, loop[1:], strict=False)):
        p.tube(a, b, 0.008, "Gasket" if i % 2 else "Caution", 12)


def controls(p, parent):
    # Throttle carriage constrained to a straight fore/aft slide.
    p.box((-0.357, -0.559, -0.133), (0.115, 0.033, 0.298), "Gasket", 0.01)
    for side in (-1, 1):
        x = -0.357 + side * 0.035
        p.tube((x, -0.54, -0.268), (x, -0.54, -0.005), 0.006, "Machined")
    throttle = Part("Pivot_Throttle", (-0.357, -0.54, -0.057))
    throttle.box(throttle.pivot, (0.104, 0.039, 0.091), "Console", 0.01)
    throttle.box((-0.357, -0.49, -0.057), (0.048, 0.109, 0.063), "Chassis", 0.014)
    throttle.box((-0.357, -0.426, -0.067), (0.138, 0.083, 0.089), "Grip", 0.032, 0.19)
    throttle.box((-0.402, -0.4, -0.082), (0.068, 0.086, 0.071), "Grip", 0.022, 0.3)
    for i in range(3):
        x = -0.421 + i * 0.018
        throttle.tube((x, -0.387, -0.062), (x, -0.387, -0.04), 0.007, "Ivory", 12)
    throttle.tube((-0.3, -0.416, -0.065), (-0.278, -0.416, -0.065), 0.013, "Machined", 12)
    for i in range(11):
        z = -0.207 + i * 0.015
        p.box((-0.285, -0.57, z), (0.018 if i % 5 == 0 else 0.01, 0.0015, 0.002), "Ivory", 0)
    track = Panel(p, -0.57, -0.133, 90)
    track.legend(-0.285, 0.095, 0.001, "MAX", 0.009)
    track.legend(-0.285, -0.094, 0.001, "IDLE", 0.009)
    for i in range(7):
        throttle.tube(
            (-0.369 + i * 0.01, -0.385, -0.079),
            (-0.369 + i * 0.01, -0.385, -0.049),
            0.002,
            "Console",
            8,
        )
    for r, y, mat in ((0.014, -0.357, "Chassis"), (0.009, -0.353, "Grip")):
        throttle.tube((-0.401, -0.365, -0.081), (-0.401, y, -0.081), r, mat, 16)
    throttle.build(parent)

    stick = Part("Pivot_Stick", (0.355, -0.497, -0.206))
    p.box((0.355, -0.54, -0.206), (0.152, 0.082, 0.148), "Console", 0.017)
    p.box((0.355, -0.529, -0.027), (0.123, 0.069, 0.203), "Grip", 0.023, 0.11)
    for i in range(5):
        y = -0.504 + 0.008 * i
        p.tube(
            (0.355, y, -0.206),
            (0.355, y + 0.009, -0.206),
            0.044 - i * 0.005,
            "Gasket",
            24,
            0.035 - i * 0.005,
        )
    rings = []
    for h, s, rx, rz in (
        (-0.49, -0.206, 0.014, 0.014),
        (-0.46, -0.206, 0.017, 0.017),
        (-0.45, -0.206, 0.031, 0.032),
        (-0.433, -0.207, 0.024, 0.027),
        (-0.401, -0.215, 0.019, 0.021),
        (-0.363, -0.22, 0.024, 0.028),
        (-0.349, -0.211, 0.036, 0.034),
        (-0.313, -0.204, 0.038, 0.031),
        (-0.305, -0.206, 0.03, 0.024),
    ):
        rings.append(
            [(0.355 + rx * cos(i * TAU / 24), h, s - rz * sin(i * TAU / 24)) for i in range(24)]
        )
    stick.loft(rings, "Grip")
    for i, (x, h) in enumerate(((0.336, -0.331), (0.36, -0.32), (0.377, -0.343))):
        stick.tube((x, h, -0.191), (x, h, -0.168), 0.011, "Chassis", 16)
        stick.tube(
            (x, h, -0.168), (x, h, -0.16), 0.008, "Guard" if i == 0 else "Machined", 10, 0.01
        )
    stick.box((0.355, -0.365, -0.248), (0.024, 0.039, 0.012), "Machined", 0.004, 0.49)
    for x, z in ((0.303, -0.255), (0.407, -0.255), (0.303, -0.157), (0.407, -0.157)):
        p.tube((x, -0.501, z), (x, -0.496, z), 0.005, "Machined", 8)
        p.tube((x, -0.496, z), (x, -0.495, z), 0.0025, "Gasket", 6)
    p.tube((0.355, -0.499, -0.206), (0.355, -0.493, -0.206), 0.049, "Machined", 24)
    for x, z, r in ((0.34, -0.203, 0.011), (0.367, -0.207, 0.009)):
        stick.tube((x, -0.31, z), (x, -0.302, z), r + 0.003, "Gasket", 16)
        stick.tube((x, -0.302, z), (x, -0.296, z), r, "Chassis", 12, r * 1.13)
        stick.tube((x, -0.296, z), (x, -0.294, z), r * 0.8, "Machined", 12)
        stick.box((x, -0.293, z), (r * 1.6, 0.002, 0.002), "Grip", 0)
        stick.box((x, -0.293, z), (0.002, 0.002, r * 1.6), "Grip", 0)
    # A sheathed harness at the grip heel and serrated thumb wheels.
    for i in range(7):
        stick.box((0.36, -0.326 + i * 0.002, -0.158), (0.013, 0.0009, 0.003), "Grip", 0.0003)
    stick.tube((0.348, -0.348, -0.188), (0.348, -0.348, -0.169), 0.01, "Gasket", 20)
    stick.tube((0.348, -0.348, -0.169), (0.348, -0.348, -0.165), 0.008, "Grip", 20)
    stick.cable(
        [
            (0.362, -0.443, -0.188),
            (0.37, -0.45, -0.162),
            (0.378, -0.471, -0.149),
            (0.381, -0.501, -0.148),
        ],
        0.004,
        "Grip",
    )
    stick.build(parent)


def build_cockpit(airframe, eye, stovl):
    cockpit = group("Cockpit", 0, parent=airframe)
    cockpit.location = eye.location
    p = Part("CockpitTub")
    shell(p, stovl)
    seat(p)
    controls(p, cockpit)
    instrument_panel(p, cockpit, stovl)
    p.build(cockpit)
    bpy.context.view_layer.update()
    bake([o for o in cockpit.children if o.name not in {"PCD", "SFD"}], 0.105, 0.82, 24)
