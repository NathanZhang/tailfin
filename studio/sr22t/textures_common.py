"""Shared procedural texture helpers and SDF vector typography for `tailfin`."""

from __future__ import annotations

import numpy as np
from _shared.materials import save_webp_u8
from coords import smoothstep


def save_webp(
    arr_u8: np.ndarray,
    out_path: str,
    quality: int = 90,
    flip_v: bool = True,
    exact: bool = False,
) -> None:
    """Save bottom-up (V=0 at row 0) NumPy RGB/RGBA array as WebP via cwebp."""
    save_webp_u8(
        arr_u8,
        out_path,
        quality=quality,
        flip_v=flip_v,
        exact=exact,
        method=6,
        sharp_yuv=True,
    )


def downsample_2x(arr: np.ndarray) -> np.ndarray:
    if arr.ndim == 2:
        h, w = arr.shape
        return 0.25 * (
            arr[0:h:2, 0:w:2] + arr[1:h:2, 0:w:2] + arr[0:h:2, 1:w:2] + arr[1:h:2, 1:w:2]
        )
    h, w, c = arr.shape
    return 0.25 * (
        arr[0:h:2, 0:w:2, :] + arr[1:h:2, 0:w:2, :] + arr[0:h:2, 1:w:2, :] + arr[1:h:2, 1:w:2, :]
    )


def height_to_normal_u8(h: np.ndarray, strength: float = 3.0) -> np.ndarray:
    def s(dy: int, dx: int) -> np.ndarray:
        return np.roll(np.roll(h, dy, axis=0), dx, axis=1)

    gx = (s(1, -1) + 2.0 * s(0, -1) + s(-1, -1)) - (s(1, 1) + 2.0 * s(0, 1) + s(-1, 1))
    gy = (s(-1, 1) + 2.0 * s(-1, 0) + s(-1, -1)) - (s(1, 1) + 2.0 * s(1, 0) + s(1, -1))
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(h)
    inv_l = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    out = np.stack(
        [
            np.clip(nx * inv_l * 0.5 + 0.5, 0.0, 1.0) * 255.0,
            np.clip(ny * inv_l * 0.5 + 0.5, 0.0, 1.0) * 255.0,
            np.clip(nz * inv_l * 0.5 + 0.5, 0.0, 1.0) * 255.0,
        ],
        axis=-1,
    )
    return out.astype(np.uint8)


VECTOR_GLYPHS: dict[str, list[tuple[float, float, float, float]]] = {
    "N": [(0.08, 0.02, 0.08, 0.96), (0.08, 0.96, 0.92, 0.02), (0.92, 0.02, 0.92, 0.96)],
    "2": [
        (0.08, 0.78, 0.24, 0.96),
        (0.24, 0.96, 0.74, 0.96),
        (0.74, 0.96, 0.92, 0.78),
        (0.92, 0.78, 0.92, 0.58),
        (0.92, 0.58, 0.08, 0.04),
        (0.08, 0.04, 0.94, 0.04),
    ],
    "7": [(0.06, 0.96, 0.94, 0.96), (0.94, 0.96, 0.34, 0.02)],
    "S": [
        (0.90, 0.82, 0.74, 0.96),
        (0.74, 0.96, 0.26, 0.96),
        (0.26, 0.96, 0.10, 0.80),
        (0.10, 0.80, 0.10, 0.62),
        (0.10, 0.62, 0.26, 0.50),
        (0.26, 0.50, 0.74, 0.46),
        (0.74, 0.46, 0.92, 0.32),
        (0.92, 0.32, 0.92, 0.14),
        (0.92, 0.14, 0.74, 0.02),
        (0.74, 0.02, 0.24, 0.02),
        (0.24, 0.02, 0.08, 0.16),
    ],
    "R": [
        (0.10, 0.02, 0.10, 0.96),
        (0.10, 0.96, 0.72, 0.96),
        (0.72, 0.96, 0.90, 0.80),
        (0.90, 0.80, 0.90, 0.60),
        (0.90, 0.60, 0.72, 0.48),
        (0.72, 0.48, 0.10, 0.48),
        (0.54, 0.48, 0.92, 0.02),
    ],
    "C": [
        (0.90, 0.80, 0.72, 0.96),
        (0.72, 0.96, 0.28, 0.96),
        (0.28, 0.96, 0.10, 0.76),
        (0.10, 0.76, 0.10, 0.22),
        (0.10, 0.22, 0.28, 0.02),
        (0.28, 0.02, 0.72, 0.02),
        (0.72, 0.02, 0.90, 0.18),
    ],
    "I": [(0.50, 0.02, 0.50, 0.96), (0.24, 0.96, 0.76, 0.96), (0.24, 0.02, 0.76, 0.02)],
    "U": [
        (0.10, 0.96, 0.10, 0.24),
        (0.10, 0.24, 0.28, 0.02),
        (0.28, 0.02, 0.72, 0.02),
        (0.72, 0.02, 0.90, 0.24),
        (0.90, 0.24, 0.90, 0.96),
    ],
    "T": [(0.06, 0.96, 0.94, 0.96), (0.50, 0.96, 0.50, 0.02)],
    "G": [
        (0.90, 0.80, 0.72, 0.96),
        (0.72, 0.96, 0.28, 0.96),
        (0.28, 0.96, 0.10, 0.76),
        (0.10, 0.76, 0.10, 0.22),
        (0.10, 0.22, 0.28, 0.02),
        (0.28, 0.02, 0.74, 0.02),
        (0.74, 0.02, 0.90, 0.18),
        (0.90, 0.18, 0.90, 0.46),
        (0.52, 0.46, 0.90, 0.46),
    ],
    "A": [(0.08, 0.02, 0.50, 0.96), (0.50, 0.96, 0.92, 0.02), (0.24, 0.34, 0.76, 0.34)],
    "P": [
        (0.10, 0.02, 0.10, 0.96),
        (0.10, 0.96, 0.72, 0.96),
        (0.72, 0.96, 0.90, 0.80),
        (0.90, 0.80, 0.90, 0.58),
        (0.90, 0.58, 0.72, 0.44),
        (0.72, 0.44, 0.10, 0.44),
    ],
    "O": [
        (0.28, 0.96, 0.72, 0.96),
        (0.72, 0.96, 0.90, 0.76),
        (0.90, 0.76, 0.90, 0.22),
        (0.90, 0.22, 0.72, 0.02),
        (0.72, 0.02, 0.28, 0.02),
        (0.28, 0.02, 0.10, 0.22),
        (0.10, 0.22, 0.10, 0.76),
        (0.10, 0.76, 0.28, 0.96),
    ],
    "E": [
        (0.88, 0.96, 0.12, 0.96),
        (0.12, 0.96, 0.12, 0.02),
        (0.12, 0.02, 0.88, 0.02),
        (0.12, 0.50, 0.74, 0.50),
    ],
    "D": [
        (0.10, 0.02, 0.10, 0.96),
        (0.10, 0.96, 0.66, 0.96),
        (0.66, 0.96, 0.90, 0.74),
        (0.90, 0.74, 0.90, 0.24),
        (0.90, 0.24, 0.66, 0.02),
        (0.66, 0.02, 0.10, 0.02),
    ],
    "V": [(0.08, 0.96, 0.50, 0.02), (0.50, 0.02, 0.92, 0.96)],
    "X": [(0.10, 0.02, 0.90, 0.96), (0.10, 0.96, 0.90, 0.02)],
    "1": [(0.26, 0.76, 0.54, 0.96), (0.54, 0.96, 0.54, 0.02), (0.22, 0.02, 0.84, 0.02)],
    "0": [
        (0.28, 0.96, 0.72, 0.96),
        (0.72, 0.96, 0.90, 0.76),
        (0.90, 0.76, 0.90, 0.22),
        (0.90, 0.22, 0.72, 0.02),
        (0.72, 0.02, 0.28, 0.02),
        (0.28, 0.02, 0.10, 0.22),
        (0.10, 0.22, 0.10, 0.76),
        (0.10, 0.76, 0.28, 0.96),
    ],
    "L": [(0.14, 0.96, 0.14, 0.02), (0.14, 0.02, 0.88, 0.02)],
    "-": [(0.18, 0.50, 0.82, 0.50)],
    " ": [],
}


