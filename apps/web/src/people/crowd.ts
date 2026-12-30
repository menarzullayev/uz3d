// Every person in one BatchedMesh: one draw call for all bodies, clothing layers and detail levels (plus one for shadows).
// The graphics card moves the bones: each frame of each clip is a row of a texture, each person only names a row.
import type { Tier } from '@uz3d/core';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import registry from '../../../../assets/registry/person-man.json' with { type: 'json' };
import { BODIES, type Body, type Look, REGIONS } from './looks.ts';
import {
  ACTIONS,
  type Action,
  advance,
  CLIP_NAMES,
  type Clip,
  type Clips,
  lodFor,
  type Motion,
  motion,
  nearRadius,
  RANGES,
  rows,
} from './motion.ts';

/** Instances per row of the per-person textures. */
const ROW = 64;
/** Meshes that a body must have, whoever puts them on: a grown-up's body also with what a garment hides left out, and
 * the hair also cut off under a hat. */
const garments = (body: Body) => {
  if (body !== 'm' && body !== 'f')
    return ['kurtka', 'telpak', ...(body.startsWith('boy') ? ['doppi'] : ['skirt', 'bib'])];
  const man = body === 'm';
  const outfits = man ? ['', '_b', '_c', '_d', '_e'] : ['', '_b', '_c', '_d'];
  const hides = ['', '_coat', '_jacket', '_vest', ...(man ? [] : ['_long'])];
  return [
    ...outfits.flatMap((o) => hides.map((h) => `body${o}${h}`)),
    ...['', '_b', '_c', '_d'].flatMap((h) => [`hair${h}`, `hair${h}_cut`]),
    ...(man ? ['doppi', 'chapan', 'hood', 'karnay', 'surnay', 'doira'] : ['romol', 'koylak', 'kamzul']),
    'telefon',
    ...['apron', 'sumka', 'kurtka', 'palto', 'telpak', 'shapka', 'nimcha', 'xalat'],
  ];
};
/** A body, its hair, three things over its clothes and a bag in the hand. */
export const PARTS = 6;

export interface Person {
  look: Look;
  /** Feet on the ground, metres. */
  position: THREE.Vector3;
  /** Radians, the person looks along (sin yaw, 0, cos yaw). */
  yaw: number;
  /** m/s: picks standing or the gait and the pace of the step. */
  speed: number;
  onPhone: boolean;
  /** Done while standing still; movement comes first. */
  action?: Action;
  /** In the middle of a jump. */
  airborne?: boolean;
  /** The clip being played, which the crowd moves on; set to have one stand so at once, with no fading in. */
  motion?: Motion;
  /** The player's own body: the finest mesh whatever the crowd round it. Not on a weak phone, where its 7000
   * triangles are a fifth of a frame. */
  hero?: boolean;
  /** How it waits: one of STANDS, so that passers-by side by side do not stand alike. */
  stand?: Clip;
  /** Its own pose instead of a clip's, made anew each frame (rig.ts): a matrix for each bone. One person at a time. */
  pose?: THREE.Matrix4[];
}
interface Slot extends Person {
  motion: Motion;
  /** Instance ids, the body first, and the mesh name of each without the detail level. */
  parts: { id: number; mesh: string }[];
  lod: number;
  /** Metres from the camera in the last frame. */
  distance: number;
}

