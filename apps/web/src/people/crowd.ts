// Every person in one BatchedMesh: one draw call for all bodies, clothing layers and detail levels (plus one for shadows).
// The graphics card moves the bones: each frame of each clip is a row of a texture, each person only names a row.
import type { Tier } from '@uz3d/core';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { type Look, REGIONS } from './looks.ts';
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
/** Garments that both bodies have. */
const EITHER = ['kurtka', 'telpak', 'nimcha', 'xalat'] as const;
/** A body and two layers of clothing. */
const PARTS = 3;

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
  int x = bone * 3;
  return transpose( mat4( texelFetch( uBones, ivec2( x, row ), 0 ), texelFetch( uBones, ivec2( x + 1, row ), 0 ),
    texelFetch( uBones, ivec2( x + 2, row ), 0 ), vec4( 0., 0., 0., 1. ) ) );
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
`;
// Stripes of the chapan (pattern 1), the soft-edged bands of atlas silk (2), the quilting of a winter jacket (3) and
// the reflecting bands of a work vest (4).
const CLOTH = /* glsl */ `
varying vec3 vTint;
varying vec3 vCloth;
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
      `#include <batching_pars_vertex>\n${HEAD}\n${colour ? 'uniform highp sampler2D uColours;\nvarying vec3 vTint;\nvarying vec3 vCloth;' : ''}`,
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
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= cloth( vTint );');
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

/** How much larger a child's head is than a shrunken grown-up's would be. */
const HEAD_GROW = 1.3;
/** The number a vertex colour carries for skin or hair. */
const region = (name: (typeof REGIONS)[number]) => REGIONS.indexOf(name) + 1;

/** A child is a grown body made smaller, less what a grown-up has and a child has not: the head is larger for the body,
 * a boy has no beard, a girl is straight in front and on flat soles. Nothing when there is nothing to change.
 * `height` of the body. */
export function childShape(
  g: THREE.BufferGeometry,
  height: number,
  body: Look['body'],
): THREE.BufferGeometry | undefined {
  const neck = height * 0.85;
  const from = g.getAttribute('position');
  const tint = g.getAttribute('tint');
  /** How deep she is below the chest: nothing in front of the chest goes further. */
  let waist = Number.NEGATIVE_INFINITY;
  if (body === 'f')
    for (let i = 0; i < from.count; i++)
      if (from.getY(i) > height * 0.5 && from.getY(i) < height * 0.68) waist = Math.max(waist, from.getZ(i));
  let out: THREE.BufferGeometry | undefined;
  const own = (name: string) => (out ??= g.clone()).getAttribute(name);
  // The grown woman's shoes have heels. How far from the middle each foot is, and where a shoe faces the ground.
  const normal = g.getAttribute('normal');
  const shoe = (i: number) => body === 'f' && tint && Math.round(tint.getW(i) * 255) === region('shoes');
  const place = (i: number) => `${from.getX(i)} ${from.getY(i)} ${from.getZ(i)}`;
  const soles = new Set<string>();
  let foot = 0;
  let shoes = 0;
  for (let i = 0; i < from.count; i++) {
    if (!shoe(i)) continue;
    foot += (Math.abs(from.getX(i)) - foot) / ++shoes;
    if (normal.getY(i) < -0.5) soles.add(place(i));
  }
  for (let i = 0; i < from.count; i++) {
    const [x, y, z] = [from.getX(i), from.getY(i), from.getZ(i)];
    // Out to the sides at neck height are shoulders and sleeves, not head or hat.
    if (y > neck && Math.hypot(x, z) <= height * 0.095) {
      // Over the first centimetres the head widens bit by bit, so that the neck is not torn.
      const k = 1 + (HEAD_GROW - 1) * Math.min(1, (y - neck) / (height * 0.04));
      own('position').setXYZ(i, x * k, neck + (y - neck) * k, z * k);
      // Below the nose and in front, a man's hair is his beard.
      const beard = body === 'm' && tint && y < height * 0.915 && z > 0.02;
      if (beard && Math.round(tint.getW(i) * 255) === region('hair'))
        own('tint').setXYZW(i, 0.5, tint.getY(i), tint.getZ(i), region('skin') / 255);
    } else if (z > waist && y >= height * 0.68 && y < height * 0.8 && Math.abs(x) < height * 0.1 && body === 'f') {
      own('position').setZ(i, waist);
    } else if (shoe(i)) {
      // The sole comes down flat under the arch and the heel, and the thin heel becomes as broad as the shoe.
      const heel = y < height * 0.03 && z < -height * 0.03;
      const broad = heel ? Math.sign(x) * (foot + (Math.abs(x) - foot) * 2.5) : x;
      if (heel || soles.has(place(i))) own('position').setXYZ(i, broad, Math.min(y, 0), z);
    }
  }
  return out;
}

