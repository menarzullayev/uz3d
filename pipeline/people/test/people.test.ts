// The logic of apps/web/src/people: looks, animation choice, detail levels and the one-draw-call crowd.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCrowd, type Model, peopleFile, readModel } from '../../../apps/web/src/people/crowd.ts';
import { guestLook, type Kind, lookFor, PALETTE, REGIONS } from '../../../apps/web/src/people/looks.ts';
import {
  type Action,
  advance,
  CLIP_NAMES,
  type Clips,
  clipFor,
  FADE,
  lodFor,
  motion,
  nearRadius,
  RANGES,
  rows,
} from '../../../apps/web/src/people/motion.ts';
import registry from '../../../assets/registry/person-man.json' with { type: 'json' };
import { OWN, peopleSample } from '../sample.ts';

const span = (start: number, frames: number, speed: number) => ({ start, frames, speed });
const CLIPS = {
  m_walk: span(0, 30, 1.4),
  m_stroll: span(30, 40, 0.6),
  m_phone: span(70, 40, 0.6),
  m_idle: span(110, 120, 0),
  f_walk: span(230, 30, 1.5),
  f_stroll: span(260, 40, 0.6),
  f_phone: span(300, 40, 0.6),
  f_idle: span(340, 120, 0),
  ...Object.fromEntries(
    ['m', 'f'].flatMap((body, b) =>
      'idle_back idle_hip jog run phonestand wave talk bow door sitdown sit standup getin drive getout jump dance sitground onground riseground karnay surnay doira clap stir kite film lookup'
        .split(' ')
        .map((clip, i) => [
          `${body}_${clip}`,
          span(500 + b * 700 + i * 30, 30, clip === 'jog' ? 1.9 : clip === 'run' ? 3.8 : 0),
        ]),
    ),
  ),
  ...Object.fromEntries(
    ['boy7', 'boy11', 'girl7', 'girl11'].flatMap((body) => CLIP_NAMES.map((c) => [`${body}_${c}`, span(1900, 30, 0)])),
  ),
} as Clips;

test('a look is repeatable and dressed for its body', () => {
  const seen = new Map<string, number>();
  for (let i = 0; i < 2000; i++) {
    const look = lookFor(i);
    assert.deepEqual(look, lookFor(i));
    for (const l of look.layers) {
      const own = look.body === 'm' ? ['doppi', 'chapan', 'hood'] : ['romol', 'koylak', 'kamzul'];
      assert.ok([...own, 'nimcha', 'xalat', 'telpak'].includes(l.name), l.name);
      seen.set(l.name, (seen.get(l.name) ?? 0) + 1);
    }
    assert.ok(look.scale > 0.9 && look.scale < 1.05);
    const own = look.body === 'm' ? PALETTE.shirt : PALETTE.blouse;
    assert.ok([...own, ...PALETTE.student].includes(look.colours.top));
  }
  // In the warm months: no winter jacket, and a fur hat for nobody.
  assert.deepEqual([...seen.keys()].sort(), [
    'chapan',
    'doppi',
    'hood',
    'kamzul',
    'koylak',
    'nimcha',
    'romol',
    'xalat',
  ]);
  const elder = lookFor(3, 'elder-man' as Kind);
  assert.deepEqual(
    elder.layers.map((l) => l.name),
    ['doppi', 'chapan'],
  );
  assert.ok(PALETTE.greyHair.includes(elder.colours.hair));
});

test('a person waits their own way, and goes back to it', () => {
  assert.equal(clipFor(0, false, 'walk', undefined, false, false, 'idle_hip'), 'idle_hip');
  assert.equal(clipFor(1.4, false, 'idle_back', undefined, false, false, 'idle_back'), 'walk');
  const m = motion('idle_back', 0, 'idle_back');
  advance(m, CLIPS, 'm', 1.4, false, 30, 0.1);
  advance(m, CLIPS, 'm', 0, false, 30, 0.1);
  assert.equal(m.clip, 'idle_back');
});

