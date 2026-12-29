"""Bake the rooms for vibewrapped. Run from the project root with
blender -b --factory-startup -P scripts/art.py [-- motion books cook cooked magnets paper].
Only indexed PNGs ship. Requires Blender 5, uv and the bundled Pantry Square font.
"""

import json
import math
import os
import random
import struct
import sys
import zlib
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public/art"
WORK = ROOT / "shots/stage2"
for folder in (OUT, WORK):
    folder.mkdir(exist_ok=True, parents=True)
PALETTE = [
    "2a2233",
    "2f6b4f",
    "63b06a",
    "8ccb7a",
    "b3dda6",
    "d2eec7",
    "ecf8e4",
    "c4512a",
    "f07b3f",
    "ff9e5e",
    "ffbd8a",
    "ffdcbc",
    "e9b23c",
    "ffd95e",
    "ffe998",
    "fff5cc",
    "e8809a",
    "ffb0c0",
    "ffd6de",
    "4e79c7",
    "8fc1f0",
    "c3e0fa",
    "a58bd8",
    "cdb8f0",
    "e8ddfb",
    "fffdf6",
    "e4dccb",
    "8d869c",
]
PALETTE_BYTES = bytes.fromhex("".join(PALETTE))
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])


def ink_lut():
    # Equivalent to the room shader's two RGB lookup textures. Project each
    # 5-bit colour onto every palette segment, penalising high-contrast pairs.
    rgb = np.frombuffer(PALETTE_BYTES, np.uint8).reshape(-1, 3) / 255
    weights = np.array([0.9, 1.5, 0.7])
    luma = rgb @ [0.3, 0.59, 0.11]
    pixels = np.indices((32, 32, 32)).reshape(3, -1).T / 31
    best = np.full(len(pixels), np.inf)
    lut = np.zeros((len(pixels), 3))
    for i, a in enumerate(rgb):
        delta = pixels - a
        for j in range(i, len(rgb)):
            d = rgb[j] - a
            length = (d * weights) @ d
            t = (
                np.clip(delta @ (weights * d) / length, 0, 1)
                if length
                else np.zeros(len(pixels))
            )
            e = ((delta - t[:, None] * d) ** 2) @ weights + 0.5 * t * (1 - t) * length
            use = e < best
            best[use] = e[use]
            reverse = luma[i] > luma[j]
            lut[use, :2] = (j, i) if reverse else (i, j)
            lut[use, 2] = (1 - t[use]) if reverse else t[use]
    return lut


LUT = ink_lut()


def png(name, index, shadow=0):
    # Transparent index 28, translucent cast shadow 29.
    def chunk(kind, data):
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data))
        )

    h, w = index.shape
    data = b"".join(b"\0" + row.tobytes() for row in index.astype(np.uint8))
    img = b"\x89PNG\r\n\x1a\n" + chunk(
        b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 3, 0, 0, 0)
    )
    img += chunk(b"PLTE", PALETTE_BYTES + bytes.fromhex("fffdf62a2233"))
    img += chunk(b"tRNS", b"\xff" * 28 + bytes((0, shadow)))
    img += chunk(b"IDAT", zlib.compress(data, 9)) + chunk(b"IEND", b"")
    (OUT / (name + ".png")).write_bytes(img)
    print(name, w, h, len(img), flush=True)


def dither(rgb, dx=0, dy=0):
    grid = np.rint(np.clip(rgb, 0, 1) * 31).astype(int)
    a, b, t = LUT[grid @ [1024, 32, 1]].transpose(2, 0, 1)
    y, x = np.indices(a.shape)
    return np.where(
        np.floor(t * 255) / 255 > (BAYER[::-1][(y + dy) % 4, (x + dx) % 4] + 0.5) / 16,
        b,
        a,
    )


def linear(c):
    return (np.array(list(bytes.fromhex(c))) / 255) ** 2.2


def colour(c):
    if isinstance(c, int):
        return PALETTE[c]
    return c


def reset():
    global scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = int(os.getenv("LIGHT_SAMPLES", "24"))
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.sample_clamp_indirect = 2
    scene.cycles.filter_width = 0.01
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"
    scene.render.image_settings.file_format = "PNG"
    scene.render.dither_intensity = 0
    world = scene.world = bpy.data.worlds.new("Daylight")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (1, 0.96, 1, 1)
    bg.inputs[1].default_value = 0.57
    bpy.ops.object.light_add(type="SUN", location=(-6, -8, 10))
    key = bpy.context.object
    key.rotation_euler = Vector((0.58, 0.8, -0.85)).to_track_quat("-Z", "Y").to_euler()
    key.data.energy = 2.08
    key.data.angle = 0.19
    bpy.ops.object.light_add(type="AREA", location=(-6, -6, 7.8))
    soft = bpy.context.object
    soft.rotation_euler = Vector((6, 6, -6)).to_track_quat("-Z", "Y").to_euler()
    soft.data.energy = 290
    soft.data.shape = "DISK"
    soft.data.size = 4
    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object
    scene.camera.data.type = "ORTHO"


def render(name, w, h, scale, x, z, pitch=14):
    cam = scene.camera
    tilt = math.radians(pitch)
    cam.data.clip_end = 800
    cam.location = (x, -300 * math.cos(tilt), z + 300 * math.sin(tilt))
    cam.rotation_euler = (math.pi / 2 - tilt, 0, 0)
    cam.data.ortho_scale = max(w, h) / scale
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.filepath = str(WORK / (name + ".png"))
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(scene.render.filepath)
    data = np.array(im.pixels[:]).reshape(im.size[1], im.size[0], 4)[::-1]
    rgb = data[:, :, :3]  # Byte PNG image.pixels is already in sRGB.
    index = (
        dither(
            rgb,
            int(scene.render.border_min_x * w),
            h - int(scene.render.border_max_y * h),
        )
        if scene.render.use_border
        else dither(rgb)
    )
    index[data[:, :, 3] < 0.5] = 28
    return index


def group(pos=(0, 0, 0), yaw=0, parent=None):
    o = bpy.data.objects.new("assembly", None)
    scene.collection.objects.link(o)
    o.parent = parent
    o.location = pos
    o.rotation_euler.z = math.radians(yaw)
    return o


def finish(o, c, p, r=0, gloss=0.36):
    o.parent = p
    if r:
        bevel = o.modifiers.new("Rounded edges", "BEVEL")
        bevel.segments = 6
        bevel.width = r
        bevel.harden_normals = True
        o.modifiers.new("Normals", "WEIGHTED_NORMAL")
    key = colour(c) + str(gloss)
    mat = bpy.data.materials.get(key)
    if not mat:
        mat = bpy.data.materials.new(key)
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = (*linear(colour(c)), 1)
        shader.inputs["Roughness"].default_value = gloss
        shader.inputs["Specular IOR Level"].default_value = 0.29 if gloss < 0.4 else 0.1
    o.data.materials.append(mat)
    return o


def box(c, pos, dims, r=0.04, p=None, gloss=0.42):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    o = bpy.context.object
    for v in o.data.vertices:
        v.co = Vector(tuple(x * d for x, d in zip(v.co, dims)))
    return finish(o, c, p, r, gloss)


def disk(c, pos, r, h, p=None, edge=0.025, front=False, gloss=0.32):
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=r, depth=h, location=pos)
    o = bpy.context.object
    if front:
        o.rotation_euler.x = math.pi / 2
    return finish(o, c, p, edge, gloss)


def ball(c, pos, size, p=None, gloss=0.26):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, location=pos)
    o = bpy.context.object
    o.scale = size
    for f in o.data.polygons:
        f.use_smooth = True
    return finish(o, c, p, 0, gloss)


