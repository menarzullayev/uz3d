// The street fleet: every model, detail level and wheel lives in one BatchedMesh with one texture, so all cars cost one draw call (plus one for shadows).

import { MAX_SEEN } from '@uz3d/core';
import type { Pose } from '@uz3d/core/physics';
import { STREET_PAINTS } from '@uz3d/core/physics/paints';
import { plateFor } from '@uz3d/core/physics/plates';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import cobalt from '../../../../assets/registry/car-cobalt.json' with { type: 'json' };
import street from '../../../../assets/registry/car-fleet.json' with { type: 'json' };
import { SKY } from '../engine/stage.ts';
import { createPlates, type PlateSpot, plateSpot } from './plates.ts';

type Corner = 'fl' | 'fr' | 'rl' | 'rr';
/** Hero files rebuilt under a new name, as their registry entries (pipeline/cars/registry.mjs) name them. */
const RENAMED: Record<string, typeof cobalt> = { cobalt };
export const heroName = (kind: string, big: boolean) =>
  RENAMED[kind]?.files[big ? 'high' : 'low'][0].path.split('/').pop() ?? `hero-${big ? 'high' : 'low'}-${kind}.glb`;
/** What all cars share, under the names of today: the body files, the manifest, the number plates. */
export const fleetName = (what: 'fleet' | 'fleet-far' | 'vehicles' | 'plates', big = true) =>
  street.files[big ? 'high' : 'low']
    .map((f) => f.path.split('/').pop()!)
    .find((f) => f.replace(/(-\d+)*\.\w+$/, '') === what)!;
/** A driver's door, in the car's frame (wheels on the road at y = 0, +z forward, +x left), from pipeline/cars. */
export interface Door {
  /** The line it turns about, x and z. */
  hinge: [number, number];
  /** Its handle while it is shut. */
  handle: [number, number, number];
}
/** How far the door opens, rad. */
export const DOOR_OPEN = 1.15;
/** One entry of vehicles.json, written by pipeline/cars. */
export interface CarInfo {
  name: string;
  /** How often it appears in the street, relative to the others. */
  share: number;
  /** The body takes any colour; taxis, trucks and buses keep their own. */
  paintable: boolean;
  /** Its rear lamps are drawn and light by themselves. */
  lamps?: boolean;
  /** A saloon shows behind its glass. */
  cabin?: boolean;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  wheels: Record<Corner, { at: [number, number, number]; triangles: number }>;
  /** Body triangles: near, mid, far. */
  triangles: number[];
}
const CORNERS: Corner[] = ['fl', 'fr', 'rl', 'rr'],
  NEAR = [32, 95],
  POOL = 28;
const COLOURS = STREET_PAINTS.map((c) => new THREE.Color(c));
const WHITE = new THREE.Color(1, 1, 1),
  NOTHING = new THREE.Matrix4().makeScale(0, 0, 0);

/** What is lit on a car, as its shader reads it. `Night`: its tail lamps light whenever the day has gone. */
export const LampBit = { Tail: 1, Stop: 2, Left: 4, Right: 8, Night: 16 };

/**
 * A saloon behind the glass, drawn and not built: along the eye's ray the seats, head rests, shelf, dashboard and wheel
 * of a car of 4.5 m, and over the belt line the far windows with the day in them.
 */
const SALOON = `
float box_( vec3 o, vec3 d, vec3 c, vec3 h ) {
  vec3 a = ( c - h - o ) / d, b = ( c + h - o ) / d, n = min( a, b ), f = max( a, b );
  float in_ = max( max( n.x, n.y ), n.z ), out_ = min( min( f.x, f.y ), f.z );
  return out_ > max( in_, 0. ) ? max( in_, 0. ) : 1e5;
}
/** A rounded thing, and in \`up\` how much its surface there looks at the roof. */
float ball_( vec3 o, vec3 d, vec3 c, vec3 r, out float up ) {
  vec3 p = ( o - c ) / r, v = d / r;
  float a = dot( v, v ), b = dot( p, v ), q = b * b - a * ( dot( p, p ) - 1. ), t = q < 0. ? -1. : ( -b - sqrt( q ) ) / a;
  up = normalize( ( p + v * t ) / r ).y;
  return t < 0. ? 1e5 : t;
}
#define SEEN( at, half, shade ) { float t_ = box_( o, d, at, half ); if ( t_ < t ) { t = t_; c = shade; } }
#define ROUND( at, radii, shade ) { float up_, t_ = ball_( o, d, at, radii, up_ ); if ( t_ < t ) { t = t_; c = shade * ( 1. + 1.6 * max( up_, 0. ) ); } }
vec3 saloon( vec3 o, vec3 d, out float through ) {
  float t = 1e5; vec3 c = vec3( 0. );
  for ( int side = -1; side < 2; side += 2 ) {
    float x = .37 * float( side );
    ROUND( vec3( x, .78, -.14 ), vec3( .25, .42, .11 ), vec3( .03, .028, .03 ) )
    ROUND( vec3( x, 1.25, -.18 ), vec3( .12, .105, .07 ), vec3( .024 ) )
    ROUND( vec3( x * 1.2, 1.06, -.97 ), vec3( .11, .085, .07 ), vec3( .02 ) )
    ROUND( vec3( x * .9, .8, -.98 ), vec3( .34, .3, .13 ), vec3( .022, .02, .022 ) )
  }
  SEEN( vec3( 0., .98, -1.24 ), vec3( .68, .025, .2 ), vec3( .012 ) )
  SEEN( vec3( 0., .84, .78 ), vec3( .7, .15, .2 ), vec3( .01 ) )
  float wheel = ( .46 - o.z ) / d.z;
  if ( wheel > 0. && wheel < t && abs( length( o.xy + d.xy * wheel - vec2( .37, .97 ) ) - .17 ) < .022 ) { t = wheel; c = vec3( .006 ); }
  through = 0.;
  if ( t < 9e4 ) return c;
  vec3 f = max( ( vec3( -.76, .3, -1.7 ) - o ) / d, ( vec3( .76, 1.46, 1.3 ) - o ) / d );
  float y = o.y + d.y * max( 0., min( min( f.x, f.y ), f.z ) );
  through = smoothstep( 1., 1.08, y ) * ( 1. - smoothstep( 1.39, 1.45, y ) );
  return vec3( .008 );
}
`;