test('the clip follows the speed without flapping at the border', () => {
  assert.equal(clipFor(0, false, 'walk'), 'idle');
  assert.equal(clipFor(0.6, false, 'idle'), 'stroll');
  assert.equal(clipFor(1.4, false, 'stroll'), 'walk');
  assert.equal(clipFor(1.0, false, 'walk'), 'walk');
  assert.equal(clipFor(1.0, false, 'stroll'), 'stroll');
  assert.equal(clipFor(0.8, true, 'walk'), 'phone');
  assert.equal(clipFor(1.3, true, 'walk'), 'walk');
  assert.equal(clipFor(1.3, true, 'phone'), 'phone');
  assert.equal(clipFor(1.6, true, 'walk'), 'walk');
  assert.equal(clipFor(0, true, 'idle'), 'phonestand');
  assert.equal(clipFor(2.2, false, 'walk'), 'jog');
  assert.equal(clipFor(3.8, false, 'jog'), 'run');
  assert.equal(clipFor(1.85, false, 'jog'), 'jog');
  assert.equal(clipFor(1.85, false, 'walk'), 'walk');
});

/** Runs a standing person for some seconds and returns the clips gone through. */
function play(m: ReturnType<typeof motion>, seconds: number, action?: Action, speed = 0) {
  const seen = [m.clip];
  let over = false;
  for (let i = 0; i < seconds * 60; i++) {
    over = advance(m, CLIPS, 'm', speed, false, 30, 1 / 60, action) || over;
    if (seen.at(-1) !== m.clip) seen.push(m.clip);
  }
  return { seen, over };
}

test('sitting down and getting into a car are entered, held and left', () => {
  for (const [action, clips] of [
    ['sit', ['idle', 'sitdown', 'sit', 'standup', 'idle']],
    ['drive', ['idle', 'getin', 'drive', 'getout', 'idle']],
    ['rest', ['idle', 'sitground', 'onground', 'riseground', 'idle']],
  ] as const) {
    const m = motion();
    const entered = play(m, 3, action);
    assert.deepEqual(entered.seen, clips.slice(0, 3));
    assert.equal(entered.over, false);
    assert.deepEqual(play(m, 3).seen, clips.slice(2));
  }
});

test('a bow happens once, stops at its last frame and then is over', () => {
  const m = motion();
  advance(m, CLIPS, 'm', 0, false, 30, 1 / 60, 'bow');
  m.time = 500;
  m.fade = 0;
  assert.equal(rows(m, CLIPS, 'm')[0], CLIPS.m_bow.start + CLIPS.m_bow.frames - 1);
  assert.equal(advance(m, CLIPS, 'm', 0, false, 30, 1 / 60, 'bow'), true);
  assert.equal(play(m, 1).seen.at(-1), 'idle');
});

test('letting go half way down turns back from the same pose', () => {
  for (const [action, enter, leave] of [
    ['sit', 'sitdown', 'standup'],
    ['drive', 'getin', 'getout'],
  ] as const) {
    const m = motion();
    play(m, 0.2, action);
    assert.equal(m.clip, enter);
    const reached = rows(m, CLIPS, 'm')[0] - CLIPS[`m_${enter}`].start;
    advance(m, CLIPS, 'm', 0, false, 30, 0);
    assert.equal(m.clip, leave);
    const left = rows(m, CLIPS, 'm')[0] - CLIPS[`m_${leave}`].start;
    assert.ok(Math.abs(left - (CLIPS[`m_${leave}`].frames - 1 - reached)) <= 1, `${left} after ${reached}`);
    assert.equal(m.fade, 0);
    advance(m, CLIPS, 'm', 0, false, 30, 0, action);
    assert.equal(m.clip, enter, 'and back again');
  }
});

test('a seated person gets up before doing something else', () => {
  for (const [first, then, clips] of [
    ['sit', 'talk', ['sit', 'standup', 'talk']],
    ['sit', 'drive', ['sit', 'standup', 'getin', 'drive']],
    ['drive', 'bow', ['drive', 'getout', 'bow']],
  ] as const) {
    const m = motion();
    play(m, 3, first);
    assert.deepEqual(play(m, 2.5, then).seen.slice(0, clips.length), clips);
  }
});

test('walking off goes before whatever was asked', () => {
  const m = motion('sit');
  assert.deepEqual(play(m, 0.1, 'sit', 1.4).seen, ['sit', 'walk']);
});

test('a change of gait keeps the step and fades in', () => {
  const m = motion();
  advance(m, CLIPS, 'm', 1.4, false, 30, 0.5);
  assert.equal(m.clip, 'walk');
  assert.equal(m.fade, Math.max(1 - 0.5 / FADE, 0));
  m.time = 15; // half of the walking cycle
  advance(m, CLIPS, 'm', 0.6, false, 30, 0);
  assert.equal(m.clip, 'stroll');
  assert.equal(m.time, 20); // half of the strolling cycle
  assert.equal(m.fade, 1);
  const [now, before, fade] = rows(m, CLIPS, 'm');
  assert.deepEqual([now, before, fade], [50, 15, 1]);
});