def path(c, points, r, p=None, closed=False):
    curve = bpy.data.curves.new("Pipe", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = r
    curve.bevel_resolution = 3
    curve.use_fill_caps = True
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for point, v in zip(spline.points, points):
        point.co = (*v, 1)
    spline.use_cyclic_u = closed
    o = bpy.data.objects.new("Pipe", curve)
    scene.collection.objects.link(o)
    return finish(o, c, p)


def ring(c, pos, r, thick, p=None, front=False):
    bpy.ops.mesh.primitive_torus_add(
        major_segments=64,
        minor_segments=12,
        major_radius=r,
        minor_radius=thick,
        location=pos,
    )
    o = bpy.context.object
    if front:
        o.rotation_euler.x = math.pi / 2
    for f in o.data.polygons:
        f.use_smooth = True
    return finish(o, c, p)


def spin(c, points, p=None):
    vertices, faces = [], []
    for i, (r, z) in enumerate(points):
        for j in range(80):
            a = j * math.tau / 80
            vertices.append((r * math.cos(a), r * math.sin(a), z))
            if i:
                k = (i - 1) * 80 + j
                b = (i - 1) * 80 + (j + 1) % 80
                faces.append((k, b, b + 80, k + 80))
    mesh = bpy.data.meshes.new("Turned profile")
    mesh.from_pydata(vertices, [], faces)
    for f in mesh.polygons:
        f.use_smooth = True
    o = bpy.data.objects.new("Turned profile", mesh)
    scene.collection.objects.link(o)
    return finish(o, c, p, 0, 0.23)


def wall(kind):
    # Warm side light, ceramic splashback, solid counter with a rounded nosing.
    c = {"cook": "bedef7", "cooked": "ffe1c4", "books": "c9eabe"}[kind]
    box(c, (0, 4.6, 4), (78, 0.32, 42))
    bpy.ops.object.light_add(type="AREA", location=(-5.5, 1.5, 8.5))
    window = bpy.context.object
    window.rotation_euler = Vector((1, 3, -0.2)).to_track_quat("-Z", "Y").to_euler()
    window.data.energy = 58 if kind != "cook" else 32
    window.data.size = 8
    if kind != "books":
        for x in range(-7, 8):
            for z in range(2):
                box(
                    c,
                    (x * 2.4, 4.37, z * 2.4 + 1.2),
                    (2.399, 0.15, 2.399),
                    0.025,
                    gloss=0.49,
                )
        box(c, (0, 4.375, 4.82), (65, 0.16, 0.04), 0.01)
    top = {"cook": "ffefd0", "cooked": "f6bc8c", "books": "ffbb87"}[kind]
    box(top, (0, -0.1, -0.24), (74, 9.2, 0.48), 0.11)
    box("f6a26c", (0, -0.1, -1), (74, 8.94, 1.15), 0.07)
    box("ffc099", (0, 0, -6.11), (74, 8.79, 9.35), 0.04)
    box(top, (0, 4.22, 0.18), (70, 0.36, 0.36), 0.07)
    for x in range(-4, 5):
        box("e58651", (x * 7.5, -4.41, -6), (0.06, 0.06, 9.1), 0.01)
        box("ffbc7a", (x * 7.5 + 3.75, -4.58, -2.19), (2.15, 0.37, 0.21), 0.09)


def daisy(pos, scale, p):
    x, y, z = pos
    for a in np.arange(6) * math.tau / 6:
        ball(
            25,
            (x + scale * 0.32 * math.sin(a), y, z + scale * 0.32 * math.cos(a)),
            (0.155 * scale, 0.035, 0.24 * scale),
            p,
        ).rotation_euler.y = a
    disk(13, (x, y - 0.04, z), 0.20 * scale, 0.07, p, front=True)


def toast(level, parent):
    # Rounded loaf outline with a rolled crown and a narrower neck.
    t = rig("Toast", (0.03, -0.46, 3.45), parent=parent)
    t.rotation_euler.y = -0.09
    crust, face, edge = [
        ("eeb96d", "fff2ba", "ffdf99"),
        ("cf7c3d", "ffce79", "fda450"),
        ("a04323", "ed8a3b", "cb642e"),
        ("562326", "a0351d", "783525"),
        ("411f26", "312333", "512b27"),
    ][level]
    outline = [
        (-1.65, -0.35),
        (1.65, -0.35),
        (1.65, 1.95),
        (1.98, 2.25),
        (2, 2.62),
        (1.8, 2.96),
        (1.43, 3.2),
        (0.86, 3.35),
        (0.23, 3.33),
        (-0.42, 3.39),
        (-1.1, 3.31),
        (-1.7, 3.12),
        (-2.02, 2.79),
        (-2.05, 2.33),
        (-1.65, 1.94),
    ]
    for c, y, s, d in [
        (crust, 0, 1, 0.62),
        (edge, -0.30, 0.90, 0.065),
        (face, -0.34, 0.835, 0.05),
    ]:
        pts = [
            (x * s, y + q * d / 2, (z - 1.44) * s + 1.44)
            for q in (-1, 1)
            for x, z in outline
        ]
        n = len(outline)
        faces = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
        faces.extend((i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n))
        mesh = bpy.data.meshes.new("Brioche")
        mesh.from_pydata(pts, [], faces)
        obj = bpy.data.objects.new("Brioche", mesh)
        scene.collection.objects.link(obj)
        finish(obj, c, t, 0.12 if s == 1 else 0.02, 0.7)
    rng = random.Random(453)
    for _ in range(55):
        x, z = rng.uniform(-1.27, 1.27), rng.uniform(0.55, 2.8)
        r = rng.uniform(0.022, 0.057)
        ball(crust, (x, -0.365, z), (r, 0.01, r * rng.uniform(0.6, 1.6)), t, 0.76)
    return t


def demo_slice(parent):
    # The same brioche as the finale, with a scorched play mark on its face.
    bread = toast(2, parent)
    for scale, depth, shade in [
        (1.14, 0.368, "b75020"),
        (1.04, 0.372, "7e301c"),
        (0.93, 0.376, "502320"),
    ]:
        points = [
            (x * scale, -depth, 1.73 + z * scale)
            for x, z in [
                (-0.51, -0.80),
                (-0.4, -0.83),
                (0.91, -0.07),
                (0.91, 0.06),
                (-0.4, 0.84),
                (-0.51, 0.79),
            ]
        ]
        mesh = bpy.data.meshes.new("Scorch")
        mesh.from_pydata(points, [], [tuple(range(len(points)))])
        burn = bpy.data.objects.new("Scorch", mesh)
        scene.collection.objects.link(burn)
        finish(burn, shade, bread, gloss=0.91)
    return bread


def demo_button():
    reset()
    wall("cooked")
    empty = render("counter", 840, 460, 31, -160 / 31, 3.32)
    p = toaster()
    bread = demo_slice(p)
    # Leave the sign-in side of the worktop clear. Extra tile columns
    # let a short laptop screen use the smaller integer pixel scale.
    kitchen = render("kitchen", 840, 460, 31, -160 / 31, 3.32)
    png("kitchen", np.vstack([kitchen, empty]))
    # Render a local patch of the real kitchen for each position. Keep the
    # camera and Bayer phase identical to cooked-{tall,wide}-2.
    for name, w, h, scale, x, left, top, width, height in [
        ("wide", 840, 460, 31, -160, 496, 92, 148, 140),
        ("tall", 280, 420, 13, 0, 104, 152, 64, 60),
    ]:
        if name == "tall":
            jam()
        scene.render.use_border = scene.render.use_crop_to_border = True
        scene.render.border_min_x = (left + 0.1) / w
        scene.render.border_max_x = (left + width + 0.1) / w
        scene.render.border_min_y = (h - top - height + 0.1) / h
        scene.render.border_max_y = (h - top + 0.1) / h
        frames = []
        for offset in (0, 0.22, -0.28, 0.55, 0.91):
            bread.location.z = 3.45 + offset
            frame = render("toast-" + name, w, h, scale, x / scale, 3.32)
            frames.append(frame)
        png("toast-" + name, np.vstack(frames))

    reset()
    bread = demo_slice(group((0, 0, 0), -12))
    bread.location.z = -1.51
    icon = render("icon", 64, 64, 15, -0.26, -0.12, 5)
    png("icon", icon)
    (OUT / "icon.png").replace(ROOT / "src/app/icon.png")


def toaster():
    p = group((0, 0, 0.08), -14)
    for x in (-2.46, 2.46):
        for y in (-1.2, 1.2):
            box(0, (x, y, 0.12), (0.63, 0.52, 0.4), 0.12, p)
    box(1, (0, 0, 0.38), (6.24, 3.62, 0.36), 0.16, p)
    box(26, (0, 0, 0.54), (6.45, 3.82, 0.3), 0.15, p, 0.23)
    box("83d59a", (0, 0, 2.03), (6.62, 4, 3.14), 0.77, p, 0.19)
    box("c3edd2", (0, 0, 3.39), (5.99, 3.54, 0.51), 0.25, p, 0.24)
    box(26, (0, 0, 3.63), (5.4, 2.89, 0.12), 0.06, p, 0.17)
    for y in (-0.58, 0.64):
        box(27, (0, y, 3.69), (4.97, 1, 0.07), 0.03, p)
        box(0, (0, y, 3.73), (4.77, 0.78, 0.06), 0.03, p)
    # Thermostat, fluted knob, graduated dial and push switches
    x, z = 1.61, 1.95
    disk(1, (x, -1.997, z), 0.66, 0.09, p, front=True)
    disk(26, (x, -2.10, z), 0.6, 0.2, p, 0.08, True)
    disk(25, (x, -2.23, z), 0.52, 0.21, p, 0.07, True)
    box(
        7, (x + 0.13, -2.346, z + 0.22), (0.09, 0.05, 0.4), 0.02, p
    ).rotation_euler.y = 0.52
    for a in np.linspace(-2.25, 2.25, 9):
        box(
            1,
            (x + 0.82 * math.sin(a), -2.005, z + 0.82 * math.cos(a)),
            (0.074, 0.044, 0.165),
            0.01,
            p,
        ).rotation_euler.y = a
    for i, c in enumerate([7, 25, 25]):
        disk(1, (0.39, -2.025, 2.36 - i * 0.49), 0.193, 0.08, p, front=True)
        disk(c, (0.39, -2.12, 2.36 - i * 0.49), 0.145, 0.12, p, front=True)
    daisy((-1.44, -2, 2.01), 1.43, p)
    for x in (-2.38, -0.56):
        for i in range(2):
            ball(25, (x, -2, 1.75 + i * 0.48), (0.065, 0.025, 0.065), p)
    box(1, (3.334, -0.03, 1.97), (0.06, 0.29, 1.95), 0.03, p)
    box(27, (3.58, 0, 2.74), (0.58, 0.2, 0.14), 0.05, p)
    box("f57e43", (3.94, 0, 2.72), (0.66, 1.38, 0.32), 0.15, p, 0.19)
    path(
        0,
        [(2.74, 1, 0.38), (4.35, 1.65, 0.11), (5.27, 2, 0.1), (7.0, 2.6, 0.08)],
        0.06,
        p,
    )
    return p


def jam():
    p = group((-4.36, -0.65, 0), 12)
    disk("bd3047", (0, 0, 0.89), 0.82, 1.71, p, 0.17, gloss=0.17)
    disk(25, (0, 0, 0.93), 0.83, 0.83, p, 0.04)
    daisy((0, -0.84, 0.93), 0.6, p)
    disk(7, (0, 0, 1.74), 0.79, 0.27, p)
    for j in range(24):
        a = j * math.pi / 12
        box(
            17 if j % 2 else 25,
            (0.79 * math.sin(a), 0.79 * math.cos(a), 1.76),
            (0.22, 0.07, 0.25),
            0.012,
            p,
        ).rotation_euler.z = -a
    disk(17, (0, 0, 1.9), 0.80, 0.05, p)
    for i in range(3):
        for j in range(3):
            box(
                25 if (i + j) % 2 else 16,
                ((i - 1) * 0.39, (j - 1) * 0.39, 1.93),
                (0.38, 0.38, 0.02),
                0.01,
                p,
            )
    # Woven pink check napkin.
    p = group((-3, -2.5, 0.013), -9)
    for i in range(13):
        for j in range(5):
            box(
                [25, 18, 18, 17][(i % 2) * 2 + j % 2],
                ((i - 6) * 0.4, (j - 2) * 0.4, 0),
                (0.403, 0.403, 0.04),
                0.003,
                p,
            )
    box(25, (-0.75, 0, 0.105), (2.6, 1.46, 0.18), 0.08, p)
    box(13, (-0.76, 0, 0.405), (1.92, 1.01, 0.47), 0.12, p)
    rng = random.Random(10)
    for i in range(18):
        r = rng.uniform(0.022, 0.077)
        ball(
            8,
            (rng.uniform(-2.3, 3.9), rng.uniform(-3.84, -2.63), 0.048),
            (r, r, r),
            None,
        )


def mug(pos, c):
    p = group(pos, 14)
    spin(
        c,
        [
            (0, 0),
            (0.74, 0),
            (0.85, 0.1),
            (0.97, 1.51),
            (0.94, 1.56),
            (0.85, 1.56),
            (0.76, 0.16),
            (0, 0.16),
        ],
        p,
    )
    disk("663324", (0, 0, 1.32), 0.86, 0.14, p)
    ring(c, (1.02, 0, 0.83), 0.48, 0.127, p, True)
    ring(25, (0, 0, 1.55), 0.90, 0.05, p)
    for z in [0.32, 0.46]:
        ring(25, (0, 0, z), 0.83 + z * 0.075, 0.032, p)


def plant(x, y):
    p = group((x, y, 0))
    spin(
        "fb9cbc",
        [
            (0, 0),
            (0.77, 0),
            (0.96, 1.17),
            (1.08, 1.23),
            (1.08, 1.49),
            (0.89, 1.52),
            (0.85, 1.27),
            (0, 1.27),
        ],
        p,
    )
    disk(7, (0, 0, 1.32), 0.96, 0.15, p)
    for i in range(17):
        a = i * 2.4
        dx, dy = math.cos(a), math.sin(a)
        h = 2.1 + (i % 6) * 0.38
        length = 0.4 + (4 - h) * 0.43
        b = (length * dx, length * dy, h)
        path(
            2,
            [(dx * 0.3, dy * 0.3, 1.31), (0.52 * dx, 0.52 * dy, h - 0.43), b],
            0.037,
            p,
        )
        leaf = ball([1, 2, 3, 2][i % 4], b, (0.41, 0.149, 0.82), p, 0.51)
        leaf.rotation_euler = (
            Vector((dx, dy, h - 2.7)).to_track_quat("Z", "X").to_euler()
        )


def books():
    wall("books")
    # Alternating bindings and fore-edges, publisher's foil, two satin bookmarks.
    stack = [
        (0.11, 7.73, 4.45, 1.03, -7, 19, True),
        (-0.36, 7.27, 4.32, 0.82, 8, 17, False),
        (0.32, 7.07, 4.35, 1.17, -13, 8, True),
        (-0.1, 6.71, 4.12, 0.86, 4, 23, False),
        (-0.54, 6.34, 4.18, 1.09, 13, 1, True),
        (0.27, 6.73, 4.17, 0.78, -9, 13, False),
        (0.12, 5.91, 3.87, 0.94, 5, 16, True),
    ]
    z = 0
    for i, (x, w, d, h, a, c, spine) in enumerate(stack):
        p = rig("Book" + str(i), (x, 0, z), a)
        for y in (0.064, h - 0.064):
            box(c, (0, 0, y), (w, d, 0.128), 0.046, p)
        box("fff3ce", (0, 0, h * 0.5), (w - 0.29, d - 0.26, h - 0.235), 0.044, p)
        if spine:
            box(c, (0, -d / 2 + 0.12, h * 0.5), (w, 0.37, h), 0.16, p)
            for sign in (-1, 1):
                for offset in (0.42, 0.57):
                    box(
                        14,
                        (sign * (w / 2 - offset), -d / 2 - 0.077, h / 2),
                        (0.074, 0.036, h - 0.14),
                        0.014,
                        p,
                    )
            box(14, (0, -d / 2 - 0.088, h / 2), (2.4, 0.06, h * 0.46), 0.02, p)
            box(c, (0, -d / 2 - 0.13, h / 2), (2.21, 0.031, h * 0.32), 0.015, p)
            for j in range(-1, 2):
                box(
                    14, (j * 0.51, -d / 2 - 0.16, h / 2), (0.135, 0.06, 0.135), 0.012, p
                ).rotation_euler.y = 0.78
        else:
            box(c, (0, d / 2 - 0.04, h / 2), (w, 0.29, h), 0.12, p)
            for k in (0.31, 0.49, 0.69):
                box(26, (0, -d / 2 + 0.13, h * k), (w - 0.34, 0.026, 0.028), 0.009, p)
            if i != 3:
                xx = 1.65 if i == 1 else -1.49
                box(7, (xx, -d / 2 - 0.105, h * 0.41), (0.4, 0.06, h * 0.8), 0.025, p)
                box(7, (xx, -d / 2 + 0.02, h * 0.8), (0.4, 0.3, 0.05), 0.024, p)
        z += h
    p = rig("Book7", (0, -0.78, z + 0.63), -9)
    for s in (-1, 1):
        ring(0, (s * 0.88, -0.5, 0), 0.68, 0.069, p, True)
        path(
            0,
            [
                (s * 1.53, -0.5, 0.16),
                (s * 1.58, 0.05, 0.17),
                (s * 1.28, 1.76, -0.25),
                (s * 1.11, 1.93, -0.55),
            ],
            0.074,
            p,
        )
    path(0, [(-0.22, -0.5, 0.08), (0, -0.5, 0.16), (0.22, -0.5, 0.08)], 0.062, p)
    plant(-5.26, 0.22)
    mug((4.21, -1, 0), 13)


def stove():
    scene.world.node_tree.nodes.get("Background").inputs[1].default_value = 0.68
    bpy.data.lights["Sun"].angle = 0.42
    wall("cook")
    p = group((0, 0, 0.1), -6)
    for x in [-2.8, 2.8]:
        for y in [-1.97, 1.97]:
            box(0, (x, y, 0), (0.65, 0.68, 0.27), 0.09, p)
    box("8ad3ae", (0, 0, 0.81), (7.94, 5.66, 1.51), 0.32, p, 0.25)
    box("fff7de", (0, 0, 1.48), (7.96, 5.72, 0.34), 0.16, p)
    for i in range(10):
        box(1, (-2.99 + i * 0.3, -2.828, 0.77), (0.132, 0.05, 0.52), 0.025, p)
    for x in (1.22, 2.53):
        disk(1, (x, -2.84, 0.8), 0.47, 0.15, p, front=True)
        disk(25, (x, -3, 0.8), 0.41, 0.33, p, 0.09, True)
        box(8, (x, -3.2, 0.83), (0.17, 0.13, 0.64), 0.057, p).rotation_euler.y = 0.41
    disk(27, (0, 0, 1.65), 2.34, 0.12, p)
    ring(0, (0, 0, 1.77), 2.08, 0.15, p)
    disk(0, (0, 0, 1.8), 1.64, 0.23, p)
    for a in np.arange(27) * math.tau / 27:
        ball(
            20, (1.85 * math.sin(a), 1.85 * math.cos(a), 1.99), (0.144, 0.138, 0.34), p
        )
    for a in np.arange(4) * math.pi / 2 + 0.78:
        box(
            0,
            (1.99 * math.sin(a), 1.99 * math.cos(a), 1.93),
            (0.22, 1.89, 0.55),
            0.08,
            p,
        ).rotation_euler.z = -a
    # Enameled cast iron with rolled lip and two integral loop handles.
    spin(
        "ff7234",
        [
            (0, 2.2),
            (2.23, 2.2),
            (2.44, 2.24),
            (2.65, 2.48),
            (2.78, 2.85),
            (2.87, 4.68),
            (2.95, 4.82),
            (2.94, 4.94),
            (2.77, 4.94),
            (2.63, 2.75),
            (0, 2.75),
        ],
        p,
    )
    ring(25, (0, 0, 4.89), 2.89, 0.084, p)
    for z in [2.87, 3.06]:
        ring("ffb258", (0, 0, z), 2.78, 0.043, p)
    # Painted petal band follows the curved front of the enamel.
    for i in range(9):
        a = (i - 4) * 0.345
        petals = group((2.82 * math.sin(a), -2.82 * math.cos(a), 3.78), parent=p)
        petals.rotation_euler.z = a
        for b in np.arange(5) * math.tau / 5:
            ball(
                15,
                (0.215 * math.sin(b), -0.008, 0.215 * math.cos(b)),
                (0.098, 0.035, 0.155),
                petals,
            ).rotation_euler.y = b
        disk(13, (0, -0.021, 0), 0.115, 0.042, petals, front=True)
    for s in [-1, 1]:
        path(
            "fa7132",
            [
                (
                    s * (2.71 + 1.23 * math.sin(t)),
                    0.94 * math.cos(t),
                    4.15 + math.sin(t) * 0.29,
                )
                for t in np.linspace(0, math.pi, 40)
            ],
            0.19,
            p,
        )
    disk("ffb83c", (0, 0, 4.6), 2.82, 0.14, p)
    for i in range(24):
        a = i * 2.4
        d = 1 + (i % 7) * 0.24
        ball(
            [2, 9, 15, 12][i % 4],
            (d * math.sin(a), d * math.cos(a), 4.64),
            (0.24, 0.19, 0.19),
            p,
        )
    lid = rig("Lid", (0.61, 0.08, 5.98), parent=p)
    lid.rotation_euler.y = 0.39
    spin(
        "ff7437",
        [
            (0, -0.1),
            (2.89, -0.1),
            (3, -0.03),
            (3, 0.11),
            (2.82, 0.17),
            (2.47, 0.38),
            (2, 0.49),
            (1.3, 0.64),
            (0.66, 0.69),
            (0, 0.72),
        ],
        lid,
    )
    ring(25, (0, 0, 0), 2.95, 0.073, lid)
    ring(9, (0, 0, 0.42), 2.27, 0.063, lid)
    disk(0, (0, 0, 0.81), 0.41, 0.26, lid)
    disk(0, (0, 0, 1.03), 0.68, 0.39, lid, 0.16)
    crock = group((4.68, 1.94, 0), -6)
    disk(17, (0, 0, 1.45), 0.98, 2.85, crock, 0.15)
    disk(7, (0, 0, 2.86), 0.8, 0.06, crock)
    daisy((0, -1, 1.64), 0.92, crock)
    for i in range(3):
        ladle = group((0.32 * (i - 1), 0, 2.42), parent=crock)
        ladle.rotation_euler.y = (i - 1) * 0.27
        h = 2.68 - 0.48 * (i % 2)
        disk(10, (0, 0, h / 2), 0.115, h, ladle)
        if i == 2:
            box(10, (0, 0, h), (0.76, 0.28, 1.48), 0.12, ladle)
        else:
            ball(10, (0, 0, h), (0.44, 0.19, 0.74), ladle)
    # Steam wisps sampled in the same grid, composited in three held frames.
    for mode, scale in (("tall", 1), ("wide", 2)):
        for frame in range(3):
            row, col = np.indices((68 * scale, 64 * scale))
            y, x = row / scale, col / scale
            steam = np.zeros_like(x)
            for i in range(3):
                f = (68 - y) / 68
                offset = (
                    5 * np.sin(f * 9 + i + 0.9 * frame)
                    - 17 * np.minimum(f * 4, 1)
                    + 10 * f
                )
                radius = 1.3 + f * 4.5
                steam += (
                    np.exp(
                        -(
                            ((x - (32 + i * 7 + offset - f * (1 - i) * 10)) / radius)
                            ** 2
                        )
                    )
                    * np.sin(math.pi * f) ** 0.51
                )
            png(
                f"steam-{mode}-{frame}",
                np.where(steam * 0.49 > (BAYER[row % 4, col % 4] + 0.5) / 16, 25, 28),
            )


def cast(index, dx, dy):
    canvas = np.full(index.shape, 28)
    canvas[dy:, dx:] = np.where(index[:-dy, :-dx] != 28, 29, 28)
    return np.where(index != 28, index, canvas)


def notes():
    for kind, paper, pin, tilt in [
        ("books", "ffdd79", 8, 2),
        ("cook", "ffc1d6", 20, -2),
        ("cooked", "fff4a8", 16, 2),
    ]:
        reset()
        p = group()
        p.rotation_euler.y = math.radians(tilt)
        box(paper, (0, 0, 0), (10, 0.07, 3.65), 0.026, p, 0.64)
        disk(pin, (4.34, -0.18, 1.67), 0.55, 0.31, p, 0.13, True, 0.12)
        ball(pin, (4.34, -0.35, 1.67), (0.49, 0.136, 0.49), p, 0.13)
        ball(25, (4.2, -0.494, 1.86), (0.095, 0.02, 0.075), p)
        for scale in (10, 13, 16):
            w, h = 11 * scale, 5 * scale
            pixels = render(kind + "-note", w, h, scale, 0, 0.09, 0)
            png(
                kind + "-note-" + str(scale),
                cast(pixels, round(0.18 * scale), round(0.21 * scale)),
                46,
            )


def paper_cannon():
    """A wind-up toy on the counter, exclusive to the Slop Cannon result."""
    reset()
    cart = group((0, 0, 0), 19)
    box(8, (0, 0, 0.61), (2.45, 1.08, 0.45), 0.16, cart)
    for sign in (-1, 1):
        for x in (-0.75, 0.75):
            for r, d, c in ((0.52, 0.51, 0), (0.43, 0.65, 16), (0.2, 0.73, 13)):
                disk(c, (x, sign * d, 0.52), r, 0.22, cart, 0.06, True)
    barrel = group((0, 0, 1.31), parent=cart)
    barrel.rotation_euler.y = math.radians(-53)
    ball(19, (0, 0, -0.64), (0.74, 0.74, 0.68), barrel)
    disk(19, (0, 0, 0.39), 0.75, 2.08, barrel, 0.12)
    for z, r, h, c in (
        (-0.52, 0.81, 0.19, 13),
        (1.1, 0.8, 0.13, 14),
        (1.45, 0.91, 0.43, 20),
        (1.68, 0.66, 0.03, 0),
    ):
        disk(c, (0, 0, z), r, h, barrel, 0.055)
    disk(13, (0, -0.76, 0.13), 0.29, 0.15, barrel, 0.03, True)
    for i, (x, z, roll) in enumerate(
        ((-1.67, 3.48, 22), (-2.53, 4.77, -13), (-4.1, 5.38, 34))
    ):
        page = group((x, 0, z), -19 + 18 * i)
        page.rotation_euler.y = math.radians(roll)
        page.rotation_euler.x = math.radians(5 - i * 13)
        box(25, (0, 0, 0), (0.89, 0.055, 1.12), 0.02, page)
        for k in range(3):
            box(
                19 if k else 16,
                (-0.1 if k == 2 else 0, -0.04, 0.29 - k * 0.22),
                (0.4 if k == 2 else 0.66, 0.03, 0.08),
                0.01,
                page,
            )
    for phone in (True, False):
        scale = 8 if phone else 19
        art = render("cannon", 8 * scale, 8 * scale, scale, -1.4, 3.23, 13)
        png(
            "cannon-" + ("tall" if phone else "wide"),
            cast(art, scale // 3, scale // 4),
            53,
        )


def magnets():
    # Pantry Square Bold outlines, extruded on an integer grid. Each atlas row is
    # one mould colour. Read the bundled TTF once, outside Blender's Python.
    import json
    import subprocess

    glyphs = json.loads(
        subprocess.check_output(
            [
                "uv",
                "run",
                "--with",
                "fonttools",
                "python",
                "-c",
                """
import json
from fontTools.ttLib import TTFont
f=TTFont('assets/fonts/arka/PantrySquare-Bold.ttf')
out=[]
for c in '0123456789%.,:×ABCDEFGHIJKLMNOPQRSTUVWXYZ':
    g=f['glyf'][f.getBestCmap()[ord(c)]]
    rings=[]
    a=0
    for b in g.endPtsOfContours:
        rings.append([(x-g.xMin,746-y) for x,y in g.coordinates[a:b+1]])
        a=b+1
    out.append(rings)
print(json.dumps(out))
""",
            ],
            cwd=ROOT,
        )
    )
    # Orthographic: the terraced sides catch less of the window light.
    colours = ["f27b3d", "61ab66", "e77895", "5e90d7", "f0b535"]
    for size in (14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56):
        cell = size * 3 // 2
        atlas = np.full((cell * len(colours), cell * len(glyphs)), 28)
        y, x = np.indices((cell, cell))
        for i, loops in enumerate(glyphs):
            face = np.zeros((cell, cell), bool)
            for loop in loops:
                for (a, b), (u, v) in zip(loop, loop[1:] + loop[:1]):
                    if b == v:
                        continue
                    yy = (y + 0.5) * 770 / size
                    xx = (x + 0.5) * 770 / size
                    face ^= ((b > yy) != (v > yy)) & (
                        xx < a + (u - a) * (yy - b) / (v - b)
                    )
            if i == 10:
                # Separate open counters and a steep diagonal survive even the smallest mould.
                u, v = (x + 0.5) / size, (y + 0.5) / size
                face = (abs(u + 0.69 * v - 0.90) < 0.084) & (v < 1)
                for cx, cy in ((0.205, 0.205), (0.92, 0.795)):
                    dist = (u - cx) ** 2 + (v - cy) ** 2
                    face |= (dist < 0.205**2) & (dist > 0.102**2)
            # The rim can fill both halves of the slashed
            # counter. Use the regular weight inside the zero instead.
            if i == 0:
                u, v = (x + 0.5) / size, (y + 0.5) / size
                bowl = (
                    abs((u - 0.35) / 0.222) ** 2.7 + abs((v - 0.5) / 0.385) ** 2.7
                ) < 1
                face[bowl] = abs(u[bowl] + 0.39 * v[bowl] - 0.55) < 0.05
            if size <= 20:
                # Give the open strokes a full cell of clearance on each side
                # of the rim on the smallest type.
                if i == 5:
                    face[(x < 0.30 * size) & (y >= size * 0.5) & (y < size * 0.715)] = (
                        False
                    )
                if i == 33:
                    face[(x < 0.26 * size) & (y > size * 0.46) & (y < size * 0.715)] = (
                        False
                    )
                    face[(x > 0.49 * size) & (y > size * 0.23) & (y < size * 0.445)] = (
                        False
                    )
                if i == 17:
                    face[(x > 0.45 * size) & (y > size * 0.28) & (y < size * 0.69)] = (
                        False
                    )
            # The 6 needs an open shoulder after adding the lip.
            if i == 6:
                face[(x > size * 0.44) & (y >= size * 0.14) & (y < size * 0.39)] = False
            depth = round(size * (0.041 if i == 10 else 0.056))

            if size <= 16:
                depth = 0
            sides = face.copy()
            for d in range(1, depth + 1):
                sides |= np.roll(face, (round(d * 0.5), d), axis=(0, 1))
            for j, c in enumerate(colours):
                pigment = np.array(list(bytes.fromhex(c))) / 255
                light = (
                    0.98
                    + 0.055 * (1 - y / size)
                    + 0.073
                    * np.exp(-(((x * 0.58 + y - 0.5 * size) / (0.24 * size)) ** 2))
                )
                rgb = light[:, :, None] * pigment
                rgb[~face] *= 0.48
                index = np.where(sides, dither(rgb), 28)
                # A few degrees of lean, baked into the mould at cell resolution.
                angle = [-0.037, 0.029, -0.024, 0.048, -0.051][j]
                if size <= 16:
                    angle = 0
                yy = np.rint(
                    y - angle * (x - size * 0.42) - max(1, size * 0.04)
                ).astype(int)
                xx = np.rint(x + angle * (y - size * 0.5) - max(1, size * 0.04)).astype(
                    int
                )
                index = np.where(
                    (yy >= 0) & (xx >= 0) & (yy < cell) & (xx < cell),
                    index[yy % cell, xx % cell],
                    28,
                )
                # The mould's narrow dark lip keeps pink and yellow legible
                # on similar wallpaper. Pad the tile so its edge never wraps.
                solid = np.pad(index != 28, 1)
                lip = (
                    solid[1:-1, :-2]
                    | solid[1:-1, 2:]
                    | solid[2:, 1:-1]
                    | solid[:-2, 1:-1]
                )
                if size < 20:
                    # Leave tiny counters open, shade the returns instead.
                    lip &= (solid[1:-1, :-2] != solid[1:-1, 2:]) | (
                        solid[2:, 1:-1] != solid[:-2, 1:-1]
                    )
                index[(index == 28) & lip] = 0
                index = cast(index, round(0.104 * size), round(0.148 * size))
                atlas[j * cell : (j + 1) * cell, i * cell : (i + 1) * cell] = index
        png("magnets-" + str(size), atlas[:, : 15 * cell], 38)
        for part in range(2):
            png(
                f"letters-{part}-{size}",
                atlas[:, (15 + 13 * part) * cell : (28 + 13 * part) * cell],
                38,
            )


def bake(kind, level=None):
    for phone in (True, False):
        w, h, x = (280, 420, 0) if phone else (720, 460, -100)
        scale = (13 if phone else 31) * {"books": 0.81, "cooked": 1, "cook": 0.91}[kind]
        name = kind + ("-tall" if phone else "-wide")
        if level is not None:
            name += "-" + str(level)
        data = render(
            name,
            w,
            h,
            scale,
            x / scale,
            {"books": 3.81, "cook": 3.5, "cooked": 3.32}[kind],
        )
        png(name, data)


# The other rooms. Register moving assemblies by name so a single mesh can
# be used for the finished plate and the short stop-motion exposure sheet.
def rig(name, pos=(0, 0, 0), yaw=0, parent=None):
    p = group(pos, yaw, parent)
    p.name = name
    return p


def room(c, floor=10, depth=4, trim=25):
    box(c, (0, depth, 4), (90, 0.3, 58))
    box(floor, (0, -149, -0.35), (90, 315, 0.7))
    box(trim, (0, depth - 0.23, 0.27), (90, 0.22, 0.54), 0.075)
    bpy.ops.object.light_add(type="AREA", location=(-5, depth - 2, 8))
    light = bpy.context.object
    light.rotation_euler = Vector((1, 3, -1)).to_track_quat("-Z", "Y").to_euler()
    light.data.energy = 54
    light.data.size = 7


def fridge():
    box("beeabc", (0, 2, 3), (54, 3, 52), 0.85)
    for side in (-1, 1):
        x = side * 6.9
        box(1, (x, 0.43, 4), (0.13, 0.16, 48))
        box("beeabc", (x + side * 3.1, 0.28, 4), (6.2, 0.63, 48), 0.31)
        for z in (1.35, 5.25):
            box(26, (x + side * 0.86, -0.29, z), (0.49, 0.76, 0.47), 0.15)
        box(25, (x + side * 0.86, -0.78, 3.3), (0.52, 0.58, 4.7), 0.25)
    for x, z, c in [
        (-4.85, 7.45, 8),
        (4.98, 1.23, 19),
        (5, 6.85, 16),
        (-5.7, 1.53, 13),
    ]:
        disk(c, (x, 0.36, z), 0.44, 0.34, front=True, edge=0.135)
        ball(25, (x - 0.1, 0.17, z + 0.14), (0.08, 0.02, 0.06))
    daisy((4.78, 0.39, 8.1), 1.65, None)
    daisy((-4.7, 0.39, 0.39), 1.3, None)


def intro():
    fridge()
    p = rig("Page", (0, 0, 4))
    box(7, (0, 0.32, 0), (8.21, 0.37, 7.3), 0.16, p)
    for i in range(4):
        box(
            15 if i % 2 == 0 else 25,
            (0, 0.08 - i * 0.08, -0.26 + i * 0.052),
            (8, 0.12, 7),
            0.055,
            p,
        )
    box(16, (0, -0.21, 2.61), (8.08, 0.18, 1.69), 0.08, p)
    for i in range(8):
        x = i - 3.5
        disk(0, (x, -0.32, 3), 0.145, 0.057, p, front=True)
        ring(0, (x, 0, 3.48), 0.53, 0.085, p).rotation_euler.y = math.pi / 2
    for s in (-1, 1):
        daisy((s * 3.18, -0.23, -2.64), 0.84, p)


def timepiece():
    room("ffd4df", "f2b984")
    p = rig("Clock", (0, 0, 3.69))
    for s in (-1, 1):
        leg = group((s * 1.47, 0, -2.85), parent=p)
        leg.rotation_euler.y = -s * 0.53
        disk(0, (0, 0, -0.29), 0.19, 1.22, leg)
        ball(0, (0, 0, -0.87), (0.34, 0.37, 0.23), leg)
        bell = rig(f"Bell{s}", (s * 2.17, 0, 2.73), parent=p)
        bell.rotation_euler.y = s * 0.68
        disk(0, (0, 0, 0), 0.17, 1.7, bell)
        disk(12, (0, 0, 0.33), 1.44, 0.23, bell, 0.1)
        ball(13, (0, 0, 0.38), (1.41, 1.4, 1.01), bell)
        disk(0, (0, 0, 1.43), 0.21, 0.28, bell)
    path(
        0,
        [
            (1.45 * math.cos(a), 0, 2.64 + 1.62 * math.sin(a))
            for a in np.linspace(0, math.pi, 36)
        ],
        0.085,
        p,
    )
    disk(8, (0, 0, 0), 3.36, 1.91, p, 0.35, True)
    ring(9, (0, -0.84, 0), 3.14, 0.2, p, True)
    disk(15, (0, -1, 0), 3, 0.2, p, front=True)
    for i in range(60):
        a = i * math.pi / 30
        big = i % 5 == 0
        box(
            7 if big else 27,
            (2.72 * math.sin(a), -1.12, 2.72 * math.cos(a)),
            (0.14 if big else 0.05, 0.06, 0.38 if big else 0.12),
            0.022,
            p,
        ).rotation_euler.y = a
    for s in [-1, 1]:
        disk(7, (s * 0.39, -1.13, -1.94), 0.075, 0.06, p, front=True)
    daisy((0, -1.14, -1.94), 0.55, p)
    mug((4.29, 0.6, 0), 19)
    plant(-5.2, 0.7)


def couch():
    room("ffe89e", "ffbb89")
    for i in range(11):
        for j in range(5):
            box(
                5 if (i + j) % 2 else 3,
                ((i - 5) * 1.21, -j * 1.21, 0.042),
                (1.211, 1.211, 0.082),
                0.01,
            )
    p = group((0, 0, 0.42), -4)
    for s in (-1, 1):
        for y in [-1.38, 1.41]:
            disk(7, (s * 4.6, y, -0.12), 0.25, 0.65, p)
    box(8, (0, 0, 0.51), (11.44, 3.96, 1.13), 0.41, p)
    for x in [-3.06, 0, 3.06]:
        box("ff934d", (x, -0.27, 1.26), (3.11, 3.55, 0.86), 0.36, p)
        back = group((x, 1.34, 2.58), parent=p)
        back.rotation_euler.x = -0.11
        box(9, (0, 0, 0), (3.12, 1.41, 3.74), 0.55, back)
        for a in [-0.66, 0.66]:
            for z in [-0.5, 0.5]:
                disk(8, (a, -0.706, z), 0.088, 0.045, back, front=True)
    for s in [-1, 1]:
        box(9, (s * 5.14, -0.05, 1.68), (1.31, 4.11, 2.56), 0.55, p)
        pillow = rig(f"Cushion{s}", (s * 3.41, -0.67, 2.74), s * -14, p)
        pillow.rotation_euler.y = 0.24 * s
        pillow.rotation_euler.x = -0.21
        box(17 if s == 1 else 13, (0, 0, 0), (2.08, 0.97, 2.14), 0.45, pillow)
        if s == 1:
            daisy((0, -0.5, 0), 1.43, pillow)
        else:
            for a in [-0.51, -0.17, 0.17, 0.51]:
                for z in [-0.51, -0.17, 0.17, 0.51]:
                    ball(15, (a, -0.486, z), (0.081, 0.02, 0.081), pillow)
    # Laptop and a trailing charging cable.
    laptop = rig("Laptop", (-0.36, -0.89, 1.75), 11, p)
    box(27, (0, 0, 0.04), (2.73, 1.83, 0.13), 0.063, laptop)
    panel = group((0, -0.91, 0.09), parent=laptop)
    panel.rotation_euler.x = 0.28
    box(21, (0, 0, 0.9), (2.72, 0.16, 1.81), 0.079, panel)
    daisy((0, -0.083, 0.9), 0.91, panel)
    path(
        25,
        [
            (1.25, -0.27, 0.07),
            (1.79, -0.32, 0.05),
            (1.99, -1.17, -0.14),
            (2.02, -1.27, -1.76),
            (2.37, -1.64, -2.07),
            (3.24, -1.55, -2.07),
        ],
        0.045,
        laptop,
    )
    mug((-3.39, -3.24, 0.09), 17)
    for j, c in enumerate([19, 13, 16]):
        box(
            c, (-1.26, -3.28, 0.19 + j * 0.24), (2.26, 1.51, 0.23), 0.045
        ).rotation_euler.z = 0.18 - j * 0.16


def keyboard():
    room("edddff", "f3c7b5")
    p = rig("Deck", (4.18, -1, 0), -9)
    p.rotation_euler.x = 0.26
    box(27, (0, 0, 0.4), (13.62, 6.89, 1.2), 0.55, p)
    box(25, (0, 0, 1), (13.62, 6.89, 0.69), 0.34, p)
    box(0, (0, 0, 1.35), (12.99, 6.23, 0.08), 0.04, p)
    for j in range(3):
        for i in range(6):
            key = rig(f"Key{i}{j}", ((i - 2.5) * 2.14, 2.05 - j * 2.05, 1.4), parent=p)
            c = 16 if i == j == 0 else 23 if i == 0 else 21 if j == 0 else 25
            box(c, (0, 0, 0.31), (2.04, 1.94, 0.67), 0.17, key)
            box(c, (0, 0, 0.62), (1.77, 1.68, 0.44), 0.21, key)
            if i + j > 0:
                if i == 1 and j == 2:
                    continue
                for k in range(2):
                    box(
                        27,
                        (-0.48, -0.35 + 0.18 * k, 0.846),
                        (0.34 - 0.13 * k, 0.055, 0.013),
                        0.006,
                        key,
                    )
    path(
        25,
        [
            (-3, 2.76, 0.82),
            (-4.2, 3.61, 0.66),
            (-5.78, 2.53, 0.1),
            (-7.01, 2.11, 0.1),
            (-7.5, 3.54, 0.1),
        ],
        0.115,
    )


def garden():
    room("c5e1ff", "ffca93", depth=6)
    box(7, (0, 0, 0.85), (13.35, 7.72, 1.63), 0.21)
    box(9, (0, -3.81, 0.9), (13.32, 0.29, 1.34), 0.12)
    for x in (-6.24, 6.24):
        for z in (0.52, 1.25):
            disk(7, (x, -3.96, z), 0.095, 0.08, front=True)
    for side in (-1, 1):
        box(9, (0, side * 3.79, 1.66), (13.6, 0.51, 0.38), 0.09)
        box(9, (side * 6.56, 0, 1.66), (0.48, 7.27, 0.38), 0.09)
    box("63352d", (0, 0, 1.64), (12.76, 7.22, 0.14))
    levels = ["212013132", "331221233", "123312112", "212133232", "332212133"]
    rng = random.Random(28)
    for row, line in enumerate(levels):
        for col, digit in enumerate(line):
            level = int(digit)
            x, y = (col - 4) * 1.39, (row - 2) * 1.39
            h = (0.22, 0.38, 0.67, 0.99)[level]
            box([7, 4, 3, 1][level], (x, y, 1.7 + h / 2), (1.3, 1.3, h), 0.085)
            if level:
                tuft = rig(f"Grass{row}{col}", (x, y, 1.7 + h - 0.05))
                for j in range(level * 3):
                    blade = ball(
                        [2, 4, 2, 3][level],
                        (rng.uniform(-0.45, 0.45), rng.uniform(-0.45, 0.45), h * 0.17),
                        (0.074, 0.085, h * rng.uniform(0.27, 0.56)),
                        tuft,
                    )
                    blade.rotation_euler.y = rng.uniform(-0.74, 0.74)
    box(7, (0, 2.83, 4.27), (0.63, 0.42, 4.36), 0.07)
    sign = group((0, 2.48, 6.32))
    sign.rotation_euler.x = -math.radians(31)
    box(7, (0, 0, 0), (7.4, 0.53, 3.62), 0.21, sign)
    box("ffda92", (0, -0.26, 0), (7.17, 0.26, 3.39), 0.12, sign)
    for x in (-3.24, 3.24):
        disk(7, (x, -0.4, 0), 0.125, 0.074, sign, front=True)


def expose(kind, phone, scale, z, pitch):
    w, h, x = (280, 420, 0) if phone else (720, 460, -100)
    if not phone and kind in ("time", "marathon", "words", "today", "night"):
        x = 100
    name = kind + ("-tall" if phone else "-wide")
    return name, render(name, w, h, scale, x / scale, z, pitch)


def cassette():
    room("ffdaae", "fcc491")
    p = group((0, 0, 0.12))
    for s in (-1, 1):
        box(0, (s * 3.64, 0.1, 0.13), (0.88, 2, 0.35), 0.15, p)
        box(0, (s * 4.28, 0.23, 4.97), (0.33, 0.44, 3.23), 0.12, p)
    box(0, (0, 0.23, 6.47), (8.83, 0.55, 0.47), 0.18, p)
    box(19, (0, 0, 2.47), (10.46, 2.64, 4.41), 0.43, p)
    box(20, (0, -1.24, 2.48), (10.34, 0.35, 4.17), 0.17, p)
    for s in [-1, 1]:
        x = s * 3.66
        for r, c, y in [
            (1.38, 25, 1.43),
            (1.26, 0, 1.49),
            (0.95, 27, 1.55),
            (0.81, 0, 1.57),
            (0.42, 26, 1.59),
            (0.32, 25, 1.63),
        ]:
            disk(c, (x, -y, 2.28), r, 0.09, p, front=True)
        for i in range(3):
            disk(0, (x + (i - 1) * 0.67, -1.49, 4), 0.21, 0.12, p, front=True)
    box(0, (0, -1.41, 3.93), (4.26, 0.14, 0.71), 0.052, p)
    for k in range(24):
        box(
            25,
            (k * 0.162 - 1.86, -1.49, 4.03),
            (0.04, 0.025, 0.3 if k % 4 == 0 else 0.17),
            0.01,
            p,
        )
    box(16, (0.45, -1.52, 3.93), (0.11, 0.03, 0.57), 0.01, p)
    tape = rig("Tape", (0, -1.49, 2.12), parent=p)
    box(0, (0, 0, 0), (4.33, 0.21, 2.52), 0.1, tape)
    box(15, (0, -0.12, 0.09), (3.97, 0.14, 2.09), 0.09, tape)
    for i, c in enumerate([8, 13, 3]):
        box(c, (0, -0.2, 0.91 - i * 0.16), (3.87, 0.02, 0.18), 0.009, tape)
    box(0, (0, -0.22, -0.09), (3.45, 0.07, 0.98), 0.035, tape)
    for s in (-1, 1):
        spool = rig(f"Spool{s}", (s, -0.27, -0.09), parent=tape)
        ring(25, (0, 0, 0), 0.29, 0.074, spool, True)
        for i in range(3):
            box(25, (0, 0, 0), (0.074, 0.061, 0.49), 0.018, spool).rotation_euler.y = (
                math.pi * i / 3
            )
    for j in range(6):
        box(
            16 if j == 0 else 25,
            ((j - 2.5) * 0.61, -0.54, 4.81),
            (0.56, 0.7, 0.37),
            0.07,
            p,
        )


def cabinet():
    room("d7eaca", "f8be8e")
    p = group()
    for s in [-1, 1]:
        for y in [-1, 1]:
            disk(0, (s * 3.12, y, 0.48), 0.47, 0.34, p, 0.08, True)
            disk(27, (s * 3.12, y - 0.2, 0.48), 0.24, 0.14, p, 0.06, True)
    box("287966", (0, 0, 4.45), (9, 3.41, 7.57), 0.31, p)
    box(4, (0, 0, 8.19), (9.33, 3.7, 0.34), 0.13, p)
    for i, c in enumerate([13, 17, 20, 4, 23, 10]):
        layer = rig("Drawer" + str(i), (0, -1.79, 7.35 - i * 1.09), parent=p)
        box(c, (0, 0, 0), (8.52, 0.44, 1.02), 0.1, layer)
        box(25, (0.06, -0.23, 0), (6.24, 0.06, 0.78), 0.029, layer)
        for s in (-1, 1):
            box(0, (s * 3.66, -0.24, 0), (0.62, 0.16, 0.14), 0.069, layer)
    # Hammer, tape measure and a tin of screwdrivers.
    tin = group((-2.67, 0.32, 8.35))
    disk(8, (0, 0, 0.7), 0.68, 1.4, tin, 0.08)
    ring(15, (0, 0, 1.39), 0.66, 0.049, tin)
    for i in range(4):
        screw = group(((i - 1.5) * 0.24, 0, 1.16), parent=tin)
        screw.rotation_euler.y = (i - 1.5) * 0.25
        disk(27, (0, 0, 0.58), 0.066, 1.2, screw)
        disk([19, 13, 1, 16][i], (0, 0, 1.49 + i % 2 * 0.27), 0.19, 1.01, screw, 0.13)
    disk(13, (2.81, -0.2, 9.13), 0.82, 1.18, edge=0.17, front=True)
    disk(0, (2.81, -0.88, 9.13), 0.54, 0.22, front=True)
    disk(25, (2.81, -1.03, 9.13), 0.37, 0.12, front=True)
    box(10, (-0.04, -0.74, 8.51), (3.51, 0.42, 0.33), 0.15)
    box(27, (1.4, -0.71, 8.63), (0.61, 1.6, 0.52), 0.07)


def jar():
    room("d5ebc6", "ffca93")
    p = group((0, 0, 0.03), -8)
    disk("89c7eb", (0, 0, 1.42), 1.92, 2.85, p, 0.36, gloss=0.15)
    disk(21, (0, 0, 2.96), 1.51, 0.49, p, 0.1)
    ring(25, (0, 0, 3.21), 1.59, 0.14, p)
    disk(19, (0, 0, 3.21), 1.5, 0.05, p)
    box(15, (0, -1.91, 1.53), (2.41, 0.18, 1.18), 0.085, p)
    for s in [-1, 1]:
        daisy((s * 0.87, -2.01, 1.55), 0.42, p)
    for i in range(3):
        for j in range(i * 3 + 1):
            disk(
                13,
                ((i - 1) * 2.54, -1.52 + i % 2 * 2.11, 0.07 + j * 0.152),
                0.62,
                0.151,
                edge=0.033,
            )
    for i, (x, z) in enumerate([(-0.65, 4), (0.37, 5.07)]):
        coin = rig(f"Coin{i}", (x, 0, z))
        coin.rotation_euler.y = 0.65 - i
        coin.rotation_euler.x = 0.31 + i * 0.56
        disk(13, (0, 0, 0), 0.61, 0.18, coin, 0.035, True)
        ring(12, (0, -0.09, 0), 0.48, 0.044, coin, True)
        box(12, (0, -0.1, 0), (0.13, 0.05, 0.61), 0.024, coin)


def bath():
    room("bfe3f9", "ffe9b5", 5)
    for x in range(-5, 6):
        for z in range(6):
            box("bfe3f9", (x * 2.4, 4.78, z * 2.4 + 1.2), (2.396, 0.18, 2.394), 0.034)
    p = group()
    for s in [-1, 1]:
        ball(12, (s * 4, -0.91, 0.48), (0.44, 0.38, 0.53), p)
    box(25, (0, 0, 2.09), (10.35, 4.04, 3.27), 1.38, p)
    box("fff8dc", (0, 0, 3.41), (11.02, 4.47, 0.53), 0.252, p)
    box(20, (0, 0, 3.68), (10.31, 3.89, 0.1), 0.049, p)
    path(
        12,
        [
            (4.49, 1, 3.58),
            (4.49, 1, 6.23),
            (4.31, 1, 6.46),
            (3.64, 1, 6.46),
            (3.42, 1, 6.23),
            (3.42, 1, 5.91),
        ],
        0.16,
    )
    rng = random.Random(12)
    for _ in range(67):
        r = rng.uniform(0.17, 0.54)
        ball(
            25,
            (
                rng.uniform(-4.75, 4.75),
                rng.uniform(-1.66, 1.8),
                rng.uniform(3.51, 3.97),
            ),
            (r, r, r),
        )
    for i in range(17):
        r = rng.uniform(0.18, 0.56)
        x = rng.choice([-1, 1]) * rng.uniform(3.9, 6.82)
        z = rng.uniform(5.1, 9.5)
        bubble = rig("Bubble" + str(i), (x, 0, z))
        ball(21, (0, 0, 0), (r, r, r), bubble)
        ball(
            25, (-r * 0.36, -r * 0.84, r * 0.34), (r * 0.21, r * 0.12, r * 0.21), bubble
        )
    daisy((0, -2.02, 2.25), 1.2, p)


def ducks():
    reset()
    for j in range(4):
        p = group((j * 4, 0, 0), [-56, 60, -31, 43][j])
        c = [13, 13, 17, 14][j]
        ball(c, (0, 0, 0.74), (1.07, 1.38, 0.8), p)
        ball(c, (0, -0.68, 1.67), (0.91, 0.88, 0.91), p)
        ball(c, (0, 1.12, 1.09), (0.43, 0.62, 0.36), p).rotation_euler.x = 0.52
        for s in [-1, 1]:
            ball(
                c, (s * 0.94, 0.15, 0.84), (0.23, 0.92, 0.38), p
            ).rotation_euler.x = 0.19
            ball(0, (s * 0.55, -1.34, 1.84), (0.125, 0.126, 0.147), p)
        ball(8, (0, -1.55, 1.46), (0.62, 0.54, 0.185), p)
        ball(9, (0, -1.54, 1.56), (0.54, 0.56, 0.144), p)
    for side in [12, 16, 20, 24, 32, 44, 56, 72]:
        png(f"ducks-{side}", render("ducks", 4 * side, side, side / 4, 6, 1.28, 9))


def night():
    box("3f3661", (0, 6, 3), (88, 0.4, 56))
    rng = random.Random(27)
    for i in range(84):
        x, z = rng.uniform(-15, 9), rng.uniform(1, 16)
        r = rng.choice([0.026, 0.043, 0.081])
        ball(15, (x, 5.69, z), (r, 0.03, r))
    moon = rig("Moon", (2.68, 4, 6.27))
    disk(14, (0, 0, 0), 1.54, 0.3, moon, 0.12, True)
    for obj in moon.children:
        obj.visible_shadow = False
    for x, z, r in [(-0.52, 0.56, 0.43), (-0.94, -0.1, 0.19), (0.33, -0.72, 0.31)]:
        disk(13, (x, -0.159, z), r, 0.04, moon, 0.014, True)
    box(23, (0, 1, -1.32), (60, 0.63, 3.01), 0.13)
    box(24, (0, 1, 0.17), (60, 2, 0.36), 0.12)
    for s in [-1, 1]:
        box(22, (s * 5.25, 1, 5), (0.43, 0.7, 11))
        for i in range(6):
            tube = group((s * (5.79 + i * 0.43), 0.22, 5.21))
            ball([23, 22][i % 2], (0, 0, 0), (0.39, 0.61, 8.98), tube)
    box(23, (0, 1, 9.61), (14, 0.7, 0.45))
    box("f8c5d7", (0, 1, -15), (70, 0.63, 26))
    box("f8c5d7", (0, 1, 23), (70, 0.63, 26))
    for s in [-1, 1]:
        box(18, (s * 21, 1, 5), (27, 1, 11))
    for obj in scene.objects:
        if obj.type == "MESH" and obj.location.y < 3 and obj.parent != moon:
            obj.visible_shadow = False
    plant(-5.39, -0.65)
    mug((4.93, -0.67, 0.28), 13)


def records():
    room("fcdbdb", "ffbd85")
    p = group((0, 0, 0.27), -5)
    box(7, (0, 0, 1.83), (10.52, 3.5, 3.81), 0.12, p)
    box(0, (0, -1.74, 1.89), (10.06, 0.13, 3.38), 0.05, p)
    rng = random.Random(28)
    for i in range(44):
        x = (i - 21.5) * 0.222
        h = rng.uniform(2.89, 3.34)
        c = rng.choice([0, 13, 25, 19, 8, 2, 20, 16, 23])
        box(c, (x, -1.8, 0.23 + h / 2), (0.2, 0.29, h), 0.022, p)
        for z in (0.55, 0.73, h - 0.41):
            box(25 if c != 25 else 7, (x, -1.96, z), (0.14, 0.023, 0.086), 0.009, p)
    box(10, (0, 0, 3.75), (10.72, 3.8, 0.28), 0.09, p)
    box(4, (-0.38, 0, 4.19), (7, 3.21, 0.64), 0.16, p)
    record = rig("Record", (-1.07, 0, 4.58), parent=p)
    for r, z, c in [
        (1.83, 0, 0),
        (1.73, 0.09, 27),
        (1.65, 0.16, 0),
        (0.57, 0.22, 16),
        (0.21, 0.26, 25),
    ]:
        disk(c, (0, 0, z), r, 0.12, record)
    box(25, (-0.33, -0.03, 0.29), (0.31, 0.14, 0.03), 0.01, record)
    path(
        0,
        [(2.51, 1, 4.52), (2.51, 1, 5.12), (1.93, 0.14, 5.12), (0.33, -0.43, 4.94)],
        0.083,
        p,
    )
    box(8, (0.34, -0.45, 4.88), (0.54, 0.31, 0.22), 0.04, p)
    for j in range(3):
        disk(25, (1.28 + j * 0.48, -1.64, 4.2), 0.15, 0.12, p, front=True)


def desk():
    room("ffe9b4", "f4b389")
    for x in [-6.12, 6.15]:
        p = rig("Cup" + str(int(x)), (x, 0.75, 0), 13)
        disk(20 if x < 0 else 16, (0, 0, 1.5), 0.83, 3, p, 0.15)
        disk(0, (0, 0, 3), 0.71, 0.055, p)
        for i in range(6):
            a = (i - 2.5) * 0.205
            pen = group((a * 0.83, 0.34 * math.sin(i * 2.4), 2.72), parent=p)
            pen.rotation_euler.y = a
            h = 2.81 + math.cos(i * 2.4) * 0.59
            disk([8, 3, 13, 19, 16, 1][i], (0, 0, h / 2), 0.117, h, pen)
            disk(26, (0, 0, h), 0.13, 0.22, pen)
            disk(17, (0, 0, h + 0.21), 0.119, 0.24, pen)
        daisy((0, -0.84, 1.78), 1.02, p)
    for i in range(3):
        box(25, (0, -0.8, 0.13 + i * 0.23), (8, 3, 0.23), 0.06).rotation_euler.z = (
            -0.096 + i * 0.109
        )


def pinboard():
    box("d9c3ef", (0, 1, 0), (60, 1, 56))
    box("ecac70", (0, 0, 4), (13, 0.92, 16), 0.44)
    box("ffc58b", (0, -0.48, 4), (12.39, 0.23, 15.29), 0.1)
    for k in range(4):
        p = group((0, -0.66 - k * 0.04, 4))
        p.rotation_euler.y = [0.03, -0.066, 0.025, 0][k]
        box([17, 14, 5, 25][k], (0, 0, 0), (11.31, 0.04, 14.12), 0.018, p)
    clip = rig("Clip", (0, -1, 11.28))
    box(0, (0, 0, 0), (4.6, 0.45, 1.44), 0.21, clip)
    box(27, (0, -0.21, 0.21), (4.32, 0.21, 0.71), 0.1, clip)
    ring(0, (0, 0.11, 0.73), 0.83, 0.145, clip, True)
    for x in [-1.61, 1.61]:
        disk(25, (x, -0.37, 0.21), 0.143, 0.05, clip, front=True)
    for i, c in enumerate([16, 3, 13, 20]):
        box(c, (5.92, -0.58, 9 - i * 1.61), (1.36, 0.16, 1.21), 0.075)
    daisy((-5.6, -0.86, 10.69), 1.47, None)


def strips():
    for typ in ["pencil", "spine", "tower"]:
        for i, c in enumerate([21, 14] if typ == "tower" else [8, 19, 2, 16, 22]):
            reset()
            if typ == "tower":
                box(19 if i == 0 else 7, (0, 0, 0), (3.82, 0.9, 120))
                for j in range(38):
                    for x in [-1, 1]:
                        if (x + j) % 5:
                            box(c, (x, -0.52, 58 - j * 3), (1.04, 0.18, 1.67))
                a = render("tower", 4, 120, 1, 0, 0, 0)
            else:
                if typ == "pencil":
                    box(c, (-0.5, 0, 0), (259, 7, 8), 1.72)
                    box(26, (-121, 0, 0), (5, 8, 8), 0.5)
                    box(17, (-126, 0, 0), (4, 7.6, 7.82), 0.7)
                    for x, col, r, l in [(124, 11, 4, 9), (128, 0, 1.5, 3)]:
                        bpy.ops.mesh.primitive_cone_add(
                            vertices=12,
                            radius1=r,
                            radius2=0,
                            depth=l,
                            location=(x, -4, 0),
                        )
                        cone = bpy.context.object
                        cone.rotation_euler.y = math.pi / 2
                        finish(cone, col, None)
                    # The cut wood replaces the final length of paint.
                    next(
                        o for o in scene.objects if o.name == "Cube"
                    ).location.x = -8.75
                else:
                    box(c, (0, 0, 0), (259, 6, 8), 0.92)
                    for x in [111, 115, 120, 123]:
                        box(15, (x, -3, 0), (1.67, 0.3, 6))
                    disk(25, (103, -3, 0), 2.68, 0.6, front=True)
                a = render(typ, 260, 10, 1, 0, 0, 7)
            png(typ + str(i), a)


def beetle(pos, angle, c, p):
    bug = group(pos, parent=p)
    bug.rotation_euler.y = angle
    for side in (-1, 1):
        for j in (-1, 0, 1):
            path(
                0,
                [
                    (0, 0, 0),
                    (side * 0.54, 0, j * 0.39),
                    (side * 0.65, 0, j * 0.55 - 0.11),
                ],
                0.047,
                bug,
            )
        path(0, [(0, 0, 0.48), (side * 0.29, 0, 0.88)], 0.033, bug)
        ball(0, (side * 0.29, 0, 0.88), (0.075,) * 3, bug)
    ball(0, (0, 0, 0.43), (0.32, 0.25, 0.31), bug)
    ball(0, (0, 0, -0.1), (0.49, 0.32, 0.57), bug)
    for side in (-1, 1):
        ball(c, (side * 0.23, -0.15, -0.12), (0.21, 0.24, 0.47), bug)
        for z in (-0.31, 0.04):
            ball(0, (side * 0.24, -0.38, z), (0.084,) * 3, bug)


def fixes():
    room("dbcefa", "ffc78d")
    box(7, (0, 0, 0.48), (16.2, 5.6, 0.78), 0.19)
    box(9, (0, 0, 0.87), (16.4, 5.7, 0.44), 0.14)
    for side, lid in [(-1, 16), (1, 19)]:
        p = group((side * 3.62, 0, 1.09))
        # Tint the glass without refracting the toys or their silhouettes.
        glass = spin(
            "b6e0f4",
            [
                (0, 0),
                (2.42, 0),
                (2.68, 0.15),
                (2.77, 0.44),
                (2.77, 5.97),
                (2.68, 6.27),
                (2.28, 6.68),
                (2.28, 7.1),
                (0, 7.1),
            ],
            p,
        )
        glass.visible_shadow = False
        back = box(21, (0, 1.34, 3.52), (5.22, 0.32, 6.11), 0.15, p)
        back.visible_shadow = False
        mat = glass.data.materials[0]
        nodes = mat.node_tree.nodes
        if not nodes.get("Transparent BSDF"):
            clear = nodes.new("ShaderNodeBsdfTransparent")
            clear.inputs[0].default_value = (0.86, 0.97, 1, 1)
            mix = nodes.new("ShaderNodeMixShader")
            mix.inputs[0].default_value = 0.94
            links = mat.node_tree.links
            links.new(nodes["Principled BSDF"].outputs[0], mix.inputs[1])
            links.new(clear.outputs[0], mix.inputs[2])
            links.new(mix.outputs[0], nodes["Material Output"].inputs[0])
        disk(20, (0, 0, 0.22), 2.73, 0.42, p, 0.2)
        for z, r in [(0.45, 2.7), (6.87, 2.31)]:
            ring(21, (0, 0, z), r, 0.1, p)
        for x in (-2.68, 2.68):
            path(
                20, [(x, -0.55, 0.45), (x, -0.55, 6), (x * 0.84, -0.55, 6.68)], 0.09, p
            )
        for z, h in [(5.18, 0.85), (4.02, 0.16)]:
            ball(25, (-2.39, -1.43, z), (0.12, 0.11, h), p)
        disk(lid, (0, 0, 7.37), 2.58, 0.81, p, 0.19)
        ring(25, (0, 0, 7.12), 2.56, 0.048, p)
        for i in range(23):
            a = math.pi * i / 22
            path(
                lid,
                [(2.57 * math.cos(a), -2.57 * math.sin(a), z) for z in (7.27, 7.59)],
                0.051,
                p,
            )
        label = group((0, -2.81, 2.19), parent=p)
        label.rotation_euler.x = -math.radians(8)
        box(lid, (0, 0, 0), (5.37, 0.29, 2.84), 0.14, label)
        box(15, (0, -0.16, 0), (5.13, 0.12, 2.61), 0.06, label)
        if side < 0:
            for x, y, z, c, angle in [
                (-1, 0, 3.7, 19, -0.36),
                (1.12, 0, 3.54, 3, 0.4),
                (-1.03, -0.45, 5.21, 13, 0.45),
                (1.05, -0.24, 5.06, 8, -0.25),
                (0, 0.62, 6.21, 2, 0.09),
            ]:
                brick = group((x, y, z), 15 if x < 0 else -19, p)
                brick.rotation_euler.y = angle
                box(c, (0, 0, 0), (1.98, 1.44, 1.11), 0.09, brick)
                for dx in (-0.5, 0.5):
                    disk(c, (dx, 0, 0.66), 0.34, 0.27, brick)
        else:
            beetle((-1.26, -0.96, 4.04), -0.48, 8, p)
            beetle((0.91, -1.1, 4.17), 0.62, 2, p)
            beetle((-0.78, -1.39, 5.61), 0.87, 19, p)
            beetle((1.29, -1.39, 5.72), -0.56, 16, p)
    duck = rig("Duck", (0.18, -3.11, 1.07), -50)
    duck.scale = (0.79,) * 3
    ball(13, (0, 0, 0.63), (0.88, 1.06, 0.65), duck)
    ball(13, (0, -0.48, 1.44), (0.74,) * 3, duck)
    ball(13, (0, 0.95, 0.97), (0.36, 0.53, 0.29), duck).rotation_euler.x = 0.5
    ball(12, (0.75, 0.08, 0.65), (0.19, 0.67, 0.33), duck)
    ball(0, (0.45, -1.01, 1.57), (0.12,) * 3, duck)
    ball(8, (0, -1.21, 1.29), (0.54, 0.48, 0.16), duck)


def receipt():
    room("ffd1dc", "ffbc84")
    for x in (-3.3, 3.3):
        box(0, (x, 0, 0.22), (1.12, 4, 0.44), 0.16)
    box(1, (0, 0, 0.81), (8.7, 5.1, 1.15), 0.38)
    box("74ceb0", (0, 0, 1.66), (8.8, 5.2, 1.56), 0.44)
    box(1, (0, -2.59, 1.44), (7.85, 0.1, 0.65), 0.05)
    box(4, (0, -2.65, 1.44), (7.63, 0.1, 0.52), 0.05)
    box(0, (0, -2.74, 1.53), (2.41, 0.21, 0.23), 0.1)
    panel = group((0, -1.29, 2.59))
    panel.rotation_euler.x = 0.38
    box("74ceb0", (0, 0, 0), (8.65, 2.53, 1.18), 0.28, panel)
    box(1, (0, 0, 0.59), (7.7, 1.93, 0.15), 0.07, panel)
    for j in range(2):
        for i in range(9):
            c = (13, 8)[j] if i == 8 else 20 if i < 2 else 25
            box(
                c,
                ((i - 4) * 0.83, j * 0.85 - 0.42, 0.77),
                (0.71, 0.71, 0.43),
                0.11,
                panel,
            )
    box("8edcbc", (0, 1, 3.04), (8.64, 2.85, 2.98), 0.56)
    box(1, (0, 0.91, 4.51), (7.36, 0.87, 0.16), 0.08)
    box(0, (0, 0.91, 4.58), (7.05, 0.51, 0.12), 0.06)
    for x in (-4.42, 4.42):
        knob = disk(0, (x, 1, 3.81), 0.55, 0.51)
        knob.rotation_euler.y = math.pi / 2
    roll = rig("Receipt", (0, 0.91, 4.56))
    roll.rotation_euler.x = -math.radians(12)
    box(25, (0, 0, 3.72), (6.58, 0.06, 7.48), 0.02, roll)
    for x in (-3.05, 3.05):
        for j in range(19):
            disk(26, (x, -0.032, j * 0.39 + 0.25), 0.075, 0.01, roll, 0, True)
    # Bend the paper over the top, with the loose lip curling toward us.
    curl = rig("Curl", (0, 0, 7.44), parent=roll)
    for i in range(32):
        a = (i + 0.5) * math.pi / 32
        strip = box(
            25,
            (0, 0.65 * (math.cos(a) - 1), 0.65 * math.sin(a)),
            (6.58, 0.066, 0.071),
            0,
            curl,
        )
        strip.rotation_euler.x = a
    box(25, (0, -1.3, -0.27), (6.58, 0.06, 0.56), 0.02, curl)
    for i in range(23):
        tooth = box(25, ((i - 11) * 0.285, -1.3, -0.54), (0.202, 0.06, 0.202), 0, curl)
        tooth.rotation_euler.y = math.pi / 4


rooms = {
    "fixes": (fixes, 12, 24, 4.49, 8),
    "receipt": (receipt, 12, 27, 5.98, 12),
    "main": (cassette, 11, 26, 3.15, 9),
    "tools": (cabinet, 12, 24, 5.35, 4),
    "words": (jar, 12, 27, 5.18, 12),
    "swarm": (bath, 11, 25, 4.6, 13),
    "night": (night, 12, 26, 4.91, 0),
    "today": (records, 11, 25, 6, 17),
    "legends": (desk, 11, 25, 5.03, 9),
    "notes": (pinboard, 10, 16, 4, 0),
    "intro": (intro, 12, 27, 4, 0),
    "time": (timepiece, 14, 28, 4.16, 6),
    "marathon": (couch, 10, 25, 2.99, 15),
    "manners": (keyboard, 21, 44, 2.43, 29),
    "streak": (garden, 14, 27, 3.71, 31),
}


def develop(kind):
    reset()
    build, small, big, z, pitch = rooms[kind]
    build()
    for phone in [True, False]:
        name, pixels = expose(kind, phone, small if phone else big, z, pitch)
        png(name, pixels)


# Exposure sheets. Animation changes the physical model before rendering,
# never the screen-space dither grid. The still below each transparent sheet
# supplies all unchanged pixels, including the final, reduced-motion frame.
def motion(kind, level=None):

    base = {
        o.name: (o.location.copy(), o.rotation_euler.copy(), o.scale.copy())
        for o in scene.objects
        if o.type == "EMPTY"
    }

    def pose(key, z=0, lean=0, spin=0, k=1, x=0, d=0, tilt=0):
        obj = bpy.data.objects[key]
        loc, rot, scale = base[key]
        obj.location = loc + Vector((x, d, z))
        obj.rotation_euler = (rot.x + tilt, rot.y + lean, rot.z + spin)
        obj.scale = scale * k

    def place(i):
        swing = [0.16, -0.15, 0.13, -0.1, 0.085, -0.065, 0.04, -0.02, 0][i]
        for key in base:
            pose(key)
        if kind == "fixes":
            pose("Duck", z=abs(swing) * 2.4, lean=swing * 0.6)
        if kind == "receipt":
            pose("Curl", tilt=swing * 1.8)
        if kind == "swarm":
            for j in range(17):
                pose("Bubble" + str(j), z=(i - 8) * 0.16, k=0.25 + i * 0.09375)
        if kind == "legends":
            for j in [-6, 6]:
                pose("Cup" + str(j), x=(8 - i) * j * 0.045, lean=swing * 0.45)
        if kind == "books":
            for j in range(8):
                pose(
                    "Book" + str(j),
                    z=0 if j < i else 1.8 if i == j else 32,
                    lean=0.095 if i == j else 0,
                )
        if kind == "cook":
            pose(
                "Lid",
                z=[-0.89, -0.74, -0.95, -0.32, -0.83, 0.04, 0.39, -0.08, 0][i],
                lean=[-0.32, -0.28, -0.34, -0.07, -0.31, -0.12, 0.11, -0.07, 0][i],
            )
        if kind == "cooked":
            pose(
                "Toast",
                z=[-3.33, -3.33, -3.33, -2.14, -0.59, 0.65, 0.23, -0.13, 0][i],
                lean=swing * 0.26,
            )
        if kind == "time":
            for j in [-1, 1]:
                pose("Bell" + str(j), lean=swing * 1.63, z=abs(swing) * 0.66)
        if kind == "intro":
            pose(
                "Page",
                z=[2.12, 1.27, 0.46, -0.21, 0.11, 0.02, -0.03, 0.02, 0][i],
                lean=swing * 0.48,
                d=-abs(swing) * 3.5,
            )
        if kind == "main":
            pose(
                "Tape",
                d=[-1.22, -1.23, -1.22, -0.41, -0.14, 0, 0, 0, 0][i],
                tilt=[0.85, 0.85, 0.65, 0.48, 0.16, 0, 0, 0, 0][i],
            )
            for j in [-1, 1]:
                pose("Spool" + str(j), lean=i * math.pi / 8)
        if kind == "tools":
            for j in range(6):
                t = i - j
                pose(
                    "Drawer" + str(j),
                    d=-1.67 if t < 0 else -2.31 if t == 0 else -0.76 if t == 1 else 0,
                )
        if kind == "words":
            for j in range(2):
                pose(
                    "Coin" + str(j),
                    z=(8 - i) * (0.24 + j * 0.21),
                    lean=(8 - i) * 0.73,
                    tilt=(8 - i) * 0.35,
                )
        if kind == "night":
            pose("Moon", z=-6 * ((8 - i) / 8) ** 2, x=-2.97 * ((8 - i) / 8) ** 2)
        if kind == "marathon":
            for j in [-1, 1]:
                pose(
                    "Cushion" + str(j), z=max(0, 4 + j - i) ** 2 * 0.21, lean=swing * j
                )
            pose("Laptop", z=max(0, 6 - i) ** 2 * 0.12, lean=swing)
        if kind == "manners":
            pose("Key00", z=[0, -0.15, -0.69, -0.14, 0, -0.68, -0.12, -0.02, 0][i])
        if kind == "streak":
            for key in base:
                if key.startswith("Grass"):
                    pose(key, lean=swing * 3.9)
        if kind == "today":
            pose("Record", spin=(i - 8) * math.pi / 4, z=max(0, 4 - i) * 0.33)
        if kind == "notes":
            pose("Clip", z=abs(swing) * 3.7, tilt=swing * 3.6)

    if kind in rooms:
        _, small, big, z, pitch = rooms[kind]
    else:
        k, z = {"books": (0.81, 3.81), "cook": (0.91, 3.5), "cooked": (1, 3.32)}[kind]
        small, big, pitch = k * 13, k * 31, 14
    # All bounds are relative to the physical object in world units.
    bounds = {
        "fixes": (-2.2, 2.2, -4.4, -0.9),
        "receipt": (-3.5, 3.5, 3.9, 7.4),
        "swarm": (-7.7, 7.7, -1.1, 5.8),
        "legends": (-10, 10, -5.6, 2),
        "books": (-5.8, 6.4, -5.1, 8.1),
        "cook": (-4, 5.5, 0, 6.4),
        "cooked": (-2.72, 3.6, -1, 5.4),
        "main": (-2.5, 2.5, -3, 1),
        "intro": (-5.25, 6.1, -4.9, 6.7),
        "time": (-4.3, 5, 1.2, 5.6),
        "marathon": (-5.8, 6.4, -3.6, 7),
        "night": (-2, 4.5, -5, 3.3),
        "tools": (-4.78, 5, -5.3, 3.8),
        "words": (-1.7, 1.83, -2, 4),
        "today": (-4, 1.6, -2.5, 1.43),
        "notes": (-2.7, 2.9, 5.6, 9.46),
        "manners": (-2.2, 0.68, -0.51, 2.41),
        "streak": (-6.4, 6.4, -3.8, 1.7),
    }
    for phone in [True, False]:
        scale = small if phone else big
        place(8)
        name, still = expose(kind, phone, scale, z, pitch)
        if level is not None:
            name += "-" + str(level)
        png(name, still)
        ox = (
            140
            if phone
            else 260
            if kind in ("time", "marathon", "night", "words", "today")
            else 460
        )
        oy = 210 if phone else 230
        l, r, b, t = bounds[kind]
        x0, x1 = round(ox + l * scale), round(ox + r * scale)
        y0, y1 = round(oy - t * scale), round(oy - b * scale)
        frames = []
        original = still[y0:y1, x0:x1]
        for i in range(8):
            place(i)
            # Rendering a cropped region leaves the camera and pixel phase fixed.
            scene.render.use_border = True
            scene.render.use_crop_to_border = True
            h, w = still.shape
            scene.render.border_min_x = (x0 + 0.1) / w
            scene.render.border_max_x = (x1 + 0.1) / w
            scene.render.border_min_y = (h - y1 + 0.1) / h
            scene.render.border_max_y = (h - y0 + 0.1) / h
            _, pixels = expose(kind, phone, scale, z, pitch)
            scene.render.use_border = False
            scene.render.use_crop_to_border = False
            assert original.shape == pixels.shape, (original.shape, pixels.shape)
            # Suppress isolated, one-cell Monte Carlo differences. Dither is
            # evaluated with the full frame origin even for cropped frames.
            changes = pixels != original
            near = sum(
                np.roll(changes, (a, b), axis=(0, 1)).astype(int)
                for a in range(-1, 2)
                for b in range(-1, 2)
            )
            frames.append(np.where(changes & (near >= 2), pixels, 28))
        png(name + "-motion", np.vstack(frames))
        sheet[name] = [x0, y0, x1 - x0, y1 - y0]
        place(8)


if __name__ == "__main__":
    manifest = ROOT / "src/story/exposures.json"
    sheet = json.loads(manifest.read_text()) if manifest.exists() else {}
    tasks = (
        sys.argv[sys.argv.index("--") + 1 :]
        if "--" in sys.argv
        else [
            "motion",
            "books",
            "cook",
            "cooked",
            "paper",
            "magnets",
            "demo",
            "cannon",
            "ducks",
            "strips",
            *rooms,
        ]
    )
    if "cooked" in tasks:
        reset()
        wall("cooked")
        p = toaster()
        jam()
        for level in range(5):
            bread = toast(level, p)
            if "motion" in tasks:
                motion("cooked", level)
            else:
                bake("cooked", level)
            for child in bread.children:
                bpy.data.objects.remove(child, do_unlink=True)
            bpy.data.objects.remove(bread, do_unlink=True)

    if "books" in tasks:
        reset()
        books()
        if "motion" in tasks:
            motion("books")
        else:
            bake("books")
    if "cook" in tasks:
        reset()
        stove()
        if "motion" in tasks:
            motion("cook")
        else:
            bake("cook")
    if "demo" in tasks:
        demo_button()
    if "cannon" in tasks:
        paper_cannon()
    if "magnets" in tasks:
        magnets()
    if "paper" in tasks:
        notes()
    for kind in rooms:
        if kind in tasks:
            if "motion" in tasks:
                reset()
                rooms[kind][0]()
                motion(kind)
            else:
                develop(kind)
    if "ducks" in tasks:
        ducks()
    if "strips" in tasks:
        strips()
    if "motion" in tasks:
        rows = [
            f'  "{name}": {json.dumps(rect)}' for name, rect in sorted(sheet.items())
        ]
        manifest.write_text("{\n" + ",\n".join(rows) + "\n}\n")
