"""Movements made here for the shared skeleton. A pose says where the hips, hands and feet are and how far the back
bends; two-bone inverse kinematics turns it into bone matrices (bind position -> posed position).
Space: x to the person's left, y up, z forward, metres.
"""
import math

from mathutils import Matrix, Vector


def V(x, y, z):
    return Vector((x, y, z))


def rot(degrees, axis):
    return Matrix.Rotation(math.radians(degrees), 3, axis)


def about(r, at, joint):
    """Turns by r about a bind joint, which ends at `at`."""
    return Matrix.Translation(at) @ r.to_4x4() @ Matrix.Translation(-joint)


class Rig:
    def __init__(self, bones, parent, head):
        """bones: names, parents before children. parent: name -> name or None. head: name -> bind joint."""
        self.bones, self.parent, self.head = bones, parent, head
        self.index = {n: i for i, n in enumerate(bones)}

    def joint(self, frame, name):
        return frame[self.index[name]] @ self.head[name]

    def turn(self, done, name, r=Matrix.Identity(3), move=Vector()):
        parent = done[self.parent[name]] if self.parent[name] else Matrix.Identity(4)
        return parent @ about(r, self.head[name] + move, self.head[name])

    def limb(self, done, names, target, pole, end=None):
        """Places a three-joint limb so that its tip is at the target and the middle joint points towards the pole."""
        upper, lower, tip = names
        h = self.head
        parent = done[self.parent[upper]]
        a = parent @ h[upper]
        l1, l2 = (h[lower] - h[upper]).length, (h[tip] - h[lower]).length
        d = target - a
        reach = max(abs(l1 - l2) + 1e-3, min((l1 + l2) * 0.999, d.length))
        assert abs(d.length - reach) < 0.06, f'{tip}: the target is {d.length - reach:.2f} m out of reach'
        u = d.normalized()
        cos = (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach)
        side = (pole - u * pole.dot(u)).normalized()
        middle = a + u * (l1 * cos) + side * (l1 * math.sqrt(max(0.0, 1 - cos * cos)))
        to = a + u * reach
        r = parent.to_3x3()
        r1 = (r @ (h[lower] - h[upper])).rotation_difference(middle - a).to_matrix() @ r
        r2 = (r1 @ (h[tip] - h[lower])).rotation_difference(to - middle).to_matrix() @ r1
        done[upper] = about(r1, a, h[upper])
        done[lower] = about(r2, middle, h[lower])
        done[tip] = about(r2 if end is None else end, to, h[tip])

    def pose(self, p):
        done = {}
        for n in ('_rootJoint', 'bip'):
            done[n] = self.turn(done, n)
        done['bip Pelvis'] = self.turn(done, 'bip Pelvis', move=p['hips'])
        for n in ('bip Spine', 'bip Spine1'):
            done[n] = self.turn(done, n, rot(p['lean'] / 2, 'X'))
        for n in ('bip Neck', 'bip Head'):
            done[n] = self.turn(done, n, rot(p['look'] / 2, 'Y') @ rot(p['nod'] / 2, 'X'))
        for s in 'LR':
            done[f'bip {s} Clavicle'] = self.turn(done, f'bip {s} Clavicle')
            arm = [f'bip {s} {b}' for b in ('UpperArm', 'Forearm', 'Hand')]
            self.limb(done, arm, p[f'hand_{s}'], p[f'elbow_{s}'])
            leg = [f'bip {s} {b}' for b in ('Thigh', 'Calf', 'Foot')]
            self.limb(done, leg, p[f'foot_{s}'], p[f'knee_{s}'], Matrix.Identity(3))  # the sole stays level
        return [done[n] for n in self.bones]


def mix(a, b, k):
    return {key: a[key].lerp(b[key], k) if isinstance(a[key], Vector) else a[key] + (b[key] - a[key]) * k for key in a}