test('rows never leave their clip and the pace is limited', () => {
  for (const body of ['m', 'f'] as const) {
    const m = motion('run');
    for (let i = 0; i < 500; i++) {
      advance(m, CLIPS, body, 30, false, 30, 1 / 60);
      const span_ = CLIPS[`${body}_run`];
      const [row] = rows(m, CLIPS, body);
      assert.ok(row >= span_.start && row < span_.start + span_.frames, `${row}`);
    }
    assert.ok(Math.abs(m.time - (500 / 60) * 30 * 1.8) < 1, 'a person at 30 m/s does not spin the legs');
  }
});

test('detail falls with distance and the finest level goes to the nearest', () => {
  const r = RANGES.mid;
  // A weak phone gives the finest mesh to nobody but the player's own body.
  assert.equal(lodFor(1, RANGES.low, nearRadius([1, 2], RANGES.low)), 1);
  assert.equal(lodFor(1, r), 0);
  assert.equal(lodFor(r.near, r), 1);
  assert.equal(lodFor(r.mid + 1, r), 2);
  assert.equal(lodFor(r.far, r), -1);
  assert.equal(nearRadius([1, 2], r), r.near);
  // People listed first must not take the places of nearer ones listed later.
  const last = r.near - 1;
  const distances = [...Array.from({ length: r.nearCap + 8 }, (_, i) => last - i * 0.1), 0.5];
  const finest = nearRadius(distances, r);
  assert.equal(distances.filter((d) => lodFor(d, r, finest) === 0).length, r.nearCap);
  assert.equal(lodFor(0.5, r, finest), 0);
  assert.equal(lodFor(last, r, finest), 1);
});

/** A model with one triangle per mesh is enough to see what the crowd does with its instances. */
function model(): Model {
  const geometries = new Map<string, THREE.BufferGeometry>();
  const garments = ['sumka', 'kurtka', 'palto', 'telpak', 'shapka', 'nimcha', 'xalat'].flatMap((layer) => [
    `m_${layer}`,
    `f_${layer}`,
  ]);
  for (const name of [
    ...OWN,
    'm_doppi',
    'm_chapan',
    'm_hood',
    'm_karnay',
    'm_surnay',
    'm_doira',
    'm_telefon',
    'f_telefon',
    'm_apron',
    'f_apron',
    'f_romol',
    'f_koylak',
    'f_kamzul',
    ...garments,
    ...['boy7', 'boy11'].flatMap((body) => ['body', 'kurtka', 'telpak', 'doppi'].map((part) => `${body}_${part}`)),
    ...['girl7', 'girl11'].flatMap((body) =>
      ['body', 'kurtka', 'telpak', 'skirt', 'bib'].map((part) => `${body}_${part}`),
    ),
  ])
    for (const lod of [0, 1, 2]) {
      const g = new THREE.BufferGeometry();
      for (const [attribute, size] of [
        ['position', 3],
        ['normal', 3],
        ['tint', 4],
        ['skinIndex', 4],
        ['skinWeight', 4],
      ] as const)
        g.setAttribute(attribute, new THREE.BufferAttribute(new Float32Array(3 * size), size));
      g.setIndex([0, 1, 2]);
      geometries.set(`${name}_${lod}`, g);
    }
  return { geometries, anim: new ArrayBuffer(64 * 2000 * 8), fps: 30, width: 64, rows: 2000, clips: CLIPS };
}

test('three hundred people are one mesh, each with its own place and level', () => {
  const crowd = createCrowd(model(), 300, 'low');
  const people = Array.from({ length: 300 }, (_, i) =>
    crowd.add(lookFor(i), { position: new THREE.Vector3(i, 0, 0), speed: 1.2 }),
  );
  // The body, the clothing, and the hair where no scarf or hat covers it.
  const covered = (p: (typeof people)[number]) => p.look.layers.some((l) => l.name === 'romol');
  const hair = (p: (typeof people)[number]) => (p.look.hair !== undefined && !covered(p) ? 1 : 0);
  const parts = people.reduce((n, p) => n + 1 + p.look.layers.length + hair(p), 0);
  assert.equal(crowd.mesh.instanceCount, parts);
  crowd.update(1 / 60, new THREE.Vector3(0, 1.7, 0));
  assert.equal(crowd.stats.drawn, RANGES.low.far); // one person per metre, so those past the range are hidden
  assert.equal(crowd.stats.near, RANGES.low.nearCap);
  assert.throws(() => crowd.add(lookFor(1)), /full/);
  for (const p of people) crowd.remove(p);
  crowd.remove(people[0]); // twice is harmless
  assert.equal(crowd.mesh.instanceCount, 0);
  crowd.add(lookFor(1));
  assert.equal(crowd.stats.people, 300); // the numbers are those of the last frame
});

