// The strong tiers draw the city into a picture of real light first, and make of it what the screen shows: corners
// grow dark, what shines glows, haze takes the colour of the sun, and the film (grade.ts) comes last.
import * as THREE from 'three';
import { FILM } from './grade.ts';

export interface Effects {
  /** Samples of the corners' shadow, and the part of the screen's width it is worked out at. */
  corners: number;
  share: number;
  /** The most pixels the picture is drawn with. */
  pixels: number;
}

/**
 * A team's own work on the city's light, before the glow and the film. It gets the picture, with its depth, and `draw`,
 * which fills a picture of the lens' own with one pass, and gives back the picture to go on from.
 */
export interface Lens {
  through(
    city: THREE.WebGLRenderTarget,
    draw: (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => void,
    camera: THREE.PerspectiveCamera,
  ): THREE.WebGLRenderTarget;
  /** How strongly what shines glows; 1 is as in the city. */
  glow: number;
}

/** Of a pass: one triangle over the whole picture. */
export const WHOLE = `varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const LEVELS = 6;

const DEPTH = `uniform sampler2D depth; uniform mat4 back;
vec3 place(vec2 uv) {
  vec4 p = back * vec4(vec3(uv, textureLod(depth, uv, 0.0).r) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}`;

/** Corners: how much of what stands around a point keeps the sky from it. */
const corners = (samples: number) => `varying vec2 vUv;
uniform vec2 size; uniform float scale;
${DEPTH}
float turn(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 at = place(vUv);
  if (at.z < -160.0) { gl_FragColor = vec4(1.0); return; }
  vec2 one = 1.0 / size;
  vec3 r = place(vUv + vec2(one.x, 0.0)) - at, l = at - place(vUv - vec2(one.x, 0.0));
  vec3 u = place(vUv + vec2(0.0, one.y)) - at, d = at - place(vUv - vec2(0.0, one.y));
  vec3 normal = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float reach = 0.9 + 0.012 * -at.z;
  float wide = min(reach * scale / -at.z, 0.18);
  float angle = turn(gl_FragCoord.xy) * 6.2831853, sum = 0.0;
  for (int i = 0; i < ${samples}; i++) {
    float far = (float(i) + 0.5) / ${samples}.0, a = angle + float(i) * 2.3999632;
    vec3 way = place(vUv + vec2(cos(a), sin(a)) * far * wide * vec2(size.y / size.x, 1.0)) - at;
    float near = dot(way, way);
    // What is farther than the reach stands before the point, not around it.
    sum += max(0.0, dot(way, normal) - 0.02 - 0.0015 * -at.z) / (near + 0.02) * max(0.0, 1.0 - near / (reach * reach * 2.0));
  }
  float open = max(0.0, 1.0 - 2.1 * reach * sum / ${samples}.0);
  gl_FragColor = vec4(vec3(mix(open, 1.0, smoothstep(90.0, 160.0, -at.z))), 1.0);
}`;
/** The corners' noise is smoothed along one direction, but not over an edge. */
const SMOOTH = `varying vec2 vUv;
uniform sampler2D map; uniform vec2 way;
${DEPTH}
void main() {
  float z = place(vUv).z, sum = texture2D(map, vUv).r, all = 1.0;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec2 uv = vUv + way * float(i);
    float k = exp(-abs(place(uv).z - z) * 14.0 / (1.0 - z * 0.06));
    sum += textureLod(map, uv, 0.0).r * k; all += k;
  }
  gl_FragColor = vec4(vec3(sum / all), 1.0);
}`;
/** Half the size: thirteen looks, so that a small lamp does not flicker as it moves over the pixels. */
const DOWN = `varying vec2 vUv;
uniform sampler2D map; uniform vec2 one; uniform float first, exposure;
vec3 look(float x, float y) { return texture2D(map, vUv + one * vec2(x, y)).rgb; }
void main() {
  vec3 c = look(0.0, 0.0) * 0.125 + (look(-2.0, -2.0) + look(2.0, -2.0) + look(-2.0, 2.0) + look(2.0, 2.0)) * 0.03125
    + (look(0.0, -2.0) + look(-2.0, 0.0) + look(2.0, 0.0) + look(0.0, 2.0)) * 0.0625
    + (look(-1.0, -1.0) + look(1.0, -1.0) + look(-1.0, 1.0) + look(1.0, 1.0)) * 0.125;
  if (first > 0.5) {
    c = min(c * exposure, vec3(24.0));
    float top = max(c.r, max(c.g, c.b));
    float soft = clamp(top - 0.75, 0.0, 0.7);
    c *= max(top - 1.1, soft * soft / 1.4) / max(top, 1e-4);
  }
  gl_FragColor = vec4(c, 1.0);
}`;
const UP = `varying vec2 vUv;
uniform sampler2D map; uniform vec2 one; uniform float part;
vec3 look(float x, float y) { return texture2D(map, vUv + one * vec2(x, y)).rgb; }
void main() {
  gl_FragColor = vec4(part * (look(0.0, 0.0) * 4.0 + (look(-1.0, 0.0) + look(1.0, 0.0) + look(0.0, -1.0) + look(0.0, 1.0)) * 2.0
    + look(-1.0, -1.0) + look(1.0, -1.0) + look(-1.0, 1.0) + look(1.0, 1.0)) / 16.0, 1.0);
}`;
const LAST = `varying vec2 vUv;
uniform sampler2D map, corner, glow; uniform float exposure, time, shine; uniform vec3 toSun, warmth; uniform mat4 world;
${DEPTH}
${FILM}
float grain(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 light = texture2D(map, vUv).rgb;
  vec3 at = place(vUv);
  float far = length(at);
  // What shines of itself is not darkened by the corner it stands in.
  float open = mix(texture2D(corner, vUv).r, 1.0, smoothstep(1.0, 2.5, max(light.r, max(light.g, light.b))));
  light *= mix(vec3(0.86, 0.93, 1.0), vec3(1.0), open) * open;
  if (texture2D(depth, vUv).r < 1.0) {
    float sun = max(dot(normalize((world * vec4(at, 0.0)).xyz), toSun), 0.0);
    light += warmth * (0.3 * pow(sun, 8.0) + 0.05 * sun) * (1.0 - exp(-far * 0.0011));
  }
  light = light * exposure + texture2D(glow, vUv).rgb * 0.055 * shine;
  vec2 rim = vUv - 0.5;
  light *= 1.0 - 0.42 * dot(rim, rim);
  // Into a picture that is only shown, so already in the screen's own colours.
  gl_FragColor = sRGBTransferOETF(vec4(film(light), 1.0));
  gl_FragColor.rgb += (grain(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) / 90.0;
}`;

/**
 * What the four samples of an edge leave jagged when a lamp stands before the night: the finished picture is smoothed
 * along its edges (after Lottes' FXAA, its short form), or drawn long where it rushes past.
 */
const EDGES = `varying vec2 vUv;
uniform sampler2D map; uniform vec2 one; uniform float rush;
float light(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 at(vec2 off) { return textureLod(map, vUv + off * one, 0.0).rgb; }
vec3 smoothed() {
  vec3 mid = at(vec2(0.0));
  float nw = light(at(vec2(-1.0, -1.0))), ne = light(at(vec2(1.0, -1.0))), sw = light(at(vec2(-1.0, 1.0))), se = light(at(vec2(1.0, 1.0)));
  float m = light(mid), low = min(m, min(min(nw, ne), min(sw, se))), high = max(m, max(max(nw, ne), max(sw, se)));
  if (high - low < max(0.04, high * 0.12)) return mid;
  vec2 way = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  way = clamp(way / (min(abs(way.x), abs(way.y)) + max((nw + ne + sw + se) * 0.03, 0.008)), -6.0, 6.0);
  vec3 near = 0.5 * (at(way * (1.0 / 3.0 - 0.5)) + at(way * (2.0 / 3.0 - 0.5)));
  vec3 far = near * 0.5 + 0.25 * (at(way * -0.5) + at(way * 0.5));
  float l = light(far);
  return l < low || l > high ? near : far;
}
void main() {
  // At speed the sides stream away from where the road goes; the middle and one's own car below it stay sharp.
  vec2 from = vUv - vec2(0.5, 0.56);
  float much = rush * smoothstep(0.18, 0.62, length(from)) * smoothstep(0.16, 0.36, length((vUv - vec2(0.5, 0.28)) * vec2(1.0, 0.9)));
  if (much < 0.004) { gl_FragColor = vec4(smoothed(), 1.0); return; }
  float dice = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 8; i++) sum += textureLod(map, vUv - from * much * 0.12 * (float(i) + dice) / 8.0, 0.0).rgb;
  gl_FragColor = vec4(sum / 8.0, 1.0);
}`;

export interface Air {
  toSun: THREE.Vector3;
  warmth: THREE.Color;
}

export function createPicture(renderer: THREE.WebGLRenderer, effects: Effects) {
  const half = THREE.HalfFloatType;
  const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: half, samples: 4, depthTexture });
  const small = (type: THREE.TextureDataType = THREE.UnsignedByteType) =>
    new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
  const dim = [small(), small()];
  const done = small();
  const glow = Array.from({ length: LEVELS }, () => small(half));

  const back = { value: new THREE.Matrix4() };
  const depth = { value: depthTexture };
  const exposure = { value: 1 };
  const pass = (
    fragmentShader: string,
    uniforms: Record<string, THREE.IUniform>,
    blending: THREE.Blending = THREE.NoBlending,
  ) =>
    new THREE.ShaderMaterial({
      vertexShader: WHOLE,
      fragmentShader,
      uniforms,
      blending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
  const corner = pass(corners(effects.corners), {
    depth,
    back,
    size: { value: new THREE.Vector2() },
    scale: { value: 1 },
  });
  const smooth = pass(SMOOTH, { depth, back, map: { value: null }, way: { value: new THREE.Vector2() } });
  const down = pass(DOWN, {
    map: { value: null },
    one: { value: new THREE.Vector2() },
    first: { value: 0 },
    exposure,
  });
  const up = pass(
    UP,
    { map: { value: null }, one: { value: new THREE.Vector2() }, part: { value: 1 } },
    THREE.AdditiveBlending,
  );
  const last = pass(LAST, {
    depth,
    back,
    exposure,
    map: { value: target.texture },
    shine: { value: 1 },
    corner: { value: dim[0].texture },
    glow: { value: glow[0].texture },
    time: { value: 0 },
    toSun: { value: new THREE.Vector3() },
    warmth: { value: new THREE.Color() },
    world: { value: new THREE.Matrix4() },
  });

  const edges = pass(EDGES, { map: { value: done.texture }, one: { value: new THREE.Vector2() }, rush: { value: 0 } });

  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sheet = new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
    ),
  );
  sheet.frustumCulled = false;
  const stand = new THREE.Scene().add(sheet);
  stand.matrixWorldAutoUpdate = false;
  function draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    sheet.material = material;
    renderer.setRenderTarget(to);
    renderer.render(stand, flat);
  }

  return {
    /** What the city is drawn into. */
    target,
    /** Builds the shaders of the passes, each for what it draws into. */
    prepare() {
      const build = (to: THREE.WebGLRenderTarget | null, ...passes: THREE.ShaderMaterial[]) => {
        renderer.setRenderTarget(to);
        const sheets = new THREE.Group().add(...passes.map((p) => new THREE.Mesh(sheet.geometry, p)));
        return renderer.compileAsync(sheets, flat);
      };
      return Promise.all([build(done, corner, smooth, down, up, last), build(null, edges)]);
    },
    /** Drawing-buffer pixels. */
    resize(width: number, height: number) {
      target.setSize(width, height);
      done.setSize(width, height);
      edges.uniforms.one.value.set(1 / width, 1 / height);
      const [w, h] = [width, height].map((v) => Math.max(1, Math.round(v * effects.share)));
      for (const t of dim) t.setSize(w, h);
      corner.uniforms.size.value.set(w, h);
      for (const [i, t] of glow.entries()) t.setSize(Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1)));
    },
    /** `rush` is how fast it feels, 0 to 1. */
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, air: Air, seconds: number, rush = 0, lens?: Lens) {
      const { autoClear } = renderer;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.autoClear = false; // each pass covers all of its picture

      back.value.copy(camera.projectionMatrixInverse);
      corner.uniforms.scale.value = camera.projectionMatrix.elements[5] / 2;
      draw(corner, dim[0]);
      for (const [from, to, x, y] of [
        [dim[0], dim[1], 1, 0],
        [dim[1], dim[0], 0, 1],
      ] as const) {
        smooth.uniforms.map.value = from.texture;
        smooth.uniforms.way.value.set(x / from.width, y / from.height);
        draw(smooth, to);
      }

      exposure.value = renderer.toneMappingExposure;
      const light = lens?.through(target, draw, camera) ?? target;
      let from = light;
      for (const to of glow) {
        down.uniforms.map.value = from.texture;
        down.uniforms.one.value.set(1 / from.width, 1 / from.height);
        down.uniforms.first.value = from === light ? 1 : 0;
        draw(down, to);
        from = to;
      }
      for (let i = LEVELS - 1; i > 0; i--) {
        up.uniforms.map.value = glow[i].texture;
        up.uniforms.one.value.set(1 / glow[i].width, 1 / glow[i].height);
        draw(up, glow[i - 1]);
      }

      last.uniforms.map.value = light.texture;
      last.uniforms.shine.value = lens?.glow ?? 1;
      last.uniforms.time.value = seconds;
      last.uniforms.toSun.value.copy(air.toSun);
      last.uniforms.warmth.value.copy(air.warmth);
      last.uniforms.world.value.copy(camera.matrixWorld);
      draw(last, done);
      edges.uniforms.rush.value = rush;
      draw(edges, null);
      renderer.autoClear = autoClear;
    },
  };
}
