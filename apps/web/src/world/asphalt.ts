// The material of the roads: worn asphalt and the lane lines, drawn from what each vertex says about its road and
// where it lies. The picture of the cracks, stones and leaves is made here: nothing to download.

import type { Tier } from '@uz3d/core';
import * as THREE from 'three';
import { linear } from './ground.ts';

/** The side of the asphalt picture, in points. */
const SIDE = 512;
/**
 * The picture, which repeats in both directions: cracks (red), stones around a middle grey (green), blotches around
 * a middle grey (blue) and fallen leaves (alpha). The same on every machine.
 */
export function asphaltPicture(side = SIDE) {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const data = new Uint8Array(side * side * 4);
  const put = (x: number, y: number, channel: number, value: number) => {
    const at = (((Math.floor(y) % side) + side) % side) * side + (((Math.floor(x) % side) + side) % side);
    data[at * 4 + channel] = value;
  };
  // Stones: each point its own shade, and pebbles that stand out.
  for (let i = 0; i < side * side; i++) data[i * 4 + 1] = 98 + random() * 60;
  for (let n = 0; n < (side * side) / 90; n++) {
    const [x, y, shade] = [random() * side, random() * side, random() < 0.6 ? 180 + random() * 70 : 40 + random() * 40];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2 + (n % 2); dx++) put(x + dx, y + dy, 1, shade);
  }
  // Blotches: two sizes of smooth random values that wrap round.
  const lattice = (cells: number) => {
    const values = Array.from({ length: cells * cells }, random);
    return (x: number, y: number) => {
      const [u, v] = [(x / side) * cells, (y / side) * cells];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [f, g] = [u - i, v - j].map((t) => t * t * (3 - 2 * t));
      const of = (a: number, b: number) => values[((b % cells) * cells + (a % cells)) | 0];
      return (of(i, j) * (1 - f) + of(i + 1, j) * f) * (1 - g) + (of(i, j + 1) * (1 - f) + of(i + 1, j + 1) * f) * g;
    };
  };
  const [broad, small] = [lattice(9), lattice(37)];
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) data[(y * side + x) * 4 + 2] = 255 * (0.65 * broad(x, y) + 0.35 * small(x, y));
  // Cracks: walks that wander a little at every step and now and then fork.
  const walk = (x: number, y: number, angle: number, steps: number) => {
    let [px, py, a] = [x, y, angle];
    for (let k = 0; k < steps; k++) {
      a += (random() - 0.5) * 0.7;
      a += (angle - a) * 0.04;
      px += Math.cos(a);
      py += Math.sin(a);
      put(px, py, 0, 255);
      if (k < steps / 2) put(px + 1, py, 0, 150);
      if (random() < 0.007 && steps > 60) walk(px, py, a + (random() < 0.5 ? 1.2 : -1.2), steps * 0.35);
    }
  };
  for (let n = 0; n < side / 64; n++) walk(random() * side, random() * side, random() * 7, side * (0.3 + random()));
  // Leaves: small pointed blots, a few points each.
  for (let n = 0; n < side / 2; n++) {
    const [x, y, a] = [random() * side, random() * side, random() * 7];
    for (let u = -3; u <= 3; u += 0.5)
      for (let v = -1.6; v <= 1.6; v += 0.5)
        if (Math.abs(v) <= 1.6 * (1 - (u / 3.2) ** 2))
          put(x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a), 3, 255);
  }
  return data;
}

/**
 * A stretch of road drawn beforehand, four lanes by 64 m, for the tiers that may look at one picture or two: how much
 * lighter or darker than its colour the asphalt is, with stones, blotches, the tracks of wheels, oil and repairs (red);
 * the same without anything a lane would have, for the parking places (green); and where cracks come (blue). 128 is
 * the colour itself. It repeats both ways and is the same on every machine.
 */