/**
 * Where each model's head lamps are, seen from the front: how far to each side and how high the middle of one is, then
 * half its width and height (m). Read off the drawn models.
 */
const HEADS: Record<string, readonly [number, number, number, number]> = {
  cobalt: [0.64, 0.69, 0.12, 0.11],
  taksi: [0.64, 0.69, 0.12, 0.11],
  gentra: [0.55, 0.66, 0.17, 0.08],
  nexia2: [0.49, 0.68, 0.21, 0.06],
  nexia3: [0.55, 0.71, 0.16, 0.1],
  spark: [0.55, 0.76, 0.1, 0.15],
  matiz: [0.48, 0.7, 0.1, 0.1],
  damas: [0.48, 0.9, 0.17, 0.08],
  labo: [0.47, 0.9, 0.17, 0.08],
  tracker: [0.64, 0.83, 0.15, 0.06],
  onix: [0.58, 0.73, 0.16, 0.07],
  songplus: [0.7, 0.88, 0.16, 0.06],
  chazor: [0.65, 0.81, 0.16, 0.055],
  malibu: [0.65, 0.69, 0.18, 0.06],
  solenne: [0.7, 0.59, 0.2, 0.045],
  transit: [0.71, 1.07, 0.14, 0.11],
  isuzu: [0.77, 0.54, 0.09, 0.055],
  yutong: [0.85, 0.8, 0.22, 0.11],
  man: [0.96, 0.7, 0.16, 0.12],
  citiport: [0.98, 0.53, 0.2, 0.09],
};

/** After the colour is known: dust, the saloon behind the glass, and the lamps. */
const LOOKS = `
float lamp = pictured ? 0. : floor( vSurf.a * 4.25 + .5 );
dust = 0.;
if ( vHas.y > .5 && !pictured && shine > .5 && vBroken < .35 ) {
  float through;
  diffuseColor.rgb = saloon( vBody, normalize( vBody - vEye ) + 1e-5, through ) * ( 1. - through );
  // by night the dashboard and the street light what is inside
  totalEmissiveRadiance += diffuseColor.rgb * 1.2 * uNight;
  totalEmissiveRadiance += vec3( .13, .16, .2 ) * through * ( 1. - .93 * uNight );
}
if ( paint > .5 || shine > .5 ) {
  // thrown up from the road: thick low down and behind the rear wheels, in blotches and specks
  float low_ = 1. - smoothstep( .3, 1., vUp ), back_ = smoothstep( 1.6, 2.2, -vBody.z ) * ( 1. - smoothstep( .9, 1.15, vUp ) );
  float blot = sin( vBody.x * 7. + 2. * sin( vBody.z * 5. ) ) * sin( vBody.z * 6. + vBody.y * 9. );
  float grain = fract( sin( dot( floor( vBody * 70. ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
  dust = uDust * clamp( low_ * ( .8 + .35 * blot + .3 * ( grain - .5 ) ) + .5 * back_, 0., 1. ) * ( paint > .5 ? 1. : .35 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .23, .155, .075 ), dust );
  roughnessFactor = mix( roughnessFactor, .95, dust );
  metalnessFactor *= 1. - dust;
}
int on_ = int( vLamps + .5 );
if ( on_ >= 16 && uNight > .25 ) on_ |= 1;
// head lamps lit from inside: a hot bulb in the middle of each, its reflector's rings round it, dim at the rim
// (the margin behind the nose: a bus's mirrors reach well ahead of its lamps)
if ( ( on_ & 1 ) != 0 && vHas.z > -1.1 ) {
  vec2 q = ( vec2( abs( vBody.x ), vBody.y ) - vHead.xy ) / vHead.zw;
  float r = dot( q, q );
  if ( r < 1. ) totalEmissiveRadiance += vec3( 1., .84, .58 ) * ( 1. - smoothstep( .55, 1., r ) ) * ( .2 * ( .75 + .25 * cos( 14. * sqrt( r ) ) ) + .9 * exp( -7. * r ) ) * mix( 1.2, 4.5, uNight );
}
if ( vHas.x > .5 ) {
  // the drawn colour is brightest in the middle of a lamp, and so is its light
  float core = .4 + 2. * diffuseColor.r;
  if ( lamp == 2. ) totalEmissiveRadiance += vec3( 1., 0., .004 ) * core * ( ( on_ & 2 ) != 0 ? mix( 2.6, 4.5, uNight ) : ( on_ & 1 ) != 0 ? .8 * uNight : 0. );
  if ( lamp == 3. && ( on_ & ( vBody.x > 0. ? 4 : 8 ) ) != 0 ) totalEmissiveRadiance += vec3( 1., .22, 0. ) * core * mix( 1.4, 2., uNight );
} else if ( lamp > 1.5 ) totalEmissiveRadiance += diffuseColor.rgb * .35;
`;

