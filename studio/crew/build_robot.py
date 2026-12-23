"""Build Kite, a compact rescue automaton with a five-digit flight grip."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from _shared.blender import build_args

if __name__ == "__main__":
    build_args(__file__)

import bpy
from _shared.export import export_draco_glb
from _shared.skinning import Figure, X, Y, Z, color, sweep
from _shared.transfer import bake_transfer
from machining import (
    ALLOY,
    ASH,
    BRASS,
    INK,
    PEARL,
    PORCELAIN,
    RESCUE,
    SEAL,
    ball,
    bearing,
    cap,
    ferrule,
    loft,
    plate,
)
from mathutils import Vector
from rig import (
    ANKLE,
    DIGITS,
    ELBOW,
    HIP,
    KNEE,
    SHOULDER,
    SIDES,
    WRIST,
    fingers,
    mirror,
    skeleton,
)


def optics(actor):
    head = "Helmet"
    base = Vector((0, 0.02, 1.719))
    loft(
        actor.shell,
        head,
        base - Y * 0.138,
        base + Y * 0.109,
        [
            (0, 0.065, 0.059),
            (0.026, 0.087, 0.086),
            (0.11, 0.108, 0.107),
            (0.32, 0.126, 0.124),
            (0.59, 0.131, 0.13),
            (0.758, 0.128, 0.126),
            (0.855, 0.125, 0.119),
            (0.93, 0.119, 0.11),
            (1, 0.103, 0.081),
        ],
        PEARL,
        sides=48,
        power=0.72,
    )
    for material, height, width, depth, tint in (
        (actor.rubber, 0.093, 0.134, 0.115, INK),
        (actor.metal, 0.09, 0.132, 0.12, ALLOY),
        (actor.rubber, 0.088, 0.131, 0.122, SEAL),
        (actor.visor, 0.081, 0.127, 0.133, "13212c"),
    ):
        loft(
            material,
            head,
            base + Y * 0.028,
            base + Y * depth,
            [
                (0, width, height),
                (0.25, width, height),
                (0.54, width * 0.967, height * 0.968),
                (0.78, width * 0.877, height * 0.88),
                (0.9, width * 0.724, height * 0.756),
                (0.98, width * 0.43, height * 0.5),
                (1, width * 0.15, height * 0.16),
            ],
            tint,
            power=0.593,
            sides=40,
        )
    plate(actor.rubber, head, base - 0.134 * Y, (0.129, 0.069, 0.018), INK, axis=Y)
    for n in range(5):
        plate(
            actor.metal,
            head,
            base - 0.144 * Y + (n - 2) * 0.01 * Z,
            (0.102, 0.004, 0.004),
            ALLOY,
            axis=Y,
            sides=10,
        )
    for s, _ in SIDES:
        direction = Y * 0.996 + X * (0.089 * s)
        center = base + X * (s * 0.046) + Y * 0.131 + Z * 0.003
        plate(actor.rubber, head, center, (0.03, 0.056, 0.007), SEAL, axis=direction, power=0.77)
        plate(
            actor.optic,
            head,
            center + direction * 0.0025,
            (0.018, 0.043, 0.008),
            "d9fbff",
            axis=direction,
            power=0.78,
            sides=22,
        )
        t = base - Y * 0.019 + X * (s * 0.117)
        bearing(actor, head, t, s * X, 0.059, 0.021)
        cap(actor.shell, head, t + X * (s * 0.034), s * X, 0.052, 0.01, RESCUE, sides=28)
        cap(actor.shell, head, t + X * (s * 0.04), s * X, 0.041, 0.008, PORCELAIN, sides=28)
        cap(actor.metal, head, t + X * (s * 0.044), s * X, 0.021, 0.005, INK)
        cap(actor.metal, head, t + X * (s * 0.047), s * X, 0.012, 0.003, ALLOY)
        for y in (-0.029, 0.029):
            cap(
                actor.rubber, head, t + X * (s * 0.044) + Y * y, s * X, 0.0026, 0.002, SEAL, sides=8
            )
        for i in range(3):
            p = base + Vector((s * (0.057 + i * 0.011), 0.083 - 0.004 * i, -0.097))
            plate(actor.rubber, head, p, (0.006, 0.014, 0.017), INK, axis=Y, sides=10)
    p = base + Z * 0.125 + Y * 0.014
    plate(actor.shell, head, p, (0.037, 0.082, 0.011), RESCUE, power=0.29)
    plate(actor.metal, head, p + Y * 0.002 + Z * 0.006, (0.014, 0.036, 0.002), INK)


def chassis(actor):
    axis = Vector((0, -0.008, 0))
    cap(actor.metal, "Nape", axis + 1.577 * Z, Z, 0.055, 0.142, ALLOY)
    for i in range(5):
        cap(actor.rubber, "Nape", axis + (1.536 + i * 0.014) * Z, Z, 0.064, 0.012, INK)
    loft(
        actor.rubber,
        "Chest",
        axis + Z * 1.255,
        axis + Z * 1.549,
        [
            (0, 0.089, 0.066),
            (0.18, 0.12, 0.073),
            (0.45, 0.151, 0.092),
            (0.82, 0.164, 0.091),
            (0.93, 0.137, 0.084),
            (1, 0.076, 0.063),
        ],
        INK,
        power=0.67,
        sides=24,
    )
    loft(
        actor.shell,
        "Chest",
        Z * 1.274,
        Z * 1.547,
        [
            (0, 0.097, 0.067),
            (0.047, 0.118, 0.08),
            (0.21, 0.142, 0.093),
            (0.37, 0.15, 0.106),
            (0.69, 0.162, 0.118),
            (0.805, 0.153, 0.112),
            (0.91, 0.123, 0.095),
            (1, 0.077, 0.072),
        ],
        PEARL,
        power=0.63,
        sides=32,
    )
    plate(actor.rubber, "Chest", (0, 0.114, 1.449), (0.145, 0.062, 0.019), INK, axis=Y)
    plate(actor.metal, "Chest", (0, 0.124, 1.449), (0.134, 0.05, 0.006), ALLOY, axis=Y)
    plate(actor.rubber, "Chest", (0, 0.128, 1.449), (0.129, 0.044, 0.005), SEAL, axis=Y)
    for i in range(5):
        plate(
            actor.optic if i < 2 else actor.metal,
            "Chest",
            (-0.046 + i * 0.009, 0.131, 1.449),
            (0.004, 0.017, 0.003),
            "cffbff" if i < 2 else ASH,
            axis=Y,
            sides=8,
        )
    plate(actor.shell, "Chest", (0.041, 0.131, 1.449), (0.022, 0.021, 0.004), RESCUE, axis=Y)
    for i in range(4):
        plate(
            actor.rubber,
            "Chest",
            (0, 0.092 + i * 0.0037, 1.316 + 0.012 * i),
            (0.082 + i * 0.005, 0.007, 0.012),
            INK,
            axis=Y,
            sides=12,
        )
    plate(actor.metal, "Chest", (0, -0.115, 1.409), (0.193, 0.197, 0.039), INK, axis=-Y)
    plate(actor.shell, "Chest", (0, -0.138, 1.409), (0.156, 0.187, 0.032), ASH, axis=-Y)
    for i in range(7):
        plate(
            actor.rubber,
            "Chest",
            (0, -0.155, 1.37 + i * 0.013),
            (0.104, 0.007, 0.005),
            INK,
            axis=-Y,
            sides=10,
        )
    for i in range(6):
        p = Z * (1.076 + i * 0.035)
        plate(actor.rubber, "Spine", p, (0.215, 0.142, 0.087), INK, power=0.67)
        plate(actor.metal, "Spine", p + Z * 0.022, (0.218, 0.148, 0.015), ALLOY, power=0.63)
    plate(actor.metal, "Pelvis", (0, 0, 0.989), (0.286, 0.175, 0.167), INK, power=0.73)
    plate(actor.shell, "Pelvis", (0, 0, 1.03), (0.292, 0.186, 0.082), ASH, power=0.65)
    plate(actor.rubber, "Pelvis", (0, 0.09, 1.023), (0.112, 0.055, 0.017), INK, axis=Y)
    for s, side in SIDES:
        x = s * X
        for k in range(2):
            p = axis + x * (0.062 + k * 0.017)
            sweep(
                actor.metal if k else actor.rubber,
                (
                    p + Z * 1.285,
                    p + Z * 1.212 + Y * 0.075,
                    p + Z * 1.105 + Y * 0.063,
                    p + Z * 1.053,
                ),
                (0.008,) * 4,
                color(BRASS if k else INK),
                "Spine",
                ref=X,
            )
        ball(actor.rubber, "Clavicle" + side, mirror(SHOULDER, s), 0.077, INK, 20)
        ferrule(
            actor.metal, "Clavicle" + side, x * 0.1 + Z * 1.476, x * 0.213 + Z * 1.476, 0.051, ALLOY
        )
        for i in range(2):
            cap(
                actor.metal,
                "Chest",
                Vector((s * (0.104 - i * 0.007), 0.097, 1.455 - i * 0.069)),
                Y,
                0.006,
                0.006,
                ALLOY,
            )


def gauntlet(actor, sign, side):
    x = X * sign
    w = mirror(WRIST, sign)
    hand = "Wrist" + side
    ball(actor.rubber, hand, w, 0.032, SEAL)
    center = w - Z * 0.052
    plate(actor.rubber, hand, center, (0.049, 0.092, 0.094), INK, power=0.63)
    plate(
        actor.shell,
        hand,
        center + x * 0.022,
        (0.087, 0.074, 0.019),
        PORCELAIN,
        axis=x,
        ref=Y,
        power=0.55,
    )
    plate(actor.metal, hand, center + x * 0.032, (0.05, 0.033, 0.004), ASH, axis=x, ref=Y)
    cap(actor.rubber, hand, center + x * 0.035, x, 0.012, 0.004, INK)
    cap(actor.shell, hand, center + x * 0.038, x, 0.0075, 0.003, RESCUE)
    for k in (-1, 1):
        for j in (-1, 1):
            cap(
                actor.metal,
                hand,
                center + x * 0.032 + Y * 0.03 * k + Z * 0.02 * j,
                x,
                0.0027,
                0.002,
                ALLOY,
                sides=8,
            )
        plate(
            actor.rubber,
            hand,
            center - x * 0.022 + Y * 0.019 * k,
            (0.035, 0.054, 0.008),
            "303840",
            axis=-x,
            ref=Y,
        )
    for i, name in enumerate(DIGITS):
        points = [mirror(p, sign) for p in fingers(i)]
        thumb = i == 4
        if not thumb:
            sweep(
                actor.metal,
                (
                    w - Z * 0.013 + x * 0.021,
                    center + x * 0.022 + Y * (i - 1.5) * 0.021,
                    points[0] + x * 0.009,
                ),
                (0.0024,) * 3,
                color(BRASS),
                hand,
                ref=X,
                steps=5,
                sides=6,
            )
        for j in range(3):
            joint = name + str(j + 1) + side
            a, b = points[j : j + 2]
            direction = (b - a).normalized()
            r = (0.0104 if thumb else 0.0094) * (1 - 0.044 * j)
            axis = x if thumb else Y
            cap(actor.rubber, joint, a, axis, r, r * 2.03, SEAL, sides=12)
            for sign_axis in (-1, 1):
                cap(
                    actor.metal,
                    joint,
                    a + axis * (r * 1.067 * sign_axis),
                    axis,
                    r * 0.555,
                    r * 0.18,
                    BRASS,
                    sides=9,
                )
            a += direction * r * 0.53
            length = (b - a).length
            end = b - direction * (min(length * 0.32, 0.0045) if j != 2 else 0)
            loft(
                actor.shell,
                joint,
                a,
                end,
                [
                    (0, r * 0.73, r * 0.79),
                    (0.098, r, r * 0.96),
                    (0.83, r * 0.93, r * 0.91),
                    (1, r * 0.74, r * 0.74),
                ],
                PORCELAIN if j < 2 else PEARL,
                ref=axis,
                power=0.58,
                sides=12,
            )
            inward = -Y if thumb else -x
            plate(
                actor.rubber,
                joint,
                (a + end) * 0.5 + inward * r * 0.82,
                (r * 1.4, r * 0.49, (end - a).length * 0.86),
                INK,
                axis=direction,
                ref=axis,
                sides=8,
            )
            if j == 2:
                ball(actor.rubber, joint, b - direction * 0.003, r * 0.79, INK, 10)


def fairing(actor, joint, a, b, r, tip, accent):
    axis = (b - a).normalized()
    ferrule(actor.metal, joint, a, b, r * 0.57, ALLOY)
    length = (b - a).length
    start = a + axis * (r * 0.51)
    end = b - axis * (tip * 0.91)
    loft(
        actor.shell,
        joint,
        start,
        end,
        [
            (0, 0.68 * r, 0.68 * r),
            (0.059, 0.91 * r, 0.92 * r),
            (0.178, r, 1.1 * r),
            (0.42, 0.942 * r, 1.098 * r),
            (0.81, 1.06 * tip, 1.134 * tip),
            (0.964, tip, 1.05 * tip),
            (1, 0.97 * tip, 0.925 * tip),
        ],
        PEARL,
        ref=X,
        power=0.827,
        sides=24,
    )
    for t, radius, width, tint in (
        (0.03, 0.872 * r, 0.053, INK),
        (0.068, 0.972 * r, 0.015, ALLOY),
        (0.19, 1.014 * r, 0.116, accent),
        (0.279, 1.01 * r, 0.015, INK),
        (0.916, 1.069 * tip, 0.064, ASH),
        (0.989, 1.009 * tip, 0.034, INK),
    ):
        p = start.lerp(end, t)
        e = axis * (length * width * 0.5)
        loft(
            actor.metal if tint == ALLOY else actor.shell,
            joint,
            p - e,
            p + e,
            [
                (0, radius * 0.968, radius * 1.034),
                (0.11, radius, radius * 1.086),
                (0.89, radius, radius * 1.086),
                (1, radius * 0.968, radius * 1.034),
            ],
            tint,
            ref=X,
            power=0.827,
            sides=24,
        )
    for sign in (-1, 1):
        p = start.lerp(end, 0.494)
        outer = (X - axis * axis.x).normalized() * sign
        plate(
            actor.metal,
            joint,
            p + outer * (r * 0.85),
            (r * 0.398, r * 0.22, length * 0.356),
            ALLOY,
            axis=axis,
            ref=Y,
        )
        plate(
            actor.rubber,
            joint,
            p + outer * (r * 0.951),
            (r * 0.198, r * 0.06, length * 0.292),
            INK,
            axis=axis,
            ref=Y,
        )
        for t in (-0.123, 0.123):
            cap(
                actor.metal,
                joint,
                p + outer * (r * 1.009) + axis * length * t,
                outer,
                0.0037,
                0.0025,
                BRASS,
                sides=8,
            )


def limbs(actor):
    for s, side in SIDES:
        shoulder, elbow, wrist, hip, knee, ankle = (
            mirror(point, s) for point in (SHOULDER, ELBOW, WRIST, HIP, KNEE, ANKLE)
        )
        x = s * X
        fairing(actor, "Arm" + side, shoulder, elbow, 0.073, 0.055, RESCUE)
        bearing(actor, "Arm" + side, shoulder, x, 0.077, 0.068)
        bearing(actor, "Elbow" + side, elbow, x, 0.051, 0.045)
        fairing(actor, "Forearm" + side, elbow, wrist, 0.057, 0.039, RESCUE)
        for k in range(3):
            axis = (wrist - elbow).normalized()
            cap(
                actor.rubber,
                "Forearm" + side,
                wrist - axis * (0.015 + 0.008 * k),
                axis,
                0.035,
                0.006,
                SEAL,
            )
        gauntlet(actor, s, side)
        bearing(actor, "Hip" + side, hip, x, 0.074, 0.066)
        fairing(actor, "Hip" + side, hip, knee, 0.085, 0.064, ASH)
        bearing(actor, "Knee" + side, knee, x, 0.064, 0.063)
        plate(
            actor.shell, "Kneecap" + side, knee + Y * 0.047, (0.109, 0.06, 0.119), ASH, power=0.734
        )
        fairing(actor, "Knee" + side, knee, ankle, 0.07, 0.047, ASH)
        joint = "Ankle" + side
        bearing(actor, joint, ankle, x, 0.048, 0.045, detail=False)
        p = ankle - Z * ANKLE.z + Y * 0.055
        plate(
            actor.rubber, joint, p + Z * 0.022, (0.121, 0.253, 0.043), SEAL, power=0.478, sides=22
        )
        plate(
            actor.shell, joint, p + Z * 0.061, (0.114, 0.231, 0.079), PEARL, power=0.574, sides=22
        )
        plate(actor.metal, joint, p + Y * 0.103 + Z * 0.04, (0.113, 0.048, 0.06), ALLOY, power=0.55)
        for i in range(10):
            plate(
                actor.rubber,
                joint,
                p + Y * (0.107 - i * 0.024) + Z * 0.005,
                (0.103, 0.015, 0.009),
                INK,
                sides=8,
            )


def build():
    from _shared.patina import Field, pbr, smooth

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    actor = Figure("Kite")
    actor.eva = False
    actor.shell = actor.surface("Enamel", 0.36, 0.118)
    actor.metal = actor.surface("Actuators", 0.38, 0.73)
    actor.rubber = actor.surface("Elastomer", 0.67, 0.09)
    actor.visor = actor.surface("Visor", 0.165, 0.49)
    actor.optic = actor.surface("Photodiodes", 0.213, 0.19)
    light = actor.optic.material.node_tree.nodes.get("Principled BSDF")
    light.inputs["Emission Color"].default_value = (0.49, 0.88, 1, 1)
    light.inputs["Emission Strength"].default_value = 1.96
    skeleton(actor)
    chassis(actor)
    optics(actor)
    limbs(actor)
    f = Field(384, 194)
    wear = f.noise(22) + 0.49 * f.noise(48)
    brush = f.noise(167, 18)
    grain = f.noise(157)
    chip = smooth(0.61, 0.85, 0.54 * wear + 0.44 * grain + 0.23 * brush)
    pbr(
        [actor.shell, actor.metal],
        "Aircraft finish",
        0.971 + 0.032 * wear - 0.185 * chip,
        0.021 * grain + 0.009 * brush - 0.116 * chip,
        0.78,
        0.349 + 0.077 * wear + 0.055 * grain + 0.181 * chip,
    )
    actor.build()
    bake_transfer(
        [
            o
            for o in bpy.context.scene.objects
            if o.type == "MESH" and o.name not in ("Visor", "Photodiodes")
        ],
        radius=0.071,
        samples=48,
    )
    output = HERE.parents[1] / "public/assets/riders/robot/robot.glb"
    output.parent.mkdir(exist_ok=True, parents=True)
    export_draco_glb(
        str(output),
        export_apply=False,
        position_quantization=16,
        texcoord_quantization=15,
        compression_level=8,
        export_image_format="JPEG",
    )
    print(output, output.stat().st_size, "bytes")


if __name__ == "__main__":
    build()