def animate(rig, keys, fps, loop=False):
    """keys: (seconds, pose). Eases from key to key; a loop ends with its first pose and leaves that frame out."""
    frames = []
    for f in range(round(keys[-1][0] * fps) + (0 if loop else 1)):
        t = min(f / fps, keys[-1][0])
        i = next(i for i in range(len(keys) - 1) if t <= keys[i + 1][0] + 1e-9)
        (t0, a), (t1, b) = keys[i], keys[i + 1]
        k = (t - t0) / (t1 - t0)
        frames.append(rig.pose(mix(a, b, k * k * (3 - 2 * k))))
    return frames


def in_step(rig, frames):
    """Starts a walking or running cycle where the left foot is furthest forward, so gaits change without a hop."""
    ahead = lambda f: rig.joint(f, 'bip L Foot').z - rig.joint(f, 'bip R Foot').z
    k = max(range(len(frames)), key=lambda i: ahead(frames[i]))
    return frames[k:] + frames[:k]


def retarget(frames, src, dst):
    """The same movement on another body: every joint turns as in the source, about its own joint."""
    scale = dst.head['bip Pelvis'].y / src.head['bip Pelvis'].y
    out = []
    for f in frames:
        done = {}
        for n in dst.bones:
            p = src.parent[n]
            local = f[src.index[p]].inverted() @ f[src.index[n]] if p else f[src.index[n]]
            done[n] = dst.turn(done, n, local.to_3x3(), (local @ src.head[n] - src.head[n]) * scale)
        out.append([done[n] for n in dst.bones])
    return out


def child_idle(rig, fps):
    """A child stands with the arms down and looks about: the grown-ups' hands in pockets and hand on chin are not
    a child's."""
    h = rig.head
    stand = dict(hips=V(0, -0.005, 0), lean=0.0, look=0.0, nod=0.0)
    for s, side in (('L', 1), ('R', -1)):
        shoulder, elbow, hand = (h[f'bip {s} {b}'] for b in ('UpperArm', 'Forearm', 'Hand'))
        arm = (elbow - shoulder).length + (hand - elbow).length
        stand[f'hand_{s}'] = shoulder + V(side * 0.07, -arm * 0.96, 0.03)
        stand[f'foot_{s}'] = h[f'bip {s} Foot']
        stand[f'elbow_{s}'] = V(side * 0.4, 0, -1)
        stand[f'knee_{s}'] = V(side * 0.1, 0, 1)
    # Short: every frame of it is downloaded.
    return animate(rig, [(0, stand), (0.9, {**stand, 'look': 18.0, 'nod': 3.0}), (1.8, stand),
                         (2.5, {**stand, 'look': -14.0}), (3.2, stand)], fps, loop=True)


def stands(rig, fps):
    """How a grown-up waits, three ways, so that people side by side do not stand alike: the arms down, the hands
    behind the back as old men wait, a hand on the hip. The weight goes from leg to leg and the head turns."""
    h = rig.head
    pelvis = h['bip Pelvis']
    down = dict(hips=V(0, -0.012, 0), lean=0.0, look=0.0, nod=0.0)
    for s, side in (('L', 1), ('R', -1)):
        shoulder, elbow, hand = (h[f'bip {s} {b}'] for b in ('UpperArm', 'Forearm', 'Hand'))
        arm = (elbow - shoulder).length + (hand - elbow).length
        down[f'hand_{s}'] = shoulder + V(side * 0.05, -arm * 0.98, 0.02)
        down[f'elbow_{s}'] = V(side * 0.25, 0, -1)
        down[f'foot_{s}'] = h[f'bip {s} Foot']
        down[f'knee_{s}'] = V(side * 0.1, 0, 1)
    behind = dict(down, lean=-3.0,
                  hand_L=pelvis + V(0.04, 0.05, -0.18), hand_R=pelvis + V(-0.04, 0.02, -0.18),
                  elbow_L=V(1, 0, -0.5), elbow_R=V(-1, 0, -0.5))
    hip = dict(down, hand_R=pelvis + V(-0.2, 0.07, 0.01), elbow_R=V(-1, 0, -0.3))

    def loop(pose, sway, lean_on=0.0):
        """Four seconds: weight on one leg, a look, weight on the other, a look. `lean_on`: the leg it mostly is."""
        def at(dx, look, nod=0.0):
            move = V(lean_on + dx, 0, 0)
            return dict(pose, hips=pose['hips'] + move, hand_L=pose['hand_L'] + move, hand_R=pose['hand_R'] + move,
                        look=look, nod=nod)
        return animate(rig, [(0, at(0, 0.0)), (0.9, at(sway, 4.0)), (1.8, at(sway * 0.8, 24.0, 2.0)),
                             (2.8, at(-sway, -3.0)), (3.4, at(-sway, -20.0, 4.0)), (4.0, at(0, 0.0))], fps, loop=True)

    return dict(idle=loop(down, 0.035), idle_back=loop(behind, 0.022), idle_hip=loop(hip, 0.02, lean_on=0.025))


