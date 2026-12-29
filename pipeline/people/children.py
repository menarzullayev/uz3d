"""Children of about seven and eleven. They are built here, not squeezed out of a grown-up in the game: the grown man's
body and clothes are reshaped to a child's proportions (head about a sixth of the height, shorter legs, narrow
shoulders, straight body), on flat shoes, with a soft face. A girl has that body too, with the woman's head for its hair.

Clothes are painted on: the thighs and the shins are colour regions of their own, so one body wears shorts, trousers
or bare legs under a skirt. The shirt is one plain T-shirt and the shoes are trainers with a white sole.
"""
import math

from mathutils import Vector

from poses import Rig, child_idle, retarget

# Age -> how many of its own heads high.
AGES = {7: 5.7, 11: 6.2}
# The seven-year-old, metres. The eleven-year-old shares the skeleton and is drawn larger by the game (looks.ts).
HEIGHT = 1.22
GAITS = ('walk', 'stroll', 'jog', 'run')
# What a part keeps of the grown man's: along x (to the left), y (up), z (forward). The arms lie along x in the bind pose,
# the legs along y. A child is not a thin adult: short legs, round limbs, no waist, narrow shoulders.
PARTS = {
    'Pelvis': (1.08, 1.0, 1.05), 'Spine': (1.16, 0.97, 1.08), 'Spine1': (1.02, 0.95, 1.05), 'Neck': (1.02, 0.7, 1.02),
    'Clavicle': (0.84, 0.95, 1.0), 'UpperArm': (0.92, 1.12, 1.12), 'Forearm': (0.9, 1.14, 1.14),
    'Hand': (0.95, 1.08, 1.08), 'Thigh': (1.04, 0.86, 1.14), 'Calf': (1.06, 0.86, 1.14), 'Foot': (1.14, 1.05, 1.08),
}
# Height of the sole line of the grown man's shoe.
SOLE = 0.032
WHITE = (232, 232, 226, 0)
EYE = (48, 32, 26, 0)


def part(bone, head):
    # The head is a little rounder than a grown man's.
    return (head * 1.07, head, head * 1.03) if bone == 'bip Head' else PARTS.get(bone.split(' ')[-1], (1.0, 1.0, 1.0))


def times(a, b):
    return Vector((a[0] * b[0], a[1] * b[1], a[2] * b[2]))


def owner(corner):
    return max(corner[3], key=corner[3].get)


class Shape:
    """The reshaping for one age: where the joints go, and every point of the grown man's body with them."""

    def __init__(self, bones, parent, head, soles, top, chin, age):
        """soles, top, chin: heights of the grown man."""
        self.old = head
        heads_high = AGES[age]
        joints = {}
        for n in bones:
            p = parent[n]
            joints[n] = joints[p] + times(part(p, 1.0), head[n] - head[p]) if p else head[n].copy()
        # Shorter legs lift the feet off the ground: everything above the root comes down.
        foot = 'bip L Foot'
        ground = joints[foot].y - part(foot, 1.0)[1] * (head[foot].y - soles)
        # The head that makes the whole body so many heads high.
        neck_up, above, high = joints['bip Head'].y - ground, top - head['bip Head'].y, top - chin
        self.head = neck_up / (high * heads_high - above)
        self.scale = HEIGHT / (neck_up + above * self.head) if age == 7 else None
        self.ground = ground
        self.joints = joints

    def finish(self, scale):
        self.scale = scale
        self.joints = {n: (j - Vector((0, self.ground, 0))) * scale if n not in ('_rootJoint', 'bip') else j * scale
                       for n, j in self.joints.items()}
        return self

    def point(self, p, weights):
        total = sum(weights.values())
        out = Vector()
        for bone, w in weights.items():
            d = part(bone, self.head)
            out += (self.joints[bone] + times(d, p - self.old[bone]) * self.scale) * (w / total)
        return out

    def soup(self, triangles):
        return [[(self.point(p, w), n, c, w) for p, n, c, w in t] for t in triangles]


