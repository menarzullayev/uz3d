"""Builds aktivlar/people/people-7.glb (bodies, clothing layers, baked bone animations) from two rigged source models.

  python tools/gpu.py "life: people" -- blender -b --factory-startup -P pipeline/people/build.py

Sources (aktivlar/source/people, fetched with pipeline/assets/sketchfab.py, see README.md) share one 3ds Max Biped
skeleton and one colour palette. Output space is glTF: x left, y up, z forward, metres, feet on y = 0.

The grown-ups come from mh.py (MakeHuman: faces, fingers, hair, textured clothes); these models give their
skeleton and movements, and the children's bodies. Every vertex has a place in one picture atlas (people-7.ktx2);
people-7-low.* is the lighter pair for a weak phone.

A vertex colour is either a fixed colour (region 0) or, for skin, hair, top, bottom and shoes, the values
(shade, stripe coordinate, pattern, region): the game multiplies the shade with the colour of each person, so one mesh
gives many people in one draw call, and draws stripes or the atlas ikat from the stripe coordinate (in metres).
"""
import hashlib
import json
import math
import os
import re
import struct
import subprocess
import sys
from array import array
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import children  # noqa: E402
import mh  # noqa: E402
from poses import Rig, actions, doira_at, in_step, mouth, retarget, stands  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
# Per body: the mesh comes from the first file, every file gives one clip.
SOURCES = {
    'm': {'walk': 'male-basic-walk', 'stroll': 'male-slow-walk', 'phone': 'male-phone-walk', 'jog': 'male-jog',
          'run': 'male-run', 'idle': 'male-idle', 'wave': 'male-wave', 'phonestand': 'male-phone-idle'},
    'f': {'walk': 'female-basic-walk', 'stroll': 'female-slow-walk', 'phone': 'female-phone-walk', 'jog': 'female-jog',
          'run': 'female-run', 'idle': 'female-idle'},
}
# Clips the woman takes over from the man (the same skeleton, so the joint rotations carry over).
BORROWED = ('wave', 'phonestand')
# These move over the ground: their speed is measured and their cycles start on the same foot.
GAITS = ('walk', 'stroll', 'phone', 'jog', 'run')
BONES = ['_rootJoint', 'bip', 'bip Pelvis', 'bip Spine', 'bip Spine1', 'bip Neck', 'bip Head'] + [
    f'bip {s} {b}' for s in 'LR' for b in ('Clavicle', 'UpperArm', 'Forearm', 'Hand')] + [
    f'bip {s} {b}' for s in 'LR' for b in ('Thigh', 'Calf', 'Foot')]
INDEX = {n: i for i, n in enumerate(BONES)}
REGIONS = {'keep': 0, 'skin': 1, 'hair': 2, 'top': 3, 'bottom': 4, 'shoes': 5,
           'thigh': 6, 'shin': 7}  # the last two only on children
# Palette colours of the two source models by the part of the person they paint.
PALETTE = {
    'skin': 'fdc4a4 fcbc99 fbb48e fdc2a3 faae85 fdb994 fbb189',
    'hair': '000000 282828 795f46 a2876a ce9d00 be9000 724400 856700 a07400 7d5d00',
    'top': '9bb8dc 78a0d0 052d4c ffe09d ffeac1 ffce66',
    'bottom': '061e32 080e13 284a69 163955 39536f 9aaec1',
    'shoes': 'd6deee f2f5fa 8711c1 b211cb 040303 080f16',
    'keep': 'fbc2af f9a590 f48b6d f6644e',
}
LODS = (1.0, 0.42, 0.17)
CAP_SEGMENTS = (12, 8, 6)
SKIRT_SEGMENTS = (16, 10, 6)
FPS = 30
# Blender (z up) to glTF (y up).
TO_GLTF = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))


def assets_dir():
    if os.environ.get('UZ3D_ASSETS'):
        return Path(os.environ['UZ3D_ASSETS'])
    if os.environ.get('UZ3D_HOME'):
        return Path(os.environ['UZ3D_HOME']) / 'aktivlar'
    common = subprocess.run(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], capture_output=True,
                            text=True, check=True, cwd=REPO).stdout.strip()
    return Path(common).parent / 'aktivlar'


def luminance(rgb):
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


def hex_rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


# The shade of a recolourable face is its brightness compared with the first colour of its group in the same model.
REGION_OF = {hex_rgb(h): name for name, list_ in PALETTE.items() for h in list_.split()}
BASE = {'m': {'skin': 'fdc4a4', 'hair': '282828', 'top': '9bb8dc', 'bottom': '061e32', 'shoes': 'f2f5fa'},
        'f': {'skin': 'fdc2a3', 'hair': 'be9000', 'top': 'ffe09d', 'bottom': '284a69', 'shoes': '8711c1'}}


def colour_of(body, rgb):
    """Four bytes, see the top of the file. A shade is stored halved, so 2x brighter still fits."""
    name = REGION_OF.get(rgb)
    assert name, f'palette colour #{bytes(rgb).hex()} is not classified'
    if name == 'keep':
        return (*rgb, 0)
    base = luminance(hex_rgb(BASE[body][name]))
    shade = max(0.25, min(2.0, (luminance(rgb) + 12) / (base + 12)))
    if name == 'bottom':
        # The sources paint folds nearly black, seen as bands at the knees and hips, and worn patches lighter than
        # the cloth, seen as squares on the woman's jeans.
        shade = min(max(shade, 0.94), 1.0)
    return (round(shade / 2 * 255), 0, 0, REGIONS[name])


def bone_name(name):
    name = re.sub(r'_0\d+$', '', name)
    name = re.sub(r' (Finger\d+|Toe\d+)$', lambda m: ' Hand' if m[1].startswith('Finger') else ' Foot', name)
    return name


