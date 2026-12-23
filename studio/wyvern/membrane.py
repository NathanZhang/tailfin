"""Wing panels. Tapered vascular trees run from the fingers into the collagen sheets."""

import numpy as np
from _shared.patina import Field, pbr, smooth


def trace(image, a, b, radius, weight):
    size = len(image)
    pad = radius + 1.5
    x0 = max(0, int(min(a[0], b[0]) - pad))
    x1 = min(size, int(max(a[0], b[0]) + pad) + 1)
    y0 = max(0, int(min(a[1], b[1]) - pad))
    y1 = min(size, int(max(a[1], b[1]) + pad) + 1)
    if x0 >= x1 or y0 >= y1:
        return
    dx, dy = b - a
    y, x = np.ogrid[y0:y1, x0:x1]
    u = np.clip(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy + 1e-5), 0, 1)
    dist = np.hypot(x - a[0] - dx * u, y - a[1] - dy * u)
    patch = image[y0:y1, x0:x1]
    np.maximum(patch, weight * smooth(radius + 0.72, max(0, radius - 0.86), dist), out=patch)


def vessels(f):
    size = f.size
    rng = f.rng
    vessels = np.zeros_like(f.x)
    scars = np.zeros_like(f.x)

    def branch(point, heading, length, radius, depth):
        count = max(4, int(length / 8))
        angle = heading
        children = set(rng.integers(max(1, int(count * 0.22)), count, size=depth * 2))
        side = rng.choice([-1, 1])
        for i in range(count):
            fraction = 1 - i / count
            angle += rng.normal(0, 0.102) - 0.15 * (angle - heading)
            end = point + length / count * np.array([np.sin(angle), np.cos(angle)])
            thickness = radius * (0.18 + 0.82 * fraction**0.78)
            trace(
                vessels,
                point,
                end,
                thickness,
                min(1, 0.36 + thickness * 0.45) * min(1, 4 * fraction),
            )
            if i in children:
                side = -side
                branch(
                    end,
                    angle + side * rng.uniform(0.38, 0.86),
                    length * rng.uniform(0.19, 0.44) * fraction**0.52,
                    max(0.18, thickness * rng.uniform(0.35, 0.67)),
                    depth - 1,
                )
            point = end

    for side in [-1, 1]:
        for i in range(8):
            y = 0.035 + 0.11 * i + rng.uniform(-0.04, 0.04)
            x = 0.5 + side * 0.487
            length = rng.uniform(0.22, 0.54) * (1 - 0.26 * y)
            branch(
                np.array([x, y]) * size,
                -side * rng.uniform(0.47, 1.14),
                size * length,
                rng.uniform(0.0015, 0.0036) * size * (1 - 0.45 * y),
                3 if i % 3 == 1 else 2,
            )
    for _ in range(22):
        p = rng.uniform(0.045, 0.953, size=2) * size
        a = rng.uniform(-2.42, 2.42)
        direction = np.array([np.sin(a), np.cos(a)])
        width = rng.uniform(0.6, 1.8)
        stride = rng.uniform(2.5, 11)
        for j in range(11):
            q = p + direction * stride + rng.normal(0, 1.54, size=2)
            trace(scars, p, q, width * (0.15 + 0.85 * np.sin(0.314 * j)), 0.87)
            p = q
    return vessels, scars


def panel(seed):
    f = Field(896, seed)
    veins, healed = vessels(f)
    s, t = f.x, f.y
    big = f.noise(6, 5)
    haze = f.noise(18, 24)
    middles = f.noise(36, 37)
    grain = f.noise(238, 189)
    pores = f.noise(392, 432)
    drift = 0.031 * f.noise(5, 6) + 0.0046 * f.noise(17, 13) + 0.0015 * middles + 0.0006 * grain
    x = s + drift + 0.051 * np.sin(t * 7 + 3 * s) * np.sin(np.pi * s)
    y = t + 0.023 * f.noise(6, 4) + 0.003 * f.noise(25, 13)
    axial = f.noise(247, 21, x=x, y=y) + 0.43 * f.noise(467, 61, x=x, y=y)
    ribs = f.noise(37, 6, x=x, y=y) + 0.41 * f.noise(79, 9, x=x, y=y)
    cross = f.noise(28, 118, x=x, y=y)
    muscle = f.noise(16, 8, x=x, y=y)
    lines = np.cos((63 * x + 1.67 * t + muscle * 0.8) * np.pi * 2)
    tissue = big * 0.203 + haze * 0.162 + middles * 0.106 + pores * 0.091 + grain * 0.086
    pigment = 0.79 + tissue + 0.071 * ribs + 0.062 * axial + 0.047 * muscle
    halo = (
        np.roll(veins, 2, 0) + np.roll(veins, -2, 0) + np.roll(veins, 2, 1) + np.roll(veins, -2, 1)
    ) * 0.25
    blood = 0.71 * veins + 0.29 * halo
    mottled = smooth(0.57, 0.93, 0.42 * big + 0.73 * haze + 0.32 * middles + 0.27 * grain)
    red = pigment + 0.043 - 0.414 * blood + 0.137 * healed - 0.22 * mottled
    green = (
        pigment
        - 0.078
        + 0.076 * big
        + 0.06 * haze
        - 0.504 * blood
        + 0.183 * healed
        - 0.179 * mottled
    )
    blue = pigment - 0.132 + 0.062 * grain - 0.367 * blood + 0.194 * healed - 0.136 * mottled
    height = (
        0.149 * veins + 0.086 * halo + 0.122 * ribs + 0.054 * muscle + 0.034 * axial + 0.019 * cross
    )
    height += 0.009 * lines + 0.014 * grain + 0.012 * pores - 0.091 * healed
    rough = 0.675 + 0.072 * grain + 0.11 * muscle - 0.104 * blood - 0.111 * healed + 0.053 * middles
    return np.stack([red, green, blue], axis=-1), height, rough


def wing(drake):
    parts = [panel(seed) for seed in (34, 217, 85, 1095)]

    def atlas(channel):
        lower, upper = (
            np.concatenate([parts[i][channel], parts[i + 1][channel]], axis=1) for i in (0, 2)
        )
        return np.concatenate([lower, upper], axis=0)

    pbr([drake.membrane], "Flight membrane", atlas(0), atlas(1), 1.16, atlas(2))
