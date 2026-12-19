"""Stationary electrical panels, switch guards and moving undercarriage control."""

from math import cos, radians, sin

from _shared.airframe import TAU


def disc(panel, x, y, z, radius, depth, finish, sides=24, taper=1):
    panel.part.tube(
        panel.at(x, y, z), panel.at(x, y, z + depth), radius, finish, sides, radius * taper
    )


def screws(panel, x, y, z, w, h, radius=0.0034):
    for side in (-1, 1):
        for end in (-1, 1):
            u, v = x + side * w / 2, y + end * h / 2
            disc(panel, u, v, z, radius * 1.35, 0.00065, "Gasket")
            panel.stud(u, v, z + 0.0006, radius)


def knob(panel, x, y, z, r, angle, material="Satin"):
    disc(panel, x, y, z, r * 1.14, 0.002, "Gasket")
    disc(panel, x, y, z + 0.002, r, 0.011, material)
    disc(panel, x, y, z + 0.013, r, 0.002, material, 24, 0.83)
    for i in range(16):
        a = TAU * i / 16
        disc(panel, x + sin(a) * r, y + cos(a) * r, z + 0.003, 0.0007, 0.01, material, 6)

    def at(d):
        return panel.at(x + d * sin(angle), y + d * cos(angle), z + 0.015)

    panel.part.tube(at(-0.001), at(0.9 * r), 0.001, "Ivory", 8)
    for i in range(-3, 4):
        a = radians(32 * i)
        disc(
            panel, x + sin(a) * (r + 0.003), y + cos(a) * (r + 0.003), z, 0.0008, 0.0006, "Ivory", 6
        )


def toggle(panel, x, y, z, up=1):
    disc(panel, x, y, z, 0.009, 0.002, "Gasket")
    disc(panel, x, y, z + 0.002, 0.007, 0.004, "Machined", 6)
    disc(panel, x, y, z + 0.006, 0.0048, 0.001, "Grip")
    panel.part.tube(
        panel.at(x, y, z + 0.005),
        panel.at(x, y + up * 0.011, z + 0.026),
        0.0023,
        "Machined",
        12,
        0.0036,
    )
    panel.part.ellipsoid(panel.at(x, y + up * 0.011, z + 0.026), (0.0036,) * 3, "Satin")


def stripes(panel, x, y, z, w, h):
    # Intersect diagonal bands with the four edges so the hatching ends at the plate.
    panel.block(x, y, z, w, h, 0.001, "Gasket", 0)
    for i in range(-4, 5):
        low, high = 0.014 * i - 0.0036, 0.014 * i + 0.0036
        polygon = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        for sign, bound in ((1, low), (-1, high)):
            clipped = []
            for a, b in zip(polygon, polygon[1:] + polygon[:1], strict=True):
                start = sign * (a[0] - a[1] - bound)
                end = sign * (b[0] - b[1] - bound)
                if start >= 0:
                    clipped.append(a)
                if (start < 0) != (end < 0):
                    t = start / (start - end)
                    clipped.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            polygon = clipped
        if len(polygon) >= 3:
            points = [panel.at(x + u, y + v, z + 0.0008) for u, v in polygon]
            panel.part.face(panel.part.row(points), "Caution", False)