class Source:
    """One imported model: bind geometry, skeleton and one animation."""

    def __init__(self, body, path):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.render.fps = FPS
        bpy.ops.import_scene.gltf(filepath=str(path))
        self.body = body
        self.arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
        self.mesh = next(o for o in bpy.data.objects if o.type == 'MESH' and o.vertex_groups)
        self.bones = {bone_name(b.name): b for b in self.arm.data.bones if bone_name(b.name) == re.sub(r'_0\d+$', '', b.name)}
        missing = [n for n in BONES if n not in self.bones]
        assert not missing, f'{path.name}: bones missing {missing}'
        self.head = {n: self.arm.matrix_world @ self.bones[n].head_local for n in BONES}
        above = lambda n: self.bones[n].parent and bone_name(self.bones[n].parent.name)
        self.parent = {n: above(n) if above(n) in INDEX else None for n in BONES}

    def palette(self):
        """Face index -> palette colour, read before the mesh is changed."""
        me = self.mesh.data
        img = bpy.data.images['Image_0']
        w, h = img.size
        px = list(img.pixels)
        uv = me.uv_layers[0].data
        out = []
        for p in me.polygons:
            u = sum(uv[i].uv.x for i in p.loop_indices) / p.loop_total % 1
            v = sum(uv[i].uv.y for i in p.loop_indices) / p.loop_total % 1
            k = (min(h - 1, int(v * h)) * w + min(w - 1, int(u * w))) * 4
            out.append(tuple(round(px[k + j] * 255) for j in range(3)))
        return out

    def prepare(self):
        """One material per palette colour (decimation keeps it per face), split vertices welded so it cannot tear."""
        colours = self.palette()
        me = self.mesh.data
        me.materials.clear()
        order = sorted(set(colours))
        for c in order:
            me.materials.append(bpy.data.materials.new(bytes(c).hex()))
        for p, c in zip(me.polygons, colours):
            p.material_index = order.index(c)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bm.to_mesh(me)
        bm.free()
        for m in list(self.mesh.modifiers):
            self.mesh.modifiers.remove(m)

    def lod(self, ratio):
        o = self.mesh.copy()
        o.data = self.mesh.data.copy()
        bpy.context.collection.objects.link(o)
        if ratio < 1:
            mod = o.modifiers.new('d', 'DECIMATE')
            mod.ratio = ratio
            mod.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier=mod.name)
        return o

    def weights(self, o, v):
        total = {}
        for g in v.groups:
            n = bone_name(o.vertex_groups[g.group].name)
            total[n] = total.get(n, 0) + g.weight
        return total or {'bip Pelvis': 1.0}

    def soup(self, o):
        """Triangles of a Blender object: each corner is (position, normal, colour, weights)."""
        me = o.data
        me.calc_loop_triangles()
        mw = o.matrix_world
        rot = mw.to_3x3().normalized()
        normals = me.corner_normals
        out = []
        for t in me.loop_triangles:
            rgb = hex_rgb(me.materials[t.material_index].name)
            colour = colour_of(self.body, rgb)
            out.append([(mw @ me.vertices[me.loops[i].vertex_index].co, (rot @ normals[i].vector).normalized(), colour,
                         self.weights(o, me.vertices[me.loops[i].vertex_index])) for i in t.loops])
        return out

    # Animation. A bone matrix maps a bind position to the posed position, in output space.

    def sample(self):
        scene = bpy.context.scene
        action = bpy.data.actions[0]
        first, last = (int(round(v)) for v in action.frame_range)
        bind = {n: (self.arm.matrix_world @ self.bones[n].matrix_local).inverted() for n in BONES}
        pose = {bone_name(b.name): b for b in self.arm.pose.bones if bone_name(b.name) == re.sub(r'_0\d+$', '', b.name)}
        frames = []
        for f in range(first, last):  # the last frame equals the first
            scene.frame_set(f)
            bpy.context.view_layer.update()
            frames.append([TO_GLTF @ self.arm.matrix_world @ pose[n].matrix @ bind[n] for n in BONES])
        return frames

    def check(self, frames):
        """Our skinning must give what Blender shows: compares the full mesh at one frame."""
        scene = bpy.context.scene
        first = int(round(bpy.data.actions[0].frame_range[0]))
        k = len(frames) // 3
        o = self.lod(1.0)
        mod = o.modifiers.new('a', 'ARMATURE')
        mod.object = self.arm
        scene.frame_set(first + k)
        shown = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
        worst = 0.0
        for v, s in zip(o.data.vertices, shown.data.vertices):
            p = o.matrix_world @ v.co
            w = self.weights(o, v)
            total = sum(w.values())
            mine = sum(((frames[k][INDEX[n]] @ p) * (x / total) for n, x in w.items()), Vector())
            worst = max(worst, (mine - TO_GLTF @ (shown.matrix_world @ s.co)).length)
        bpy.data.objects.remove(o)
        # Fingers and toes follow the hand and foot here, so a few centimetres are expected at their tips.
        assert worst < 0.08, f'{self.body}: skinning differs from Blender by {worst:.3f} m'
        print(f'{self.body}: skinning check, largest difference {worst * 100:.1f} cm')

    def stride_speed(self, frames):
        """How fast the ground passes under the lower foot: the walking speed at which the feet do not slide."""
        feet = [[frames[f][INDEX[f'bip {s} Foot']] @ self.head[f'bip {s} Foot'] for s in 'LR']
                for f in range(len(frames))]
        moved = []
        for f in range(len(frames)):
            low = min((0, 1), key=lambda s: feet[f][s].y)
            step = feet[f][low].z - feet[(f + 1) % len(frames)][low].z
            if step > 0:
                moved.append(step)
        return sum(moved) / len(moved) * FPS


PLAIN, STRIPES, ATLAS, QUILT, REFLECTIVE = 0, 1, 2, 3, 4


def fabric(shade, u=0.0, pattern=PLAIN):
    """Cloth in the colour of the person. u: metres across the stripes."""
    return (round(shade / 2 * 255), round((max(-1.0, min(1.0, u)) + 1) * 127.5), pattern, REGIONS['top'])


def quad(a, b, c, d, colours):
    """a-b-c-d counter-clockwise seen from outside; corners are (position, weights, normal). One colour or four."""
    if isinstance(colours[0], int):
        colours = [colours] * 4
    v = [(p[0], p[2], col, p[1]) for p, col in zip((a, b, c, d), colours)]
    return [[v[0], v[1], v[2]], [v[0], v[2], v[3]]]


def flip(p):
    return (p[0], p[1], -p[2])


def shell(source, body_soup, bones, offset, pattern=PLAIN, keep=lambda centre, tri: True):
    """A layer over the body: the triangles that belong to some bones, pushed out along the normals."""
    key = lambda p: (round(p.x, 3), round(p.y, 3), round(p.z, 3))
    out_of = {}  # one direction per point, so that neighbouring triangles do not come apart
    for tri in body_soup:
        for c in tri:
            out_of[key(c[0])] = out_of.get(key(c[0]), Vector()) + c[1]
    out = []
    for tri in body_soup:
        owners = [max(c[3], key=c[3].get) for c in tri]
        centre = sum((c[0] for c in tri), Vector()) / 3
        if sum(o in bones for o in owners) >= 2 and keep(centre, tri):
            # Stripes run down the trunk and along the sleeves (the arms of the bind pose lie along x).
            shoulder = source.head['bip L UpperArm'].y
            across = (lambda p: p.x) if abs(centre.x) < 0.2 else (lambda p: p.y - shoulder)
            out.append([(c[0] + out_of[key(c[0])].normalized() * offset, c[1], fabric(1.0, across(c[0]), pattern),
                         c[3]) for c in tri])
    return out


def follows(t):
    """The thighs' share of a grown-up's short skirt, from its waist (t = 0) to its hem (1)."""
    return 1.3 * t if t < 0.5 else 0.65 + 0.7 * (t - 0.5)


def front_of(soup_):
    """How far forward a garment reaches at (x, y), seen from in front of it; None where it is not."""
    tree = BVHTree.FromPolygons([c[0] for t in soup_ for c in t],
                                [(i * 3, i * 3 + 1, i * 3 + 2) for i in range(len(soup_))])

    def at(x, y):
        hit = tree.ray_cast(Vector((x, y, 1.0)), Vector((0, 0, -1)))[0]
        return None if hit is None else hit.z

    return at


def skirt(source, segments, top_y, hem_y, hem, pattern, waist=(0.17, 0.12)):
    """A loose skirt from the waist down: it follows the pelvis at the top and the legs at the hem."""
    pelvis = source.head['bip Pelvis']
    knee = source.head['bip L Calf'].y
    worn = getattr(source, 'worn', None)  # the grown-ups' clothes under it; the children's skirts stay as they were
    middle, low, split = (follows(0.5), follows(1.0), 3.0) if worn else (0.4, 0.8, 1.6)
    # (height, the leg bone that carries the ring, its share). Below the knee a long skirt hangs from the shins,
    # so that it falls to the floor when its wearer sits.
    if hem_y < knee - 0.1:
        rings = [(top_y, 'Thigh', 0.0), (knee, 'Thigh', 0.9), (hem_y, 'Calf', 0.9)]
    else:
        rings = [(top_y, 'Thigh', 0.0), ((top_y + hem_y) / 2, 'Thigh', middle), (hem_y, 'Thigh', low)]

    def point(r, i):
        y, leg, follow = rings[r]
        t = (top_y - y) / (top_y - hem_y)
        rx = waist[0] + (hem[0] - waist[0]) * t
        rz = waist[1] + (hem[1] - waist[1]) * t
        a = 2 * math.pi * i / segments
        x, z = math.sin(a) * rx, math.cos(a) * rz
        left = max(0.0, min(1.0, 0.5 + x / (2 * rx) * split))
        w = {'bip Pelvis': 1 - follow, f'bip L {leg}': follow * left, f'bip R {leg}': follow * (1 - left)}
        normal = Vector((math.sin(a) / rx, 1.2, math.cos(a) / rz)).normalized()
        return Vector((x, y, pelvis.z + z)), w, normal

    out, inside = [], []
    for r in range(len(rings) - 1):
        for i in range(segments):
            a, b, c, d = point(r, i), point(r + 1, i), point(r + 1, i + 1), point(r, i + 1)
            # Unwrapped angles, so the stripes do not squeeze at the seam.
            u0, u1 = ((2 * k / segments - 1) * 0.55 for k in (i, i + 1))
            colours = [fabric(1.0, u, pattern) for u in (u0, u0, u1, u1)]
            out += quad(a, b, c, d, colours)
            inside += quad(flip(d), flip(c), flip(b), flip(a), fabric(0.45))  # seen when a leg lifts the hem
    if worn:
        key = lambda p: (round(p.x, 3), round(p.y, 3), round(p.z, 3))
        round_ = fitted(out, worn)
        went = {key(a[0]): b[0] for was, is_ in zip(out, round_) for a, b in zip(was, is_)}
        out, inside = round_, [[(went.get(key(c[0]), c[0]), *c[1:]) for c in t] for t in inside]
    return out + inside


