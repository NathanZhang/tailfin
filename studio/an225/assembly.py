"""Body stations measured from each vehicle's own nose, in metres."""

from math import copysign, cos, hypot, pi, sin

from _shared.airframe import AirframePart

PALETTE = {
    "Skin": ("f1f1ef", 0.38, 0.13),
    "Wings": ("e1e4e3", 0.43, 0.16),
    "Stabilizer": ("e3e6e4", 0.42, 0.15),
    "Fins": ("ebece8", 0.42, 0.14),
    "Nacelles": ("e9eae4", 0.34, 0.16),
    "Enamel": ("e0e3e1", 0.42, 0.19),
    "Fairing": ("c2c6c7", 0.53, 0.22),
    "Seals": ("252830", 0.62, 0.21),
    "Recess": ("12151a", 0.79, 0.11),
    "Oxide": ("727678", 0.48, 0.64),
    "Steel": ("9ea4a6", 0.29, 0.83),
    "Chrome": ("d6d8d4", 0.19, 0.87),
    "Titanium": ("514d49", 0.45, 0.74),
    "Glass": ("142432", 0.12, 0.45),
    "Mat_NavRed": ("ff0e05", 0.25, 0.12),
    "Mat_NavGreen": ("06ee83", 0.25, 0.15),
    "Mat_NavWhite": ("edfaff", 0.23, 0.17),
    "Mat_LandingBeam": ("ffebd6", 0.21, 0.1),
    "Beacon": ("fa150a", 0.23, 0.08),
    "Rubber": ("424140", 0.71, 0.018),
    "Hub": ("b2aba1", 0.487, 0.456),
    "Thermal": ("e6e2d4", 0.77, 0.03),
    "Delta": ("e2ded3", 0.71, 0.05),
    "Rudder": ("ede6da", 0.72, 0.04),
    "Carbon": ("26282b", 0.81, 0.037),
    "Belly": ("c5c9c9", 0.78, 0.046),
    "Blanket": ("dedbd4", 0.73, 0.012),
    "Composite": ("666563", 0.61, 0.164),
    "Ceramic": ("c8cccd", 0.62, 0.09),
    "Quartz": ("1c2936", 0.135, 0.59),
    "Bell": ("6b5848", 0.42, 0.82),
    "Core": ("140f0b", 0.63, 0.21),
    "Panel": ("6792a2", 0.54, 0.14),
    "Vinyl": ("1a2229", 0.58, 0.11),
    "Liner": ("c3c8c6", 0.68, 0.06),
    "Yoke": ("e5dfca", 0.41, 0.18),
    "Levers": ("ffbd27", 0.39, 0.16),
    "Guard": ("a32314", 0.47, 0.28),
    "Gauges": ("e3e9ed", 0.53, 0.06),
    "Placards": ("e9ebdf", 0.66, 0.09),
    "Stencils": ("e9ebdf", 0.59, 0.04),
    "Seat": ("3f5372", 0.77, 0.0),
}
SIDES = ((-1, "L"), (1, "R"))


class Mriya(AirframePart):
    centre = 42.0
    palette = PALETTE


class Buran(AirframePart):
    centre = 18.185
    palette = PALETTE

    def face(self, indices, mat, smooth=True, uv=None, reverse=False):
        if mat == "Belly":
            uv = [(0.5 + self.vertices[i][0] / 24.4, 1 - self.vertices[i][2] / 34) for i in indices]
        if mat == "Blanket":
            points = [self.vertices[i] for i in indices]
            spans = [max(a) - min(a) for a in zip(*points, strict=True)]
            axis = spans.index(min(spans))
            uv = [tuple(q / 3.78 for j, q in enumerate(p) if j != axis) for p in points]
        super().face(indices, mat, smooth, uv, reverse)


SADDLE = (0.0, 6.13, 15.55 + Buran.centre)


def sheet(part, pts, mat, reverse=False, uv=None):
    part.face(part.row(pts), mat, smooth=False, reverse=reverse, uv=uv)


def skin_uv(length, height, mid=0):
    def uv(verts):
        port = sum(x for x, _, _ in verts) < 0
        return [
            (
                s / length if port else 1 - s / length,
                (0.75 if port else 0.25) + (y - mid) / (2 * height),
            )
            for _, y, s in verts
        ]

    return uv


def lathe(part, center, profile, finish, n=40, axis=2, mapper=None, reverse=False):
    """Closed or hollow turning with individually finished stretches."""
    x, y, s = center
    rings = []
    for along, rad in profile:
        row = []
        for j in range(n):
            a = cos(j * 2 * pi / n) * rad
            b = sin(j * 2 * pi / n) * rad
            row.append((x + a, y + b, s + along) if axis == 2 else (x + along, y + a, s + b))
        rings.append(row)
    if isinstance(finish, (tuple, list)):
        assert len(finish) == len(profile) - 1
        material = finish.__getitem__
    else:
        material = finish
    return part.loft(rings, material, reverse=reverse, cap=False, mapper=mapper)


def seam(part, points, radius, mat="Seals", sides=6):
    for a, b in zip(points, points[1:], strict=False):
        part.tube(a, b, radius, mat, sides)


def glazing(part, side, glass, finish="Glass"):
    reveal = 0.089 if finish == "Quartz" else 0.052
    frame = "Carbon" if finish == "Quartz" else "Oxide"
    edges = (0, 0.02, 0.06, 0.13, 0.27, 0.45, 0.55, 0.73, 0.87, 0.94, 0.98, 1)
    for pad, inset, mat in [(0, 0, frame), (0.009, 0.021, "Seals"), (0.017, reveal, finish)]:
        prev = None
        for a in edges:
            points = []
            for b in edges:
                x, y = a - 0.5, b - 0.5
                dx = max(0, abs(x) - 0.439)
                dy = max(0, abs(y) - 0.439)
                if dx and dy:
                    cut = max(0, 1 - 0.061 / hypot(dx, dy))
                    x -= copysign(dx * cut, x)
                    y -= copysign(dy * cut, y)
                points.append(glass(0.5 + x * (1 - inset * 2), 0.5 + y * (1 - inset * 2), pad))
            row = part.row(points)
            if prev:
                part.bridge(prev, row, mat, reverse=side < 0, closed=False)
            prev = row