test('a weak phone reads one bone for those past the nearest, and no shadows', () => {
  for (const tier of ['low', 'high'] as const) {
    const m = model();
    for (const g of m.geometries.values()) (g.getAttribute('skinWeight').array as Float32Array).fill(0.25);
    // As a loader gives them when the file holds equal bytes once: two meshes over one block of memory.
    const near = m.geometries.get('m_doppi_0')!.getAttribute('skinWeight');
    m.geometries.get('m_doppi_1')!.setAttribute('skinWeight', new THREE.BufferAttribute(near.array, 4));
    const crowd = createCrowd(m, 1, tier);
    const weights = (name: string) => [...m.geometries.get(name)!.getAttribute('skinWeight').array].slice(0, 4);
    for (const name of ['m_body_0', 'm_doppi_0']) assert.deepEqual(weights(name), [0.25, 0.25, 0.25, 0.25]);
    for (const name of ['m_body_1', 'f_koylak_2'])
      assert.deepEqual(weights(name), tier === 'low' ? [1, 0, 0, 0] : [0.25, 0.25, 0.25, 0.25]);
    assert.equal(crowd.mesh.receiveShadow || crowd.mesh.castShadow, tier === 'high');
  }
});

test('each person gets its place, meshes, pose and colours', () => {
  const m = model();
  const names = [...m.geometries.keys()];
  const crowd = createCrowd(m, 10, 'high');
  const elder = lookFor(0, 'elder-man');
  const near = crowd.add(elder, { position: new THREE.Vector3(3, 0, -4), yaw: Math.PI / 2, speed: 1.4 });
  const woman = { ...lookFor(1, 'woman'), layers: [] }; // in their own clothes: a body and hair
  crowd.add(woman, { position: new THREE.Vector3(100, 0, 0) });
  crowd.update(1 / 60, new THREE.Vector3(0, 0, 0));

  const mesh = crowd.mesh;
  const meshOf = (id: number) => names[mesh.getGeometryIdAt(id)];
  assert.deepEqual([0, 1, 2, 3].map(meshOf), [
    `m_body${elder.outfit}_coat_0`,
    `m_hair${elder.hair}_0`,
    'm_doppi_0',
    'm_chapan_0',
  ]);
  assert.deepEqual([4, 5].map(meshOf), [`f_body${woman.outfit}_2`, `f_hair${woman.hair}_2`]);
  assert.ok([0, 1, 2, 3, 4, 5].every((id) => mesh.getVisibleAt(id)));
  const at = new THREE.Vector3().setFromMatrixPosition(mesh.getMatrixAt(2, new THREE.Matrix4()));
  assert.deepEqual(at.toArray(), [3, 0, -4]);
  const ahead = new THREE.Vector3(0, 0, 1).applyMatrix4(mesh.getMatrixAt(0, new THREE.Matrix4())).sub(at);
  assert.ok(ahead.x > 0.9 * elder.scale && Math.abs(ahead.z) < 1e-6, 'the person looks along the yaw');

  // The textures the shader reads, taken the way the renderer takes them.
  const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' };
  (mesh.material as THREE.Material).onBeforeCompile(shader as never, undefined as never);
  const pose = shader.uniforms.uPose.value.image.data as Float32Array;
  assert.ok(pose[0] >= CLIPS.m_walk.start && pose[0] < CLIPS.m_walk.start + CLIPS.m_walk.frames, `${pose[0]}`);
  assert.deepEqual([pose[4], pose[8], pose[12]], [pose[0], pose[0], pose[0]], 'hair and layers move with the body');
  const colours = shader.uniforms.uColours.value.image.data as Float32Array;
  const coat = new THREE.Color().setHex(elder.layers[1].colour);
  assert.ok(Math.abs(colours[3 * REGIONS.length * 4] - coat.r) < 1e-6, 'the chapan has its own colour');
  crowd.remove(near);
  assert.equal(mesh.instanceCount, 2);
});