/**
 * Starts fetching everything the fleet is made of; `hero` names the car whose fine version is wanted at once. big =
 * computer: finer player cars, larger texture, a real clear coat.
 */
export function fetchFleet(renderer: THREE.WebGLRenderer, big: boolean, hero?: string, base = 'assets/cars/') {
  const manager = new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const fine = (kind: string) => loader.loadAsync(`${base}${heroName(kind, big)}`);
  const first = hero ? { kind: hero, file: fine(hero) } : undefined;
  first?.file.catch(() => {}); // told when the car is put in place
  const all = Promise.all([
    fetch(base + fleetName('vehicles')).then((r) => r.json()) as Promise<Record<string, CarInfo>>,
    // every car's far level, so that driving waits for little more than the player's own car; `rest` has the others
    loader.loadAsync(base + fleetName('fleet-far')),
    manager.loadAsync(base + fleetName('plates', big)),
  ]).finally(() => manager.dispose());
  return { big, all, fine, first, rest: () => loader.loadAsync(base + fleetName('fleet')) };
}

/** The meshes of a car file by their names. */
function named(file: { scene: THREE.Object3D }) {
  const meshes = new Map<string, THREE.BufferGeometry>();
  file.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.set(o.name, o.geometry);
  });
  return meshes;
}

/** The worst of the four sides as the level others are told: 0 whole, 1 scratched, 2 dented, 3 wrecked. */
export function damageLevel(damage: readonly number[]) {
  const worst = Math.max(...damage);
  return worst < 0.05 ? 0 : worst < 0.35 ? 1 : worst < 0.7 ? 2 : 3;
}

