// The lamps of the city as light: thousands of them for the price of one. Those around the player are drawn into two
// small maps seen from above: how much light falls on the ground in each place, and from where it comes on the whole.
// Every material reads them as one more lamp of its own, so that roads shine wet under them,
// walls are lit beside them, and cars and people walk from one light into the next.
import * as THREE from 'three';
import { LIT, shared, type Three } from './shared.ts';

export interface Lamp {
  /** Where the light itself hangs, metres in the world; not the foot of its post. */
  x: number;
  y: number;
  z: number;
  /** How high it hangs above the ground there, metres. */
  height: number;
  /** Linear colour, about 1 at its brightest. */
  colour: readonly [number, number, number];
  /** 1 is a lamp of a wide street. */
  power: number;
  /** How far its light goes on the ground, metres. */
  reach: number;
}

const SIZE = 256;
/** Side of the square around the player that is lit, metres. */
const SPAN = 400;
/** The square follows in steps, whole pixels of its own, so that the light does not swim. */
const STEP = (SPAN / SIZE) * 16;
const MOST = 2048;

const VERTEX = `attribute vec4 lamp; attribute vec4 tint;
uniform vec3 middle; uniform float span;
varying vec3 vAt, vTint, vHead; varying float vHeight;
void main() {
  float reach = tint.w;
  vAt = vec3(position.xy * reach, reach);
  vHeight = lamp.w; vTint = tint.rgb;
  vHead = lamp.xyz - middle;
  gl_Position = vec4((vHead.xz + vAt.xy) / (span * 0.5), 0.0, 1.0);
}`;
// Light on level ground from a lamp hung \`vHeight\` above it, faded out at its reach.
const FRAGMENT = (plain: boolean) => `layout(location = 1) out highp vec4 whence;
varying vec3 vAt, vTint, vHead; varying float vHeight;
void main() {
  float side = dot(vAt.xy, vAt.xy), edge = side / (vAt.z * vAt.z);
  edge = max(1.0 - edge * edge, 0.0);
  float high = max(vHeight, 1.0), far = side + high * high;
  // A street lamp throws its light along the street, not only on its own foot.
  float light = edge * edge * pow(high * high / far, 1.15);
  ${
    plain
      ? '// the weak tier has this map alone: how high the light hangs, weighed by its red\n  gl_FragColor = vec4(vTint * light, vHead.y * vTint.r * light);'
      : 'gl_FragColor = vec4(vTint * light, vHeight * light);'
  }
  whence = vec4(vHead * light, light);
}`;

/** What the materials do with it. */
const HEAD = 'uniform sampler2D lampLight, lampFrom; uniform vec4 lampBox; uniform vec4 lampMiddle;';
const BODY = `
#if defined( RE_Direct )
if (lampBox.w > 0.0) {
  vec3 lampAt = (vec4(geometryPosition, 1.0) * viewMatrix).xyz + cameraPosition;
  vec2 lampUv = (lampAt.xz - lampMiddle.xz) / lampBox.x + 0.5;
  vec2 rim = 1.0 - smoothstep(0.44, 0.5, abs(lampUv - 0.5)); // the maps end here, and the light with them
  vec4 from = texture2D(lampFrom, lampUv);
  if (from.w * rim.x * rim.y > 0.002) {
    vec4 light = texture2D(lampLight, lampUv) * vec4(vec3(rim.x * rim.y), 1.0);
    vec3 way = from.xyz / from.w + lampMiddle.xyz - lampAt;
    float high = light.a / from.w, side = dot(way.xz, way.xz);
    // From the ground's share to that at this height: nearer to the lamp there is more, over it there is none.
    float near = (side + high * high) / max(side + way.y * way.y, 1.5);
    // A lantern shades its light upwards: walls and trees beside it get no more than half as much again as the ground.
    float part = min(near * sqrt(near), 1.5) * smoothstep(-0.4, 2.6, way.y);
    vec3 toLamp = normalize(way);
    float level = high / sqrt(side + high * high);
    directLight.direction = normalize((viewMatrix * vec4(toLamp, 0.0)).xyz);
    directLight.color = light.rgb * lampBox.w * part / max(level, 0.3);
    directLight.visible = true;
    RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    // What the lit street sends back into the shade.
    reflectedLight.indirectDiffuse += light.rgb * lampBox.w * 0.055 * diffuseColor.rgb * exp(-max(high - way.y, 0.0) * 0.09);
  }
}
#endif
`;