def cap(source, body_soup, segments, detail, crown=None):
    """Doppi: the square black skullcap with white embroidery, round the head of `body_soup`, its top over the hair
    of `crown`."""
    of_head = lambda soup_: [c[0] for t in soup_ for c in t if max(c[3], key=c[3].get) == 'bip Head']
    head = of_head(body_soup)
    skull = max(p.y for p in head)
    top = max(p.y for p in of_head(crown or body_soup))
    low = skull - 0.056
    band = [p for p in head if abs(p.y - low) < 0.03] or head
    hx = max(abs(p.x) for p in band) + 0.004
    front, back = max(p.z for p in band) + 0.003, min(p.z for p in band) - 0.004
    cz, hz = (front + back) / 2, (front - back) / 2
    levels = [(low, 1.0), (low + 0.007, 1.0), (low + 0.04, 0.99), (top + 0.004, 0.82)]
    w = {'bip Head': 1.0}
    black, white = (16, 16, 18, 0), (206, 204, 196, 0)

    def point(r, i):
        y, k = levels[r]
        a = 2 * math.pi * i / segments + math.pi / 4
        sq = lambda v: math.copysign(abs(v) ** 0.6, v)  # between a circle and a square
        return (Vector((sq(math.sin(a)) * hx * k, y, cz + sq(math.cos(a)) * hz * k)), w,
                Vector((math.sin(a), 0.25, math.cos(a))).normalized())

    out = []
    for r in range(len(levels) - 1):
        for i in range(segments):
            out += quad(point(r, i), point(r, i + 1), point(r + 1, i + 1), point(r + 1, i), white if r == 0 else black)
    up = Vector((0, 1, 0))
    centre = (Vector((0, top + 0.022, cz)), w, up)
    for i in range(segments):
        out.append([(p[0], up, black, p[1]) for p in (point(3, i), point(3, i + 1), centre)])
    if detail:  # an almond ornament on each side
        y = low + 0.024
        for k in range(4):
            a = k * math.pi / 2
            n = Vector((math.sin(a), 0, math.cos(a)))
            along = Vector((math.cos(a), 0, -math.sin(a)))
            c = Vector((math.sin(a) * (hx + 0.002), y, cz + math.cos(a) * (hz + 0.002)))
            corners = [(c - along * 0.017, w, n), (c - Vector((0, 0.011, 0)), w, n), (c + along * 0.017, w, n),
                       (c + Vector((0, 0.013, 0)), w, n)]
            out += quad(*corners, white)
    return out


def clipped(soup_, inside):
    """The part of the triangles where `inside` is positive, cut clean along its zero line."""
    out = []
    for tri in soup_:
        kept = []
        for a, b in zip(tri, tri[1:] + tri[:1]):
            va, vb = inside(a[0]), inside(b[0])
            if va >= 0:
                kept.append(a)
            if (va >= 0) != (vb >= 0):
                t = va / (va - vb)
                near = a if t < 0.5 else b
                kept.append((a[0].lerp(b[0], t), a[1].lerp(b[1], t).normalized(), *near[2:]))
        out += [[kept[0], kept[i], kept[i + 1]] for i in range(1, len(kept) - 1)]
    return out


def scarf(source, body_soup, lod):
    """Romol: covers hair, ears and neck, leaves the face free and falls on the back."""
    head = source.head['bip Head']
    neck = source.head['bip Neck']
    top = max(c[0].y for t in body_soup for c in t)
    # All hair goes under the scarf; of the skin only what is not the face, an oval in front.
    covered = lambda p: max(head.z + 0.045 - p.z, 0.04 * ((p.x / 0.072) ** 2 + ((p.y - top + 0.15) / 0.095) ** 2 - 1))
    out = clipped(shell(source, body_soup, {'bip Head', 'bip Neck'}, 0.016), covered)
    back = head.z - 0.11
    rows = [(top - 0.10, 0.085, back, {'bip Head': 1.0}),
            (neck.y - 0.02, 0.13, back - 0.045, {'bip Neck': 0.5, 'bip Spine1': 0.5}),
            (neck.y - 0.20, 0.02, back - 0.035, {'bip Spine1': 1.0})]
    cols = 4 if lod < 2 else 2
    point = lambda r, i: (Vector(((i / cols * 2 - 1) * rows[r][1], rows[r][0],
                                  rows[r][2] + abs(i / cols * 2 - 1) * 0.04)), rows[r][3],
                          Vector((i / cols * 2 - 1, 0.3, -1)).normalized())
    for r in range(len(rows) - 1):
        for i in range(cols):
            a, b, c, d = point(r, i), point(r, i + 1), point(r + 1, i + 1), point(r + 1, i)
            out += quad(a, b, c, d, fabric(0.92)) + quad(flip(d), flip(c), flip(b), flip(a), fabric(0.6))
    return out


TRUNK = {f'bip {s} {b}' for s in 'LR' for b in ('Clavicle', 'UpperArm', 'Forearm')} | {
    'bip Spine', 'bip Spine1', 'bip Pelvis'}


# What a trimmed garment may be cut from: the trunk and arms, and a little past every edge.
REACH = TRUNK | {'bip Neck'} | {f'bip {s} {b}' for s in 'LR' for b in ('Hand', 'Thigh')}


def trimmed(source, body_soup, offset, bottom, pattern=PLAIN, neck=0.0, side=None):
    """A shell with straight edges instead of the teeth of the triangles: at the height `bottom`, at the neck and at
    `side` from the middle, the wrists if not said (the arms of the bind pose lie along x)."""
    top = source.head['bip Neck'].y + neck
    side = side or source.head['bip L Hand'].x - 0.015
    inside = lambda p, tri: any(bottom < c[0].y < top and abs(c[0].x) < side for c in tri)
    out = shell(source, body_soup, REACH, offset, pattern, keep=inside)
    cut = lambda p: Vector((max(-side, min(side, p.x)), max(bottom, min(top, p.y)), p.z))
    # A corner the cut brought in moves with what is where it is now, not with the forearm or thigh it came from:
    # that drew wings and spikes out of everybody who sat down.
    body = [c for tri in body_soup for c in tri]
    near = KDTree(len(body))
    for i, c in enumerate(body):
        near.insert(c[0], i)
    near.balance()

    def moved(c):
        p = cut(c[0])
        return c if (p - c[0]).length < 1e-4 else (p, c[1], c[2], body[near.find(p)[1]][3])

    out = [[moved(c) for c in tri] for tri in out]
    worn = getattr(source, 'worn', None)
    return fitted(out, worn) if worn else out