export function roadStrip(width = 256, height = 512) {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const lattice = (across: number, along: number) => {
    const values = Array.from({ length: across * along }, random);
    return (x: number, y: number) => {
      const [u, v] = [(x / width) * across, (y / height) * along];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [f, g] = [u - i, v - j].map((t) => t * t * (3 - 2 * t));
      const of = (a: number, b: number) => values[(b % along) * across + (a % across)];
      return (of(i, j) * (1 - f) + of(i + 1, j) * f) * (1 - g) + (of(i, j + 1) * (1 - f) + of(i + 1, j + 1) * f) * g;
    };
  };
  // Four lanes are 13 m: the blotches are as long as wide on the road.
  const [broad, small, cracked] = [lattice(6, 29), lattice(21, 101), lattice(4, 19)];
  const step = (from: number, to: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  // Repairs: a straight-sided piece of one lane here and there, newer and darker or older and paler.
  const repairs = Array.from({ length: 6 }, (_, k) => ({
    x: (Math.floor(random() * 4) + 0.5) * (width / 4),
    y: ((k + random() * 0.6) * height) / 6,
    w: (0.15 + 0.3 * random()) * (width / 4),
    h: (1 + 4 * random()) * (height / 64),
    tone: random() < 0.6 ? 0.7 : 1.25,
  }));
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const inLane = ((x + 0.5) / (width / 4)) % 1;
      const ground = (1 + 0.22 * (broad(x, y) - 0.5) + 0.14 * (small(x, y) - 0.5)) * (1 + 0.22 * (random() - 0.5));
      const track = 1 - step(0.07, 0.2, Math.abs(Math.abs(inLane - 0.5) - 0.24));
      const oil = (1 - step(0.02, 0.13, Math.abs(inLane - 0.5))) * step(0.42, 0.75, broad(x, y));
      const repair = repairs.find((r) => Math.abs(x - r.x) < r.w && Math.abs(y - r.y) < r.h);
      const road = ground * (1 - 0.27 * track - 0.16 * oil) * (repair?.tone ?? 1);
      data.set([128 * road, 128 * ground, 255 * cracked(x, y), 255], (y * width + x) * 4);
    }
  return data;
}

function repeating(data: Uint8Array<ArrayBuffer>, width: number, height: number, anisotropy: number) {
  const picture = new THREE.DataTexture(data, width, height);
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
  picture.magFilter = THREE.LinearFilter;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.anisotropy = anisotropy;
  picture.needsUpdate = true;
  return picture;
}

let cracksAndStones: THREE.DataTexture | undefined;
let strip: THREE.DataTexture | undefined;

/** A smooth random value between 0 and 1 for every point, changing once a unit. */
const NOISE = `float dot1(vec2 p) {
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dot1(i), dot1(i + vec2(1.0, 0.0)), f.x), mix(dot1(i + vec2(0.0, 1.0)), dot1(i + 1.0), f.x), f.y);
}`;

/** The colours pipeline/city paints asphalt with: the roads for cars and the parking places. */
const TARRED = `const vec3 TAR = vec3(${linear('3a3b3d').map((v) => v.toFixed(5))});
const vec3 LOT = vec3(${linear('5c5d60').map((v) => v.toFixed(5))});`;

/**
 * The asphalt: one real grey-brown over the whole city, older and newer by places, with stones, cracks, repairs, the
 * tracks of wheels, oil, iron covers, and dust and leaves along the edges; the paint is worn. Runs where the vertex
 * has the colour of asphalt. It is drawn dry: rain and snow are engine/'s, laid over every material alike.
 */
