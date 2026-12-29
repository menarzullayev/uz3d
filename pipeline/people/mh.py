"""Grown-up bodies with faces, hair, fingers and textured clothes, made with the MakeHuman add-on for Blender (MPFB).

Each is posed into the bind pose of the source skeleton, so that the animations and the clothing layers of build.py
fit it unchanged. Their pictures go into one atlas.
"""
import math
import sys
from pathlib import Path

import addon_utils
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import intersect_ray_tri

# The atlas, its width and height; skin and clothes take a BIG square of it, small things a SMALL one.
WIDE, HIGH, BIG, SMALL = 2048, 3072, 512, 256
MEAN = 204  # what the typical pixel of a picture to be dyed becomes; `SHADE` makes up for it
SHADE = 255 / MEAN
# (age, weight, muscle, asian share): one shape for every outfit of a body, so that they share its joints.
SHAPE = {'m': (1.0, 0.5, 0.52, 0.55, 0.45), 'f': (0.0, 0.48, 0.45, 0.42, 0.45)}  # gender first
PROXY = {'m': 'male1591', 'f': 'female1605'}
# Outfit -> (skin, clothes with what becomes of their colour, shoes, the shape of the face). Each is a face of its own.
# 'dye': the person's own top and bottom colour.
OUTFITS = {
    'm': {
        '': ('young_asian_male', ('male_casualsuit05', 'dye'), 'shoes01', {}),  # a jacket and jeans
        '_b': ('young_caucasian_male', ('male_casualsuit01', 'dye'), 'shoes04',  # a shirt
               {'head/head-square': 0.5, 'nose/nose-scale-horiz-incr': 0.6}),
        '_c': ('old_asian_male', ('male_elegantsuit01', 'keep'), 'shoes04',  # an old man's suit
               {'chin/chin-width-incr': 0.4}),
        '_d': ('young_asian_male', ('male_casualsuit06', 'dye'), 'shoes05',  # a T-shirt
               {'head/head-round': 0.6, 'cheek/l-cheek-bones-incr': 0.6, 'cheek/r-cheek-bones-incr': 0.6}),
        '_e': ('middleage_asian_male', ('male_casualsuit02', 'dye'), 'shoes06',  # long sleeves: hoodie, sportswear
               {'head/head-oval': 0.6, 'mouth/mouth-scale-horiz-incr': 0.5}),
    },
    'f': {
        '': ('young_asian_female', ('female_elegantsuit01', 'dye'), 'shoes04',  # a blouse and a skirt
             {'head/head-oval': 0.4}),
        '_b': ('young_caucasian_female', ('female_casualsuit01', 'dye'), 'shoes05',  # a T-shirt and jeans
               {'head/head-round': 0.6, 'nose/nose-scale-horiz-decr': 0.5}),
        '_c': ('middleage_asian_female', ('male_casualsuit02', 'dye'), 'shoes04',  # in their middle years, in a sweater
               {'cheek/l-cheek-bones-incr': 0.6, 'cheek/r-cheek-bones-incr': 0.6, 'mouth/mouth-scale-horiz-incr': 0.4}),
        '_d': ('old_asian_female', ('female_sportsuit01', 'dye'), 'shoes05',  # an old woman, seen in a long dress
               {'head/head-square': 0.3, 'chin/chin-width-decr': 0.5}),
    },
}
# Calm and a little friendly: as they come, the lips' corners and the brows hang and everybody looks cross.
MOOD = {'mouth/mouth-angles-up': 0.7, 'expression/units/asian/mouth-corner-puller': 0.25,
        'eyebrows/eyebrows-trans-up': 0.4}
# The add-on's own mark on its T-shirts, painted out: (left, top, right, bottom) of the picture, 0..1.
MARKS = {
    'male_casualsuit02': [(0.49, 0.10, 0.63, 0.235)],
    'male_casualsuit06': [(0.19, 0.11, 0.30, 0.175), (0.44, 0.115, 0.63, 0.205), (0.72, 0.145, 0.77, 0.185)],
    'female_casualsuit01': [(0.695, 0.15, 0.875, 0.32)],
}
HAIR = {'m': {'': 'short02', '_b': 'short04', '_c': 'short01', '_d': 'short03'},
        'f': {'': 'ponytail01', '_b': 'braid01', '_c': 'bob01', '_d': 'long01'}}