test('one person may have a pose of its own: a line of its own in the texture, the clips stay as they are', () => {
  for (const width of [64, 128]) {
    const m = { ...model(), width, rows: 2000, anim: new ArrayBuffer(width * 2000 * 8) };
    const crowd = createCrowd(m, 10, 'high');
    const other = crowd.add({ ...lookFor(1, 'woman'), layers: [] });
    const hero = crowd.add({ ...lookFor(0, 'man'), layers: [], hair: undefined });
    const pose = Array.from({ length: 21 }, (_, bone) => new THREE.Matrix4().makeTranslation(bone, 0.5, -bone));
    hero.pose = pose;
    crowd.update(1 / 60, new THREE.Vector3());
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' };
    (crowd.mesh.material as THREE.Material).onBeforeCompile(shader as never, undefined as never);
    const rows = shader.uniforms.uPose.value.image.data as Float32Array;
    const bones = shader.uniforms.uBones.value as THREE.DataTexture;
    assert.equal(bones.image.height, 2001);
    // The woman's body and hair come first, then the hero's body.
    const row = rows[2 * 4];
    assert.equal(rows[0] < 2000, true);
    assert.deepEqual([...rows.slice(9, 11)], [row, 0], 'no other pose is mixed in');
    // The place where the shader looks for bone 7 of that row (boneAt).
    const abreast = width / 64;
    const texel = Math.floor(row / abreast) * width + 7 * 3 + (row % abreast) * 64;
    const half = (i: number) => THREE.DataUtils.fromHalfFloat((bones.image.data as Uint16Array)[texel * 4 + i]);
    assert.deepEqual(
      Array.from({ length: 12 }, (_, i) => half(i)),
      [1, 0, 0, 7, 0, 1, 0, 0.5, 0, 0, 1, -7],
    );
    assert.ok((bones.image.data as Uint16Array).subarray(0, 2000 * width * 4).every((v) => v === 0));
    // The first time all goes to the graphics card, or it would have no clips; then only that line.
    assert.deepEqual(bones.updateRanges, []);
    bones.onUpdate?.(bones);
    crowd.update(1 / 60, new THREE.Vector3());
    assert.deepEqual(bones.updateRanges, [{ start: 2000 * width * 4, count: 21 * 12 }]);
    // A card that was lost has no clips either.
    crowd.restored();
    crowd.update(1 / 60, new THREE.Vector3());
    assert.deepEqual(bones.updateRanges, []);
    crowd.remove(other);
  }
});

test('the shader patches find their places in three.js', () => {
  const mesh = createCrowd(model(), 1, 'low').mesh;
  const skin = ['skinAt( int( pose.x ) )', 'transformed = ( skin * vec4( transformed, 1. ) ).xyz;'];
  for (const [material, lib, marks] of [
    [mesh.material, THREE.ShaderLib.standard, [...skin, 'objectNormal = mat3( skin ) * objectNormal;']],
    [mesh.customDepthMaterial, THREE.ShaderLib.depth, skin],
  ] as const) {
    const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
    (material as THREE.Material).onBeforeCompile(shader as never, undefined as never);
    for (const mark of marks) assert.ok(shader.vertexShader.includes(mark), mark);
    assert.equal(shader.fragmentShader.includes('diffuseColor.rgb *= cloth( vTint );'), material === mesh.material);
  }
});

test('under a jacket or a waistcoat the body is drawn without what they hide', () => {
  const m = model();
  const names = [...m.geometries.keys()];
  const man = lookFor(1, 'man');
  for (const [name, part] of [
    ['kurtka', '_jacket'],
    ['nimcha', '_vest'],
  ] as const) {
    const crowd = createCrowd(m, 5, 'high');
    crowd.add({ ...man, layers: [{ name, colour: 0 }] });
    assert.match(names[crowd.mesh.getGeometryIdAt(0)], new RegExp(`^m_body${man.outfit}${part}_\\d$`));
  }
});

test('under a hat only the hair below it is drawn, and a passer-by stands as told', () => {
  const m = model();
  const names = [...m.geometries.keys()];
  const crowd = createCrowd(m, 5, 'high');
  const man = { ...lookFor(1, 'man'), layers: [{ name: 'shapka' as const, colour: 0 }] };
  const hero = crowd.add(man, { stand: 'idle_hip' });
  assert.match(names[crowd.mesh.getGeometryIdAt(1)], new RegExp(`^m_hair${man.hair}_cut_\\d$`));
  assert.equal(hero.motion?.clip, 'idle_hip');
  assert.equal(crowd.add(man, { hero: true }).motion?.clip, 'idle'); // the player and the others just stand
});

