"""4K 2024 Cirrus SR22T G7 Xi Carbon fuselage & wing livery PBR texture generator."""

from __future__ import annotations

import os

import numpy as np
from _shared.materials import pack_arm_u8, tileable_fbm
from coords import CIRRUS_TEXTURE_DIR, smoothstep
from textures_common import downsample_2x, height_to_normal_u8, save_webp, stamp_sdf_text


def generate_fuselage_livery_textures() -> None:
    sz = 4096
    u = np.linspace(0.0, 1.0, sz, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, sz, dtype=np.float32)[:, None]

    micro_lo = tileable_fbm(1024, 701, octaves=4, base_freq=24)
    flake_lo = tileable_fbm(1024, 702, octaves=3, base_freq=112)
    grit_lo = tileable_fbm(1024, 709, octaves=4, base_freq=180)
    micro = np.repeat(np.repeat(micro_lo, 4, axis=0), 4, axis=1)
    flake = np.repeat(np.repeat(flake_lo, 4, axis=0), 4, axis=1)
    grit = np.repeat(np.repeat(grit_lo, 4, axis=0), 4, axis=1)

    pearl_white = np.array([242.0, 245.0, 249.0], dtype=np.float32)
    obsidian_slate = np.array([19.0, 26.0, 38.0], dtype=np.float32)
    carbon_anthracite = np.array([36.0, 42.0, 52.0], dtype=np.float32)
    matte_antiglare = np.array([24.0, 27.0, 33.0], dtype=np.float32)
    burnt_copper = np.array([222.0, 74.0, 26.0], dtype=np.float32)
    titanium_silver = np.array([198.0, 206.0, 216.0], dtype=np.float32)
    reg_charcoal = np.array([24.0, 30.0, 40.0], dtype=np.float32)

    col = np.broadcast_to(pearl_white, (sz, sz, 3)).copy()
    ao = np.ones((sz, sz), dtype=np.float32)
    rough = np.full((sz, sz), 0.135, dtype=np.float32) + (micro - 0.5) * 0.022
    metal = np.full((sz, sz), 0.06, dtype=np.float32)
    height = np.full((sz, sz), 0.5, dtype=np.float32) + (micro - 0.5) * 0.010

    seam = np.zeros((sz, sz), dtype=np.float32)
    fasteners = np.zeros((sz, sz), dtype=np.float32)
    louvers = np.zeros((sz, sz), dtype=np.float32)
    rivets = np.zeros((sz, sz), dtype=np.float32)
    text_dark = np.zeros((sz, sz), dtype=np.float32)
    text_silver = np.zeros((sz, sz), dtype=np.float32)
    text_copper = np.zeros((sz, sz), dtype=np.float32)

    for zone_name, v0_z, v1_z, flip_u in [
        ("port", 0.675, 0.985, False),
        ("stbd", 0.340, 0.650, True),
    ]:
        in_z = ((v >= v0_z - 0.008) & (v <= v1_z + 0.008)).astype(np.float32)
        ul = (1.0 - u) if flip_u else u
        vl = (v - v0_z) / (v1_z - v0_z)

        slate_curve = (
            0.225
            + 0.014 * smoothstep(0.03, 0.18, ul)
            - 0.016 * smoothstep(0.20, 0.48, ul)
            + 0.110 * smoothstep(0.48, 0.74, ul)
            + 0.620 * (smoothstep(0.71, 0.93, ul) ** 1.22)
        )
        slate_mask = (1.0 - smoothstep(slate_curve - 0.0024, slate_curve + 0.0024, vl)) * in_z

        wedge_top = slate_curve + 0.048 * smoothstep(0.44, 0.79, ul) * (
            1.0 - 0.22 * smoothstep(0.86, 0.98, ul)
        )
        wedge_mask = (
            smoothstep(slate_curve - 0.0018, slate_curve + 0.0018, vl)
            * (1.0 - smoothstep(wedge_top - 0.0024, wedge_top + 0.0024, vl))
            * smoothstep(0.42, 0.51, ul)
            * in_z
        )

        cop_c = slate_curve + 0.024 + 0.034 * smoothstep(0.50, 0.92, ul)
        cop_hw = 0.0125 + 0.0095 * smoothstep(0.42, 0.82, ul) * (
            1.0 - 0.35 * smoothstep(0.88, 0.98, ul)
        )
        cop_mask = (
            (1.0 - smoothstep(cop_hw * 0.72, cop_hw * 1.05, np.abs(vl - cop_c)))
            * smoothstep(0.016, 0.055, ul)
            * in_z
        )

        pin_c = slate_curve + 0.0068
        pin_mask = (
            (1.0 - smoothstep(0.0016, 0.0030, np.abs(vl - pin_c)))
            * smoothstep(0.016, 0.055, ul)
            * in_z
        )

        ag_border = 0.392 - 0.018 * smoothstep(0.03, 0.175, ul)
        antiglare_mask = (
            smoothstep(ag_border - 0.0025, ag_border + 0.0025, vl)
            * smoothstep(0.024, 0.038, ul)
            * (1.0 - smoothstep(0.170, 0.178, ul))
            * in_z
        )

        col = (
            col * (1.0 - slate_mask[..., None])
            + (obsidian_slate + (flake[..., None] - 0.5) * 9.0) * slate_mask[..., None]
        )
        col = (
            col * (1.0 - wedge_mask[..., None])
            + (carbon_anthracite + (flake[..., None] - 0.5) * 8.0) * wedge_mask[..., None]
        )
        col = (
            col * (1.0 - cop_mask[..., None])
            + (burnt_copper + (flake[..., None] - 0.5) * 13.0) * cop_mask[..., None]
        )
        col = col * (1.0 - pin_mask[..., None]) + titanium_silver * pin_mask[..., None]
        col = col * (1.0 - antiglare_mask[..., None]) + matte_antiglare * antiglare_mask[..., None]

        rough = rough * (1.0 - slate_mask) + 0.20 * slate_mask
        metal = metal * (1.0 - slate_mask) + 0.52 * slate_mask
        rough = rough * (1.0 - wedge_mask) + 0.24 * wedge_mask
        metal = metal * (1.0 - wedge_mask) + 0.42 * wedge_mask
        rough = rough * (1.0 - cop_mask) + 0.17 * cop_mask
        metal = metal * (1.0 - cop_mask) + 0.74 * cop_mask
        metal = np.maximum(metal, pin_mask * 0.86)
        rough = rough * (1.0 - antiglare_mask) + 0.62 * antiglare_mask
        metal = metal * (1.0 - antiglare_mask) + 0.04 * antiglare_mask

        soot = (
            np.exp(-(((ul - 0.160) / 0.052) ** 2))
            * np.exp(-(((vl - 0.055) / 0.034) ** 2))
            * (ul > 0.12)
            * in_z
            * (0.48 + 0.52 * micro)
        )
        col = col * (1.0 - soot[..., None] * 0.28)
        rough = np.clip(rough + soot * 0.26, 0.11, 0.92)

        seam = np.maximum(
            seam, (1.0 - smoothstep(0.0005, 0.0011, np.abs(ul - 0.174))) * (vl < 0.42) * in_z * 0.82
        )
        seam = np.maximum(
            seam,
            (1.0 - smoothstep(0.0007, 0.0015, np.abs(vl - 0.238)))
            * (ul > 0.016)
            * (ul < 0.174)
            * in_z
            * 0.76,
        )

        oil_l = (1.0 - smoothstep(0.0005, 0.0010, np.abs(ul - 0.105))) * (vl > 0.315) * (vl < 0.362)
        oil_r = (1.0 - smoothstep(0.0005, 0.0010, np.abs(ul - 0.138))) * (vl > 0.315) * (vl < 0.362)
        oil_t = (1.0 - smoothstep(0.0007, 0.0015, np.abs(vl - 0.362))) * (ul > 0.105) * (ul < 0.138)
        oil_b = (1.0 - smoothstep(0.0007, 0.0015, np.abs(vl - 0.315))) * (ul > 0.105) * (ul < 0.138)
        seam = np.maximum(
            seam, np.maximum(np.maximum(oil_l, oil_r), np.maximum(oil_t, oil_b)) * in_z * 0.68
        )

        for k_lv in range(5):
            u_lv = 0.125 + k_lv * 0.0074
            lv_slot = (
                (1.0 - smoothstep(0.0012, 0.0024, np.abs((ul - u_lv) + (vl - 0.145) * 0.14)))
                * (vl > 0.118)
                * (vl < 0.172)
                * in_z
            )
            louvers = np.maximum(louvers, lv_slot * 0.85)

        dl = (1.0 - smoothstep(0.0006, 0.0012, np.abs(ul - 0.274))) * (vl > 0.165) * (vl < 0.585)
        dr = (1.0 - smoothstep(0.0006, 0.0012, np.abs(ul - 0.402))) * (vl > 0.165) * (vl < 0.600)
        db = (1.0 - smoothstep(0.0008, 0.0018, np.abs(vl - 0.165))) * (ul > 0.274) * (ul < 0.402)
        seam = np.maximum(seam, np.maximum(dl, np.maximum(dr, db)) * in_z * 0.82)

        if zone_name == "port":
            bl = (
                (1.0 - smoothstep(0.0006, 0.0012, np.abs(ul - 0.486))) * (vl > 0.185) * (vl < 0.375)
            )
            br = (
                (1.0 - smoothstep(0.0006, 0.0012, np.abs(ul - 0.556))) * (vl > 0.185) * (vl < 0.375)
            )
            bt = (
                (1.0 - smoothstep(0.0008, 0.0017, np.abs(vl - 0.375))) * (ul > 0.486) * (ul < 0.556)
            )
            bb = (
                (1.0 - smoothstep(0.0008, 0.0017, np.abs(vl - 0.185))) * (ul > 0.486) * (ul < 0.556)
            )
            seam = np.maximum(
                seam, np.maximum(np.maximum(bl, br), np.maximum(bt, bb)) * in_z * 0.76
            )

        caps_s = (
            (1.0 - smoothstep(0.0006, 0.0013, np.abs(ul - 0.545))) * (vl > 0.48) * (vl < 0.58)
            + (1.0 - smoothstep(0.0006, 0.0013, np.abs(ul - 0.600))) * (vl > 0.48) * (vl < 0.58)
            + (1.0 - smoothstep(0.0008, 0.0016, np.abs(vl - 0.48))) * (ul > 0.545) * (ul < 0.600)
        )
        seam = np.maximum(seam, np.clip(caps_s, 0.0, 1.0) * in_z * 0.55)

        for u_st in (0.655, 0.765, 0.855):
            seam = np.maximum(
                seam,
                (1.0 - smoothstep(0.0005, 0.0011, np.abs(ul - u_st))) * (vl < 0.50) * in_z * 0.34,
            )

        fy = np.mod(vl * 56.0, 1.0)
        fx = np.mod(ul * 72.0, 1.0)
        f_fw = (
            (1.0 - smoothstep(0.0008, 0.0017, np.abs(ul - 0.170)))
            * (1.0 - smoothstep(0.15, 0.28, np.abs(fy - 0.5)))
            * (vl > 0.08)
            * (vl < 0.39)
            * in_z
            * 0.64
        )
        f_cw = (
            (1.0 - smoothstep(0.0014, 0.0028, np.abs(vl - 0.245)))
            * (1.0 - smoothstep(0.15, 0.28, np.abs(fx - 0.5)))
            * (ul > 0.025)
            * (ul < 0.168)
            * in_z
            * 0.58
        )
        fasteners = np.maximum(fasteners, np.maximum(f_fw, f_cw))

        sp_d = np.sqrt(((ul - 0.625) * 2.4) ** 2 + ((vl - 0.280) * 1.0) ** 2)
        seam = np.maximum(
            seam, (1.0 - smoothstep(0.0018, 0.0034, np.abs(sp_d - 0.0080))) * in_z * 0.78
        )

        reg_v = v0_z + 0.355 * (v1_z - v0_z)
        reg_h = 0.046 * (v1_z - v0_z)
        reg_u = 0.568 if not flip_u else (1.0 - 0.674)
        stamp_sdf_text(
            text_dark,
            "N227SR",
            reg_u,
            reg_v,
            char_w_u=0.0126,
            char_h_v=reg_h,
            stroke_r=0.00130,
            spacing_mul=1.22,
            slant=0.17,
        )

        c_v = v0_z + 0.296 * (v1_z - v0_z)
        c_h = 0.028 * (v1_z - v0_z)
        c_u = 0.044 if not flip_u else (1.0 - 0.152)
        stamp_sdf_text(
            text_dark,
            "CIRRUS",
            c_u,
            c_v,
            char_w_u=0.0114,
            char_h_v=c_h,
            stroke_r=0.00090,
            spacing_mul=1.38,
            slant=0.14,
        )

        s_v = v0_z + 0.164 * (v1_z - v0_z)
        s_h = 0.022 * (v1_z - v0_z)
        s_u = 0.046 if not flip_u else (1.0 - 0.136)
        stamp_sdf_text(
            text_silver,
            "SR22T G7",
            s_u,
            s_v,
            char_w_u=0.0082,
            char_h_v=s_h,
            stroke_r=0.00072,
            spacing_mul=1.26,
            slant=0.15,
        )

        g_v = v0_z + 0.725 * (v1_z - v0_z)
        g_h = 0.072 * (v1_z - v0_z)
        g_u = 0.876 if not flip_u else (1.0 - 0.926)
        stamp_sdf_text(
            text_silver,
            "G7",
            g_u,
            g_v,
            char_w_u=0.0165,
            char_h_v=g_h,
            stroke_r=0.00160,
            spacing_mul=1.22,
            slant=0.18,
        )

        cp_v = v0_z + 0.455 * (v1_z - v0_z)
        cp_h = 0.016 * (v1_z - v0_z)
        cp_u = 0.556 if not flip_u else (1.0 - 0.592)
        stamp_sdf_text(
            text_copper,
            "CAPS",
            cp_u,
            cp_v,
            char_w_u=0.0058,
            char_h_v=cp_h,
            stroke_r=0.00050,
            spacing_mul=1.28,
            slant=0.08,
        )

    col = col * (1.0 - text_dark[..., None]) + reg_charcoal * text_dark[..., None]
    col = col * (1.0 - text_silver[..., None]) + titanium_silver * text_silver[..., None]
    col = col * (1.0 - text_copper[..., None]) + burnt_copper * text_copper[..., None]
    metal = np.maximum(metal, text_silver * 0.84)
    metal = np.maximum(metal, text_copper * 0.68)

    in_wing = (v < 0.33).astype(np.float32)
    u_clip = np.clip(u, 0.0, 1.0)
    wt_diag = u_clip - (v - 0.14) * 0.44
    wt_slate = smoothstep(0.845, 0.851, wt_diag) * in_wing
    wt_copper = (1.0 - smoothstep(0.0085, 0.0135, np.abs(wt_diag - 0.822))) * in_wing
    wt_silver = (1.0 - smoothstep(0.0020, 0.0038, np.abs(wt_diag - 0.840))) * in_wing

    wingwalk = (
        smoothstep(0.156, 0.161, u)
        * (1.0 - smoothstep(0.246, 0.251, u))
        * smoothstep(0.142, 0.148, v)
        * (1.0 - smoothstep(0.266, 0.272, v))
        * in_wing
    )
    ww_border = np.clip(
        (
            (1.0 - smoothstep(0.0009, 0.0018, np.abs(u - 0.158))) * (v > 0.145) * (v < 0.269)
            + (1.0 - smoothstep(0.0009, 0.0018, np.abs(u - 0.249))) * (v > 0.145) * (v < 0.269)
            + (1.0 - smoothstep(0.0009, 0.0018, np.abs(v - 0.145))) * (u > 0.158) * (u < 0.249)
            + (1.0 - smoothstep(0.0009, 0.0018, np.abs(v - 0.269))) * (u > 0.158) * (u < 0.249)
        )
        * in_wing,
        0.0,
        1.0,
    )

    fuel_d = np.sqrt(((u - 0.35) * 1.0) ** 2 + ((v - 0.105) * 1.5) ** 2)
    fuel_cap = (1.0 - smoothstep(0.010, 0.012, fuel_d)) * in_wing
    fuel_ring = (1.0 - smoothstep(0.0014, 0.0026, np.abs(fuel_d - 0.013))) * in_wing
    fuel_red = (1.0 - smoothstep(0.0016, 0.0030, np.abs(fuel_d - 0.0175))) * in_wing

    nostep_mask = np.zeros((sz, sz), dtype=np.float32)
    stamp_sdf_text(
        nostep_mask,
        "NO STEP",
        0.262,
        0.238,
        char_w_u=0.0078,
        char_h_v=0.0105,
        stroke_r=0.00065,
        spacing_mul=1.28,
        slant=0.0,
    )
    stamp_sdf_text(
        nostep_mask,
        "100LL",
        0.334,
        0.072,
        char_w_u=0.0056,
        char_h_v=0.0078,
        stroke_r=0.00050,
        spacing_mul=1.25,
        slant=0.0,
    )
    nostep_mask *= in_wing

    col = (
        col * (1.0 - wt_slate[..., None])
        + (obsidian_slate + (flake[..., None] - 0.5) * 9.0) * wt_slate[..., None]
    )
    col = (
        col * (1.0 - wt_copper[..., None])
        + (burnt_copper + (flake[..., None] - 0.5) * 12.0) * wt_copper[..., None]
    )
    col = col * (1.0 - wt_silver[..., None]) + titanium_silver * wt_silver[..., None]
    col = (
        col * (1.0 - wingwalk[..., None])
        + (np.array([26.0, 29.0, 34.0]) + (grit[..., None] - 0.5) * 22.0) * wingwalk[..., None]
    )
    col = (
        col * (1.0 - ww_border[..., None]) + np.array([214.0, 218.0, 224.0]) * ww_border[..., None]
    )
    col = col * (1.0 - fuel_cap[..., None]) + np.array([196.0, 202.0, 210.0]) * fuel_cap[..., None]
    col = col * (1.0 - fuel_red[..., None]) + burnt_copper * fuel_red[..., None]
    col = col * (1.0 - nostep_mask[..., None]) + burnt_copper * nostep_mask[..., None]

    rough = rough * (1.0 - wt_slate) + 0.20 * wt_slate
    metal = metal * (1.0 - wt_slate) + 0.48 * wt_slate
    rough = rough * (1.0 - wt_copper) + 0.17 * wt_copper
    metal = metal * (1.0 - wt_copper) + 0.74 * wt_copper
    metal = np.maximum(metal, wt_silver * 0.84)
    rough = rough * (1.0 - wingwalk) + 0.93 * wingwalk
    metal = metal * (1.0 - wingwalk) + 0.02 * wingwalk
    rough = rough * (1.0 - fuel_cap) + 0.14 * fuel_cap
    metal = metal * (1.0 - fuel_cap) + 0.92 * fuel_cap

    for u_rib in (0.26, 0.40, 0.54, 0.68, 0.82):
        seam = np.maximum(
            seam, (1.0 - smoothstep(0.00045, 0.0010, np.abs(u - u_rib))) * in_wing * 0.36
        )
        rv_v = np.mod(v * 210.0, 1.0)
        rivets = np.maximum(
            rivets,
            (1.0 - smoothstep(0.0008, 0.0016, np.abs(u - (u_rib + 0.0022))))
            * (1.0 - smoothstep(0.16, 0.30, np.abs(rv_v - 0.5)))
            * in_wing
            * 0.34,
        )
    for v_sp in (0.112, 0.218):
        seam = np.maximum(
            seam, (1.0 - smoothstep(0.0005, 0.0011, np.abs(v - v_sp))) * in_wing * 0.38
        )
        rv_u = np.mod(u * 260.0, 1.0)
        rivets = np.maximum(
            rivets,
            (1.0 - smoothstep(0.0008, 0.0016, np.abs(v - (v_sp + 0.0022))))
            * (1.0 - smoothstep(0.16, 0.30, np.abs(rv_u - 0.5)))
            * in_wing
            * 0.32,
        )
    for u_hc in (0.31, 0.47, 0.61, 0.75):
        hd = np.sqrt(((u - u_hc) * 1.2) ** 2 + ((v - 0.168) * 1.9) ** 2)
        seam = np.maximum(
            seam, (1.0 - smoothstep(0.0012, 0.0024, np.abs(hd - 0.016))) * in_wing * 0.48
        )
    seam = np.maximum(seam, fuel_ring * 0.82)

    col = np.clip(
        col
        - seam[..., None] * 30.0
        - fasteners[..., None] * 20.0
        - louvers[..., None] * 48.0
        - rivets[..., None] * 12.0,
        12.0,
        250.0,
    )
    ao = np.clip(ao - seam * 0.28 - fasteners * 0.20 - louvers * 0.42 - rivets * 0.12, 0.38, 1.0)
    height = np.clip(
        height
        - seam * 0.32
        - fasteners * 0.24
        - louvers * 0.45
        - rivets * 0.16
        + wingwalk * (grit - 0.5) * 0.34,
        0.0,
        1.0,
    )

    save_webp(
        col.astype(np.uint8), os.path.join(CIRRUS_TEXTURE_DIR, "fuselage_color.webp"), quality=91
    )
    save_webp(
        height_to_normal_u8(height, strength=2.8),
        os.path.join(CIRRUS_TEXTURE_DIR, "fuselage_normal.webp"),
        quality=88,
    )
    save_webp(
        pack_arm_u8(downsample_2x(ao), downsample_2x(rough), downsample_2x(metal)),
        os.path.join(CIRRUS_TEXTURE_DIR, "fuselage_arm.webp"),
        quality=88,
    )