# How far from the bare skin the clothing layers of build.py are laid, over whatever is worn under them.
THICKNESS = 0.012
# A collar lies no farther from the neck than this.
COLLAR = 0.012
# Triangles of a part at each level of detail, about. 0 = left out.
MOST = {
    'skin': (3000, 480, 70),
    'clothes': (2600, 340, 80),
    'shoes': (500, 40, 16),
    'hair': (1100, 180, 30),
    'eyes': (200, 48, 0),
    'eyebrows': (200, 24, 0),
    'eyelashes': (160, 0, 0),
}
# The limbs of the add-on's "game_engine" skeleton, a bone and the one its direction points to.
LIMBS = [(f'{a}_{s}', f'{b}_{s}', f'bip {S} {x}', f'bip {S} {y}') for s, S in (('l', 'L'), ('r', 'R'))
         for a, b, x, y in (('upperarm', 'lowerarm', 'UpperArm', 'Forearm'), ('lowerarm', 'hand', 'Forearm', 'Hand'),
                            ('thigh', 'calf', 'Thigh', 'Calf'), ('calf', 'foot', 'Calf', 'Foot'))]
JOINTS = {'bip Pelvis': 'pelvis', 'bip Spine': 'spine_01', 'bip Spine1': 'spine_02', 'bip Neck': 'neck_01',
          'bip Head': 'head'} | {f'bip {S} {ours}': f'{theirs}_{s}' for s, S in (('l', 'L'), ('r', 'R'))
                                 for ours, theirs in (('Clavicle', 'clavicle'), ('UpperArm', 'upperarm'),
                                                      ('Forearm', 'lowerarm'), ('Hand', 'hand'), ('Thigh', 'thigh'),
                                                      ('Calf', 'calf'), ('Foot', 'foot'))}
FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')


def ours(group):
    """A weight group of the add-on's skeleton -> the bone of ours that carries it; None for what is not a bone."""
    name, _, side = group.rpartition('_')
    S = side.upper()
    if name.split('_')[0] in FINGERS or name == 'hand':
        return f'bip {S} Hand'
    if name in ('ball', 'foot'):
        return f'bip {S} Foot'
    for theirs, our in (('clavicle', 'Clavicle'), ('upperarm', 'UpperArm'), ('lowerarm', 'Forearm'),
                        ('thigh', 'Thigh'), ('calf', 'Calf')):
        if name.startswith(theirs):
            return f'bip {S} {our}'
    return {'pelvis': 'bip Pelvis', 'spine_01': 'bip Spine', 'spine_02': 'bip Spine1', 'spine_03': 'bip Spine1',
            'neck_01': 'bip Neck', 'head': 'bip Head', 'Root': 'bip'}.get(group)


def to_gltf(v):
    """Blender looks along -y with z up; the game's files have y up and look along +z."""
    return Vector((v.x, v.z, -v.y))


def from_gltf(v):
    return Vector((v.x, -v.z, v.y))