def fitted(shell_, worn, most=0.03, margin=0.006):
    """A garment pushed out around the clothes under it, whichever outfit is worn: so few triangles cut
    through them otherwise. Only corners move, so the file does not grow."""
    key = lambda p: (round(p.x, 3), round(p.y, 3), round(p.z, 3))
    out_of = {}
    for tri in shell_:
        for c in tri:
            out_of[key(c[0])] = out_of.get(key(c[0]), Vector()) + c[1]
    covered = TRUNK | {f'bip {s} {b}' for s in 'LR' for b in ('Thigh', 'Calf')}
    points = []  # of the clothes: corners, edge middles and middles, each with its outward direction
    for soup_ in worn:
        for tri in soup_:
            if not all(max(c[3], key=c[3].get) in covered for c in tri):
                continue
            a, b, c = (t[0] for t in tri)
            n = (tri[0][1] + tri[1][1] + tri[2][1]).normalized()
            points += [(p, n) for p in (a, b, c, (a + b) / 2, (b + c) / 2, (c + a) / 2, (a + b + c) / 3)]
    push = {}
    moved = lambda p: p + out_of[key(p)].normalized() * push.get(key(p), 0.0)  # reads `push` as it is by then
    for _ in range(3):
        tree = BVHTree.FromPolygons([moved(c[0]) for t in shell_ for c in t],
                                    [(i * 3, i * 3 + 1, i * 3 + 2) for i in range(len(shell_))])
        need = {}
        for p, n in points:
            q, _n, i, _d = tree.find_nearest(p, most + 0.02)
            if q is None:
                continue
            out = sum((c[1] for c in shell_[i]), Vector()).normalized()
            gap = (p - q).dot(out)
            # Only what lies over the face or its ridge (not past the garment's edge) and faces the same way.
            if n.dot(out) > 0.2 and -margin < gap < most and (p - q).length < abs(gap) * 1.6 + 0.01:
                for c in shell_[i]:
                    need[key(c[0])] = max(need.get(key(c[0]), 0.0), gap + margin)
        for k, v in need.items():
            push[k] = min(most, push.get(k, 0.0) + v)
        # Spread to the neighbours: one corner pushed out alone stands off as a spike.
        near = {}
        for tri in shell_:
            for c in tri:
                near.setdefault(key(c[0]), set()).update(key(o[0]) for o in tri)
        push = {k: max(push.get(k, 0.0), 0.7 * sum(push.get(o, 0.0) for o in ring) / len(ring))
                for k, ring in near.items()}
    return [[(moved(c[0]), *c[1:]) for c in tri] for tri in shell_]


def coat(source, body_soup, lod):
    """Chapan: a long coat with stripes."""
    waist = source.head['bip Spine'].y + 0.02
    return trimmed(source, body_soup, 0.022, waist - 0.04, STRIPES) \
        + skirt(source, SKIRT_SEGMENTS[lod], waist, 0.52, (0.21, 0.155), STRIPES)


def dress(source, body_soup, lod):
    """A long dress of atlas silk."""
    waist = source.head['bip Spine'].y + 0.03
    return trimmed(source, body_soup, 0.016, waist - 0.04, ATLAS) \
        + skirt(source, SKIRT_SEGMENTS[lod], waist, 0.30, (0.22, 0.175), ATLAS)


def drape(source, soup_):
    """A coat hangs from where the chest stands out farthest: it does not follow each breast."""
    spine = source.head['bip Spine']
    low, high = source.head['bip Spine1'].y - 0.06, source.head['bip Neck'].y - 0.08
    far = max((c[0] for t in soup_ for c in t if low < c[0].y < high and abs(c[0].x) < 0.15), key=lambda p: p.z)

    def hang(c):
        p = c[0]
        if p.z <= spine.z or abs(p.x) > 0.17 or not spine.y - 0.08 < p.y < high + 0.02:
            return c
        fall = (far.y - p.y) * 0.15 if p.y < far.y else (p.y - far.y) * 0.75
        z = max(p.z, far.z - fall - max(0.0, abs(p.x) - 0.11) * 1.1)
        # One smooth front for the light too, or each breast is still drawn by its shading.
        return (Vector((p.x, p.y, z)), Vector((p.x * 2.5, 0.2, 1)).normalized(), *c[2:])

    return [[hang(c) for c in t] for t in soup_]


def opening(source, garment, waist, hem, waist_front, lod):
    """A dark line where a coat or a waistcoat opens and buttons: without it either reads as a shirt. It lies on the
    front of `garment`, which reaches `waist_front` forward of the pelvis at the waist."""
    pelvis = source.head['bip Pelvis']
    top = source.head['bip Neck'].y - 0.05
    front = front_of(garment)

    def point(x, y):
        """On the front of the garment at this height, carried as it is there."""
        if y > waist:
            w = {'bip Spine1' if y > source.head['bip Spine1'].y else 'bip Spine': 1.0}
        else:
            share = follows((waist - y) / (waist - hem))
            w = {'bip Pelvis': 1 - share, 'bip L Thigh': share / 2, 'bip R Thigh': share / 2}
        z = front(x, y)
        return Vector((x, y, (pelvis.z + waist_front if z is None else z) + 0.006)), w, Vector((0, 0, 1))

    out = []
    n = (7, 4, 3)[lod]
    for k in range(n):
        a, b = (top + (hem + 0.02 - top) * i / n for i in (k, k + 1))
        out += quad(point(-0.006, b), point(0.006, b), point(0.006, a), point(-0.006, a), fabric(0.45))
    return out


def palto(source, body_soup, lod):
    """A winter coat to above the knee."""
    waist = source.head['bip Spine'].y + 0.02
    hem, girth = 0.6, (0.215, 0.165)
    body_ = drape(source, trimmed(source, body_soup, 0.032, waist - 0.04))
    coat_ = body_ + skirt(source, SKIRT_SEGMENTS[lod], waist, hem, girth, PLAIN, waist=(0.18, 0.13))
    return coat_ + opening(source, coat_, waist, hem, 0.13, lod)


def kamzul(source, body_soup, lod):
    """A woman's long waistcoat, over a dress or a blouse."""
    waist = source.head['bip Spine'].y + 0.02
    armhole = source.head['bip L UpperArm'].x + 0.02
    body_ = trimmed(source, body_soup, 0.03, waist - 0.04, PLAIN, -0.03, armhole)
    coat_ = body_ + skirt(source, SKIRT_SEGMENTS[lod], waist, 0.66, (0.2, 0.155), PLAIN, waist=(0.178, 0.128))
    return coat_ + opening(source, coat_, waist, 0.66, 0.128, lod)


def hood(source, body_soup, lod):
    """A hood lying on the back of a sweatshirt, what one sees of it from behind."""
    neck = source.head['bip Neck']
    back = lambda y: min((c[0].z for t in body_soup for c in t if abs(c[0].y - y) < 0.04 and abs(c[0].x) < 0.1),
                         default=neck.z - 0.08)
    # (height about the neck joint, half width, how far behind the back, shade)
    rows = [(0.04, 0.065, 0.004, 0.7), (-0.015, 0.125, 0.05, 1.0), (-0.085, 0.11, 0.055, 1.0), (-0.155, 0.045, 0.008, 0.9)]
    zs = [back(neck.y + min(dy, 0.0)) for dy, *_ in rows]
    n = (8, 6, 4)[lod]

    def point(r, i):
        dy, wide, out, _ = rows[r]
        t = i / n * 2 - 1
        return (Vector((t * wide, neck.y + dy - 0.02 * t * t * (r == 1), zs[r] - out + 0.07 * t * t)),
                {'bip Spine1': 1.0}, Vector((t * 0.7, 0.25 if r < 2 else -0.25, -1)).normalized())

    out_ = []
    for r in range(len(rows) - 1):
        for i in range(n):
            out_ += quad(point(r + 1, i), point(r + 1, i + 1), point(r, i + 1), point(r, i),
                         [fabric(rows[r + 1][3])] * 2 + [fabric(rows[r][3])] * 2)
    return [t[::-1] for t in out_]