def lighting(panel):
    y = -0.137
    panel.block(0, y, 0.001, 0.19, 0.06, 0.027, "Gasket", 0.005)
    panel.block(0, y, 0.015, 0.184, 0.055, 0.005, "Console")
    for x, caption in ((-0.076, "BRT"), (-0.019, "VIDEO"), (0.009, "CONT"), (0.074, "BRT")):
        panel.legend(x, y + 0.018, 0.018, caption, 0.0054)
        panel.block(x, y + 0.001, 0.019, 0.012, 0.022, 0.004, "Gasket")
        for side, text in ((1, "+"), (-1, "-")):
            panel.block(x, y + 0.001 + side * 0.005, 0.022, 0.009, 0.01, 0.005, "Satin", 0.001)
            panel.legend(x, y + 0.001 + side * 0.005, 0.025, text, 0.007)
    for x, a in ((-0.048, -0.71), (0.043, 0.39)):
        knob(panel, x, y, 0.018, 0.009, a)
        for side, caption in ((-1, "NIGHT"), (1, "DAY")):
            panel.legend(x + side * 0.012, y + 0.015, 0.018, caption, 0.0049)
    for x, w, caption in ((-0.032, 0.104, "HMD"), (0.056, 0.057, "MFD")):
        panel.legend(x, y - 0.018, 0.018, caption, 0.007)
        for side in (-1, 1):
            panel.block(
                x + side * (w / 4 + 0.005),
                y - 0.018,
                0.018,
                w / 2 - 0.01,
                0.0009,
                0.001,
                "Ivory",
                0,
            )
            panel.block(x + side * w / 2, y - 0.016, 0.018, 0.001, 0.005, 0.001, "Ivory", 0)


def pedestal(panel, parent):
    panel.block(0, -0.061, -0.055, 0.2, 0.244, 0.096, "Casting", 0.012)
    panel.block(0, 0, -0.006, 0.198, 0.12, 0.009, "Casting")
    panel.block(-0.05, 0, -0.001, 0.092, 0.108, 0.007, "Console")
    screws(panel, -0.05, 0, 0.0026, 0.078, 0.094)
    for x, y, caption in ((-0.052, 0.031, "AUX"), (-0.075, 0, "VOL"), (-0.052, -0.03, "COMM")):
        knob(panel, x, y, 0.003, 0.008, -0.4)
        panel.legend(x + 0.017, y, 0.003, caption, 0.0048)
    toggle(panel, -0.028, 0, 0.003, -1)
    panel.legend(-0.028, 0.013, 0.003, "STBY", 0.0055)
    panel.block(0.049, 0, -0.003, 0.097, 0.108, 0.004, "Gasket")
    for side in (-1, 1):
        panel.block(0.049 + side * 0.043, 0, 0.001, 0.009, 0.103, 0.008, "Grip")
        panel.block(0.049, side * 0.046, 0.001, 0.083, 0.015, 0.008, "Grip")
    screws(panel, 0.049, 0, 0.005, 0.085, 0.094, 0.0029)
    panel.screen(parent, "SFD", 0.049, 0.074, 0.074)
    for i, label in enumerate(("BARO", "STD", "BRT")):
        x = 0.023 + 0.018 * i
        panel.block(x, -0.046, 0.006, 0.016, 0.01, 0.005, "Satin", 0.001)
        panel.legend(x, -0.046, 0.009, label, 0.0049)
    knob(panel, 0.081, -0.047, 0.005, 0.008, 0.12, "Grip")
    # Lower access cover and rotatable air outlet.
    panel.block(0, -0.097, -0.003, 0.179, 0.068, 0.01, "Casting")
    screws(panel, 0, -0.097, 0.002, 0.161, 0.052)
    panel.block(-0.064, -0.096, 0.003, 0.017, 0.041, 0.007, "Satin")
    panel.part.ellipsoid(panel.at(-0.064, -0.096, 0.01), (0.006, 0.019, 0.01), "Ivory")
    panel.block(0.013, -0.097, 0.003, 0.115, 0.055, 0.006, "Console")
    for i in range(4):
        for j in range(3):
            panel.block(
                -0.035 + i * 0.017, -0.08 - j * 0.017, 0.007, 0.015, 0.015, 0.003, "Grip", 0.001
            )
    knob(panel, 0.048, -0.085, 0.007, 0.007, 0.62)
    panel.block(0.048, -0.11, 0.008, 0.037, 0.011, 0.004, "Gasket")
    disc(panel, 0, -0.156, -0.008, 0.024, 0.006, "Machined")
    disc(panel, 0, -0.156, -0.002, 0.021, 0.002, "Gasket")
    for i in range(-2, 3):
        panel.block(
            0, -0.156 + 0.007 * i, 0.002, 0.041 - 0.006 * abs(i), 0.002, 0.008, "Satin", 0.0006
        )