class Atlas:
    def __init__(self):
        self.pixels = np.ones((HIGH, WIDE, 4), np.float32)  # bottom row first, as Blender has it
        self.cells = {}  # (file, treatment) -> (x, y from the top, size)
        self.big = self.small = 0
        self.white = self.uv(self.take(SMALL), 0.5, 0.5)

    def take(self, size):
        """BIG squares are filled from the top left, SMALL ones four to a BIG square from the bottom right."""
        across, down = WIDE // BIG, HIGH // BIG
        if size == BIG:
            at, self.big = self.big, self.big + 1
            cell = (at % across * BIG, at // across * BIG, BIG)
        else:
            at, self.small = self.small, self.small + 1
            host = across * down - 1 - at // 4
            cell = (host % across * BIG + at % 2 * SMALL, host // across * BIG + at % 4 // 2 * SMALL, SMALL)
        assert self.big + (self.small + 3) // 4 <= across * down, 'the atlas is full'
        return cell

    def uv(self, cell, u, v):
        """From a picture's own coordinates (v up) to the atlas's, as glTF writes them (v down)."""
        x, y, size = cell
        inner = lambda t: 1 + min(1.0, max(0.0, t)) * (size - 2)
        return ((x + inner(u)) / WIDE, (y + inner(1 - v)) / HIGH)

    def add(self, path, treatment, size=BIG, bold=1.0, erase=()):
        """'keep': as painted; 'skin': its typical tone becomes MEAN, to take any tone; 'dye': its light and dark
        only, to take any colour. `erase`: marks to paint out. `bold`: thin strands are thinner than a pixel a few steps away and would be cut
        out altogether; their see-through is made denser."""
        key = (str(path), treatment)
        if key not in self.cells:
            x, y, _ = cell = self.take(size)
            img = bpy.data.images.load(str(path), check_existing=False)
            img.scale(size, size)
            px = np.empty(size * size * 4, np.float32)
            img.pixels.foreach_get(px)
            px = px.reshape(size, size, 4).copy()
            bpy.data.images.remove(img)
            for left, top, right, bottom in erase:  # each column from the cloth above the mark to the cloth below
                x0, x1 = int(left * size), int(right * size)
                y0, y1 = int((1 - bottom) * size), int((1 - top) * size)  # rows go up
                t = np.linspace(0, 1, y1 - y0)[:, None, None]
                px[y0:y1, x0:x1] = px[y0 - 1:y0, x0:x1] * (1 - t) + px[y1:y1 + 1, x0:x1] * t
            solid = (px[..., 3] > 0.5) & (px[..., :3].sum(axis=2) > 0.05)  # not the unpainted black around the parts
            if treatment == 'dye':
                px[..., :3] = (px[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
            if treatment != 'keep':
                middle = np.median(px[solid][:, :3], axis=0)
                px[..., :3] = np.clip(px[..., :3] / np.maximum(middle, 0.02) * (MEAN / 255), 0, 1)
            px[..., 3] = np.clip(px[..., 3] * bold, 0, 1)
            if not solid.all():  # the colour under the see-through parts shows at a distance: the middle one
                px[~solid, :3] = np.median(px[solid][:, :3], axis=0)
            self.pixels[HIGH - y - size:HIGH - y, x:x + size] = px
            self.cells[key] = cell
        return self.cells[key]

    def save(self, path):
        img = bpy.data.images.new('atlas', WIDE, HIGH, alpha=True)
        img.pixels.foreach_set(self.pixels.ravel())
        img.filepath_raw, img.file_format = str(path), 'PNG'
        img.save()
        bpy.data.images.remove(img)


def picture(data, folder):
    """The colour picture an asset's material names."""
    mhmat = next((data / folder).glob('*.mhmat'))
    name = next(line.split(None, 1)[1].strip() for line in mhmat.read_text(encoding='utf-8').splitlines()
                if line.startswith('diffuseTexture'))
    return (mhmat.parent / name).resolve()


def asset(data, *folder):
    return str(next(f for f in data.joinpath(*folder).iterdir() if f.suffix in ('.mhclo', '.proxy')))


def create(data, body, skin, clothes, shoes, hair, face):
    """One person in Blender: {part: object} and the skeleton. The add-on's helper mesh is left behind."""
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService

    gender, age, weight, muscle, asian = SHAPE[body]
    macro = TargetService.get_default_macro_info_dict()
    macro.update(gender=gender, age=age, weight=weight, muscle=muscle)
    macro['race'].update(asian=asian, caucasian=1 - asian, african=0.0)
    base = HumanService.create_human(macro_detail_dict=macro, feet_on_ground=True)
    targets = Path(sys.modules[TargetService.__module__].__file__).parents[1] / 'data' / 'targets'
    for name, weight_ in (face | MOOD).items():  # before anything is fitted to the face
        TargetService.load_target(base, str(targets / f'{name}.target.gz'), weight=weight_)
    rig = HumanService.add_builtin_rig(base, 'game_engine')
    HumanService.set_character_skin(str(next((data / 'skins' / skin).glob('*.mhmat'))), base, skin_type='GAMEENGINE',
                                    material_instances=False)
    parts = {}
    for part, folder, kind in [('eyes', ('eyes', 'low-poly'), 'Eyes'), ('eyebrows', ('eyebrows', 'eyebrow001'), 'Eyebrows'),
                               ('eyelashes', ('eyelashes', 'eyelashes01'), 'Eyelashes'), ('hair', ('hair', hair), 'Hair'),
                               ('clothes', ('clothes', clothes), 'Clothes'), ('shoes', ('clothes', shoes), 'Clothes')]:
        parts[part] = HumanService.add_mhclo_asset(asset(data, *folder), base, asset_type=kind, subdiv_levels=0,
                                                   material_type='GAMEENGINE')
    # Last: the add-on cannot fit clothes once a proxy is there.
    parts['skin'] = HumanService.add_mhclo_asset(asset(data, 'proxymeshes', PROXY[body]), base,
                                                 asset_type='Proxymeshes', subdiv_levels=0, material_type='NONE')
    return parts, rig


def conform(rig, source_head):
    """Turns arms and legs to point as the source skeleton's do in its bind pose."""
    at = lambda name: rig.matrix_world @ rig.pose.bones[name].head
    for bone, child, our, our_child in LIMBS:
        bpy.context.view_layer.update()
        want = from_gltf(source_head[our_child] - source_head[our]).normalized()
        turn = (at(child) - at(bone)).normalized().rotation_difference(want).to_matrix().to_4x4()
        pose = rig.pose.bones[bone]
        head = pose.head.copy()
        local = rig.matrix_world.to_3x3()
        turn = (local.inverted() @ turn.to_3x3() @ local).to_4x4()
        pose.matrix = type(turn).Translation(head) @ turn @ type(turn).Translation(-head) @ pose.matrix
    bpy.context.view_layer.update()


def aim(rig, bone, want):
    """Turns a bone about its head until it points along `want` (world)."""
    bpy.context.view_layer.update()
    pose = rig.pose.bones[bone]
    local = rig.matrix_world.to_3x3()
    have = (local @ (pose.tail - pose.head)).normalized()
    turn = (local.inverted() @ have.rotation_difference(want.normalized()).to_matrix() @ local).to_4x4()
    head = pose.head.copy()
    pose.matrix = type(turn).Translation(head) @ turn @ type(turn).Translation(-head) @ pose.matrix
    bpy.context.view_layer.update()


def relax(rig):
    """A hand at rest: the fingers side by side and a little curled. As the add-on makes it, they are spread."""
    at = lambda name: rig.matrix_world @ rig.pose.bones[name].head
    for s in ('l', 'r'):
        hand = at(f'hand_{s}')
        along = (at(f'middle_01_{s}') - hand).normalized()
        across = at(f'index_01_{s}') - at(f'pinky_01_{s}')  # towards the thumb's side
        palm = along.cross(across).normalized()
        if (at(f'thumb_02_{s}') - hand).dot(palm) < 0:  # the thumb lies on the palm's side of the hand
            palm = -palm
        for finger in FINGERS[1:]:
            for k, curl in enumerate((0.25, 0.65, 0.95), start=1):  # radians from the line of the hand
                aim(rig, f'{finger}_0{k}_{s}', along * math.cos(curl) + palm * math.sin(curl))
        for k in (1, 2, 3):
            aim(rig, f'thumb_0{k}_{s}', along * 0.85 + across.normalized() * 0.3 + palm * 0.35)


def posed(obj):
    """A copy of the object as its modifiers leave it: posed, weights and picture coordinates kept."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph), preserve_all_data_layers=True,
                                           depsgraph=depsgraph)
    mesh.transform(obj.matrix_world)
    out = bpy.data.objects.new(obj.name + '.posed', mesh)
    bpy.context.collection.objects.link(out)
    for group in obj.vertex_groups:
        out.vertex_groups.new(name=group.name)
    return out


def triangles(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def decimated(obj, ratio):
    o = obj.copy()
    o.data = obj.data.copy()
    bpy.context.collection.objects.link(o)
    if ratio < 1:
        mod = o.modifiers.new('d', 'DECIMATE')
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return o


def uncover(skin, over):
    """Takes away the skin that the clothes and shoes hide, so that none of it comes through them."""
    trees = []
    for o in over:
        o.data.calc_loop_triangles()
        trees.append(BVHTree.FromPolygons([v.co for v in o.data.vertices], [t.vertices for t in o.data.loop_triangles]))
    normals = skin.data.vertex_normals
    covered = []
    for i, v in enumerate(skin.data.vertices):
        n = normals[i].vector
        covered.append(any(tree.ray_cast(v.co - n * 0.01, n, 0.05)[0] is not None for tree in trees))
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    bm.faces.ensure_lookup_table()
    gone = [f for f in bm.faces if all(covered[v.index] for v in f.verts)]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(skin.data)
    bm.free()


def tuck(clothes, skin, neck):
    """Lays the collar close to the skin: standing out, it comes through a jacket worn over it in pieces."""
    skin.data.calc_loop_triangles()
    tree = BVHTree.FromPolygons([v.co for v in skin.data.vertices], [t.vertices for t in skin.data.loop_triangles])
    for v in clothes.data.vertices:
        if v.co.z > neck.z - 0.08 and (v.co.xy - neck.xy).length < 0.16:
            at, normal, _, far = tree.find_nearest(v.co)
            if far > COLLAR and (v.co - at).dot(normal) > 0:
                v.co = at + (v.co - at).normalized() * COLLAR


def halves(obj, waist):
    """For each vertex: does its piece of cloth belong above the waist (top) or below (bottom)?"""
    me = obj.data
    root = list(range(len(me.vertices)))

    def find(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i

    for a, b in me.edge_keys:
        root[find(a)] = find(b)
    heights = {}
    for v in me.vertices:
        heights.setdefault(find(v.index), []).append(v.co.z)
    upper = {k: sum(h) / len(h) > waist for k, h in heights.items()}
    return [upper[find(i)] for i in range(len(me.vertices))]


def soup(obj, atlas, cell, colour):
    """Triangles: each corner (position, normal, colour, weights, picture coordinate). colour(vertex index)."""
    me = obj.data
    me.calc_loop_triangles()
    uv = me.uv_layers[0].data
    normals = me.corner_normals
    names = [g.name for g in obj.vertex_groups]

    def weights(v):
        total = {}
        for g in me.vertices[v].groups:
            bone = ours(names[g.group])
            if bone and g.weight > 0:
                total[bone] = total.get(bone, 0) + g.weight
        return total or {'bip Head': 1.0}

    out = []
    for t in me.loop_triangles:
        corners = []
        for i in t.loops:
            v = me.loops[i].vertex_index
            at = atlas.white if cell is None else atlas.uv(cell, *uv[i].uv)
            corners.append((to_gltf(me.vertices[v].co), to_gltf(normals[i].vector).normalized(), colour(v), weights(v), at))
        out.append(corners)
    return out


def furthest(points, centre):
    """The furthest of the points in every direction from the centre, in steps of a few degrees."""
    far = {}
    for p in points:
        key = tuple(round(a * 18) for a in (p - centre).normalized())
        if key not in far or (p - centre).length > (far[key] - centre).length:
            far[key] = p
    return list(far.values())


def lifted(soup_, scalp, centre, margin=0.004):
    """Hair and cloth are fitted to one head, and the faces differ: where another head comes through them, lifts them
    over it. `scalp`: the skin they have to clear."""
    key = lambda p: (round(p.x, 4), round(p.y, 4), round(p.z, 4))
    for _ in range(2):  # what one pass moves may leave a neighbour short
        rise = {}
        for p in scalp:
            far, way = (p - centre).length, (p - centre).normalized()
            for t in soup_:
                hit = intersect_ray_tri(t[0][0], t[1][0], t[2][0], way, centre, True)
                if hit is None:
                    continue
                short = far + margin - (hit - centre).length
                # What lies further under belongs inside the head.
                if 0 < short < 0.03:
                    for c in t:
                        rise[key(c[0])] = max(rise.get(key(c[0]), 0), short)
        soup_ = [[(c[0] + (c[0] - centre).normalized() * rise.get(key(c[0]), 0), *c[1:]) for c in t] for t in soup_]
    return soup_


def build(data, source_head, regions):
    """source_head: by body, the bind joints of the source skeleton. -> {body: {'head', 'outfits', 'hair',
    'bare', 'base'}}, atlas. outfits[name][lod], hair[name][lod], bare[lod] (the body without clothes) and base[lod]
    (the same, grown to cut clothing layers from) are triangle soups."""
    atlas = Atlas()
    fixed = (255, 255, 255, 0)  # as the picture is
    dyed = lambda region: (round(SHADE / 2 * 255), 0, 0, regions[region])
    out = {}
    for body, outfits in OUTFITS.items():
        out[body] = {'outfits': {}, 'hair': {}}
        # Each outfit brings one of the hairstyles, the last one over again if there are fewer.
        styles = list(HAIR[body].items())
        skin_of_heads = []  # of every face there is
        for k, (name, (skin, (clothes, treatment), shoes, face)) in enumerate(outfits.items()):
            style, hair = styles[min(k, len(styles) - 1)]
            bpy.ops.wm.read_factory_settings(use_empty=True)
            addon_utils.enable('bl_ext.user_default.mpfb', default_set=True)
            parts, rig = create(data, body, skin, clothes, shoes, hair, face)
            conform(rig, source_head[body])
            relax(rig)
            parts = {part: posed(o) for part, o in parts.items()}
            head = {our: to_gltf(rig.matrix_world @ rig.pose.bones[theirs].head) for our, theirs in JOINTS.items()}
            head['bip'] = head['_rootJoint'] = Vector()
            out[body].setdefault('head', head)
            if not name:  # the whole bare body: the clothing layers are cut from it, grown a little; hats fit it as is
                out[body]['bare'], out[body]['base'] = [], []
                for most in (3200, 340, 90):
                    cut = decimated(parts['skin'], min(1.0, most / triangles(parts['skin'])))
                    bare = soup(cut, atlas, None, lambda v: dyed('skin'))
                    bpy.data.objects.remove(cut)
                    out[body]['bare'].append(bare)
                    out[body]['base'].append([[(p + n * THICKNESS, n, c, w, at) for p, n, c, w, at in t] for t in bare])
            tuck(parts['clothes'], parts['skin'], from_gltf(head['bip Neck']))
            uncover(parts['skin'], [parts['clothes'], parts['shoes']])
            cells = dict(
                skin=(atlas.add(picture(data, f'skins/{skin}'), 'skin'), lambda v: dyed('skin')),
                clothes=(atlas.add(picture(data, f'clothes/{clothes}'), treatment, erase=MARKS.get(clothes, ())), None),
                shoes=(atlas.add(picture(data, f'clothes/{shoes}'), 'keep', SMALL), lambda v: fixed),
                hair=(atlas.add(picture(data, f'hair/{hair}'), 'dye', SMALL, 1.4), lambda v: dyed('hair')),
                eyebrows=(atlas.add(picture(data, 'eyebrows/eyebrow001'), 'dye', SMALL, 3.0), lambda v: dyed('hair')),
                eyelashes=(atlas.add(picture(data, 'eyelashes/eyelashes01'), 'keep', SMALL, 2.0), lambda v: fixed),
                eyes=(atlas.add(data / 'eyes' / 'materials' / 'brown_eye.png', 'keep', SMALL), lambda v: fixed),
            )
            upper = None
            lods = []
            hairs = []
            for lod in range(3):
                levels = {}
                for part, o in parts.items():
                    if MOST[part][lod]:
                        cut = decimated(o, min(1.0, MOST[part][lod] / triangles(o)))
                        cell, colour = cells[part]
                        if part == 'clothes':
                            upper = halves(cut, head['bip Pelvis'].y + 0.06)
                            top, bottom = (dyed('top'), dyed('bottom')) if treatment == 'dye' else (fixed, fixed)
                            colour = lambda v, upper=upper: top if upper[v] else bottom
                        levels[part] = soup(cut, atlas, cell, colour)
                        bpy.data.objects.remove(cut)
                if lod == 0:
                    low = head['bip Head'].y + 0.05
                    skin_of_heads += [c[0] for t in levels['skin'] for c in t
                                      if c[0].y > low and max(c[3], key=c[3].get) == 'bip Head']
                hairs.append(levels.pop('hair'))
                lods.append([t for part in levels.values() for t in part])
            out[body]['outfits'][name] = lods
            out[body]['hair'].setdefault(style, hairs)
        skull = out[body]['head']['bip Head'] + Vector((0, 0.07, 0))
        scalp = furthest(skin_of_heads, skull)
        out[body]['skull'] = (scalp, skull)
        out[body]['hair'] = {style: [lifted(h, scalp, skull) for h in hairs]
                             for style, hairs in out[body]['hair'].items()}
    return out, atlas