const HEAD = /* glsl */ `
attribute vec4 tint;
attribute vec4 skinIndex;
attribute vec4 skinWeight;
uniform highp sampler2D uBones;
uniform highp sampler2D uPose;
mat4 boneAt( int bone, int row ) {
  // Past 4096 frames two lie side by side (pipeline/people/build.py).
  int abreast = textureSize( uBones, 0 ).x / 64;
  int x = bone * 3 + ( row % abreast ) * 64;
  int y = row / abreast;
  return transpose( mat4( texelFetch( uBones, ivec2( x, y ), 0 ), texelFetch( uBones, ivec2( x + 1, y ), 0 ),
    texelFetch( uBones, ivec2( x + 2, y ), 0 ), vec4( 0., 0., 0., 1. ) ) );
}
mat4 skinAt( int row ) {
  mat4 m = boneAt( int( skinIndex.x ), row ) * skinWeight.x;
  if ( skinWeight.y > 0. ) m += boneAt( int( skinIndex.y ), row ) * skinWeight.y;
  if ( skinWeight.z > 0. ) m += boneAt( int( skinIndex.z ), row ) * skinWeight.z;
  if ( skinWeight.w > 0. ) m += boneAt( int( skinIndex.w ), row ) * skinWeight.w;
  return m;
}`;
const SKIN = /* glsl */ `
  int person = int( getIndirectIndex( gl_DrawID ) );
  vec4 pose = texelFetch( uPose, ivec2( person % ${ROW}, person / ${ROW} ), 0 );
  mat4 skin = skinAt( int( pose.x ) );
  if ( pose.z > 0. ) skin = skin * ( 1. - pose.z ) + skinAt( int( pose.y ) ) * pose.z;
`;
const TINT = /* glsl */ `
  int region = int( tint.a * 255. + .5 );
  vTint = region == 0 ? pow( tint.rgb, vec3( 2.2 ) )
    : texelFetch( uColours, ivec2( ( person % ${ROW} ) * ${REGIONS.length} + region - 1, person / ${ROW} ), 0 ).rgb
      * pow( tint.r * 2., 2.2 );
  vCloth = vec3( tint.g * 2. - 1., region == 0 ? 0. : floor( tint.b * 255. + .5 ), position.y );
  // Skin catches the light a little, hair less, cloth hardly at all.
  vRough = region == 1 ? .55 : region == 2 ? .7 : .9;
`;
// Stripes of the chapan (pattern 1), the soft-edged bands of atlas silk (2), the quilting of a winter jacket (3) and
// the reflecting bands of a work vest (4).
const CLOTH = /* glsl */ `
varying vec3 vTint;
varying vec3 vCloth;
varying float vRough;
vec3 cloth( vec3 base ) {
  if ( vCloth.y < .5 ) return base;
  if ( vCloth.y > 2.5 ) {
    bool quilt = vCloth.y < 3.5;
    float h = vCloth.z / ( quilt ? .085 : .17 );
    float far = smoothstep( .3, .8, fwidth( h ) );
    if ( quilt ) return base * mix( mix( .6, 1.05, smoothstep( 0., .16, fract( h ) ) ), 1., far );
    return mix( fract( h ) < .24 ? vec3( .75 ) : base, base * .76 + vec3( .18 ), far );
  }
  bool atlas = vCloth.y > 1.5;
  float w = vCloth.x / ( atlas ? .085 : .055 )
    + ( atlas ? .18 * sin( vCloth.z * 61. ) + .09 * sin( vCloth.z * 143. ) : 0. );
  float k = fract( w );
  vec3 c = atlas
    ? ( k < .17 ? vec3( .72, .66, .5 ) : k < .27 ? base * .25 : k < .78 ? base : base * 1.6 + vec3( .05, .04, 0. ) )
    : ( k < .42 ? base * .5 : k < .5 ? vec3( .42, .3, .07 ) : base * 1.15 );
  // Far away a stripe is thinner than a pixel: its average instead of a shimmer.
  vec3 mean = atlas ? base * .9 + vec3( .13, .12, .09 ) : base * .85 + vec3( .03, .02, 0. );
  return mix( c, mean, smoothstep( .3, .8, fwidth( w ) ) );
}`;