def apron(source, body_soup, lod, over=()):
    """A trader's apron, tied at the waist: narrow, over the jacket at the top and along the thighs below."""
    pelvis, knee = source.head['bip Pelvis'].y, source.head['bip L Calf'].y
    waist = source.head['bip Spine'].y
    front = lambda y: max((c[0].z for t in body_soup for c in t if abs(c[0].y - y) < 0.05 and abs(c[0].x) < 0.1),
                          default=0.1)
    # (height, half width, the bone that carries it)
    rows = [(waist, 0.125, 'bip Spine'), (pelvis - 0.04, 0.14, 'bip Pelvis'),
            ((pelvis + knee) / 2, 0.128, 'Thigh'), (knee + 0.06, 0.115, 'Thigh')]
    # A jacket ends below the pelvis and stands 28 mm off the body; further down only the trousers are under it.
    zs = [front(y) + gap for (y, *_), gap in zip(rows, (0.034, 0.034, 0.014, 0.014))]
    for r in (2, 3):
        zs[r] = max(zs[r], zs[r - 1] - 0.035)  # it falls, it does not wrap round under the belly
    if over:
        # A jacket fitted round its wearer's clothes may stand farther out than that. The whole upper face is looked
        # at, not only its corners, and it goes over the jacket.
        at, lift, top, low = front_of(over), 0.0, rows[0][0], rows[1][0]
        for k, t in ((k / 8, t) for k in range(9) for t in (-1, -0.5, 0, 0.5, 1)):
            hit = at(t * (rows[0][1] + (rows[1][1] - rows[0][1]) * k), top + (low - top) * k)
            if hit is not None:
                lift = max(lift, hit + 0.006 + 0.055 * abs(t) - (zs[0] + (zs[1] - zs[0]) * k))
        zs = [z + lift if r < 2 else max(z, zs[1] + lift - 0.035 * (r - 1)) for r, z in enumerate(zs)]
    n = (6, 4, 2)[lod]

    def point(r, i):
        y, wide, bone = rows[r]
        t = i / n * 2 - 1
        left = max(0.0, min(1.0, 0.5 + t * 0.8))
        w = {'bip L Thigh': 0.8 * left, 'bip R Thigh': 0.8 * (1 - left), 'bip Pelvis': 0.2} \
            if bone == 'Thigh' else {bone: 1.0}
        return (Vector((t * wide, y, zs[r] - 0.055 * t * t)), w, Vector((t * 0.7, 0, 1)).normalized())

    out = []
    for r in range(len(rows) - 1):
        for i in range(n):
            out += quad(point(r + 1, i), point(r + 1, i + 1), point(r, i + 1), point(r, i), fabric(1.0))
    return out


def jacket(source, body_soup, lod):
    """Kurtka: a padded winter jacket with its quilting."""
    return drape(source, trimmed(source, body_soup, 0.028, source.head['bip Pelvis'].y - 0.04, QUILT, 0.01))


def vest(source, body_soup, lod):
    """Nimcha: the bright vest of road and yard workers, with reflecting bands."""
    armhole = source.head['bip L UpperArm'].x + 0.02
    bottom = source.head['bip Spine'].y + 0.02
    return trimmed(source, body_soup, 0.032, bottom, REFLECTIVE, -0.035, armhole)


def whitecoat(source, body_soup, lod):
    """Xalat: the white coat of doctors and pharmacists, to the middle of the thigh."""
    waist = source.head['bip Spine'].y + 0.02
    return trimmed(source, body_soup, 0.018, waist - 0.04) \
        + skirt(source, SKIRT_SEGMENTS[lod], waist, 0.6, (0.205, 0.155), PLAIN)


def hat(source, body_soup, segments, knit=False):
    """Telpak, a round fur hat, or a knitted cap that lies close; in the colour of the person."""
    head = [c[0] for t in body_soup for c in t if max(c[3], key=c[3].get) == 'bip Head']
    top = max(p.y for p in head)
    low = top - (0.095 if knit else 0.08)
    band = [p for p in head if abs(p.y - low) < 0.035] or head
    hx = max(abs(p.x) for p in band)
    front, back = max(p.z for p in band), min(p.z for p in band)
    cz, hz = (front + back) / 2, (front - back) / 2
    # (height, how much of the head's girth): close over the crown when knitted, standing out when of fur
    levels = [(low, 1.04), (low + 0.035, 1.05), (top - 0.018, 0.9), (top + 0.006, 0.58)] if knit \
        else [(low, 1.08), (low + 0.04, 1.14), (top + 0.008, 1.02), (top + 0.028, 0.68)]
    w = {'bip Head': 1.0}

    def point(r, i):
        y, k = levels[r]
        a = 2 * math.pi * i / segments
        return (Vector((math.sin(a) * (hx * k + 0.004), y, cz + math.cos(a) * (hz * k + 0.004))), w,
                Vector((math.sin(a), 0.3 * r, math.cos(a))).normalized())

    result = []
    for r in range(len(levels) - 1):
        for i in range(segments):
            result += quad(point(r, i), point(r, i + 1), point(r + 1, i + 1), point(r + 1, i),
                           fabric(1.15 if r == 0 else 0.95))
    up = Vector((0, 1, 0))
    centre = (Vector((0, top + (0.018 if knit else 0.038), cz)), w, up)
    for i in range(segments):
        result.append([(p[0], up, fabric(0.95), p[1]) for p in (point(3, i), point(3, i + 1), centre)])
    return result


def sumka(source, lod):
    """A shopping bag in the right hand. Modelled in the T pose, where what will hang down lies further out along the
    arm, and what will be outward lies up."""
    hand = source.head['bip R Hand']
    w = {'bip R Hand': 1.0}

    def point(down, out, ahead):
        return (Vector((hand.x - down, hand.y + out, hand.z + ahead)), w)

    def face(corners, outward, shade):
        """Four corners in order, turned so that the face is seen from `outward`."""
        a, b, c = (p[0] for p in corners[:3])
        if (b - a).cross(c - a).dot(Vector(outward)) < 0:
            corners = corners[::-1]
        return quad(*((p[0], p[1], Vector(outward)) for p in corners), fabric(shade))

    # Below the wrist: the mouth and the bottom; a hand's width out from the leg.
    top, bottom, near, away, wide = 0.2, 0.48, -0.03, 0.09, 0.15
    c = {(d, o, s): point(d, o, s * (wide if d == bottom else wide - 0.015))
         for d in (top, bottom) for o in (near, away) for s in (-1, 1)}
    out = []
    for o, n in ((away, (0, 1, 0)), (near, (0, -1, 0))):
        out += face([c[top, o, -1], c[top, o, 1], c[bottom, o, 1], c[bottom, o, -1]], n, 1.0)
    for s in (-1, 1):
        out += face([c[top, near, s], c[top, away, s], c[bottom, away, s], c[bottom, near, s]], (0, 0, s), 0.85)
    out += face([c[bottom, near, -1], c[bottom, near, 1], c[bottom, away, 1], c[bottom, away, -1]], (-1, 0, 0), 0.7)
    # The mouth, dark: one looks into it from above.
    out += face([c[top, near, -1], c[top, near, 1], c[top, away, 1], c[top, away, -1]], (1, 0, 0), 0.35)
    if lod < 2:
        for o, n in ((away, (0, 1, 0)), (near, (0, -1, 0))):
            for s in (-1, 1):
                strap = [point(0.05, 0.03, s * 0.012), point(0.05, 0.03, s * 0.028),
                         point(top, o, s * 0.075), point(top, o, s * 0.059)]
                out += face(strap, n, 0.6)
    return out


