"""Fit the Blender Studio CC0 quad mesh to the rig using its anatomical face sets."""

from collections import defaultdict
from hashlib import sha256
from pathlib import Path

import bpy
from _shared.skinning import blend, ease
from mathutils import Vector
from rig import ANKLE, DIGITS, ELBOW, HIP, KNEE, SHOULDER, WRIST, fingers, mirror

SOURCE = Path(__file__).parent / "raw-textures/human_base_meshes_bundle.blend"
DIGEST = "3c121505651140ceb4d69fd1d8923f7788ffadd81672f5be14845a5f2c75c137"
REGION = {
    1: "body",
    18: "body",
    19: "body",
    20: "arm",
    21: "arm",
    11: "sleeve",
    12: "sleeve",
    9: "hand",
    10: "hand",
    23: "thigh",
    24: "thigh",
    15: "leg",
    16: "leg",
}


def source_body():
    if not SOURCE.exists() or sha256(SOURCE.read_bytes()).hexdigest() != DIGEST:
        raise RuntimeError("Place Blender Studio Human Base Meshes 1.4.1 in " + str(SOURCE.parent))
    with bpy.data.libraries.load(str(SOURCE), link=False) as (_, data):
        data.objects = ["GEO-body_male_realistic"]
    body = data.objects[0]
    mesh = body.data
    labels = mesh.attributes[".sculpt_face_set"].data
    uv = mesh.uv_layers.active.uv
    cells = []
    for f in mesh.polygons:
        tag = labels[f.index].value
        region = REGION.get(tag)
        if 64 <= tag <= 103:
            digit = (tag - 64) // 4 % 5
            if tag >= 84:
                digit = 4 - digit
            region = (digit, min((tag - 64) % 4, 2))
        if (
            region is None
            or (region == "body" and f.center.z > 1.419)
            or (region == "leg" and f.center.z < 0.141)
        ):
            continue
        face = tuple(reversed(f.vertices[:]))
        tex = tuple(uv[i].vector.copy() for i in reversed(f.loop_indices[:]))
        cells.append((region, face, tex))
    points = [Vector((abs(v.co.x), -v.co.y, v.co.z)) for v in mesh.vertices]
    signs = [1 if v.co.x > 0 else -1 for v in mesh.vertices]
    bpy.data.objects.remove(body, do_unlink=True)
    bpy.data.meshes.remove(mesh)
    return points, signs, cells


def segment(src, tip, dst, end, thickness):
    v = tip - src
    w = end - dst
    rotation = v.rotation_difference(w)

    def project(p):
        t = (p - src).dot(v) / v.length_squared
        return dst + w * t + (rotation @ (p - src - v * t)) * thickness

    return project


def projectors(eva):
    sh = Vector((0.175, -0.001, 1.323))
    el = Vector((0.294, 0.000, 1.091))
    wr = Vector((0.376, 0.063, 0.882))
    kn = Vector((0.139, -0.017, 0.448))
    hp = Vector((0.092, 0.002, 0.862))
    shoulder = SHOULDER.copy()
    if eva:
        shoulder.x += 0.026
    maps = {
        "body": lambda p: Vector((p.x * 1.13, p.y * 1.088, (p.z - 0.862) * 1.118 + HIP.z)),
        "thigh": segment(hp, kn, HIP, KNEE, 1.118),
        "leg": segment(kn, Vector((0.172, -0.059, 0.064)), KNEE, ANKLE, 1.123),
        "arm": segment(sh, el, shoulder, ELBOW, 1.126),
        "sleeve": segment(el, wr, ELBOW, WRIST, 1.159),
        "hand": segment(
            wr, Vector((0.415, 0.099, 0.792)), WRIST, WRIST + Vector((0, 0, -0.088)), 1.12
        ),
    }
    knuckles = (
        ((411, 66, 786), (421, 63, 758), (424, 63, 739), (429, 62, 727)),
        ((419, 88, 789), (430, 98, 759), (428, 106, 733), (431, 113, 718)),
        ((419, 111, 796), (430, 123, 769), (432, 136, 739), (435, 146, 725)),
        ((410, 130, 805), (419, 148, 783), (420, 160, 760), (423, 167, 747)),
        ((370, 117, 843), (367, 134, 841), (370, 158, 818), (369, 174, 814)),
    )
    for i, loops in enumerate(knuckles):
        src = [Vector(v) * 0.001 for v in loops]
        target = fingers(i)
        for j in range(3):
            maps[i, j] = segment(src[j], src[j + 1], target[j], target[j + 1], 1.20)
    return maps