export async function loadFleet(
  renderer: THREE.WebGLRenderer,
  big: boolean,
  count: number,
  files = fetchFleet(renderer, big),
  /** How much of the night has come, `day.dark`. */
  dark: { value: number } = { value: 0 },
) {
  const [info, gltf, map] = await files.all;
  map.anisotropy = 4;
  const meshes = named(gltf);
  // Until `more` brings them, every level of a car is its far one and its separate wheels are a triangle of nothing.
  const none = meshes.values().next().value!.clone().setIndex([0, 0, 0]);
  let V = 0,
    I = 0;
  for (const g of [...meshes.values(), none]) {
    V += g.attributes.position.count;
    I += g.index!.count;
  }
  const ROOM = big ? [90000, 190000] : [32000, 64000]; // space for one finely detailed car, exchanged when the player changes cars
  // The strong tiers reflect the scene's own sky (`scene.environment`); the weak one has none and keeps a picture here.
  const look = { map, vertexColors: true, ...(big ? {} : { envMap: sky(renderer), envMapIntensity: 1 }) },
    material: THREE.MeshStandardMaterial = big
      ? new THREE.MeshPhysicalMaterial({ ...look, clearcoat: 1, clearcoatRoughness: 0.05 })
      : new THREE.MeshStandardMaterial(look);
  // Alpha of the texture or of the vertex colour says where the paint is; only there the car colour applies.
  // _surf: roughness, metalness, glass, light (1 head, 2 tail, 3 turn, times 60). 255 in the last one marks a textured car, whose glass is guessed.
  // Crash damage. The player's own car: which instance, how much at the front, rear, left and right, half its size. The
  // others': a level for the whole car, carried with their colour, and the sizes of every model.
  // shortcut: dents do not turn the normals; bend them when it shows.
  const hurt = {
    uHurt: { value: -1 },
    uDamage: { value: new THREE.Vector4() },
    uHalf: { value: new THREE.Vector3(1, 1, 2) },
    /** The player's model's number plates: height and distance from the middle of the front one, then of the rear. */
    uPlate: { value: new THREE.Vector4() },
    /** The same two for every model, in the order of `kinds`. */
    uHalves: { value: [] as THREE.Vector3[] },
    uPlates: { value: [] as THREE.Vector4[] },
    /** Seen from inside, the player's own car is drawn no higher than this. */
    uCut: { value: 1000 },
    uNight: dark,
    /** How dusty paint and glass are, 0..1. */
    uDust: { value: 0.7 },
    /** The player's model, in the order of `kinds`, and its lit lamps: the bits of `LampBit`. */
    uOwnKind: { value: 0 },
    uOwnLamps: { value: 0 },
    /** For every model: whether its rear lamps light as drawn, and whether a saloon shows behind its glass. */
    uHas: { value: [] as THREE.Vector2[] },
    /** `HEADS` for every model. */
    uHeads: { value: [] as THREE.Vector4[] },
    /** The player's driver door: the hinge's x and z and the angle, 0 shut. Its points bear 20 in `_surf.a` (model.mjs). */
    uDoor: { value: new THREE.Vector3() },
  };
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, hurt);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        if ( doorPoint_() ) objectNormal.xz = swung_( objectNormal.xz );`,
      )
      .replace(
        '#include <batching_pars_vertex>',
        `#include <batching_pars_vertex>
        attribute vec4 _surf; uniform int uHurt; uniform vec3 uDoor;
        bool doorPoint_() {
          return uDoor.z != 0. && int( getIndirectIndex( gl_DrawID ) ) == uHurt && mod( floor( _surf.a * 255. + .5 ), 60. ) == 20.;
        }
        vec2 swung_( vec2 p ) { float c = cos( uDoor.z ), s = sin( uDoor.z ); return vec2( c * p.x + s * p.y, c * p.y - s * p.x ); }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vHurt = 0.; vBroken = 0.; vBody = position; vCut = -1.;
        bool own_ = int( getIndirectIndex( gl_DrawID ) ) == uHurt;
        if ( own_ ) vCut = position.y - uCut;
        // others: the colour's fourth number is 1 + damage level + 4 * model + 1024 * lamp bits
        int code_ = int( battered - .5 ), car_ = code_ % 1024, level_ = car_ % 4, kind_ = own_ ? uOwnKind : car_ / 4;
        vLamps = float( own_ ? uOwnLamps : code_ / 1024 );
        vHas = vec3( uHas[ kind_ ], position.z - ( own_ ? uHalf.z : uHalves[ kind_ ].z ) );
        vHead = uHeads[ kind_ ];
        if ( doorPoint_() ) {
          transformed.xz = uDoor.xy + swung_( transformed.xz - uDoor.xy );
          vHas.y = 0.; // no drawn saloon behind the glass of a door that stands open
        }
        mat4 world_ = modelMatrix * batchingMatrix;
        vEye = transpose( mat3( world_ ) ) * ( cameraPosition - world_[ 3 ].xyz );
        if ( own_ || level_ > 0 ) {
          vec4 damage = own_ ? uDamage : vec4( float( level_ ) / 3. );
          vec3 size_ = own_ ? uHalf : uHalves[ kind_ ];
          vec4 plates_ = own_ ? uPlate : uPlates[ kind_ ];
          // how deep in a crumpled end or side the point is
          vec4 in_ = damage * vec4(
            smoothstep( size_.z - .8, size_.z, position.z ), smoothstep( size_.z - .8, size_.z, -position.z ),
            smoothstep( size_.x - .4, size_.x, position.x ), smoothstep( size_.x - .4, size_.x, -position.x ) );
          // the body behind a number plate stays whole: the plate is a mesh of its own and would hang in the air
          vec2 plate = position.z > 0. ? plates_.xy : plates_.zw;
          in_.xy *= max( max( smoothstep( .3, .42, abs( position.x ) ), smoothstep( .09, .2, abs( position.y - plate.x ) ) ),
            smoothstep( .15, .3, abs( abs( position.z ) - plate.y ) ) );
          float fold = .55 + .45 * sin( position.x * 9. + position.y * 13. ) * sin( position.z * 11. + position.y * 7. );
          transformed.z += ( in_.y - in_.x ) * .28 * fold;
          transformed.x += ( in_.w - in_.z ) * .16 * fold;
          vHurt = max( max( in_.x, in_.y ), max( in_.z, in_.w ) );
          // glass breaks all over the half of the car that was hit, not only at its very edge
          vec4 half_ = damage * vec4( step( 0., position.z ), step( position.z, 0. ), step( 0., position.x ), step( position.x, 0. ) );
          vBroken = max( max( half_.x, half_.y ), max( half_.z, half_.w ) );
        }`,
      )
      .replace(
        '#include <color_pars_vertex>',
        '#include <color_pars_vertex>\nvarying vec4 vSurf; varying vec3 vPaint; varying float vUp;\nuniform vec4 uDamage; uniform vec3 uHalf; uniform vec4 uPlate; uniform float uCut; varying float vCut, vHurt, vBroken; varying vec3 vBody; float battered;\n' +
          'uniform int uOwnKind, uOwnLamps; varying float vLamps; varying vec3 vHas, vEye; varying vec4 vHead;\n' +
          `uniform vec4 uHeads[ ${kinds.length} ]; uniform vec3 uHalves[ ${kinds.length} ]; uniform vec4 uPlates[ ${kinds.length} ]; uniform vec2 uHas[ ${kinds.length} ];`,
      )
      .replace(
        '#include <color_vertex>',
        'vColor = vec4( pow( color.rgb, vec3( 2.2 ) ), color.a ); vec4 tint_ = getBatchingColor( getIndirectIndex( gl_DrawID ) ); vPaint = tint_.rgb; battered = tint_.a; vUp = position.y; vSurf = _surf;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <color_pars_fragment>',
        '#include <color_pars_fragment>\nvarying vec4 vSurf; varying vec3 vPaint; varying float vUp; float paint;\nvarying float vCut, vHurt, vBroken; varying vec3 vBody;\n' +
          'uniform float uNight, uDust; varying float vLamps; varying vec3 vHas, vEye; varying vec4 vHead; float dust;\n' +
          SALOON,
      )
      .replace(
        '#include <color_fragment>',
        `// compiled in only while somebody sits inside: a discard costs a phone its early depth test
        #ifdef CUT
        if ( vCut > 0. ) discard;
        #endif
        paint = diffuseColor.a * vColor.a; diffuseColor.rgb *= vColor.rgb * mix( vec3( 1. ), vPaint, paint ); diffuseColor.a = 1.;
        // only a dented car pays for its scars, and below for its cracks: every other pixel skips them
        if ( vHurt > 0. ) {
          float scar = sin( vBody.x * 23. + 2. * sin( vBody.y * 31. ) ) * sin( vBody.z * 19. + vBody.y * 29. );
          diffuseColor.rgb *= 1. - vHurt * ( .15 + .35 * step( .7, scar ) );
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'bool pictured = vSurf.a > .9; float shine = pictured ? smoothstep( .62, .72, vUp ) * ( 1. - smoothstep( .05, .2, dot( diffuseColor.rgb, vec3( .33 ) ) ) ) : vSurf.b; float roughnessFactor = mix( mix( vSurf.r, .06, shine ), .28, paint ); if ( vBroken > .35 && shine > 0. ) { vec2 hole = vec2( vBody.x + ( abs( vBody.x ) > .65 ? vBody.z : 0. ) - .2, vBody.y - 1.15 ); float far_ = length( hole ), turn = atan( hole.y, hole.x ); float spokes = step( abs( fract( turn * 1.75 + .11 * sin( far_ * 37. ) + .06 * sin( far_ * 89. ) ) - .5 ) * far_, .016 ); float rings = step( abs( fract( far_ * 6. + .18 * sin( turn * 11. ) ) - .5 ), .06 ) * step( far_, .42 ); float crack = shine * max( spokes, rings ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .5 ), crack ); roughnessFactor = mix( roughnessFactor, .7, crack ); }',
      )
      .replace(
        '#include <metalnessmap_fragment>',
        'float metalnessFactor = mix( vSurf.g, .45 * ( 1. - smoothstep( .45, .8, dot( vPaint, vec3( .33 ) ) ) ), paint );',
      )
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${LOOKS}`)
      .replace(
        '#include <lights_physical_fragment>',
        // lacquer on the paint where the dust leaves it, and the glass face of a lamp
        '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= lamp > 1.5 && vHas.x > .5 ? 1. : paint * ( 1. - dust );\n#endif',
      );
  };
  const mesh = new THREE.BatchedMesh(count + 1 + (POOL + 1) * 4 + MAX_SEEN * 5, V + ROOM[0], I + ROOM[1], material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.sortObjects = false;
  mesh.frustumCulled = false;
  mesh.name = 'park';
  const id = new Map([...meshes].map(([n, g]) => [n, mesh.addGeometry(g)])),
    kinds = Object.keys(info),
    total = kinds.reduce((a, k) => a + info[k].share, 0),
    empty = mesh.addGeometry(none);
  for (const k of kinds) {
    for (const n of ['0', '1']) id.set(`${k}_${n}`, id.get(`${k}_2`)!);
    for (const c of CORNERS) id.set(`${k}_${c}`, empty);
  }
  // Deterministic choice, so every run and every device shows the same street.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    pick = () => {
      let r = rnd() * total;
      for (const k of kinds) if ((r -= info[k].share) <= 0) return k;
      return kinds[0];
    };
  const colour = (k: string) =>
    !info[k].paintable
      ? WHITE
      : k === 'damas' || k === 'labo'
        ? COLOURS[Math.floor(rnd() * 60) % 60]
        : COLOURS[Math.floor(rnd() * COLOURS.length)];
  const cars = Array.from({ length: count }, () => {
    const k = pick(),
      i = mesh.addInstance(id.get(`${k}_2`)!),
      { r, g, b } = colour(k);
    // Its lamps come on with the night.
    mesh.setColorAt(i, new THREE.Vector4(r, g, b, 1 + 4 * kinds.indexOf(k) + 1024 * LampBit.Night));
    return { k, i, lod: 2, spin: 0, x: 0, z: 0 };
  });
  const pool = Array.from({ length: (POOL + 1) * 4 }, () => {
      const i = mesh.addInstance(id.get(`${kinds[0]}_fl`)!);
      mesh.setVisibleAt(i, false);
      mesh.setColorAt(i, WHITE);
      return i;
    }),
    size = new Float32Array(count * 3);
  cars.forEach((c, n) => size.set([info[c.k].width / 2, info[c.k].height, info[c.k].length / 2], n * 3));
  const M = new THREE.Matrix4(),
    B = new THREE.Matrix4(),
    R = new THREE.Matrix4(),
    S = new THREE.Matrix4(),
    O = new THREE.Vector3();
  let used = 0;
  const wheel = (
    slot: number,
    k: string,
    c: Corner | `h${Corner}`,
    body: THREE.Matrix4,
    spin: number,
    steer: number,
    lift: number,
  ) => {
    const w = info[k].wheels[c.slice(-2) as Corner],
      i = pool[slot];
    mesh.setGeometryIdAt(i, id.get(`${k}_${c}`)!);
    M.makeTranslation(w.at[0], w.at[1] + lift, w.at[2])
      .multiply(S.makeRotationY(steer))
      .multiply(R.makeRotationX(spin))
      .premultiply(body);
    mesh.setMatrixAt(i, M);
  };
  // A soft dark spot under every car: without it cars seem to float.
  const spot = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: shade(), transparent: true, depthWrite: false, toneMapped: false }),
    count + 1 + MAX_SEEN,
  );
  spot.frustumCulled = false;
  spot.renderOrder = 1;
  spot.count = count;
  mesh.add(spot);
  // Each near car's own number. Models without findable plates keep the painted one.
  // found on the near bodies, so only `more` fills it
  const spots = new Map<string, ReturnType<typeof plateSpot>>(),
    plates = createPlates(POOL + 1 + MAX_SEEN);
  mesh.add(plates.mesh);
  const numbers = cars.map((_, n) => plateFor(1_000_000 + n));
  let ownPlate = plateFor(0),
    theirs: [text: string, at: THREE.Matrix4, spot: PlateSpot, away: number][] = [];
  let stills = 0;
  const under = (n: number, k: string, body: THREE.Matrix4) => {
    spot.setMatrixAt(
      n,
      M.copy(body)
        .multiply(S.makeScale(info[k].width * 1.42, 1, info[k].length * 1.2))
        .multiply(R.makeTranslation(0, 0.035, 0)),
    );
  };
  let mine = -1,
    mineKind = 'cobalt',
    mineFine = '',
    fineIds: number[] = [],
    wanted = '';
  const doors = new Map<string, Door>();
  /** Fetches the fine version of one car and puts it in place of the previous one. */
  const fetchFine = async (kind: string) => {
    wanted = kind;
    if (id.has(`${kind}_h`)) return true;
    const early = files.first?.kind === kind ? files.first.file : undefined;
    files.first = undefined;
    const g = await (early ?? files.fine(kind)),
      list: [string, THREE.BufferGeometry][] = [];
    g.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) list.push([o.name, o.geometry]);
      if (o.userData.door) doors.set(kind, o.userData.door as Door);
    });
    if (wanted !== kind) return false;
    for (const [n, i] of [...id]) if (fineIds.includes(i)) id.delete(n);
    for (const i of fineIds) mesh.deleteGeometry(i);
    if (fineIds.length) mesh.optimize();
    fineIds = list.map(([n, q]) => {
      const i = mesh.addGeometry(q);
      id.set(n, i);
      q.dispose();
      return i;
    });
    return true;
  };
  // Everybody else the server shows: a body and four wheels each, made when first needed, so that a page without a
  // server (the showroom) keeps the room for itself.
  const guests: { body: number; wheels: number[] }[] = [];
  const guest = () => {
    const [body, ...wheels] = [0, 1, 2, 3, 4].map(() => {
      const i = mesh.addInstance(id.get(`${kinds[0]}_2`)!);
      mesh.setColorAt(i, WHITE);
      return i;
    });
    return { body, wheels };
  };
  let shownGuests = 0;
  const paints = new THREE.Color(),
    tint = new THREE.Vector4();
  /** Height and distance from the middle of the front number plate, then of the rear: a model without is dented all over. */
  const platesOf = (kind: string) => {
    const at = spots.get(kind);
    return [at?.frontY ?? -1e3, at?.front ?? 0, at?.backY ?? -1e3, at?.back ?? 0] as const;
  };
  hurt.uHas.value = kinds.map((k) => new THREE.Vector2(+!!info[k].lamps, +!!info[k].cabin));
  hurt.uHeads.value = kinds.map(
    (k) => new THREE.Vector4(...(HEADS[k] ?? [info[k].width / 2 - 0.22, 0.42 * info[k].height, 0.12, 0.08])),
  );
  hurt.uHalves.value = kinds.map((k) => new THREE.Vector3(info[k].width / 2, info[k].height, info[k].length / 2));
  const platesKnown = () => {
    hurt.uPlates.value = kinds.map((k) => new THREE.Vector4(...platesOf(k)));
  };
  platesKnown();
  let whole: Promise<void> | undefined;
  const bringRest = async () => {
    const near = named(await files.rest()),
      list = [...near].filter(([n]) => !n.endsWith('_2'));
    for (const [, g] of list) {
      V += g.attributes.position.count;
      I += g.index!.count;
    }
    mesh.setGeometrySize(V + ROOM[0], I + ROOM[1]);
    for (const [n, g] of list) id.set(n, mesh.addGeometry(g));
    for (const k of kinds) spots.set(k, plateSpot(near.get(`${k}_0`)!, info[k].height));
    platesKnown();
    // each car takes its own level the next time it is drawn
    for (const c of cars) c.lod = -1;
    if (mine >= 0 && !mineFine) mesh.setGeometryIdAt(mine, id.get(`${mineKind}_0`)!);
  };
  return {
    mesh,
    info,
    kinds,
    size,
    /** Moves the traffic (16 numbers per car) and picks the detail level by distance. */
    update(traffic: Float32Array, eye: { x: number; y: number; z: number }, far: number) {
      const before = used;
      used = 0;
      plates.begin();
      // The player's own first: it is in the middle of the screen and must not be the one left out in a crowd.
      const own = spots.get(mineKind);
      if (mine >= 0 && own) plates.add(ownPlate, mesh.getMatrixAt(mine, M), own);
      for (const [n, c] of cars.entries()) {
        const o = n * 16,
          x = traffic[o + 12],
          z = traffic[o + 14],
          d = Math.hypot(x - eye.x, z - eye.z, eye.y);
        const lod = d < NEAR[0] && used < POOL ? 0 : d < NEAR[1] ? 1 : 2;
        const step = Math.hypot(x - c.x, z - c.z);
        c.x = x;
        c.z = z;
        if (step < 3) c.spin += step / info[c.k].wheelRadius;
        const show = d < far;
        if (mesh.getVisibleAt(c.i) !== show) mesh.setVisibleAt(c.i, show);
        if (!show) {
          spot.setMatrixAt(n, NOTHING);
          continue;
        }
        if (lod !== c.lod) {
          mesh.setGeometryIdAt(c.i, id.get(`${c.k}_${lod}`)!);
          c.lod = lod;
        }
        B.fromArray(traffic, o);
        mesh.setMatrixAt(c.i, B);
        if (d < 220) under(n, c.k, B);
        else spot.setMatrixAt(n, NOTHING);
        if (lod === 0) {
          CORNERS.forEach((w, i) => {
            wheel(used * 4 + i, c.k, w, B, c.spin, 0, 0);
            if (used >= before) mesh.setVisibleAt(pool[used * 4 + i], true);
          });
          used++;
          const at = spots.get(c.k);
          if (at) plates.add(numbers[n], B, at);
        }
      }
      // The others as their last call to `guests` left them.
      for (const [text, at, spot] of theirs) plates.add(text, at, spot);
      plates.end();
      for (let k = used; k < before; k++) for (let i = 0; i < 4; i++) mesh.setVisibleAt(pool[k * 4 + i], false);
      spot.instanceMatrix.needsUpdate = true;
    },
    /** Brings the near levels and the wheels of every car: for when the game runs, and only once. */
    more: () => (whole ??= bringRest()),
    /** Weak tier: renders the surroundings once and uses them as the reflection on paint and glass. */
    reflect(scene: THREE.Scene, x: number, z: number) {
      if (!material.envMap) return;
      const shown = mesh.visible;
      mesh.visible = false;
      const p = new THREE.PMREMGenerator(renderer),
        t = p.fromScene(scene, 0, 0.5, 1500, { position: new THREE.Vector3(x, 1.4, z) }).texture;
      p.dispose();
      mesh.visible = shown;
      if (material.envMap !== look.envMap) material.envMap?.dispose();
      material.envMap = t;
    },
    /** The player's car: shown at once in the street version, replaced by the fine one as soon as it has arrived. */
    async player(kind: string, paint: number) {
      if (!info[kind]) throw new Error(`unknown vehicle: ${kind}`);
      const put = () => {
        mineFine = id.has(`${kind}_h`) ? 'h' : '';
        mineKind = kind;
        const body = id.get(`${kind}_${mineFine || 0}`)!;
        if (mine < 0) {
          mine = mesh.addInstance(body);
          spot.count = Math.max(spot.count, count + 1);
          for (let i = 0; i < 4; i++) mesh.setVisibleAt(pool[POOL * 4 + i], true);
        }
        mesh.setGeometryIdAt(mine, body);
        mesh.setColorAt(mine, info[kind].paintable ? new THREE.Color(paint) : WHITE);
      };
      if (mine >= 0) mesh.setGeometryIdAt(mine, id.get(`${kind}_0`)!);
      CORNERS.forEach((c, i) => mesh.setGeometryIdAt(pool[POOL * 4 + i], id.get(`${kind}_${c}`)!));
      mineKind = kind;
      mineFine = '';
      if (mine < 0) put();
      else mesh.setColorAt(mine, info[kind].paintable ? new THREE.Color(paint) : WHITE);
      if ((await fetchFine(kind)) && mineKind === kind) put();
    },
    drive(p: Pose, ground: number) {
      if (mine < 0) return;
      B.compose(O.set(...p.p), new THREE.Quaternion(...p.q), new THREE.Vector3(1, 1, 1)).multiply(
        S.makeTranslation(0, -ground, 0),
      );
      mesh.setMatrixAt(mine, B);
      under(count, mineKind, B);
      hurt.uHurt.value = mine;
      hurt.uOwnKind.value = kinds.indexOf(mineKind);
      hurt.uDamage.value.set(...p.damage);
      hurt.uHalf.value.set(info[mineKind].width / 2, info[mineKind].height, info[mineKind].length / 2);
      hurt.uPlate.value.copy(hurt.uPlates.value[kinds.indexOf(mineKind)]);
      CORNERS.forEach((c, i) =>
        wheel(POOL * 4 + i, mineKind, `${mineFine}${c}` as Corner, B, p.spin, i < 2 ? p.steer : 0, -p.susp[i]),
      );
    },
    /** How dusty the street's paint and glass are, 0..1. */
    dust(amount: number) {
      hurt.uDust.value = amount;
    },
    /** The lit lamps of the player's car: the bits of `LampBit`. */
    lamps(bits: number) {
      hurt.uOwnLamps.value = bits;
    },
    /** The driver's door of the player's car as it is drawn: none while only the street version is there. */
    door: (): Door | undefined => (mineFine ? doors.get(mineKind) : undefined),
    /** Opens it, 0 shut to 1 open. */
    swing(open: number) {
      const door = mineFine ? doors.get(mineKind) : undefined;
      if (!door) hurt.uDoor.value.z = 0;
      else hurt.uDoor.value.set(door.hinge[0], door.hinge[1], -open * DOOR_OPEN);
    },
    /**
     * Leaves out the player's own car above this height, for the view from the driver's seat: the pillars, the roof
     * and what stands on it are the cockpit's to draw. Without a height the car is whole.
     */
    cut(y?: number) {
      if (y !== undefined) hurt.uCut.value = y;
      material.defines ??= {};
      if ((y !== undefined) === 'CUT' in material.defines) return;
      if (y === undefined) delete material.defines.CUT;
      else material.defines.CUT = '';
      material.needsUpdate = true;
    },
    /** Draws the cars of everybody else. Matrices have the wheels on the road at y = 0, as the models do. */
    guests(
      list: readonly {
        kind: string;
        at: THREE.Matrix4;
        paint?: number;
        plate: string;
        spin: number;
        steer: number;
        /** 0..3, see `damageLevel`. */
        damage?: number;
        /** Its lit lamps, the bits of `LampBit`. */
        bits?: number;
      }[],
      eye: { x: number; y: number; z: number },
      far: number,
    ) {
      const n = Math.min(list.length, MAX_SEEN);
      // Their shadows lie after the traffic's and the player's; a slot never written would show at the city's middle.
      if (n && spot.count < count + 1 + MAX_SEEN) {
        for (let i = count + (mine < 0 ? 0 : 1); i < count + 1 + MAX_SEEN; i++) spot.setMatrixAt(i, NOTHING);
        spot.count = count + 1 + MAX_SEEN;
      }
      theirs = [];
      for (let g = 0; g < Math.max(n, shownGuests); g++) {
        const { body, wheels } = (guests[g] ??= guest()),
          car = g < n ? list[g] : undefined,
          d = car ? Math.hypot(car.at.elements[12] - eye.x, car.at.elements[14] - eye.z) : 0,
          show = !!car && d < far,
          lod = d < NEAR[0] ? 0 : d < NEAR[1] ? 1 : 2;
        mesh.setVisibleAt(body, show);
        for (const w of wheels) mesh.setVisibleAt(w, show && lod === 0);
        if (!show) {
          spot.setMatrixAt(count + 1 + g, NOTHING);
          continue;
        }
        mesh.setGeometryIdAt(body, id.get(`${car.kind}_${lod}`)!);
        const { r, g: green, b } = info[car.kind].paintable ? paints.set(car.paint ?? 0xf3f3f0) : WHITE;
        const code = 1 + (car.damage ?? 0) + 4 * kinds.indexOf(car.kind) + 1024 * (car.bits ?? 0);
        mesh.setColorAt(body, tint.set(r, green, b, code));
        mesh.setMatrixAt(body, car.at);
        under(count + 1 + g, car.kind, car.at);
        const at = spots.get(car.kind);
        if (lod === 0 && at) theirs.push([car.plate, car.at, at, d]);
        if (lod === 0)
          CORNERS.forEach((c, i) => {
            const w = info[car.kind].wheels[c];
            mesh.setGeometryIdAt(wheels[i], id.get(`${car.kind}_${c}`)!);
            M.makeTranslation(...w.at)
              .multiply(S.makeRotationY(i < 2 ? car.steer : 0))
              .multiply(R.makeRotationX(car.spin))
              .premultiply(car.at);
            mesh.setMatrixAt(wheels[i], M);
          });
      }
      // Nearest first: in a crowd there are not numbers for all, and the far ones are the ones to go without.
      theirs.sort((a, b) => a[3] - b[3]);
      shownGuests = n;
      spot.instanceMatrix.needsUpdate = true;
    },
    /** Which vehicle the painted car `n` of the traffic is. */
    kindOf: (n: number) => cars[n].k,
    /** The number on the player's own car. */
    plate(text: string) {
      ownPlate = text;
    },
    /** Where the player's own car is drawn, wheels on the road at y = 0; undefined before there is one. */
    own(out: THREE.Matrix4) {
      if (mine < 0) return undefined;
      mesh.getMatrixAt(mine, out);
      return mineKind;
    },
    /** One still car for the showroom; `fine` swaps the near version for the detailed one. */
    still(kind: string, lod: number, at: THREE.Matrix4, paint: number) {
      const i = mesh.addInstance(id.get(`${kind}_${lod}`)!);
      under(stills++, kind, at);
      spot.count = stills;
      spot.instanceMatrix.needsUpdate = true;
      mesh.setMatrixAt(i, at);
      // a showroom car is washed, and shows its marker lamps
      hurt.uDust.value = 0;
      const { r, g, b } = info[kind].paintable ? new THREE.Color(paint) : WHITE;
      mesh.setColorAt(i, new THREE.Vector4(r, g, b, 1 + 4 * kinds.indexOf(kind) + 1024 * LampBit.Tail));
      const w: number[] = [];
      if (lod === 0)
        for (const c of CORNERS) {
          const n = mesh.addInstance(id.get(`${kind}_${c}`)!);
          mesh.setColorAt(n, WHITE);
          mesh.setMatrixAt(n, new THREE.Matrix4().makeTranslation(...info[kind].wheels[c].at).premultiply(at));
          w.push(n);
        }
      const set = (h: string) => {
        mesh.setGeometryIdAt(i, id.get(`${kind}_${h || lod}`)!);
        w.forEach((n, q) => mesh.setGeometryIdAt(n, id.get(`${kind}_${h}${CORNERS[q]}`)!));
      };
      return {
        plain: () => set(''),
        fine: async () => {
          if ((await fetchFine(kind)) && id.has(`${kind}_h`)) set('h');
        },
      };
    },
  };
}
export type Fleet = Awaited<ReturnType<typeof loadFleet>>;

/** A small gradient sky for reflections: bright horizon, blue top, warm ground. */
export function sky(renderer: THREE.WebGLRenderer) {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 128;
  const x = c.getContext('2d')!,
    g = x.createLinearGradient(0, 0, 0, 128),
    css = (v: number[], k = 1) => `rgb(${v.map((a) => Math.round(Math.min(1, a * k) ** (1 / 2.2) * 255)).join()})`;
  g.addColorStop(0, css([0.2, 0.42, 0.78]));
  g.addColorStop(0.42, css([...SKY], 1.25));
  g.addColorStop(0.5, css([1, 0.98, 0.93]));
  g.addColorStop(0.53, css([0.24, 0.23, 0.2]));
  g.addColorStop(1, css([0.12, 0.115, 0.1]));
  x.fillStyle = g;
  x.fillRect(0, 0, 8, 128);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  const p = new THREE.PMREMGenerator(renderer),
    r = p.fromEquirectangular(t).texture;
  p.dispose();
  t.dispose();
  return r;
}

function shade() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const x = c.getContext('2d')!;
  x.filter = 'blur(7px)';
  x.fillStyle = 'rgba(0,0,0,.78)';
  x.beginPath();
  x.roundRect(13, 16, 38, 96, 9);
  x.fill();
  return new THREE.CanvasTexture(c);
}