def pipe(bone, start, along, rings, sides, colour, cap=False):
    """A round thing about a line: rings of (distance along it, radius). `colour` is kept as it is."""
    along = along.normalized()
    u = along.orthogonal().normalized()
    v = along.cross(u)
    fixed = (*colour, REGIONS['keep'])

    def at(d, r, i):
        a = 2 * math.pi * i / sides
        n = u * math.cos(a) + v * math.sin(a)
        return (start + along * d + n * r, {bone: 1.0}, n)

    out = []
    for (d0, r0), (d1, r1) in zip(rings, rings[1:]):
        for i in range(sides):
            out += quad(at(d0, r0, i), at(d0, r0, i + 1), at(d1, r1, i + 1), at(d1, r1, i), fixed)
    if cap:
        for (d, r), out_ in ((rings[0], -along), (rings[-1], along)):
            middle = (start + along * d, {bone: 1.0}, out_)
            rim = [(*at(d, r, i)[:2], out_) for i in range(sides + 1)]
            for p, q in zip(rim, rim[1:]):
                out += quad(middle, *((p, q) if out_ == along else (q, p)), middle, fixed)
    return out


def carried(source, lod, arts):
    """What a musician or somebody filming holds, round the same points the hands are posed to (poses.py festive).
    `arts`: team art's instruments, as instruments.mjs gives them: two levels of detail each, pointing along +z."""
    lips = mouth(source)

    def placed(name, bone, to, along):
        turn = Vector((0, 0, 1)).rotation_difference(along.normalized()).to_matrix()
        out = []
        for triangle in arts[name][min(lod, 1)]:
            corners = []
            for c in triangle:
                # The game reads a kept colour as seen on a screen, art's files hold it as light.
                shade = tuple(round(255 * max(0.0, min(1.0, v)) ** (1 / 2.2)) for v in c[6:9])
                corners.append((to + turn @ Vector(c[0:3]), {bone: 1.0}, turn @ Vector(c[3:6]),
                                (*shade, REGIONS['keep'])))
            out.append([(at, normal, colour, weights) for at, weights, normal, colour in corners])
        return out

    screen = lips + Vector((0, 0.03, 0.27))
    phone = pipe('bip Head', screen - Vector((0.075, 0, 0)), Vector((1, 0, 0)), [(0, 0.042), (0.15, 0.042)], 4,
                 (28, 28, 32), cap=True)
    return dict(karnay=placed('karnay', 'bip Head', lips, Vector((0, 0.45, 1))),
                surnay=placed('surnay', 'bip Head', lips, Vector((0, -0.5, 1))),
                doira=placed('doira', 'bip Spine1', doira_at(source), Vector((0, 0, 1))), telefon=phone)


def knee_skirt(source, lod):
    """A girl's plain skirt, to the knee; a child has no waist to draw it in at."""
    return skirt(source, SKIRT_SEGMENTS[lod], source.head['bip Spine'].y + 0.05, source.head['bip L Calf'].y - 0.02,
                 (0.22, 0.17), PLAIN, waist=(0.176, 0.13))


def bib(source, body_soup, lod):
    """The front of a school pinafore, over the blouse; children.py cuts it to shape."""
    return shell(source, body_soup, {'bip Spine', 'bip Spine1', 'bip Pelvis'}, 0.014, keep=lambda p, tri: p.z > 0)


def under(body_soup, hem, top=math.inf, side=math.inf, mostly=None):
    """The body under a garment: what the cloth hides, from `hem` up to `top` and `side` from the middle, is left out,
    so that no knee or sleeve comes through it. `mostly` (collar height, wrist): on the coarse levels one triangle
    reaches from under a sleeve or a shoulder to past the garment's edge there; it goes too when most of it is hidden,
    or its hidden end shows through the cloth."""
    hidden = TRUNK | {f'bip {s} {b}' for s in 'LR' for b in ('Thigh', 'Calf')}
    out = []
    for tri in body_soup:
        centre = sum((c[0] for c in tri), Vector()) / 3
        owned = [max(c[3], key=c[3].get) in hidden for c in tri]
        covered = all(owned) and all(hem < c[0].y < top and abs(c[0].x) < side for c in tri)
        if mostly and not covered:
            collar, wrist = mostly
            covered = sum(owned) >= 2 and hem < centre.y < collar - 0.02 and abs(centre.x) < wrist - 0.03 \
                and all(hem < c[0].y < collar and abs(c[0].x) < wrist for c in tri)  # not past the cuff or the collar
        if not covered:
            out.append(tri)
    return out


def pack(soup_, white=(1.0, 1.0), keep=None):
    """Deduplicated vertex arrays, quantised: float positions, bytes for normals, colour, bones and weights, shorts
    for the place in the atlas. A corner with no picture of its own takes the white one. `keep`: the triangles to
    index, over the vertices of them all, so that parts of one body are written once."""
    pos, nor, col, joint, weight = array('f'), array('b'), bytearray(), bytearray(), bytearray()
    uv = array('H')
    index, seen = array('H'), {}
    kept = None if keep is None else {id(t) for t in keep}
    for tri in soup_:
        for p, n, c, w, *at in tri:
            at = tuple(round(v * 65535) for v in (at[0] if at else white))
            top = sorted(w.items(), key=lambda x: -x[1])[:4]
            total = sum(x for _, x in top)
            byte = [round(x / total * 255) for _, x in top]
            byte[0] += 255 - sum(byte)  # the weights add up to exactly one
            j = [INDEX[b] for b, _ in top] + [0] * (4 - len(top))
            byte += [0] * (4 - len(byte))
            key = (round(p.x, 4), round(p.y, 4), round(p.z, 4), round(n.x, 2), round(n.y, 2), round(n.z, 2), c,
                   tuple(j), tuple(byte), at)
            i = seen.get(key)
            if i is None:
                i = seen[key] = len(seen)
                pos.extend(p)
                nor.extend([round(v * 127) for v in n] + [0])  # the fourth byte keeps the next on a word
                col.extend(c)
                joint.extend(j)
                weight.extend(byte)
                uv.extend(at)
            if kept is None or id(tri) in kept:
                index.append(i)
    assert len(seen) < 65536
    return dict(position=pos, normal=nor, color=col, joint=joint, weight=weight, uv=uv, index=index, count=len(seen))


def write_glb(path, meshes, anim, extras):
    blob = bytearray()
    views, accessors, gmeshes, nodes = [], [], [], []

    stored = {}

    def view(data, target=None, stride=None):
        # The same bytes twice (a child's jacket at two ages) lie in the file once. Every mesh keeps accessors of its
        # own, so a loader still gives each its own geometry.
        key = (bytes(data), target, stride)
        if key not in stored:
            stored[key] = write(*key)
        return stored[key]

    def write(data, target, stride=None):
        while len(blob) % 4:
            blob.append(0)
        v = dict(buffer=0, byteOffset=len(blob), byteLength=len(bytes(data)))
        if stride:
            v['byteStride'] = stride
        if target:
            v['target'] = target
        blob.extend(bytes(data))
        views.append(v)
        return len(views) - 1

    def accessor(data, component, kind, count, normalized=False, target=34962, stride=None, **more):
        accessors.append(dict(bufferView=view(data, target, stride), componentType=component, count=count, type=kind,
                              **({'normalized': True} if normalized else {}), **more))
        return len(accessors) - 1

    for name, m in meshes.items():
        n = m['count']
        xyz = [m['position'][i::3] for i in range(3)]
        attributes = {
            'POSITION': accessor(m['position'], 5126, 'VEC3', n, min=[min(a) for a in xyz], max=[max(a) for a in xyz]),
            'NORMAL': accessor(m['normal'], 5120, 'VEC3', n, True, stride=4),
            'COLOR_0': accessor(m['color'], 5121, 'VEC4', n, True),
            'JOINTS_0': accessor(m['joint'], 5121, 'VEC4', n),
            'WEIGHTS_0': accessor(m['weight'], 5121, 'VEC4', n, True),
            'TEXCOORD_0': accessor(m['uv'], 5123, 'VEC2', n, True),
        }
        indices = accessor(m['index'], 5123, 'SCALAR', len(m['index']), target=34963)
        gmeshes.append(dict(name=name, primitives=[dict(attributes=attributes, indices=indices)]))
        nodes.append(dict(name=name, mesh=len(gmeshes) - 1))
    extras['animView'] = view(anim)
    head = dict(asset=dict(version='2.0', generator='uz3d pipeline/people'), extras=extras, scene=0,
                extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'],
                scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=gmeshes, accessors=accessors,
                bufferViews=views, buffers=[dict(byteLength=len(blob))])
    text = json.dumps(head, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    blob += b'\0' * (-len(blob) % 4)
    total = 12 + 8 + len(text) + 8 + len(blob)
    path.write_bytes(struct.pack('<4sII', b'glTF', 2, total) + struct.pack('<I4s', len(text), b'JSON') + text
                     + struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))