const ASPHALT = `
  float code = floor(vCode + 0.5);
  float back = floor(code / 16.0);
  float lanes = back + code - back * 16.0;
  // Kerbs, decks, bars and the far levels have no uv.
  bool ribbon = vUv.x + vUv.y > 1e-4;
  float pixel = max(fwidth(vUv.y), 3.3 * fwidth(vUv.x)); // metres, along or across the road
  float roadPolish = 0.0, dust = 0.0, crack = 0.0;
  bool tarred = all(lessThan(abs(vColor.rgb - TAR), vec3(0.003))) || all(lessThan(abs(vColor.rgb - LOT), vec3(0.003)));
#if ROAD_TIER < 2
  // One look at a picture for everything: the stretch of road where a road runs, plain grain (where it lies) for the
  // parking places and the footways.
  vec3 look = texture(roadStrip, tarred && ribbon ? vec2(vUv.x / 4.0, vUv.y / 64.0 + 0.137 * code) : vPlace / 16.0).rgb;
#endif
#if ROAD_TIER == 1
  float cracks = texture(roadMap, vPlace / 7.0).r;
#endif
  if (tarred) {
#if ROAD_TIER == 2
    vec2 roadDx = dFdx(vPlace), roadDy = dFdy(vPlace);
    vec4 wide = textureGrad(roadMap, vPlace / 7.0, roadDx / 7.0, roadDy / 7.0);
    float stones = textureGrad(roadMap, vPlace / 2.6, roadDx / 2.6, roadDy / 2.6).g;
    // Older and newer by places, and slightly uneven: read from the blotches at two large sizes.
    float aged = textureGrad(roadMap, vPlace / 230.0, roadDx / 230.0, roadDy / 230.0).b;
    float worn = textureGrad(roadMap, vPlace.yx / 70.0, roadDx.yx / 70.0, roadDy.yx / 70.0).b;
    vec3 tar = mix(vec3(0.072, 0.07, 0.069), vec3(0.132, 0.123, 0.11), smoothstep(0.2, 0.8, aged));
    float grit = 0.95 * (stones - 0.5);
    tar *= 1.0 + 0.28 * (wide.b - 0.5) + 0.3 * (worn - 0.5);
    if (ribbon) {
      float inLane = fract(vUv.x);
      // Where the wheels run it is darker and polished; between them drips the oil.
      float track = (1.0 - smoothstep(0.07, 0.2, abs(abs(inLane - 0.5) - 0.24))) * (1.0 - smoothstep(0.3, 1.0, pixel));
      float oil = (1.0 - smoothstep(0.02, 0.13, abs(inLane - 0.5))) * smoothstep(0.42, 0.75, wide.b) * (1.0 - smoothstep(0.3, 1.0, pixel));
      tar *= 1.0 - 0.27 * track - 0.16 * oil;
      grit *= 1.0 - 0.6 * track;
      roadPolish = 0.6 * track + oil;
      // Cracks come in clusters. A street nothing is painted on has many; a painted road one every 15 to 30 m,
      // in one of its lanes.
      if (code > 0.0) {
        float bunch = floor(vUv.y / 22.0);
        vec2 die2 = vec2(bunch, code + 11.0);
        vec2 off2 = vec2(
          (vUv.x - floor(lanes * dot1(die2 + 0.7)) - 0.5) * 3.3 / 2.8,
          (vUv.y - bunch * 22.0 - 6.0 - 10.0 * dot1(die2 + 1.9)) / 5.0);
        crack = wide.r * step(0.2, dot1(die2)) * (1.0 - smoothstep(0.5, 1.1, length(off2) + wide.b - 0.5));
      } else crack = wide.r * smoothstep(0.3, 0.55, worn);
      // Repairs: here and there a straight-sided piece in a lane, newer and darker or older and paler, sealed round.
      float stretch = floor(vUv.y / 19.0), lane = floor(vUv.x);
      vec2 die = vec2(stretch, lane + 7.0 * code);
      if (dot1(die) > 0.7) {
        vec2 half2 = vec2(0.6 + 0.95 * dot1(die + 1.3), 0.7 + 3.0 * dot1(die + 2.9));
        vec2 away = abs(vec2((inLane - 0.5) * 3.3, vUv.y - stretch * 19.0 - 4.0 - 11.0 * dot1(die + 4.1))) - half2;
        float edge2 = max(away.x, away.y) + 0.05 * (noise(vPlace * 4.0) - 0.5);
        float inside = (1.0 - smoothstep(-pixel, pixel, edge2)) * (1.0 - smoothstep(0.5, 2.0, pixel));
        tar *= mix(1.0, dot1(die + 5.7) > 0.4 ? 0.68 : 1.28, inside);
        tar *= 1.0 - 0.3 * (1.0 - smoothstep(0.02, 0.02 + pixel, abs(edge2))) * (1.0 - smoothstep(0.05, 0.2, pixel));
        crack *= 1.0 - inside;
      }
      // Iron covers, in the middle of a lane.
      float reach = floor(vUv.y / 43.0);
      if (code > 0.0 && dot1(vec2(reach, code)) > 0.55) {
        float middle = floor(lanes * dot1(vec2(reach, 9.0))) + 0.5;
        float r = length(vec2((vUv.x - middle) * 3.3, vUv.y - reach * 43.0 - 6.0 - 30.0 * dot1(vec2(3.0, reach))));
        float lid = (1.0 - smoothstep(0.36, 0.36 + pixel, r)) * (1.0 - smoothstep(0.15, 0.6, pixel));
        float rim = 1.0 - smoothstep(0.02, 0.02 + pixel, min(abs(r - 0.36), abs(r - 0.25)));
        tar = mix(tar, vec3(0.055, 0.046, 0.04) * (1.0 + 0.6 * (stones - 0.5)), lid);
        tar *= 1.0 - 0.6 * rim * (1.0 - smoothstep(0.04, 0.15, pixel));
        crack *= 1.0 - lid;
      }
      // Dust and leaves along the edges. A road nothing is painted on is two lanes wide: that is its other edge.
      float side = code > 0.0 ? min(vUv.x, lanes - vUv.x) : min(vUv.x, abs(2.0 - vUv.x));
      dust = (1.0 - smoothstep(0.03, 0.14 + 0.2 * wide.b, side)) * (1.0 - smoothstep(0.3, 1.5, pixel));
      tar = mix(tar, vec3(0.215, 0.18, 0.132) * (0.6 + 0.8 * stones), 0.75 * dust);
      tar = mix(tar, vec3(0.24, 0.15, 0.025), wide.a * (1.0 - smoothstep(0.1, 0.4, side)) * (1.0 - smoothstep(0.1, 0.5, pixel)));
    }
    tar *= (1.0 + grit) * (1.0 - 0.5 * crack);
    diffuseColor.rgb = tar;
#else
    vec3 tar = vec3(0.1, 0.095, 0.087) * (ribbon ? look.r : look.g) * (255.0 / 128.0);
    if (ribbon) {
      float side = code > 0.0 ? min(vUv.x, lanes - vUv.x) : min(vUv.x, abs(2.0 - vUv.x));
      dust = (1.0 - smoothstep(0.05, 0.25, side)) * (1.0 - smoothstep(0.3, 1.5, pixel));
      tar = mix(tar, vec3(0.2, 0.17, 0.125), 0.65 * dust);
    }
#if ROAD_TIER == 1
    crack = cracks * smoothstep(0.45, 0.7, look.b);
    tar *= 1.0 - 0.5 * crack;
#endif
    diffuseColor.rgb = tar;
#endif
  } else {
    // Anything else with uv (a footway): a little grain of stones some 8 cm across.
#if ROAD_TIER < 2
    if (ribbon) diffuseColor.rgb *= 1.0 + 0.4 * (look.g * 1.99 - 1.0);
#else
    float grain = noise(vUv * vec2(40.0, 12.0)) - 0.5;
    diffuseColor.rgb *= 1.0 + 0.22 * grain * step(1e-4, vUv.x + vUv.y) * (1.0 - smoothstep(0.02, 0.07, pixel));
#endif
#if ROAD_TIER > 0
    // Pavers in running bond along the path, an edging course down both sides; a footway is taken as 2 m wide.
    if (ribbon) {
      vec2 p = vec2(vUv.x * 8.0, vUv.y * 2.0);
      p.y += 0.5 * mod(floor(p.x), 2.0);
      vec2 e = abs(fract(p) - 0.5);
      float near = 1.0 - smoothstep(0.02, 0.09, pixel);
      float joint = max(smoothstep(0.45 - 4.0 * pixel, 0.45 + 4.0 * pixel, e.x), smoothstep(0.48 - 2.0 * pixel, 0.48 + 2.0 * pixel, e.y));
      diffuseColor.rgb *= 1.0 + near * (0.2 * (dot1(floor(p)) - 0.5) - 0.28 * joint);
      diffuseColor.rgb *= 1.0 + 0.16 * near * step(0.43, abs(vUv.x - 0.5));
    }
#endif
  }
`;

