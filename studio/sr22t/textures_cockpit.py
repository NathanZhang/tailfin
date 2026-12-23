"""4K 2024 Cirrus G7 Xi cockpit PBR atlas and 1K propeller motion-blur texture generator."""

from __future__ import annotations

import math
import os

import numpy as np
from _shared.materials import pack_arm_u8, tileable_fbm
from coords import CIRRUS_TEXTURE_DIR, smoothstep
from textures_common import downsample_2x, height_to_normal_u8, save_webp
from textures_livery import generate_fuselage_livery_textures


def generate_cockpit_and_prop_textures() -> None:
    csz = 4096
    cu = np.linspace(0.0, 1.0, csz, dtype=np.float32)[None, :]
    cv = np.linspace(0.0, 1.0, csz, dtype=np.float32)[:, None]

    pebble_lo1 = tileable_fbm(1024, 901, octaves=4, base_freq=72)
    pebble_lo2 = tileable_fbm(1024, 902, octaves=3, base_freq=180)
    idx_tile = (np.arange(csz) * 3 // csz) % 1024
    tile_idx = np.arange(csz, dtype=np.int32) % 1024
    pebble_a = pebble_lo1[np.ix_(tile_idx, tile_idx)]
    pebble_b = pebble_lo2[np.ix_(tile_idx, tile_idx)]
    del idx_tile
    pebble = 0.58 * pebble_a + 0.42 * pebble_b

    q_bl = ((cu < 0.5) & (cv < 0.5)).astype(np.float32)
    q_br = ((cu >= 0.5) & (cv < 0.5)).astype(np.float32)
    q_tl = ((cu < 0.5) & (cv >= 0.5)).astype(np.float32)
    q_tr = ((cu >= 0.5) & (cv >= 0.5)).astype(np.float32)

    dq_x = (cu * 26.0 + cv * 26.0) % 1.0
    dq_y = (cu * 26.0 - cv * 26.0) % 1.0
    d_min = np.minimum(np.minimum(dq_x, 1.0 - dq_x), np.minimum(dq_y, 1.0 - dq_y))
    quilt_groove = 1.0 - smoothstep(0.015, 0.054, d_min)
    quilt_puff = np.sin(dq_x * math.pi) * np.sin(dq_y * math.pi)
    stitch_dash = (1.0 - smoothstep(0.008, 0.018, d_min)) * (
        np.sin(((cu + cv) * 260.0) * math.pi) > 0.12
    ).astype(np.float32)
    pf_u = (cu * 240.0) % 1.0 - 0.5
    pf_v = (cv * 240.0) % 1.0 - 0.5
    perf = (1.0 - smoothstep(0.13, 0.23, np.sqrt(pf_u * pf_u + pf_v * pf_v))) * (1.0 - quilt_groove)
    tan_base = np.array([176.0, 116.0, 72.0], dtype=np.float32)
    tan_col = tan_base * (0.86 + 0.20 * quilt_puff[..., None] + (pebble[..., None] - 0.5) * 0.14)
    tan_col = tan_col * (1.0 - quilt_groove[..., None] * 0.44 - perf[..., None] * 0.48)
    tan_col = (
        tan_col * (1.0 - stitch_dash[..., None])
        + np.array([232.0, 198.0, 158.0]) * stitch_dash[..., None]
    )
    tan_h = 0.52 + quilt_puff * 0.24 - quilt_groove * 0.30 - perf * 0.16 + (pebble - 0.5) * 0.07
    tan_ao = np.clip(0.84 + quilt_puff * 0.16 - quilt_groove * 0.34 - perf * 0.22, 0.40, 1.0)
    tan_rough = np.clip(0.50 + (pebble - 0.5) * 0.11 + quilt_groove * 0.18, 0.35, 0.82)

    obs_col = np.array([46.0, 50.0, 58.0], dtype=np.float32) + (pebble[..., None] - 0.5) * 13.0
    obs_h = 0.50 + (pebble - 0.5) * 0.14
    obs_ao = np.clip(0.91 + (pebble - 0.5) * 0.11, 0.68, 1.0)
    obs_rough = np.clip(0.50 + (pebble - 0.5) * 0.11, 0.38, 0.72)

    fs_crease = (1.0 - smoothstep(0.0016, 0.0040, np.abs(cv - 0.462))) * q_br
    fs_dash = (np.sin(cu * 560.0 * math.pi) > 0.05).astype(np.float32)
    fs_row1 = (1.0 - smoothstep(0.0011, 0.0024, np.abs(cv - 0.454))) * fs_dash * q_br
    fs_row2 = (1.0 - smoothstep(0.0011, 0.0024, np.abs(cv - 0.470))) * fs_dash * q_br
    fs_thread = np.clip(fs_row1 + fs_row2, 0.0, 1.0)
    thread_col = np.array([208.0, 108.0, 54.0], dtype=np.float32)
    obs_col = obs_col * (1.0 - fs_crease[..., None] * 0.52)
    obs_col = obs_col * (1.0 - fs_thread[..., None]) + thread_col * fs_thread[..., None]
    obs_h = obs_h - fs_crease * 0.30 + fs_thread * 0.25
    obs_ao = np.clip(obs_ao - fs_crease * 0.34, 0.45, 1.0)
    obs_rough = obs_rough * (1.0 - fs_thread) + 0.34 * fs_thread

    tw_x = cu * 620.0
    tw_y = cv * 620.0
    ix = np.floor(tw_x).astype(np.int32)
    iy = np.floor(tw_y).astype(np.int32)
    fx = tw_x - ix
    fy = tw_y - iy
    warp_over = (((ix + iy) % 4) < 2).astype(np.float32)
    fiber_u = np.sin(fx * math.pi)
    fiber_v = np.sin(fy * math.pi)
    weave_h = 0.40 + 0.22 * (
        warp_over * fiber_u * (0.72 + 0.28 * fiber_v)
        + (1.0 - warp_over) * 0.86 * fiber_v * (0.72 + 0.28 * fiber_u)
    )
    cf_lum = 27.0 + warp_over * 29.0 * (fiber_u**1.2) + (1.0 - warp_over) * 14.0 * (fiber_v**1.2)
    cf_col = np.stack([cf_lum * 0.95, cf_lum * 1.00, cf_lum * 1.09], axis=-1)
    cf_ao = 0.77 + 0.23 * weave_h
    cf_rough = 0.24 + (1.0 - weave_h) * 0.15
    cf_metal = 0.24 + warp_over * 0.10

    brush_lo = tileable_fbm(1024, 903, octaves=2, base_freq=160)
    brush_h = np.mean(brush_lo.reshape(1024, 64, 16), axis=2)
    brush_1k = np.repeat(brush_h, 16, axis=1)
    brush_streak = brush_1k[np.ix_(tile_idx, tile_idx)]
    tr_col = np.array([54.0, 60.0, 71.0], dtype=np.float32) + (brush_streak[..., None] - 0.5) * 13.0
    tr_h = 0.50 + (brush_streak - 0.5) * 0.09

    c_col = (
        q_bl[..., None] * tan_col
        + q_br[..., None] * obs_col
        + q_tl[..., None] * cf_col
        + q_tr[..., None] * tr_col
    )
    c_h = q_bl * tan_h + q_br * obs_h + q_tl * weave_h + q_tr * tr_h
    c_ao = q_bl * tan_ao + q_br * obs_ao + q_tl * cf_ao + q_tr * 0.95
    c_rough = q_bl * tan_rough + q_br * obs_rough + q_tl * cf_rough + q_tr * 0.28
    c_metal = q_bl * 0.02 + q_br * 0.03 + q_tl * cf_metal + q_tr * 0.82

    save_webp(
        np.clip(downsample_2x(c_col), 0, 255).astype(np.uint8),
        os.path.join(CIRRUS_TEXTURE_DIR, "cockpit_color.webp"),
        quality=86,
    )
    save_webp(
        height_to_normal_u8(downsample_2x(c_h), strength=2.6),
        os.path.join(CIRRUS_TEXTURE_DIR, "cockpit_normal.webp"),
        quality=80,
    )
    save_webp(
        pack_arm_u8(downsample_2x(c_ao), downsample_2x(c_rough), downsample_2x(c_metal)),
        os.path.join(CIRRUS_TEXTURE_DIR, "cockpit_arm.webp"),
        quality=88,
    )

    sz_p = 1024
    px = np.linspace(-1.0, 1.0, sz_p, dtype=np.float32)[None, :]
    py = np.linspace(-1.0, 1.0, sz_p, dtype=np.float32)[:, None]
    rad = np.sqrt(px * px + py * py)
    ang = np.arctan2(py, px)

    sweep_phase = rad * 0.46 - (rad**2) * 0.26
    streak3 = (0.5 + 0.5 * np.cos(3.0 * (ang + sweep_phase))) ** 2.8
    streak6 = (0.5 + 0.5 * np.cos(6.0 * (ang - rad * 0.15))) ** 2.2
    inner_fade = smoothstep(0.20, 0.30, rad)
    outer_fade = 1.0 - smoothstep(0.94, 1.00, rad)
    radial_env = inner_fade * outer_fade

    mid_glint = np.exp(-(((rad - 0.54) / 0.19) ** 2)) * streak3 * 0.18
    tip_band1 = smoothstep(0.875, 0.888, rad) * (1.0 - smoothstep(0.902, 0.916, rad))
    tip_band2 = smoothstep(0.938, 0.952, rad) * (1.0 - smoothstep(0.972, 0.992, rad))
    tip_silver = np.clip((tip_band1 * 0.72 + tip_band2) * (0.48 + 0.52 * streak3), 0.0, 1.0)

    base_a = radial_env * (0.048 + 0.185 * streak3 + 0.045 * streak6) * (1.0 - 0.28 * rad)
    alpha = np.clip(base_a + tip_silver * 0.14, 0.0, 0.34)

    p_r = (32.0 + mid_glint * 195.0) * (1.0 - tip_silver) + 236.0 * tip_silver
    p_g = (36.0 + mid_glint * 204.0) * (1.0 - tip_silver) + 240.0 * tip_silver
    p_b = (42.0 + mid_glint * 218.0) * (1.0 - tip_silver) + 248.0 * tip_silver

    prop_rgba = np.stack(
        [
            np.clip(p_r, 0, 255),
            np.clip(p_g, 0, 255),
            np.clip(p_b, 0, 255),
            np.clip(alpha * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    save_webp(prop_rgba, os.path.join(CIRRUS_TEXTURE_DIR, "prop_blur.webp"), quality=90, exact=True)


def generate_all_textures() -> None:
    print("[TEX] Generating 4K/2K 2024 Cirrus SR22T G7 Xi Carbon PBR texture sets...")
    os.makedirs(CIRRUS_TEXTURE_DIR, exist_ok=True)
    generate_fuselage_livery_textures()
    generate_cockpit_and_prop_textures()
