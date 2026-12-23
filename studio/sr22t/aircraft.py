"""Top-level 2024 Cirrus SR22T G7 assembly orchestrator (`build_cirrus_sr22t`)."""

from __future__ import annotations

import os

import bmesh
import bpy
from _shared.materials import attach_texture_nodes, create_pbr_mat
from cockpit_avionics import build_cockpit_avionics
from cockpit_controls import build_screens_yokes_throttle
from cockpit_pedestal import build_pedestal
from cockpit_seats import build_seats_and_finalize_cockpit
from cockpit_shell import build_cockpit_shell
from control_surfaces import build_control_surfaces_prop_lights
from coords import CIRRUS_TEXTURE_DIR, rt_to_bl
from fuselage import build_fuselage_and_cowling
from landing_gear import add_landing_gear_and_finalize
from mesh_helpers import bake_ao_cavity_on_object
from wings_tail import add_wings_and_tail


def build_cirrus_sr22t(enable_preview_textures: bool = False) -> dict[str, bpy.types.Object]:
    """Construct museum-grade 1:1 SubD 2024 Cirrus SR22T G7 with exact 21 AIRCRAFT_NODES & [contract-v2] materials."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    mat_paint = create_pbr_mat(
        "Mat_FuselagePaint",
        (0.94, 0.95, 0.97, 1.0),
        roughness=0.14,
        metallic=0.08,
        coat=0.84,
        coat_roughness=0.05,
    )
    mat_carbon = create_pbr_mat(
        "Mat_FuselageCarbon", (0.045, 0.050, 0.058, 1.0), roughness=0.42, metallic=0.18, coat=0.12
    )
    mat_chrome = create_pbr_mat(
        "Mat_ChromeMetal", (0.91, 0.93, 0.96, 1.0), roughness=0.06, metallic=0.98
    )
    mat_glass = create_pbr_mat(
        "Mat_CanopyGlass",
        (0.64, 0.78, 0.88, 1.0),
        roughness=0.03,
        metallic=0.04,
        alpha=0.22,
        transmission=0.86,
        ior=1.49,
        coat=1.0,
        coat_roughness=0.02,
        double_sided=True,
    )
    mat_prop_blade = create_pbr_mat(
        "Mat_PropBlade", (0.052, 0.057, 0.065, 1.0), roughness=0.28, metallic=0.22, coat=0.20
    )
    mat_prop_blur = create_pbr_mat(
        "Mat_PropBlur",
        (0.14, 0.15, 0.17, 1.0),
        roughness=0.40,
        metallic=0.04,
        alpha=0.34,
        double_sided=True,
    )
    mat_panel = create_pbr_mat(
        "Mat_CockpitPanel", (0.08, 0.088, 0.102, 1.0), roughness=0.32, metallic=0.28, coat=0.22
    )
    mat_cockpit_metal = create_pbr_mat(
        "Mat_CockpitMetal", (0.18, 0.20, 0.23, 1.0), roughness=0.28, metallic=0.82
    )
    mat_leather = create_pbr_mat(
        "Mat_CockpitLeather", (0.24, 0.20, 0.17, 1.0), roughness=0.52, metallic=0.02
    )
    mat_rubber_tire = create_pbr_mat(
        "Mat_RubberTire", (0.040, 0.042, 0.046, 1.0), roughness=0.86, metallic=0.02
    )
    mat_exhaust = create_pbr_mat(
        "Mat_ExhaustMetal", (0.68, 0.61, 0.54, 1.0), roughness=0.20, metallic=0.96
    )
    mat_pfd = create_pbr_mat(
        "Mat_CockpitScreenPFD",
        (0.04, 0.08, 0.14, 1.0),
        roughness=0.14,
        metallic=0.04,
        emission=(0.15, 0.45, 0.78),
        emission_strength=1.2,
    )
    mat_mfd = create_pbr_mat(
        "Mat_CockpitScreenMFD",
        (0.04, 0.08, 0.14, 1.0),
        roughness=0.14,
        metallic=0.04,
        emission=(0.12, 0.50, 0.42),
        emission_strength=1.2,
    )
    mat_backlight = create_pbr_mat(
        "Mat_CockpitBacklight",
        (0.72, 0.88, 1.0, 1.0),
        roughness=0.36,
        metallic=0.06,
        emission=(0.62, 0.86, 1.0),
        emission_strength=0.42,
    )
    mat_nav_red = create_pbr_mat(
        "Mat_NavRed",
        (0.96, 0.07, 0.04, 1.0),
        roughness=0.10,
        metallic=0.0,
        emission=(1.0, 0.08, 0.04),
        emission_strength=6.5,
    )
    mat_nav_green = create_pbr_mat(
        "Mat_NavGreen",
        (0.04, 0.96, 0.22, 1.0),
        roughness=0.10,
        metallic=0.0,
        emission=(0.06, 1.0, 0.24),
        emission_strength=6.5,
    )
    mat_nav_white = create_pbr_mat(
        "Mat_NavWhite",
        (0.98, 0.98, 1.0, 1.0),
        roughness=0.10,
        metallic=0.0,
        emission=(1.0, 0.98, 0.94),
        emission_strength=7.0,
    )
    mat_landing = create_pbr_mat(
        "Mat_LandingBeam",
        (1.0, 0.96, 0.86, 1.0),
        roughness=0.08,
        metallic=0.0,
        emission=(1.0, 0.95, 0.82),
        emission_strength=8.5,
    )
    mat_accent_red = create_pbr_mat(
        "Mat_AccentRed", (0.76, 0.06, 0.05, 1.0), roughness=0.26, metallic=0.38, coat=0.42
    )
    mat_accent_blue = create_pbr_mat(
        "Mat_AccentBlue",
        (0.07, 0.34, 0.86, 1.0),
        roughness=0.26,
        metallic=0.48,
        emission=(0.10, 0.44, 0.98),
        emission_strength=0.32,
    )
    mat_led_green = create_pbr_mat(
        "Mat_LedGreen",
        (0.10, 0.88, 0.36, 1.0),
        roughness=0.22,
        metallic=0.05,
        emission=(0.16, 0.98, 0.44),
        emission_strength=0.85,
    )

    if enable_preview_textures:
        attach_texture_nodes(
            mat_paint,
            os.path.join(CIRRUS_TEXTURE_DIR, "fuselage_color.webp"),
            os.path.join(CIRRUS_TEXTURE_DIR, "fuselage_normal.webp"),
            os.path.join(CIRRUS_TEXTURE_DIR, "fuselage_arm.webp"),
            normal_strength=0.68,
        )
        for cm, ns in ((mat_leather, 0.82), (mat_panel, 0.72), (mat_cockpit_metal, 0.48)):
            attach_texture_nodes(
                cm,
                os.path.join(CIRRUS_TEXTURE_DIR, "cockpit_color.webp"),
                os.path.join(CIRRUS_TEXTURE_DIR, "cockpit_normal.webp"),
                os.path.join(CIRRUS_TEXTURE_DIR, "cockpit_arm.webp"),
                normal_strength=ns,
            )
        attach_texture_nodes(
            mat_prop_blur,
            os.path.join(CIRRUS_TEXTURE_DIR, "prop_blur.webp"),
            is_rgba_alpha=True,
        )

    fuse_mats = [
        mat_paint,
        mat_carbon,
        mat_chrome,
        mat_leather,
        mat_rubber_tire,
        mat_exhaust,
        mat_accent_red,
    ]
    nodes: dict[str, bpy.types.Object] = {}

    mats = {
        "paint": mat_paint,
        "carbon": mat_carbon,
        "chrome": mat_chrome,
        "glass": mat_glass,
        "prop_blade": mat_prop_blade,
        "prop_blur": mat_prop_blur,
        "panel": mat_panel,
        "cockpit_metal": mat_cockpit_metal,
        "leather": mat_leather,
        "rubber_tire": mat_rubber_tire,
        "exhaust": mat_exhaust,
        "pfd": mat_pfd,
        "mfd": mat_mfd,
        "backlight": mat_backlight,
        "nav_red": mat_nav_red,
        "nav_green": mat_nav_green,
        "nav_white": mat_nav_white,
        "landing": mat_landing,
        "accent_red": mat_accent_red,
        "accent_blue": mat_accent_blue,
        "led_green": mat_led_green,
    }

    bm_fuse, bm_glass = build_fuselage_and_cowling()
    add_wings_and_tail(bm_fuse)
    add_landing_gear_and_finalize(bm_fuse, bm_glass, fuse_mats, mat_glass, nodes, scene)

    cockpit_mats = [
        mat_leather,
        mat_panel,
        mat_cockpit_metal,
        mat_carbon,
        mat_chrome,
        mat_backlight,
        mat_accent_red,
        mat_accent_blue,
        mat_led_green,
    ]
    bm_cockpit = bmesh.new()
    bm_ped = bmesh.new()
    build_cockpit_shell(bm_cockpit)
    build_cockpit_avionics(bm_cockpit)
    build_pedestal(bm_cockpit, bm_ped)
    build_seats_and_finalize_cockpit(bm_cockpit, bm_ped, cockpit_mats, nodes, scene)
    build_screens_yokes_throttle(mats, nodes, scene)
    build_control_surfaces_prop_lights(mats, nodes, scene)

    ob_eye = bpy.data.objects.new("Pilot_Eye_Anchor", None)
    ob_eye.empty_display_type = "PLAIN_AXES"
    ob_eye.empty_display_size = 0.12
    ob_eye.location = rt_to_bl(-0.255, 0.466, -0.045)
    scene.collection.objects.link(ob_eye)
    nodes["Pilot_Eye_Anchor"] = ob_eye

    bpy.context.view_layer.update()
    skip_ao = {
        "Canopy_Glass",
        "Prop_BlurDisk",
        "MFD_PFD_Screen",
        "MFD_Nav_Screen",
        "NavLight_Port",
        "NavLight_Stbd",
        "NavLight_Tail",
        "LandingLight_L",
        "LandingLight_R",
    }
    for name, ob in nodes.items():
        if ob.type == "MESH" and name not in skip_ao:
            is_int = name in (
                "Cockpit_Interior",
                "Cockpit_Pedestal_Bolster_GTC",
                "Yoke_L",
                "Yoke_R",
                "Throttle_Lever",
            )
            dist = 0.45 if is_int else 0.80
            flr = 0.68 if is_int else 0.50
            bake_ao_cavity_on_object(ob, rays=14, max_dist=dist, floor=flr, cavity=0.10)

    return nodes