def actions(rig, standing, fps):
    """Sit, talk, bow, door, car, dance and sitting on the ground. `standing` is a frame of the idle clip: every movement starts from it."""
    pelvis = rig.head['bip Pelvis']
    ankle = rig.head['bip L Foot'].y
    chest = rig.head['bip Spine1'].y

    def hips(x, y, z):
        return V(x, y, z) - pelvis

    stand = dict(hips=rig.joint(standing, 'bip Pelvis') - pelvis, lean=0.0, look=0.0, nod=0.0)
    for s, side in (('L', 1), ('R', -1)):
        stand[f'hand_{s}'] = rig.joint(standing, f'bip {s} Hand')
        stand[f'foot_{s}'] = rig.joint(standing, f'bip {s} Foot')
        stand[f'elbow_{s}'] = V(side * 0.3, 0, -1)
        stand[f'knee_{s}'] = V(side * 0.1, 0, 1)

    def key(base=stand, **change):
        return {**base, **change}

    # On a seat 0.45 m high; the feet stay where the person stood, the hips go 0.33 m back.
    seat = key(hips=hips(0, 0.55, -0.33), lean=4.0,
               foot_L=V(0.14, ankle, 0.08), foot_R=V(-0.14, ankle, 0.08),
               hand_L=V(0.13, 0.69, -0.11), hand_R=V(-0.13, 0.69, -0.11),
               elbow_L=V(1, 0, -0.6), elbow_R=V(-1, 0, -0.6))
    halfway = key(seat, hips=hips(0, 0.74, -0.2), lean=34.0,
                  hand_L=V(0.17, 0.8, 0.08), hand_R=V(-0.17, 0.8, 0.08))
    sitdown = animate(rig, [(0, stand), (0.6, halfway), (1.3, seat)], fps)
    sit = animate(rig, [(0, seat), (1.5, key(seat, look=20.0, lean=6.0)), (3, key(seat, look=-16.0, lean=3.0)),
                        (4, seat)], fps, loop=True)

    out_r, out_l = V(-0.6, -0.5, -0.6), V(0.6, -0.5, -0.6)
    open_ = key(hand_R=V(-0.2, 1.08, 0.24), elbow_R=out_r)
    talk = animate(rig, [
        (0, open_),
        (0.7, key(open_, hand_R=V(-0.28, 1.2, 0.26), nod=7.0, look=5.0)),
        (1.4, key(open_, hand_R=V(-0.13, 1.1, 0.3), nod=-2.0)),
        (2.1, key(open_, hand_L=V(0.24, 1.05, 0.24), elbow_L=out_l, nod=6.0, look=-7.0)),
        (2.8, key(open_, hand_R=V(-0.2, 1.0, 0.2), hand_L=V(0.3, 1.15, 0.22), elbow_L=out_l)),
        (3.4, key(open_, hand_R=V(-0.26, 1.16, 0.28), look=4.0)),
        (4.2, open_),
    ], fps, loop=True)

    # Ta'zim: the right hand on the heart, a bow of the back and head.
    bowed = key(lean=24.0, nod=18.0, elbow_R=V(-1, -0.7, -0.2))
    bowed['hand_R'] = rig.pose(bowed)[rig.index['bip Spine1']] @ V(-0.04, chest + 0.1, 0.16)
    lifting = key(hand_R=V(-0.2, 1.05, 0.22), lean=8.0, elbow_R=V(-1, -0.7, -0.2))
    bow = animate(rig, [(0, stand), (0.35, lifting), (0.8, bowed), (1.7, bowed), (2.15, lifting), (2.6, stand)], fps)

    reach = key(hand_R=V(-0.15, 1.08, 0.36), lean=10.0, elbow_R=V(-1, -0.6, -0.4))
    pull = key(reach, hand_R=V(-0.22, 1.02, 0.2), lean=1.0)
    door = animate(rig, [(0, stand), (0.5, reach), (0.8, reach), (1.2, pull), (1.7, stand)], fps)

    # Into the driver's seat: the person stands beside the left door facing the way the car does,
    # the seat is 0.75 m to their right and ends 0.52 m above the ground.
    drive_pose = key(hips=hips(-0.75, 0.52, -0.05), lean=-6.0,
                     foot_L=V(-0.62, 0.25, 0.42), foot_R=V(-0.88, 0.25, 0.46),
                     knee_L=V(0.1, 1, 0.5), knee_R=V(-0.1, 1, 0.5),
                     hand_L=V(-0.6, 0.93, 0.28), hand_R=V(-0.9, 0.93, 0.28),
                     elbow_L=V(0.7, -0.6, -0.4), elbow_R=V(-0.7, -0.6, -0.4))
    getin = animate(rig, [
        (0, stand),
        (0.55, key(hips=hips(-0.12, 0.86, 0.0), lean=18.0, nod=10.0, foot_R=V(-0.28, ankle + 0.1, 0.12),
                   hand_R=V(-0.4, 1.22, 0.16))),
        (1.05, key(hips=hips(-0.45, 0.66, -0.05), lean=32.0, nod=24.0, foot_R=V(-0.66, 0.34, 0.26),
                   hand_R=V(-0.6, 1.0, 0.35), hand_L=V(-0.08, 1.05, 0.2))),
        (1.65, key(drive_pose, hips=hips(-0.72, 0.54, -0.05), lean=12.0, nod=10.0, foot_L=V(-0.3, 0.38, 0.25))),
        (2.3, drive_pose),
    ], fps)
    drive = animate(rig, [
        (0, drive_pose),
        (1.2, key(drive_pose, hand_L=V(-0.61, 0.97, 0.27), hand_R=V(-0.89, 0.89, 0.29), look=8.0)),
        (2.4, key(drive_pose, hand_L=V(-0.59, 0.9, 0.29), hand_R=V(-0.91, 0.96, 0.27), look=-5.0)),
        (3.2, drive_pose),
    ], fps, loop=True)

    # A jump on the spot; the game moves the body up and down, this only bends the legs and arms.
    crouch = key(hips=hips(0, 0.78, -0.08), lean=22.0, hand_L=V(0.28, 0.85, -0.28), hand_R=V(-0.28, 0.85, -0.28))
    spring = key(hand_L=V(0.26, 1.2, 0.32), hand_R=V(-0.26, 1.2, 0.32), elbow_L=V(1, -0.5, -0.3),
                 elbow_R=V(-1, -0.5, -0.3))
    tuck = key(spring, foot_L=V(0.13, ankle + 0.3, 0.06), foot_R=V(-0.13, ankle + 0.22, -0.12), lean=10.0)
    jump = animate(rig, [(0, stand), (0.08, crouch), (0.2, spring), (0.42, tuck), (0.7, spring), (0.85, stand)], fps)

    # An Uzbek dance: the arms held out at the shoulders, one rising while the other sinks, the hips swaying.
    held = dict(elbow_L=V(0.4, -1, -0.3), elbow_R=V(-0.4, -1, -0.3))
    low_l, low_r = V(0.48, 1.18, 0.2), V(-0.48, 1.18, 0.2)
    high_l, high_r = V(0.36, 1.66, 0.14), V(-0.36, 1.66, 0.14)
    sway = lambda dx, dy: stand['hips'] + V(dx, dy, 0)
    right = key(hand_L=high_l, hand_R=low_r, hips=sway(0.06, -0.01), look=14.0, nod=-4.0, **held)
    pass_r = key(hand_L=V(0.51, 1.38, 0.18), hand_R=V(-0.51, 1.38, 0.18), hips=sway(0, -0.05), look=0.0,
                 foot_R=stand['foot_R'] + V(0, 0.07, 0.03), **held)
    left = key(hand_L=low_l, hand_R=high_r, hips=sway(-0.06, -0.01), look=-14.0, nod=-4.0, **held)
    pass_l = key(pass_r, foot_R=stand['foot_R'], foot_L=stand['foot_L'] + V(0, 0.07, 0.03))
    dance = animate(rig, [(0, right), (0.6, pass_r), (1.2, left), (1.8, pass_l), (2.4, right)], fps, loop=True)

    # Sitting cross-legged on the ground, the hands on the knees.
    ground = key(hips=hips(0, 0.17, -0.12), lean=8.0, knee_L=V(1, 0.15, 0.35), knee_R=V(-1, 0.15, 0.35),
                 foot_L=V(-0.1, ankle + 0.02, 0.2), foot_R=V(0.1, ankle, 0.1),
                 hand_L=V(0.34, 0.3, 0.12), hand_R=V(-0.34, 0.3, 0.12),
                 elbow_L=V(1, 0, -0.5), elbow_R=V(-1, 0, -0.5))
    squat = key(hips=hips(0, 0.48, -0.2), lean=38.0, hand_L=V(0.26, 0.55, 0.26), hand_R=V(-0.26, 0.55, 0.26),
                knee_L=V(0.5, 0, 1), knee_R=V(-0.5, 0, 1))
    sitground = animate(rig, [(0, stand), (0.6, squat), (1.4, ground)], fps)
    onground = animate(rig, [(0, ground), (2, key(ground, look=18.0, lean=10.0)), (4, key(ground, look=-14.0)),
                             (5, ground)], fps, loop=True)

    return dict(jump=jump, sitdown=sitdown, sit=sit, standup=sitdown[::-1], talk=talk, bow=bow, door=door,
                getin=getin, drive=drive, getout=getin[::-1], dance=dance, sitground=sitground, onground=onground,
                riseground=sitground[::-1], **festive(rig, stand, fps))