def support(a, b, half, amount):
    return blend(blend(a, b, amount), half, 2.85 * amount * (1 - amount))


def weights(p, region, side):
    if isinstance(region, tuple):
        i, j = region
        return DIGITS[i] + str(j + 1) + side
    if region == "hand":
        return "Wrist" + side
    if region in {"arm", "sleeve"}:
        amount = ease(ELBOW.z + 0.091, ELBOW.z - 0.089, p.z)
        sleeve = blend("Elbow" + side, "Forearm" + side, ease(1.154, 0.965, p.z))
        arm = support("Arm" + side, sleeve, "ElbowFold" + side, amount)
        shoulder = ease(0.07, 0.222, p.x) * ease(1.571, 1.454, p.z)
        if p.z > 1.372:
            return blend("Clavicle" + side, arm, max(shoulder, ease(1.485, 1.389, p.z)))
        return arm
    if region in {"leg", "thigh"}:
        if p.z > 0.68:
            return support("Pelvis", "Hip" + side, "SeatFold" + side, ease(0.977, 0.775, p.z))
        return support("Hip" + side, "Knee" + side, "Kneecap" + side, ease(0.616, 0.443, p.z))
    base = blend("Pelvis", "Spine", ease(1.00, 1.145, p.z))
    core = blend(base, "Chest", ease(1.197, 1.37, p.z))
    if p.z > 1.346:
        return blend(core, "Clavicle" + side, ease(0.067, 0.19, p.x) * ease(1.346, 1.478, p.z))
    if p.z < 0.951:
        return blend("Pelvis", "SeatFold" + side, ease(0.951, 0.838, p.z) * ease(0.013, 0.111, p.x))
    return core


def average(items):
    total = defaultdict(float)
    for group in items:
        if isinstance(group, str):
            total[group] += 1
        else:
            for k, v in group.items():
                total[k] += v
    return {name: v / len(items) for name, v in total.items()}


def fit(eva, gloved):
    source, signs, cells = source_body()
    project = projectors(eva)
    selected = [c for c in cells if (c[0] == "hand" or isinstance(c[0], tuple)) == gloved]
    adjacent = defaultdict(set)
    tags = defaultdict(set)
    for region, face, _ in selected:
        for j, i in enumerate(face):
            tags[i].add(region)
            adjacent[i].update((face[j - 1], face[(j + 1) % len(face)]))
    vertices = {}
    bones = {}
    for i, group in tags.items():
        p = sum((project[g](source[i]) for g in group), Vector()) / len(group)
        side = "R" if signs[i] == 1 else "L"
        bones[i] = average([weights(p, g, side) for g in group])
        vertices[i] = mirror(p, signs[i])
    for k in range(6 if not gloved else 2):
        smoothed = {}
        bound = {}
        for i, n in adjacent.items():
            strength = 0.32 if gloved else 0.64
            smoothed[i] = vertices[i].lerp(
                sum((vertices[j] for j in n), Vector()) / len(n), strength
            )
            bound[i] = blend(bones[i], average([bones[j] for j in n]), 0.4)
        vertices = smoothed
        if k < 2:
            bones = bound
    indices = {v: i for i, v in enumerate(vertices)}
    return (
        list(vertices.values()),
        [bones[k] for k in vertices],
        [(region, tuple(indices[i] for i in face), uv) for region, face, uv in selected],
    )