/**
 * Turns `material` into the road material of a tier: low looks at one picture, mid at two (with cracks), high draws
 * everything. The mesh gives uv = (lanes from the left edge, metres along) and `_code` =
 * lanes forward + 16 x lanes backward, 0 where nothing is painted.
 */
export function roadMaterial(material: THREE.Material, tier: Tier) {
  // Rain stands on the ground in pools, and less snow stays where cars drive (engine/shared.ts).
  const level = { low: 0, mid: 1, high: 2 }[tier];
  material.defines = { ...material.defines, USE_UV: '', PUDDLES: '', SNOW_PART: '0.52', ROAD_TIER: level };
  const uniforms: Record<string, { value: THREE.Texture }> = {};
  if (level > 0) {
    cracksAndStones ??= repeating(asphaltPicture(), SIDE, SIDE, level > 1 ? 4 : 2);
    uniforms.roadMap = { value: cracksAndStones };
  }
  if (level < 2) {
    strip ??= repeating(roadStrip(), 256, 512, level > 0 ? 4 : 2);
    uniforms.roadStrip = { value: strip };
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float _code; varying float vCode;\nvarying vec2 vPlace;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvCode = _code;\nvPlace = (modelMatrix * vec4(position, 1.0)).xz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying float vCode; varying vec2 vPlace;\nuniform sampler2D roadMap, roadStrip;\n${TARRED}\n${NOISE}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor -= 0.2 * min(roadPolish, 1.0);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${ASPHALT}
        if (code > 0.0) {
          float soft = fwidth(vUv.x);
          // The nearest border between lanes and how far it is, in lanes.
          float border = floor(vUv.x + 0.5);
          float off = abs(vUv.x - border);
          float mark = 0.0;
          if (border > 0.5 && border < lanes - 0.5) {
            float thin = 1.0 - smoothstep(0.02, 0.02 + soft, off);
            if (back > 0.5 && abs(border - back) < 0.5)
              // Between the two directions: one solid line, two on a wide road.
              mark = lanes > 3.5 ? step(0.025, off) * (1.0 - smoothstep(0.065, 0.065 + soft, off)) : thin;
            else mark = thin * step(fract(vUv.y / 9.0), 0.34);
          }
          float edge = min(abs(vUv.x - 0.07), abs(vUv.x - lanes + 0.07));
          if (lanes > 1.5) mark = max(mark, 1.0 - smoothstep(0.018, 0.018 + soft, edge));
          mark *= 1.0 - smoothstep(0.12, 0.35, soft);
          // Worn by the wheels, gone where it cracked, grey with dust.
#if ROAD_TIER == 2
          mark *= 1.0 - 0.6 * smoothstep(0.42, 0.8, noise(vPlace * 1.3)) - 0.4 * crack;
#else
          mark *= 1.0 - 0.4 * crack;
#endif
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.49, 0.45) * (1.0 - 0.3 * dust), mark);
        }`,
      );
  };
  return material;
}

/**
 * The road material for the whole ground of a tile in one mesh: terrain, flat areas and roads, drawn in one call. The
 * mesh gives `_layer`, what lies on what: each step comes a hair nearer, so that it covers what is under it from any
 * distance, in whatever order the triangles come. Where nothing is painted, uv and `_code` are 0.
 */
export function groundMaterial(material: THREE.Material, tier: Tier) {
  const road = roadMaterial(material, tier).onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    road.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _layer;')
      // A step of the depth buffer for each layer: less than what lies on the ground (cars' lights, shadows) takes.
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\ngl_Position.z -= _layer * 1.2e-7 * gl_Position.w;',
      );
  };
  return material;
}