def young(triangles, eyes, chin, front):
    """A child's face is short under the eyes, round in the cheeks and small in the nose. Each point moves by as much
    as the head bone owns it, so the neck is not torn."""

    at = lambda p: (round(p.x, 4), round(p.y, 4), round(p.z, 4))
    # The mouth (region 0) is narrower than a man's; its corners are shared with the skin around it.
    lips = {at(p) for t in triangles for p, _, c, _ in t if c[3] == 0 and p.y < eyes}

    def move(p, weights):
        if p.y >= eyes:
            return p
        cheek = 0.7 if at(p) in lips else 1 + 0.1 * min(1.0, (eyes - p.y) / (eyes - chin))
        to = Vector((p.x * cheek, eyes + (p.y - eyes) * 0.76, min(p.z, front)))
        return p.lerp(to, weights.get('bip Head', 0) / sum(weights.values()))

    return [[(move(p, w), n, c, w) for p, n, c, w in t] for t in triangles]


def surface(triangles, x, y):
    """How far forward the mesh reaches straight ahead of (x, y)."""
    best = -math.inf
    for t in triangles:
        a, b, c = (corner[0] for corner in t)
        det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y)
        if abs(det) < 1e-12:
            continue
        u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / det
        v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / det
        if u >= -1e-6 and v >= -1e-6 and u + v <= 1 + 1e-6:
            best = max(best, u * a.z + v * b.z + (1 - u - v) * c.z)
    assert best > -math.inf, f'no face at {x:.3f}, {y:.3f}'
    return best


def eyes(face, height):
    """Two small dark eyes lying on the face: the source models have none."""
    out = []
    for side in (-1, 1):
        ring = [(side * 0.031 + 0.0105 * math.cos(i * math.pi / 3), height + 0.0085 * math.sin(i * math.pi / 3))
                for i in range(6)]
        points = [Vector((x, y, surface(face, x, y) + 0.004)) for x, y in ring]
        out += [[(p, Vector((0, 0, 1)), EYE, {'bip Head': 1.0}) for p in (points[0], points[i], points[i + 1])]
                for i in range(1, 5)]
    return out


def soft_face(triangles, regions, beardless_below):
    """No beard: the skin of the face is one tone, what a grown man grows below the nose is skin, lips are quiet."""
    skin = (64 * 2, 0, 0, regions['skin'])
    lips = (115, 0, 0, regions['skin'])
    out = []
    for t in triangles:
        centre = sum((c[0] for c in t), Vector()) / 3
        corners = []
        for p, n, c, w in t:
            if c[3] == regions['skin']:
                c = skin
            elif c[3] == regions['keep']:
                c = lips
            elif c[3] == regions['hair']:
                c = skin if centre.z > 0.02 and centre.y < beardless_below else (64 * 2, 0, 0, regions['hair'])
            corners.append((p, n, c, w))
        out.append(corners)
    return out


def smooth(triangles, regions, neck):
    """Face and throat are lit as one round cheek, from the front and a little from above: no line, and no shadow
    under the jaw that would read as stubble."""

    def lit(p, n, c):
        if c[3] != regions['skin'] or p.y < neck.y - 0.02 or p.z < neck.z + 0.02:
            return n
        return (n * 0.35 + Vector((p.x * 4, 0.45, 1.0)).normalized()).normalized()

    return [[(p, lit(p, n, c), c, w) for p, n, c, w in t] for t in triangles]


def cut(triangle, side):
    """The triangle in two lists of triangles: where side(point) is positive, and where it is not."""
    d = [side(c[0]) for c in triangle]
    parts = ([], [])
    for i, a in enumerate(triangle):
        b, here, there = triangle[(i + 1) % 3], d[i], d[(i + 1) % 3]
        parts[here <= 0].append(a)
        if (here > 0) != (there > 0):
            k = here / (here - there)
            weights = {bone: a[3].get(bone, 0) * (1 - k) + b[3].get(bone, 0) * k for bone in a[3].keys() | b[3].keys()}
            middle = (a[0].lerp(b[0], k), a[1].lerp(b[1], k).normalized(), a[2], weights)
            parts[0].append(middle)
            parts[1].append(middle)
    return tuple([[poly[0], poly[j], poly[j + 1]] for j in range(1, len(poly) - 1)] for poly in parts)