def texels(rows, width=64):
    """Three texels of RGBA half floats per bone: the three rows of its 3x4 matrix."""
    half = bytearray()
    for frame in rows:
        line = []
        for m in frame:
            for r in range(3):
                line += [m[r][0], m[r][1], m[r][2], m[r][3]]
        line += [0.0] * (width * 4 - len(line))
        half += struct.pack(f'<{len(line)}e', *line)
    return half


def light(meshes, rows, clips):
    """For a weak phone, which never draws the nearest level: that level is the middle one again (equal bytes lie in
    the file once), and the movements have every second frame."""
    meshes = {name: meshes[name[:-1] + '1'] if name.endswith('_0') else m for name, m in meshes.items()}
    thin, theirs, done = [], {}, {}
    for name, c in clips.items():
        span = (c['start'], c['frames'])
        if span not in done:
            frames = rows[c['start']:c['start'] + c['frames']][::2]
            done[span] = (len(thin), len(frames))
            thin += frames
        theirs[name] = dict(c, start=done[span][0], frames=done[span][1])
    return meshes, thin, theirs


def registry(paths, manba, triangles, size):
    """paths: by tier, the model and its picture."""
    day = date.fromtimestamp(max((paths['high'][0].parent.parent / 'source' / 'people' / f / f'{f}.glb').stat().st_mtime
                                 for files in SOURCES.values() for f in files.values())).isoformat()
    for body, code, name in (('m', 'person-man', dict(uz='Erkak', ru='Мужчина', en='Man')),
                             ('f', 'person-woman', dict(uz='Ayol', ru='Женщина', en='Woman'))):
        files = lambda pair: [dict(path=f'people/{f.name}', bytes=f.stat().st_size,
                                   sha256=hashlib.sha256(f.read_bytes()).hexdigest(), triangles=n)
                              for f, n in zip(pair, (triangles[body], 0))]
        entry = dict(code=code, kind='person', name=name, files={t: files(pair) for t, pair in paths.items()},
                     size=size[body],
                     source=[dict(title=m['nomi'], author=m['muallif'], url=m['havola'], date=day) for m in manba[body]])
        out = REPO / 'assets' / 'registry' / f'{code}.json'
        out.parent.mkdir(parents=True, exist_ok=True)
        text = json.dumps(entry, ensure_ascii=False, indent=2)
        text = re.sub(r'\[\s+([-\d.,\s]+?)\s+\]', lambda m: f"[{' '.join(m[1].split())}]", text)  # as biome writes it
        out.write_text(text + '\n', encoding='utf-8', newline='\n')


def self_check():
    """The rules of the garments on made-up triangles, before every build: pictures show them only here and there."""
    corner = lambda x, y, z, bone: (Vector((x, y, z)), Vector((0, 0, 1)), 0, {bone: 1.0})
    source = SimpleNamespace(head={'bip Neck': Vector((0, 1.5, 0)), 'bip L UpperArm': Vector((0.2, 1.4, 0)),
                                   'bip L Hand': Vector((0.7, 1.4, 0))})
    # A corner the cut brings in stops following the forearm it came from.
    body = [[corner(0, 1.2, 0, 'bip Spine1'), corner(0.2, 1.3, 0, 'bip L Clavicle'),
             corner(0.6, 1.3, 0, 'bip L Forearm')]]
    far = trimmed(source, body, 0.01, 1.0, side=0.2)[0][2]
    assert abs(far[0].x - 0.2) < 1e-6 and far[3] == {'bip L Clavicle': 1.0}, far
    # Cloth under a garment that stood out through it is inside it afterwards.
    quad_ = [corner(*p, 'bip Spine') for p in ((-0.1, 1.0, 0), (0.1, 1.0, 0), (0.1, 1.2, 0), (-0.1, 1.2, 0))]
    under_ = [corner(*p, 'bip Spine') for p in ((-0.03, 1.08, 0.01), (0.03, 1.08, 0.01), (0, 1.12, 0.01))]
    out = fitted([[quad_[0], quad_[1], quad_[2]], [quad_[0], quad_[2], quad_[3]]], [[under_]])
    assert min(c[0].z for tri in out for c in tri) > 0.01, out
    # A triangle of the body that reaches past a sleeve's end stays, or the wrist has a hole.
    cuff = [corner(x, y, 0, 'bip L Forearm') for x, y in ((0.6, 1.3), (0.6, 1.32), (0.69, 1.3))]
    assert under([cuff], 1.0, side=0.5, mostly=(1.5, 0.685)) == [cuff]


