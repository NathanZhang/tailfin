"""Tileable material fields. All channels are authored in linear space."""

import bpy
import numpy as np


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Field:
    def __init__(self, size, seed):
        self.size = size
        self.rng = np.random.default_rng(seed)
        self.y, self.x = np.mgrid[0:size, 0:size].astype(np.float32) / size

    def noise(self, sx, sy=None, *, x=None, y=None):
        sy = sy or sx
        a = (x if x is not None else self.x) * sx
        b = (y if y is not None else self.y) * sy
        i = np.floor(a).astype(np.int32)
        j = np.floor(b).astype(np.int32)
        u = smooth(0, 1, a - i)
        v = smooth(0, 1, b - j)
        lattice = self.rng.uniform(-1, 1, (sy, sx)).astype(np.float32)
        return (lattice[j % sy, i % sx] * (1 - u) + lattice[j % sy, (i + 1) % sx] * u) * (1 - v) + (
            lattice[(j + 1) % sy, i % sx] * (1 - u) + lattice[(j + 1) % sy, (i + 1) % sx] * u
        ) * v

    def cells(self, x, y, n, m, jitter=0.67):
        """Return the first two distances and an independent per-cell pigment."""
        x, y = x * n, y * m
        i, j = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
        lut = self.rng.uniform(-0.5, 0.5, (m, n, 3)).astype(np.float32)
        nearest = next_nearest = 4.0
        pigment = 0
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                a, b = i + di, j + dj
                vals = lut[b % m, a % n]
                ax = x - a - 0.5 - jitter * vals[:, :, 0] - (b % 2) * 0.34
                by = y - b - 0.5 - jitter * vals[:, :, 1]
                d = ax * ax + by * by
                pigment = np.where(d < nearest, vals[:, :, 2], pigment)
                next_nearest = np.minimum(next_nearest, np.maximum(d, nearest))
                nearest = np.minimum(nearest, d)
        return np.sqrt(nearest), np.sqrt(next_nearest), pigment


def pbr(surfaces, label, albedo, height, strength, roughness, *, uv_layer=None):
    red = (np.roll(height, 1, 1) - np.roll(height, -1, 1)) * strength
    green = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * strength
    if albedo is not None and albedo.ndim == 2:
        albedo = albedo[:, :, None] * np.ones(3)
    normal = np.stack((red, green, np.ones_like(height)), axis=-1)
    normal = normal / np.linalg.norm(normal, axis=2, keepdims=True) * 0.5 + 0.5
    size = len(height)

    def packed(suffix, data, linear=True):
        image = bpy.data.images.new(
            label + " " + suffix, width=size, height=size, alpha=False, float_buffer=False
        )
        image.colorspace_settings.name = "Non-Color" if linear else "sRGB"
        rgba = np.ones((size, size, 4), np.float32)
        rgba[:, :, :3] = np.clip(data, 0, 1)
        image.pixels.foreach_set(rgba.ravel())
        image.update()
        image.pack()
        return image

    dye = packed("pigment", albedo, False) if albedo is not None else None
    relief = packed("relief", normal)
    response = packed("wear", roughness[:, :, None]) if roughness is not None else None
    for surface in surfaces:
        tree = surface.material.node_tree
        bsdf = tree.nodes.get("Principled BSDF")

        def texture(image, y, tree=tree):
            node = tree.nodes.new("ShaderNodeTexImage")
            node.location = (-950, y)
            node.image = image
            if uv_layer:
                uv = tree.nodes.new("ShaderNodeUVMap")
                uv.uv_map = uv_layer
                tree.links.new(uv.outputs["UV"], node.inputs["Vector"])
            return node.outputs["Color"]

        bump = tree.nodes.new("ShaderNodeNormalMap")
        bump.location = (-542, -506)
        if dye:
            tree.links.new(texture(dye, 440), bsdf.inputs["Base Color"])
        tree.links.new(texture(relief, -506), bump.inputs["Color"])
        tree.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        if response:
            tree.links.new(texture(response, 0), bsdf.inputs["Roughness"])