def tapered(triangles, regions, joints):
    """The grown man's trouser leg is as wide at the ankle as at the knee; a child's bare shin is not."""
    narrow = 0.34  # of the width, taken off at the ankle
    at = lambda p: (round(p.x, 4), round(p.y, 4), round(p.z, 4))
    # By place, not by corner: the shoe's corners along the hem move too, or the leg comes off the shoe.
    cloth = {at(p) for t in triangles for p, _, c, _ in t if c[3] == regions['bottom']}

    def move(p):
        side = 'L' if p.x > 0 else 'R'
        knee, ankle = joints[f'bip {side} Calf'], joints[f'bip {side} Foot']
        if at(p) not in cloth or p.y >= knee.y:
            return p
        t = min(1.0, (knee.y - p.y) / (knee.y - ankle.y))
        axis = knee.lerp(ankle, t)
        return Vector((axis.x + (p.x - axis.x) * (1 - narrow * t), p.y, axis.z + (p.z - axis.z) * (1 - narrow * t)))

    return [[(move(p), n, c, w) for p, n, c, w in t] for t in triangles]


def painted(triangles, colour):
    return [[(p, n, colour, w) for p, n, _, w in t] for t in triangles]


def framed(triangles, *sides):
    """Only what is on the positive side of every one, cut off straight."""
    for side in sides:
        triangles = [kept for t in triangles for kept in cut(t, side)[0]]
    return triangles


def dressable(triangles, regions, joints):
    """One plain T-shirt, shorts that end in a straight hem at the knee, and trainers."""
    knee, crotch = joints['bip L Calf'].y + 0.03, joints['bip L Thigh'].y - 0.07
    cloth = lambda name: (64 * 2, 0, 0, regions[name])
    out = []
    for t in triangles:
        region = t[0][2][3]
        if region == regions['top']:
            out += painted([t], cloth('top'))
        elif region == regions['bottom']:
            upper, shin = cut(t, lambda p: p.y - knee)
            for u in upper:
                hip, thigh = cut(u, lambda p: p.y - crotch)
                out += painted(hip, cloth('bottom')) + painted(thigh, cloth('thigh'))
            out += painted(shin, cloth('shin'))
        elif region == regions['shoes']:
            upper, sole = cut(t, lambda p: p.y - SOLE)
            out += painted(upper, cloth('shoes')) + painted(sole, WHITE)
        else:
            out.append(t)
    return out