def mouth(rig):
    """Where the lips are on the body as bound: what is blown or held before the face is modelled from here."""
    return rig.head['bip Head'] + V(0, 0.045, 0.105)


def festive(rig, stand, fps):
    """Playing the karnay, the surnay and the doira, clapping, stirring sumalak, flying a kite, filming with the phone
    and looking up. The instruments are built in build.py round the same points; loops are short, every frame is
    downloaded."""
    lips = mouth(rig)

    def key(base=stand, **change):
        return {**base, **change}

    def near(side, point):
        """The point, or as near to it as the arm reaches."""
        shoulder, elbow, hand = (rig.head[f'bip {side} {b}'] for b in ('UpperArm', 'Forearm', 'Hand'))
        arm = (elbow - shoulder).length + (hand - elbow).length
        away = point - shoulder
        return shoulder + away * min(1.0, arm * 0.97 / away.length)

    def held(bone, right, left, **change):
        """A pose with the hands at two points that move with a bone, given as they lie on the body as bound."""
        k = key(**change)
        m = rig.pose(k)[rig.index[bone]]
        return {**k, 'hand_R': near('R', m @ right), 'hand_L': near('L', m @ left)}

    def loop(seconds, poses):
        step = seconds / len(poses)
        return animate(rig, [(i * step, p) for i, p in enumerate(poses)] + [(seconds, poses[0])], fps, loop=True)

    wide = dict(elbow_R=V(-1, -0.7, 0.1), elbow_L=V(1, -0.7, 0.1))
    bob = lambda dx, dy=0.0: stand['hips'] + V(dx, dy, 0)

    # The karnay: a long pipe up and forward, swung from side to side.
    up = V(0, 0.45, 1).normalized()
    karnay = loop(1.2, [held('bip Head', lips + up * 0.1 + V(-0.035, 0, 0), lips + up * 0.3 + V(0.035, 0, 0),
                             look=side, lean=-7.0, nod=-8.0, hips=bob(side / 500), **wide) for side in (-30.0, 30.0)])
    # The surnay: a short pipe forward and down, the fingers of both hands on it, the player bouncing.
    down = V(0, -0.5, 1).normalized()
    surnay = loop(1.2, [held('bip Head', lips + down * 0.14 + V(-0.035, 0, 0), lips + down * 0.27 + V(0.035, 0, 0),
                             look=side, nod=nod, hips=bob(side / 400, dip), **wide)
                        for side, nod, dip in ((-9.0, -4.0, -0.02), (0.0, 5.0, 0.0), (9.0, -4.0, -0.02),
                                               (0.0, 5.0, 0.0))])
    # The doira: held by its left rim before the chest, struck with the right hand. The bar is 1.2 s with strokes at
    # 0, 0.4, 0.6 and 0.8 s: the game's music strikes at the same moments (apps/web/src/people/music.ts).
    drum = doira_at(rig)
    hit = drum + V(-0.07, -0.02, 0.05)
    off = drum + V(-0.17, 0.02, 0.17)
    rim = drum + V(0.2, -0.05, 0.0)
    strike = lambda right, nod: held('bip Spine1', right, rim, nod=nod, look=6.0, **wide)
    doira = animate(rig, [(t, strike(p, n)) for t, p, n in (
        (0.0, hit, 6.0), (0.2, off, -2.0), (0.4, hit, 5.0), (0.5, off, 0.0), (0.6, hit, 5.0), (0.7, off, 0.0),
        (0.8, hit, 6.0), (1.0, off, -2.0), (1.2, hit, 6.0))], fps, loop=True)

    chest = rig.head['bip Spine1']
    before = V(0, chest.y + 0.08, 0.3)
    apart = lambda w: key(hand_R=near('R', before + V(-w, 0, 0)), hand_L=near('L', before + V(w, 0, 0)),
                          elbow_R=V(-1, -1, -0.2), elbow_L=V(1, -1, -0.2), nod=3.0 if w < 0.1 else 0.0)
    clap = loop(0.6, [apart(0.035), apart(0.14)])

    # Sumalak: a long paddle in both hands, the hands going round before the waist (the game turns the paddle by the
    # same circle: STIR in apps/web/src/people/festive.ts).
    waist = rig.head['bip Pelvis'].y
    stir = loop(2.0, [key(lean=22.0, nod=12.0, hips=bob(x * 0.4, -0.03),
                          hand_R=near('R', V(-0.06 + x, waist + 0.16, 0.38 + z)),
                          hand_L=near('L', V(0.05 + x, waist + 0.04, 0.36 + z)),
                          elbow_R=V(-1, -0.6, -0.5), elbow_L=V(1, -0.6, -0.5))
                      for x, z in ((0.14, 0.0), (0.0, 0.12), (-0.14, 0.0), (0.0, -0.08))])

    top = rig.head['bip Head'].y
    kite = loop(1.6, [key(hand_R=near('R', V(-0.2, top + y, 0.3)), hand_L=near('L', V(0.02, chest.y + y, 0.3)),
                          elbow_R=V(-1, -0.4, -0.2), elbow_L=V(1, -0.8, -0.2), nod=-26.0, look=look, lean=-5.0)
                      for y, look in ((0.18, -8.0), (0.08, 0.0), (0.2, 8.0), (0.06, 0.0))])

    screen = lips + V(0, 0.03, 0.27)
    film = loop(1.0, [held('bip Head', screen + V(-0.075, -0.03, 0), screen + V(0.075, -0.03, 0),
                           nod=-20.0, look=look, **wide) for look in (-3.0, 3.0)])
    lookup = [rig.pose(key(nod=-32.0, lean=-4.0))]

    return dict(karnay=karnay, surnay=surnay, doira=doira, clap=clap, stir=stir, kite=kite, film=film, lookup=lookup)


def doira_at(rig):
    """The middle of the doira's skin on the body as bound."""
    return rig.head['bip Spine1'] + V(0.05, 0.08, 0.32)