test('a people file without a variant is refused at once', () => {
  for (const name of ['m_body_e_jacket_0', 'f_body_long_0', 'm_hair_cut_0']) {
    const m = model();
    m.geometries.delete(name);
    assert.throws(() => createCrowd(m, 5, 'high'), new RegExp(name.slice(0, -2)));
  }
});

test('under a long garment the trimmed body is used', () => {
  const m = model();
  const long = `f_body${lookFor(0, 'woman-atlas').outfit}_long_2`;
  m.geometries.delete(long);
  assert.throws(() => createCrowd(m, 5, 'high').add(lookFor(0, 'woman-atlas')), new RegExp(long));
  createCrowd(m, 5, 'high').add(lookFor(0, 'woman'));
});

test('the crowd starts seated people seated and takes back a finished bow', () => {
  const crowd = createCrowd(model(), 3, 'high');
  const sitter = crowd.add(lookFor(0, 'man'), { action: 'sit' });
  const bower = crowd.add(lookFor(1, 'man'), { action: 'bow' });
  const unseen = crowd.add(lookFor(2, 'man'), { action: 'bow', position: new THREE.Vector3(1000, 0, 0) });
  for (let i = 0; i < 120; i++) crowd.update(1 / 60, new THREE.Vector3());
  assert.equal(sitter.action, 'sit');
  assert.equal(bower.action, undefined);
  assert.equal(unseen.action, undefined);
  assert.equal(crowd.stats.drawn, 2);
});

test('an old people.glb without the new clips is refused', () => {
  const m = model();
  const { m_bow: _, ...rest } = m.clips;
  assert.throws(() => createCrowd({ ...m, clips: rest as Clips }, 1, 'low'), /m_bow/);
});

test('a missing mesh is named', () => {
  const m = model();
  m.geometries.delete('m_doppi_2');
  assert.throws(() => createCrowd(m, 5, 'high').add(lookFor(0, 'man-doppi')), /m_doppi_2/);
});

test('the stand-in file is read and worn like the real one', async () => {
  const bytes = peopleSample();
  const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const crowd = createCrowd(await readModel(await new GLTFLoader().parseAsync(file, '')), 40, 'low');
  for (let i = 0; i < 40; i++) crowd.add(lookFor(i), { speed: i % 3 });
  crowd.update(1 / 60, new THREE.Vector3());
  assert.equal(crowd.stats.drawn, 40);
});

test('a new player is well dressed by their number: eight sets, with long sleeves in winter', () => {
  const sets = new Set<string>();
  for (let id = 0; id < 64; id++) {
    const look = guestLook(id);
    assert.equal(look.body, 'm');
    assert.ok(look.hair !== undefined && look.layers.length <= 1);
    sets.add(`${look.outfit} ${look.colours.top} ${look.layers[0]?.name}`);
    assert.deepEqual(guestLook(id), look); // others see the same
    assert.notEqual(guestLook(id, true).outfit, '_d');
  }
  assert.equal(sets.size, 8);
  const crowd = createCrowd(model(), 8, 'high');
  for (let id = 0; id < 8; id++) crowd.add(guestLook(id));
});

test('the player is in the finest mesh in any crowd, but not on a weak phone', () => {
  for (const [tier, near] of [
    ['high', 1],
    ['low', 0],
  ] as const) {
    const crowd = createCrowd(model(), 4, tier);
    crowd.add(lookFor(2), { position: new THREE.Vector3(30, 0, 0), hero: true });
    crowd.update(1 / 60, new THREE.Vector3());
    assert.equal(crowd.stats.near, near, tier);
  }
});

test('a weak phone loads a lighter pair of files, under 2.5 MB', () => {
  const size = (tier: 'low' | 'high') => registry.files[tier].reduce((sum, f) => sum + f.bytes, 0);
  assert.ok(size('low') < 2.5e6, `${size('low')} bytes`);
  assert.ok(size('low') < size('high') / 2);
  assert.notEqual(peopleFile('low'), peopleFile('high'));
  assert.equal(peopleFile('mid'), peopleFile('high'));
});