def stamp_sdf_text(
    mask: np.ndarray,
    text: str,
    u_start: float,
    v_bottom: float,
    char_w_u: float,
    char_h_v: float,
    stroke_r: float = 0.0014,
    spacing_mul: float = 1.24,
    slant: float = 0.16,
) -> None:
    """Stamp crisp antialiased SDF vector text onto a [H, W] float32 mask in UV space (bottom-up)."""
    h, w = mask.shape
    pad = stroke_r * 3.0
    total_u = len(text) * char_w_u * spacing_mul + char_h_v * abs(slant) + pad * 2.0
    x0 = max(0, int((u_start - pad) * w))
    x1 = min(w, int((u_start + total_u) * w) + 2)
    y0 = max(0, int((v_bottom - pad) * h))
    y1 = min(h, int((v_bottom + char_h_v + pad) * h) + 2)
    if x1 <= x0 or y1 <= y0:
        return

    uu = (np.arange(x0, x1, dtype=np.float32) + 0.5) / w
    vv = (np.arange(y0, y1, dtype=np.float32) + 0.5) / h
    U = uu[None, :]
    V = vv[:, None]
    min_d2 = np.full((y1 - y0, x1 - x0), 1e9, dtype=np.float32)

    cur_u = u_start
    for ch in text:
        strokes = VECTOR_GLYPHS.get(ch.upper(), [])
        for ax, ay, bx, by in strokes:
            p0x = cur_u + ax * char_w_u + ay * char_h_v * slant
            p0y = v_bottom + ay * char_h_v
            p1x = cur_u + bx * char_w_u + by * char_h_v * slant
            p1y = v_bottom + by * char_h_v
            dx = p1x - p0x
            dy = p1y - p0y
            len2 = dx * dx + dy * dy + 1e-12
            t = np.clip(((U - p0x) * dx + (V - p0y) * dy) / len2, 0.0, 1.0)
            qx = p0x + t * dx
            qy = p0y + t * dy
            d2 = (U - qx) ** 2 + (V - qy) ** 2
            min_d2 = np.minimum(min_d2, d2)
        cur_u += char_w_u * (0.55 if ch == " " else spacing_mul)

    dist = np.sqrt(min_d2)
    aa = 1.25 / max(w, h)
    cov = 1.0 - smoothstep(stroke_r - aa, stroke_r + aa, dist)
    mask[y0:y1, x0:x1] = np.maximum(mask[y0:y1, x0:x1], cov)