def build(bones, lods, regions, male, female, layers, pack):
    """male, female: (source, rig, clips, soups by detail level). layers: the functions of build.py that make clothes.
    Returns the meshes, the animation rows and, for each child body, its clips as (first row, frames, speed)."""
    source, rig, done, soups = male
    other, _, _, her_soups = female
    head = source.head
    every = [c[0].y for t in soups[0] for c in t]
    soles, top = min(every), max(every)
    # The chin: the lowest point of the front of the face (further back is the throat).
    chin_of = lambda soup: min(c[0].y for t in soup for c in t
                               if owner(c) == 'bip Head' and c[0].z > head['bip Head'].z + 0.09)
    eye = (chin_of(soups[0]) + top) / 2
    cheek = max(c[0].z for t in soups[0] for c in t
                if owner(c) == 'bip Head' and 0.035 < abs(c[0].x) < 0.06 and chin_of(soups[0]) < c[0].y < eye)
    face = lambda triangles, under=chin_of(soups[0]): young(triangles, eye, under, cheek + 0.014)
    soups = [face(s) for s in soups]
    chin = chin_of(soups[0])
    shapes = {age: Shape(bones, source.parent, head, soles, top, chin, age) for age in AGES}
    scale = shapes[7].scale
    for shape in shapes.values():
        shape.finish(scale)
    her_top = max(c[0].y for t in her_soups[0] for c in t)
    grow = (top - head['bip Head'].y) / (her_top - other.head['bip Head'].y)
    meshes = {}
    for lod in range(lods):
        man = soups[lod]
        is_head = lambda t: sum(owner(c) == 'bip Head' for c in t) >= 2
        body = tapered([t for t in man if not is_head(t)], regions, head)
        heads = {'boy': soft_face([t for t in man if is_head(t)], regions, top - 0.085 * 1.818)}
        if lod < 2:  # farther than that nobody sees them
            heads['boy'] += eyes(heads['boy'], eye - 0.006)
        # A girl is that child with the woman's hair over it: a head of her own would not close with his neck.
        move = lambda p: head['bip Head'] + (p - other.head['bip Head']) * grow
        hair = [[(move(p), n, c, w) for p, n, c, w in t] for t in her_soups[lod]
                if t[0][2][3] == regions['hair'] and sum(c[0].y for c in t) / 3 > other.head['bip Neck'].y - 0.1]
        heads['girl'] = heads['boy'] + face(hair)
        for sex, on_top in heads.items():
            whole = smooth(dressable(body, regions, head) + on_top, regions, head['bip Neck'])
            plain = body + on_top
            worn = dict(kurtka=layers['jacket'](source, plain, lod), telpak=layers['hat'](source, plain, lod))
            if sex == 'boy':
                worn['doppi'] = layers['cap'](source, plain, lod)
            else:
                worn['skirt'] = layers['skirt'](source, lod)
                waist, chest = head['bip Spine'].y, head['bip Neck'].y - 0.14
                worn['bib'] = framed(layers['bib'](source, plain, lod), lambda p: 0.1 - abs(p.x),
                                     lambda p: p.y - waist, lambda p: chest - p.y)
            for age, shape in shapes.items():
                meshes[f'{sex}{age}_body_{lod}'] = pack(shape.soup(whole))
                for name, soup in worn.items():
                    meshes[f'{sex}{age}_{name}_{lod}'] = pack(shape.soup(soup))

    # The grown man's steps on the child's legs.
    child = Rig(bones, source.parent, shapes[7].joints)
    # At a festival a child also flies a kite, claps and looks up.
    frames_of = {name: retarget(done[name][0], rig, child) for name in (*GAITS, 'kite', 'clap', 'lookup')}
    frames_of['idle'] = child_idle(child, 30)
    rows, spans = [], {}
    for name, frames in frames_of.items():
        speed = 0.0
        if name in GAITS:
            feet = [[child.joint(f, f'bip {s} Foot') for s in 'LR'] for f in frames]
            moved = []
            for i in range(len(frames)):
                low = min((0, 1), key=lambda s: feet[i][s].y)
                step = feet[i][low].z - feet[(i + 1) % len(frames)][low].z
                if step > 0:
                    moved.append(step)
            speed = sum(moved) / len(moved) * 30
        spans[name] = (len(rows), len(frames), round(speed, 3))
        rows += frames
    # Every other clip of the game is standing, for a child.
    clips = {f'{sex}{age}_{name}': spans.get(name, spans['idle'])
             for sex in ('boy', 'girl') for age in AGES for name in done}

    for age, shape in shapes.items():
        points = [c[0] for t in shape.soup(body + heads['boy']) for c in t]
        high = max(p.y for p in points) - min(p.y for p in points)
        head_high = (top - chin) * shape.head * scale
        print(f'children of {age}: {high:.2f} m, {high / head_high:.1f} heads high, feet at {min(p.y for p in points):.3f}')
        assert abs(min(p.y for p in points)) < 0.02, 'the feet are not on the ground'
        assert abs(high / head_high - AGES[age]) < 0.2, 'the proportions are off'
    return meshes, rows, clips