function patch(material: THREE.Material, uniforms: Record<string, THREE.IUniform>, colour: boolean) {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    let v = s.vertexShader.replace(
      '#include <batching_pars_vertex>',
      `#include <batching_pars_vertex>\n${HEAD}\n${colour ? 'uniform highp sampler2D uColours;\nvarying vec3 vTint;\nvarying vec3 vCloth;\nvarying float vRough;' : ''}`,
    );
    if (colour) {
      v = v
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>\n${SKIN}${TINT}\nobjectNormal = mat3( skin ) * objectNormal;`,
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\ntransformed = ( skin * vec4( transformed, 1. ) ).xyz;',
        );
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${CLOTH}`)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= cloth( vTint );')
        // Only a standard material has it.
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRough;');
    } else {
      v = v.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n${SKIN}\ntransformed = ( skin * vec4( transformed, 1. ) ).xyz;`,
      );
    }
    s.vertexShader = v;
  };
  material.customProgramCacheKey = () => `people-${colour}`;
}

const data = (width: number, height: number) => {
  const t = new THREE.DataTexture(
    new Float32Array(width * height * 4),
    width,
    height,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  t.needsUpdate = true;
  return t;
};

export interface Model {
  /** Meshes by name (`m_body_0`, `f_romol_2`, ...) with position, normal, tint, skinIndex, skinWeight. */
  geometries: Map<string, THREE.BufferGeometry>;
  /** Bone matrices: `width` x `rows` RGBA half floats. */
  anim: ArrayBuffer;
  fps: number;
  width: number;
  rows: number;
  clips: Clips;
  /** The faces, hair and cloth of the grown-ups (people.ktx2), a see-through part where the alpha is low. */
  atlas?: THREE.Texture;
}

/** The model the registry names, without its ending: build.py numbers the file, so that a new one is never written
 * over one the game in use still reads. A weak phone has a lighter one. */
export const peopleFile = (tier: keyof typeof registry.files) =>
  `assets/${registry.files[tier][0].path.replace(/\.glb$/, '')}`;
export const PEOPLE = peopleFile('high');
/** Reads that file and its atlas as pipeline/people/build.py writes them. */
export async function loadModel(renderer: THREE.WebGLRenderer, url = PEOPLE): Promise<Model> {
  const ktx2 = new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer);
  try {
    const [gltf, atlas] = await Promise.all([new GLTFLoader().loadAsync(`${url}.glb`), ktx2.loadAsync(`${url}.ktx2`)]);
    atlas.colorSpace = THREE.SRGBColorSpace;
    return { ...(await readModel(gltf)), atlas };
  } finally {
    ktx2.dispose();
  }
}

export async function readModel(gltf: GLTF): Promise<Model> {
  const extras = gltf.parser.json.extras as Model & { version: number; animView: number };
  if (extras.version !== 1) throw new Error(`people.glb has version ${extras.version}, expected 1`);
  const anim = (await gltf.parser.getDependency('bufferView', extras.animView)) as ArrayBuffer;
  const geometries = new Map<string, THREE.BufferGeometry>();
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry as THREE.BufferGeometry;
    g.setAttribute('tint', g.getAttribute('color'));
    g.deleteAttribute('color');
    geometries.set(o.name, g);
  });
  return { ...extras, geometries, anim };
}

/** `capacity` = the most people alive at once. */
export function createCrowd(
  model: Model,
  capacity: number,
  tier: Tier,
  /** The stage's surface for this tier; the skinning is written into its shader. */
  material: THREE.Material = new THREE.MeshStandardMaterial({ roughness: 0.85 }),
) {
  const { geometries, clips, fps } = model;
  for (const body of BODIES) {
    for (const c of CLIP_NAMES)
      if (!clips[`${body}_${c}`]) throw new Error(`people file has no clip ${body}_${c}: build it again`);
    // A garment that is missing would only be noticed when somebody puts it on, in the middle of a frame.
    for (const layer of garments(body))
      if (!geometries.has(`${body}_${layer}_0`)) throw new Error(`people file has no ${body}_${layer}: build it again`);
  }
  // One line more than the clips take, for the person with a pose of its own.
  const line = model.width * 4;
  const texels = new Uint16Array((model.rows + 1) * line);
  texels.set(new Uint16Array(model.anim));
  const bones = new THREE.DataTexture(texels, model.width, model.rows + 1, THREE.RGBAFormat, THREE.HalfFloatType);
  bones.needsUpdate = true;

  const instances = capacity * PARTS;
  const height = Math.ceil(instances / ROW);
  const pose = data(ROW, height);
  const colours = data(ROW * REGIONS.length, height);
  const uniforms = { uBones: { value: bones }, uPose: { value: pose }, uColours: { value: colours } };
  const depth = new THREE.MeshDepthMaterial();
  if (model.atlas) {
    // The hair and the lashes are cut out of it, in the shadows too.
    for (const m of [material as THREE.MeshStandardMaterial, depth]) {
      m.map = model.atlas;
      m.alphaTest = 0.5;
    }
  }
  patch(material, uniforms, true);
  patch(depth, uniforms, false);

  // A weak phone pays for every bone it reads: past the nearest people one bone for each vertex is enough (the first
  // is the heaviest, and the shader skips weights of zero).
  if (tier === 'low')
    for (const [name, g] of geometries)
      if (!name.endsWith('_0')) {
        // A copy: people.glb holds equal bytes once, so a near mesh may be reading the same ones.
        const weights = g.getAttribute('skinWeight').clone();
        for (let i = 0; i < weights.count; i++) weights.setXYZW(i, 1, 0, 0, 0);
        g.setAttribute('skinWeight', weights);
      }

  let V = 0;
  let I = 0;
  for (const g of geometries.values()) {
    V += g.getAttribute('position').count;
    I += g.getIndex()!.count;
  }
  const mesh = new THREE.BatchedMesh(instances, V, I, material);
  mesh.name = 'people';
  mesh.customDepthMaterial = depth;
  // A weak phone cannot skin everybody a second time for the shadow map, nor read it for every pixel of them.
  mesh.receiveShadow = tier !== 'low';
  mesh.castShadow = tier !== 'low';
  mesh.sortObjects = false;
  mesh.frustumCulled = false; // every instance is culled on its own
  const ids = new Map([...geometries].map(([n, g]) => [n, mesh.addGeometry(g)]));
  const geometry = (name: string, lod: number) => {
    const id = ids.get(`${name}_${lod}`);
    if (id === undefined) throw new Error(`people file has no mesh ${name}_${lod}`);
    return id;
  };

  const people = new Set<Slot>();
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const S = new THREE.Vector3();
  const colour = new THREE.Color();
  const ranges = RANGES[tier];

  const paint = (id: number, list: number[]) => {
    const out = colours.image.data as Float32Array;
    for (const [k, hex] of list.entries()) colour.setHex(hex).toArray(out, (id * REGIONS.length + k) * 4);
    colours.needsUpdate = true;
  };

  const own = (model.rows * model.width) / 64;
  let sent = false;
  bones.onUpdate = () => {
    sent = true;
  };
  /** Writes that line; once the graphics card has the clips it is sent no more than it. */
  function posed(pose: THREE.Matrix4[]) {
    const from = model.rows * line;
    for (const [bone, { elements: e }] of pose.entries())
      for (let i = 0; i < 12; i++)
        texels[from + bone * 12 + i] = THREE.DataUtils.toHalfFloat(e[(i % 4) * 4 + Math.floor(i / 4)]);
    if (sent) bones.addUpdateRange(from, pose.length * 12);
    bones.needsUpdate = true;
    return [own, own, 0];
  }

  return {
    mesh,
    clips,
    /** The graphics card has lost everything and been given back: it needs the clips again. */
    restored() {
      sent = false;
      bones.clearUpdateRanges();
    },
    /** How long a clip takes at its own pace. */
    seconds: (body: Look['body'], clip: Clip) => clips[`${body}_${clip}`].frames / fps,
    /** Numbers of the last frame, for measuring. */
    stats: { people: 0, drawn: 0, near: 0 },
    add(look: Look, at: Partial<Person> = {}): Person {
      if (people.size === capacity) throw new Error(`the crowd is full: ${capacity} people`);
      const part = (of: string, list: number[]) => {
        const id = mesh.addInstance(geometry(of, 2));
        paint(id, list);
        mesh.setVisibleAt(id, false);
        return { id, mesh: of };
      };
      // Under a long garment the body is left out, so it cannot come through the cloth.
      const worn = new Set(look.layers.map((l) => l.name));
      const long = worn.has('chapan') || worn.has('xalat') || worn.has('palto');
      // Under a dress the legs are hidden lower than under a coat over it. A jacket or a waistcoat hides less, and
      // a child wears its own body whole.
      const short = worn.has('kurtka') ? '_jacket' : worn.has('nimcha') || worn.has('kamzul') ? '_vest' : '';
      const under = worn.has('koylak') ? '_long' : long ? '_coat' : look.child ? '' : short;
      // Under a scarf no hair is drawn; under a hat only what hangs below it.
      const bare = look.hair !== undefined && !worn.has('romol');
      const cut = worn.has('telpak') || worn.has('shapka') ? '_cut' : '';
      const own = REGIONS.map((r) => look.colours[r] ?? 0);
      const stand = at.stand ?? 'idle';
      const slot: Slot = {
        look,
        position: at.position?.clone() ?? new THREE.Vector3(),
        yaw: at.yaw ?? 0,
        speed: at.speed ?? 0,
        onPhone: at.onPhone ?? false,
        action: at.action,
        hero: at.hero,
        // Whoever starts with an action is already in it. The offset keeps neighbours from breathing in step.
        motion: motion((at.action && ACTIONS[at.action].hold) || stand, (people.size * 37) % 120, stand),
        lod: -1,
        distance: 0,
        parts: [
          part(`${look.body}_body${look.outfit ?? ''}${under}`, own),
          ...(bare ? [part(`${look.body}_hair${look.hair}${cut}`, own)] : []),
          ...look.layers.map((l) =>
            part(
              `${look.body}_${l.name}`,
              REGIONS.map(() => l.colour),
            ),
          ),
        ],
      };
      people.add(slot);
      return slot;
    },
    remove(p: Person) {
      const slot = p as Slot;
      if (!people.delete(slot)) return;
      for (const { id } of slot.parts) mesh.deleteInstance(id);
    },
    update(dt: number, eye: THREE.Vector3) {
      const out = pose.image.data as Float32Array;
      let drawn = 0;
      let near = 0;
      for (const p of people) p.distance = eye.distanceTo(p.position);
      const finest = nearRadius(
        Array.from(people, (p) => p.distance),
        ranges,
      );
      for (const p of people) {
        const lod = p.hero && tier !== 'low' && p.distance < ranges.far ? 0 : lodFor(p.distance, ranges, finest);
        if (lod === 0) near++;
        if (lod !== p.lod) {
          for (const { id, mesh: name } of p.parts) {
            if (lod >= 0) mesh.setGeometryIdAt(id, geometry(name, lod));
            mesh.setVisibleAt(id, lod >= 0);
          }
          p.lod = lod;
        }
        // Also those out of sight move on, so that an action ends whether anyone watches or not.
        // Short legs: for its size a child goes faster than its speed says.
        const pace = p.look.child ? p.speed / p.look.scale : p.speed;
        if (advance(p.motion, clips, p.look.body, pace, p.onPhone, fps, dt, p.action, p.airborne)) p.action = undefined;
        if (lod < 0) continue;
        drawn++;
        const frame = p.pose ? posed(p.pose) : rows(p.motion, clips, p.look.body);
        M.compose(p.position, Q.setFromAxisAngle(UP, p.yaw), S.setScalar(p.look.scale));
        for (const { id } of p.parts) {
          mesh.setMatrixAt(id, M);
          out.set(frame, id * 4);
        }
      }
      pose.needsUpdate = true;
      Object.assign(this.stats, { people: people.size, drawn, near });
    },
  };
}
export type Crowd = ReturnType<typeof createCrowd>;