def main():
    self_check()
    src = assets_dir() / 'source' / 'people'
    out = assets_dir() / 'people'
    out.mkdir(parents=True, exist_ok=True)
    meshes, clips, rows, manba, triangles, size = {}, {}, [], {}, {}, {}
    man = None  # his rig and clips, for those the woman borrows
    kept = {}  # by body: what the children are made of
    assets = src / 'mpfb-system-assets'
    heads = {body: Source(body, src / files['walk'] / f"{files['walk']}.glb").head for body, files in SOURCES.items()}
    people, atlas = mh.build(assets / 'data', heads, REGIONS)
    packed = lambda soup_, keep=None: pack(soup_, atlas.white, keep)
    subprocess.run(['node', str(REPO / 'pipeline' / 'people' / 'instruments.mjs'), str(assets_dir()),
                    str(out / 'instruments.json')], check=True)
    arts = json.loads((out / 'instruments.json').read_text(encoding='utf-8'))
    for body, files in SOURCES.items():
        path_of = lambda folder: src / folder / f'{folder}.glb'
        folders = list(files.values()) + ([SOURCES['m'][n] for n in BORROWED] if body == 'f' else [])
        manba[body] = [json.loads((src / f / 'manba.json').read_text(encoding='utf-8')) for f in folders]
        base = Source(body, path_of(files['walk']))
        base.prepare()
        walk = base.sample()
        base.check(walk)
        rig = Rig(BONES, base.parent, base.head)
        soups = []
        for ratio in LODS:  # the source's own body: what the children are made of
            obj = base.lod(ratio)
            soups.append(base.soup(obj))
            bpy.data.objects.remove(obj)
        done = {}
        for name, folder in files.items():
            frames = walk
            if name != 'walk':  # loading another file drops the objects of the previous one
                other = Source(body, path_of(folder))
                apart = max((other.head[n] - base.head[n]).length for n in BONES)
                assert apart < 0.02, f'{folder}: another skeleton, joints {apart:.3f} m apart'
                frames = other.sample()
            done[name] = (in_step(rig, frames), base.stride_speed(frames)) if name in GAITS else (frames, 0)
        if man:
            done |= {name: (retarget(man[1][name][0], man[0], rig), 0) for name in BORROWED}
        else:
            man = (rig, done)
        # Only the names: the children stand their own way, whatever the grown-ups' ways of waiting are called.
        done |= dict.fromkeys(('idle_back', 'idle_hip'), done['idle'])
        standing = done['idle'][0][0]
        done |= {name: (frames, 0) for name, frames in actions(rig, standing, FPS).items()}
        kept[body] = (base, rig, done, soups)
        # The grown-up of the game: the same movements on the new body.
        person = people[body]
        theirs_ = SimpleNamespace(head=person['head'])
        new = Rig(BONES, base.parent, person['head'])
        scale = person['head']['bip Pelvis'].y / base.head['bip Pelvis'].y
        done = {name: (retarget(frames, rig, new), v * scale) for name, (frames, v) in done.items()
                if name in files or name in BORROWED}
        # Actions start from the source's pose, hands in front: from arms hanging straight some reach too far.
        standing = done['idle'][0][0]
        # Waiting is ours: the source has one way of it, hands held in front.
        done |= {name: (frames, 0) for name, frames in stands(new, FPS).items()}
        done |= {name: (frames, 0) for name, frames in actions(new, standing, FPS).items()}
        if body == 'f':
            # The band are men: a woman's frames of their playing would be downloaded and never seen.
            done |= dict.fromkeys(('karnay', 'surnay', 'doira'), done['idle'])
        for lod in range(3):
            # Every garment is fitted round the clothes of this level.
            theirs_.worn = [lods[lod] for lods in person['outfits'].values()]
            for name, lods in person['outfits'].items():
                soup_ = lods[lod]
                meshes[f'{body}_body{name}_{lod}'] = packed(soup_)
                # Under the chapan and the white coat; women also have the one under the long dress.
                h = theirs_.head
                sleeves = (h['bip Neck'].y, h['bip L Hand'].x - 0.015) if lod else None
                meshes[f'{body}_body{name}_coat_{lod}'] = packed(soup_, keep=under(soup_, 0.62, mostly=sleeves))
                # Under a jacket the chest and the sleeves; under a waistcoat the chest only.
                meshes[f'{body}_body{name}_jacket_{lod}'] = packed(soup_, keep=under(
                    soup_, h['bip Pelvis'].y - 0.02, side=h['bip L Hand'].x - 0.03, mostly=sleeves))
                meshes[f'{body}_body{name}_vest_{lod}'] = packed(soup_, keep=under(
                    soup_, h['bip Spine'].y + 0.05, h['bip Neck'].y - 0.07, h['bip L UpperArm'].x - 0.02))
                if body == 'f':
                    meshes[f'f_body{name}_long_{lod}'] = packed(soup_, keep=under(soup_, 0.36, mostly=sleeves))
            # Under a hat only the hair below its brim and behind the face is drawn: sideburns, the nape, long hair
            # down the back; not a fringe, which would hang out over an eye.
            brim = max(c[0].y for t in person['bare'][lod] for c in t if max(c[3], key=c[3].get) == 'bip Head') - 0.085
            for name, hair in person['hair'].items():
                meshes[f'{body}_hair{name}_{lod}'] = packed(hair[lod])
                meshes[f'{body}_hair{name}_cut_{lod}'] = packed(
                    hair[lod], keep=[t for t in hair[lod]
                                     if all(c[0].y < brim and c[0].z < person['head']['bip Head'].z + 0.035 for c in t)])
            soup_ = person['base'][lod]
            head_ = person['bare'][lod] + person['hair']['_b'][lod]  # hats sit on the short hair
            doppi = cap(theirs_, person['bare'][lod], CAP_SEGMENTS[lod], lod < 2, crown=head_)
            layers = dict(doppi=mh.lifted(doppi, *person['skull']), chapan=coat(theirs_, soup_, lod),
                          hood=hood(theirs_, soup_, lod)) \
                if body == 'm' else dict(romol=mh.lifted(scarf(theirs_, soup_, lod), *person['skull']),
                                         koylak=dress(theirs_, soup_, lod),
                                         kamzul=kamzul(theirs_, soup_, lod))
            # Worn by men and women alike.
            # Under a hat no hair is drawn: it is fitted to the bare head, or it floats.
            kurtka = jacket(theirs_, soup_, lod)
            layers |= dict(kurtka=kurtka, palto=palto(theirs_, soup_, lod),
                           telpak=hat(theirs_, person['bare'][lod], CAP_SEGMENTS[lod]),
                           shapka=hat(theirs_, person['bare'][lod], CAP_SEGMENTS[lod], knit=True),
                           nimcha=vest(theirs_, soup_, lod), xalat=whitecoat(theirs_, soup_, lod),
                           apron=apron(theirs_, soup_, lod, kurtka), sumka=sumka(theirs_, lod))
            things = carried(theirs_, lod, arts)
            layers |= things if body == 'm' else dict(telefon=things['telefon'])
            for layer, g in layers.items():
                meshes[f'{body}_{layer}_{lod}'] = packed(g)
        finest = person['outfits'][''][0] + person['hair'][''][0]
        triangles[body] = len(finest)
        xs = [sum(((standing[INDEX[b]] @ c[0]) * (w / sum(c[3].values())) for b, w in c[3].items()), Vector())
              for t in finest for c in t]  # measured standing, not in the T pose
        size[body] = [round(max(p[i] for p in xs) - min(p[i] for p in xs), 2) for i in (2, 0, 1)]
        at = {}  # the same frames under two names lie once
        for name, (frames, v) in done.items():
            if id(frames) not in at:
                at[id(frames)] = len(rows)
                rows += frames
            clips[f'{body}_{name}'] = dict(start=at[id(frames)], frames=len(frames), speed=round(v, 3))
        print(f'{body}: ' + ', '.join(f"{k} {len(f)} frames {v:.2f} m/s" for k, (f, v) in done.items()))
        print(f'{body}: triangles ' +
              ', '.join(f"{k[2:]} {len(m['index']) // 3}" for k, m in meshes.items() if k.startswith(body)))
    grown = dict(jacket=jacket, hat=lambda source, soup, lod: hat(source, soup, CAP_SEGMENTS[lod]),
                 cap=lambda source, soup, lod: cap(source, soup, CAP_SEGMENTS[lod], lod < 2), skirt=knee_skirt, bib=bib)
    theirs, their_rows, their_clips = children.build(BONES, len(LODS), REGIONS, kept['m'], kept['f'], grown, packed)
    meshes |= theirs
    for name, (start, frames, v) in their_clips.items():
        clips[name] = dict(start=len(rows) + start, frames=frames, speed=v)
    rows += their_rows
    # Three texels of RGBA half floats per bone: the three rows of its 3x4 matrix.
    assert len(rows) <= 2 * 4096, f'{len(rows)} animation rows do not fit a texture every phone can read'
    atlas.save(assets / 'atlas.png')

    def written(name, meshes, rows, clips, fps, scale):
        path, picture = out / f'{name}.glb', out / f'{name}.ktx2'
        # A phone reads at most 4096 lines: past that two frames lie side by side (crowd.ts boneAt).
        abreast = 1 if len(rows) <= 4096 else 2
        rows = rows + rows[-1:] * (-len(rows) % abreast)
        extras = dict(version=1, fps=fps, bones=len(BONES), width=64 * abreast, rows=len(rows) // abreast, clips=clips)
        write_glb(path, meshes, texels(rows), extras)
        subprocess.run(['node', str(REPO / 'pipeline' / 'people' / 'atlas.mjs'), str(assets / 'atlas.png'),
                        str(picture), str(scale)], check=True)
        print(f'ready: {path} {path.stat().st_size / 1e3:.0f} kB, {len(meshes)} meshes, {len(rows)} animation rows')
        return path, picture

    # A new number with every change: the game in use goes on reading the file its registry names.
    full = written('people-7', meshes, rows, clips, FPS, 1)
    weak = written('people-7-low', *light(meshes, rows, clips), FPS / 2, 0.5)
    makehuman = dict(nomi='MakeHuman system assets', muallif='MakeHuman community',
                     havola='https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html')
    registry(dict(low=weak, mid=full, high=full), {body: [*list_, makehuman] for body, list_ in manba.items()},
             triangles, size)


main()