export interface Model {
  /** Meshes by name (`m_body_0`, `f_romol_2`, ...) with position, normal, tint, skinIndex, skinWeight. */
  geometries: Map<string, THREE.BufferGeometry>;
  /** Bone matrices: `width` x `rows` RGBA half floats. */
  anim: ArrayBuffer;
  fps: number;
  width: number;
  rows: number;
  clips: Clips;
}

/** Reads people.glb as pipeline/people/build.py writes it. */
export async function loadModel(url = 'assets/people/people.glb'): Promise<Model> {
  return readModel(await new GLTFLoader().loadAsync(url));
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
  for (const body of ['m', 'f'] as const) {
    for (const c of CLIP_NAMES)
      if (!clips[`${body}_${c}`]) throw new Error(`people.glb has no clip ${body}_${c}: build it again`);
    // A garment that is missing would only be noticed when somebody puts it on, in the middle of a frame.
    for (const layer of EITHER)
      if (!geometries.has(`${body}_${layer}_0`)) throw new Error(`people.glb has no ${body}_${layer}: build it again`);
  }
  const bones = new THREE.DataTexture(
    new Uint16Array(model.anim),
    model.width,
    model.rows,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  bones.needsUpdate = true;

  const instances = capacity * PARTS;
  const height = Math.ceil(instances / ROW);
  const pose = data(ROW, height);
  const colours = data(ROW * REGIONS.length, height);
  const uniforms = { uBones: { value: bones }, uPose: { value: pose }, uColours: { value: colours } };
  const depth = new THREE.MeshDepthMaterial();
  patch(material, uniforms, true);
  patch(depth, uniforms, false);

  // A weak phone pays for every bone it reads: past the nearest people one bone for each vertex is enough (the first
  // is the heaviest, and the shader skips weights of zero).
  if (tier === 'low')
    for (const [name, g] of geometries)
      if (!name.endsWith('_0')) {
        const weights = g.getAttribute('skinWeight');
        for (let i = 0; i < weights.count; i++) weights.setXYZW(i, 1, 0, 0, 0);
      }

  // The children's shapes. Made after the weights above, which they take over.
  const all = new Map(geometries);
  for (const body of ['m', 'f'] as const) {
    const grown = geometries.get(`${body}_body_0`);
    if (!grown) continue;
    grown.computeBoundingBox();
    const height = grown.boundingBox!.max.y;
    for (const [name, g] of geometries) {
      const child = name.startsWith(`${body}_`) ? childShape(g, height, body) : undefined;
      if (child) all.set(`child_${name}`, child);
    }
  }

  let V = 0;
  let I = 0;
  for (const g of all.values()) {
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
  const ids = new Map([...all].map(([n, g]) => [n, mesh.addGeometry(g)]));
  const geometry = (name: string, lod: number) => {
    // A garment with nothing to change is the same on a child.
    const id = ids.get(`${name}_${lod}`) ?? ids.get(`${name.replace(/^child_/, '')}_${lod}`);
    if (id === undefined) throw new Error(`people.glb has no mesh ${name}_${lod}`);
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

  return {
    mesh,
    clips,
    /** How long a clip takes at its own pace. */
    seconds: (body: Look['body'], clip: Clip) => clips[`${body}_${clip}`].frames / fps,
    /** Numbers of the last frame, for measuring. */
    stats: { people: 0, drawn: 0, near: 0 },
    add(look: Look, at: Partial<Person> = {}): Person {
      if (people.size === capacity) throw new Error(`the crowd is full: ${capacity} people`);
      const part = (of: string, list: number[]) => {
        const name = look.child ? `child_${of}` : of;
        const id = mesh.addInstance(geometry(name, 2));
        paint(id, list);
        mesh.setVisibleAt(id, false);
        return { id, mesh: name };
      };
      // Under a long garment the body is left out, so it cannot come through the cloth.
      const worn = new Set(look.layers.map((l) => l.name));
      const under = worn.has('chapan') || worn.has('xalat') ? '_coat' : worn.has('koylak') ? '_long' : '';
      const slot: Slot = {
        look,
        position: at.position?.clone() ?? new THREE.Vector3(),
        yaw: at.yaw ?? 0,
        speed: at.speed ?? 0,
        onPhone: at.onPhone ?? false,
        action: at.action,
        // Whoever starts with an action is already in it. The offset keeps neighbours from breathing in step.
        motion: motion((at.action && ACTIONS[at.action].hold) || 'idle', (people.size * 37) % 120),
        lod: -1,
        distance: 0,
        parts: [
          part(
            `${look.body}_body${under}`,
            REGIONS.map((r) => look.colours[r]),
          ),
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
        const lod = lodFor(p.distance, ranges, finest);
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
        const frame = rows(p.motion, clips, p.look.body);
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