def handhold(panel, side):
    # Two bosses and a continuous hollow-section grab rail with radiused elbows.
    p = panel.part

    def at(distance, depth):
        return panel.at(side * (0.31 + 0.69 * distance), 0.038 - 0.724 * distance, depth)

    for d in (0, 0.156):
        p.tube(at(d, 0.028), at(d, 0.037), 0.012, "Grip", 20)
        p.tube(at(d, 0.037), at(d, 0.04), 0.009, "Machined", 20)
    centerline = [at(0, 0.04)]
    for i in range(9):
        angle = i * TAU / 32
        centerline.append(at(0.016 * (1 - cos(angle)), 0.061 + 0.016 * sin(angle)))
    for i in range(9):
        angle = i * TAU / 32
        centerline.append(at(0.14 + 0.016 * sin(angle), 0.061 + 0.016 * cos(angle)))
    centerline.append(at(0.156, 0.04))
    p.cable(centerline, 0.007, "Grip", 18)
    for point in centerline[1:-1]:
        p.ellipsoid(point, (0.007,) * 3, "Grip", 12, 6)
    for d in (0.018, 0.135):
        p.tube(at(d, 0.077), at(d + 0.003, 0.077), 0.0075, "Console", 20)


def shoulders(panel, gear, parent, stovl):
    p = panel.part
    for side in (-1, 1):
        rows = []
        for x, top, bottom in (
            (0.245, 0.07, -0.14),
            (0.278, 0.11, -0.174),
            (0.292, 0.088, -0.232),
            (0.304, 0.061, -0.352),
            (0.369, -0.003, -0.352),
            (0.44, -0.084, -0.349),
            (0.457, -0.131, -0.342),
        ):
            front = 0.032 if x > 0.28 else -0.023
            rows.append(
                [
                    panel.at(side * x, y, z)
                    for y, z in (
                        (top, -0.119),
                        (top, front - 0.006),
                        (top - 0.006, front),
                        (bottom, front),
                        (bottom, -0.119),
                    )
                ]
            )
        p.loft(rows, "Casting", reverse=side < 0, smooth=False)
        p.cable([row[1] for row in rows[2:]], 0.0045, "Grip")
        handhold(panel, side)
        # Overlapping stepped switch plates, separated from the bare cast shoulder.
        for x, y, w, h in ((0.33, -0.162, 0.061, 0.31), (0.407, -0.214, 0.057, 0.197)):
            panel.block(side * x, y, 0.033, w + 0.004, h + 0.004, 0.005, "Gasket")
            panel.block(side * x, y, 0.037, w, h, 0.005, "Console")
            screws(panel, side * x, y, 0.04, w - 0.012, h - 0.014)
        screws(panel, side * 0.33, -0.164, 0.04, 0.049, 0.134)
        for i in range(3):
            x = side * (0.255 + 0.009 * i)
            p.cable(
                [
                    panel.at(x, -0.12, -0.033),
                    panel.at(x, -0.162, -0.061),
                    panel.at(x, -0.191, -0.069),
                    panel.at(x, -0.335, -0.138),
                    panel.at(x, -0.422, -0.246),
                ],
                0.004,
                "Guard" if i == 1 else "Grip",
            )
        # Recessed hood fixtures under the rolled lip.
        for v in (0.087, 0.021):
            x = side * 0.272
            disc(panel, x, v, 0.005, 0.011, 0.017, "Grip")
            disc(panel, x, v, 0.022, 0.009, 0.004, "Machined", 24, 0.85)
            disc(panel, x, v, 0.026, 0.0062, 0.002, "Gasket")
            disc(panel, x, v, 0.028, 0.0036, 0.001, "Machined")
    for x, text in ((-0.33, "CONVERSION" if stovl else "HOOK"), (0.33, "BACKUP")):
        panel.legend(x, -0.028, 0.04, text, 0.006)
        panel.block(x, -0.047, 0.042, 0.024, 0.025, 0.007, "Gasket")
        panel.block(x, -0.047, 0.047, 0.019, 0.02, 0.008, "Grip")
    if stovl:
        panel.legend(-0.33, -0.047, 0.052, "CV", 0.009)
    panel.legend(0.33, -0.084, 0.04, "AUTO RECOVER", 0.0055)
    stripes(panel, 0.33, -0.145, 0.041, 0.045, 0.071)
    panel.block(0.33, -0.138, 0.043, 0.027, 0.054, 0.004, "Grip")
    toggle(panel, 0.33, -0.148, 0.046, 1)
    p.tube(panel.at(0.313, -0.118, 0.05), panel.at(0.347, -0.118, 0.05), 0.005, "Machined")
    for side in (-1, 1):
        x = 0.33 + side * 0.012
        p.tube(panel.at(x, -0.118, 0.052), panel.at(x, -0.139, 0.079), 0.0045, "Guard")
    panel.block(0.33, -0.14, 0.079, 0.033, 0.012, 0.014, "Guard", 0.004)
    panel.legend(0.33, -0.2, 0.04, "RESET", 0.006)
    panel.block(0.33, -0.213, 0.042, 0.014, 0.011, 0.007, "Grip")
    for i in range(2):
        y = -0.164 - i * 0.073
        if i == 0:
            stripes(panel, 0.407, y, 0.041, 0.044, 0.048)
            panel.block(0.407, y, 0.042, 0.025, 0.027, 0.002, "Grip")
        toggle(panel, 0.407, y, 0.044, -1)
        panel.legend(0.407, y + 0.03, 0.04, ("EMER", "NORM")[i], 0.006)
    stripes(panel, -0.407, -0.167, 0.041, 0.046, 0.045)
    knob(panel, -0.407, -0.167, 0.043, 0.018, -0.5)
    disc(panel, -0.407, -0.167, 0.059, 0.012, 0.001, "Gasket")
    stripes(panel, -0.407, -0.167, 0.061, 0.015, 0.015)
    panel.legend(-0.407, -0.132, 0.04, "JETTISON", 0.0056)
    panel.legend(-0.407, -0.211, 0.04, "STORES", 0.0056)
    panel.block(-0.407, -0.224, 0.041, 0.029, 0.013, 0.004, "Gasket")
    for i, mat in enumerate(("Lens", "Grip", "Caution")):
        disc(panel, -0.416 + i * 0.009, -0.224, 0.043, 0.003, 0.001, mat)
    toggle(panel, -0.407, -0.262, 0.04, -1)
    # Gear lever and emergency extension cage.
    panel.block(-0.33, -0.146, 0.042, 0.021, 0.105, 0.005, "Gasket")
    for side in (-1, 1):
        panel.block(-0.33 + side * 0.011, -0.146, 0.044, 0.002, 0.101, 0.005, "Chassis")
    panel.legend(-0.33, -0.084, 0.04, "LDG GEAR", 0.0065)
    for text, y in (("UP", -0.107), ("DN", -0.187)):
        panel.legend(-0.312, y, 0.04, text, 0.006)
    panel.legend(-0.33, -0.216, 0.04, "ALT GEAR", 0.0055)
    panel.legend(-0.33, -0.223, 0.04, "EXTENSION", 0.0055)
    panel.block(-0.33, -0.244, 0.042, 0.024, 0.027, 0.003, "Gasket")
    for side in (-1, 1):
        panel.block(-0.33 + side * 0.01, -0.244, 0.05, 0.002, 0.024, 0.016, "Guard", 0.0007)
        panel.block(-0.33, -0.244 + side * 0.012, 0.05, 0.022, 0.002, 0.016, "Guard", 0.0007)
    toggle(panel, -0.33, -0.284, 0.04, -1)
    x, h, s = gear.pivot
    gear.tube((x, h, s), (x, h, s + 0.069), 0.005, "Machined", 12, 0.007)
    for r, w, mat in (
        (0.022, 0.011, "Grip"),
        (0.016, 0.012, "Gasket"),
        (0.013, 0.013, "Satin"),
        (0.01, 0.014, "Lens"),
    ):
        gear.tube((x - w, h, s + 0.069), (x + w, h, s + 0.069), r, mat, 32)
    gear.build(parent)