const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { count: 2, type: THREE.HalfFloatType, depthBuffer: false });
// Told so, three.js would refuse to hand the picture to its materials (UniformsUtils).
for (const t of target.textures) Object.assign(t, { isRenderTargetTexture: false });
export const lampUniforms = {
  lampLight: { value: shared(target.textures[0]) },
  lampFrom: { value: shared(target.textures[1]) },
  /** Side of the square; how strongly the lamps burn, 0 by day. */
  lampBox: { value: shared(new THREE.Vector4(SPAN, 0, 0, 0)) },
  /** Middle of the square, on the ground. */
  lampMiddle: { value: shared(new THREE.Vector4()) },
};

/**
 * The weak tier's: one look into one map. What faces up takes all of the light, walls three quarters of it, whichever
 * way they look, and what stands over the lamp none; nothing shines back.
 */
const PLAIN = `
if (lampBox.w > 0.0) {
  vec3 lampAt = (vec4(geometryPosition, 1.0) * viewMatrix).xyz + cameraPosition;
  vec2 lampUv = (lampAt.xz - lampMiddle.xz) / lampBox.x;
  float rim = max(abs(lampUv.x), abs(lampUv.y));
  if (rim < 0.5) {
    vec4 light = texture2D(lampLight, lampUv + 0.5);
    float over = lampAt.y - lampMiddle.y - light.a / max(light.r, 1e-4);
    reflectedLight.directDiffuse += light.rgb * diffuseColor.rgb * RECIPROCAL_PI * lampBox.w
      * (0.75 + 0.25 * (vec4(geometryNormal, 0.0) * viewMatrix).y)
      * (1.0 - smoothstep(-3.5, 2.5, over)) * (1.0 - smoothstep(0.44, 0.5, rim));
  }
}
`;

/** Changes three's own shaders, before the first material is compiled. */
export function installLamps({ ShaderChunk, ShaderLib }: Three, plain = false) {
  const chunks = ShaderChunk as unknown as Record<string, string>;
  chunks.lights_pars_begin += `
${HEAD}`;
  chunks.lights_fragment_begin += plain ? PLAIN : BODY;
  for (const name of LIT) Object.assign(ShaderLib[name].uniforms, lampUniforms);
}

export function createLamps(renderer: THREE.WebGLRenderer, plain = false) {
  const sources = new Map<string, readonly Lamp[]>();
  const lamp = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.PlaneGeometry(2, 2).getAttribute('position'));
  quad.setIndex([0, 2, 1, 2, 3, 1]);
  quad.setAttribute('lamp', lamp);
  quad.setAttribute('tint', tint);
  const middle = new THREE.Vector3(Number.NaN);
  const mesh = new THREE.Mesh(
    quad,
    new THREE.ShaderMaterial({
      uniforms: { middle: { value: middle }, span: { value: SPAN } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT(plain),
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.frustumCulled = false;
  const board = new THREE.Scene().add(mesh);
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let stale = true;
  // The maps are lost with the graphics card's memory.
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    stale = true;
    middle.x = Number.NaN;
  });

  return {
    /** The lamps of one source ('street', 'market'): they take the place of what it gave before. */
    set(source: string, lamps: readonly Lamp[]) {
      sources.set(source, lamps);
      stale = true;
    },
    /** Before each frame: draws the maps again when the player has gone on or the lamps have changed. */
    follow(x: number, ground: number, z: number, strength: number) {
      lampUniforms.lampBox.value.w = strength;
      if (strength <= 0 && !Number.isNaN(middle.x)) return; // the first time also by day: the maps must exist
      const [mx, mz] = [Math.round(x / STEP) * STEP, Math.round(z / STEP) * STEP];
      if (!stale && mx === middle.x && mz === middle.z) return;
      stale = false;
      middle.set(mx, ground, mz);
      lampUniforms.lampMiddle.value.set(mx, ground, mz, 0);
      let n = 0;
      for (const list of sources.values())
        for (const l of list) {
          if (n === MOST || Math.max(Math.abs(l.x - mx), Math.abs(l.z - mz)) > SPAN / 2 + l.reach) continue;
          lamp.setXYZW(n, l.x, l.y, l.z, l.height);
          tint.setXYZW(n++, l.colour[0] * l.power, l.colour[1] * l.power, l.colour[2] * l.power, l.reach);
        }
      quad.instanceCount = n;
      lamp.needsUpdate = tint.needsUpdate = true;
      const [to, shadows, colour, alpha] = [
        renderer.getRenderTarget(),
        renderer.shadowMap.needsUpdate,
        renderer.getClearColor(new THREE.Color()),
        renderer.getClearAlpha(),
      ];
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(board, eye);
      renderer.setRenderTarget(to);
      renderer.setClearColor(colour, alpha);
      renderer.shadowMap.needsUpdate = shadows;
    },
  };
}
