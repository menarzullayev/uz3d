// The signs over the shop fronts: one mesh and one texture for all of them. Each sign that comes near is lettered into
// a slot of the texture, and the slot of one left behind is lettered again.
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import { choose, type Sign, seat } from './signs.ts';

/** How far signs are drawn, and how sharp their letters are, for each tier. */
const TIERS = { low: [70, 1], mid: [110, 2], high: [160, 2] } as const;
/** Slots of the texture: across and down. */
const [ACROSS, DOWN] = [4, 32];
/** Size of a slot in the least sharp texture, pixels. */
const [WIDE, TALL] = [256, 32];
/** Height of a board, metres. */
const BOARD = 0.7;
/** Between these hours only what is open all night stays lit. */
const [SHUT, OPEN] = [23, 7];
/** Signs lettered a frame: more would be seen as a stutter. */
const A_FRAME = 4;
const COLOURS = ['#1d5c9e', '#9e2f2f', '#2a7249', '#5e3b8f', '#8a6410', '#2f3742'];

export function startSigns(ctx: Ctx, assets: string, version: string) {
  const { scene, camera, renderer, quality } = ctx.stage;
  const [range, sharp] = TIERS[quality.tier];
  const [wide, tall] = [WIDE * sharp, TALL * sharp];
  let signs: Sign[] = [];
  // A city from before signs has no such file.
  fetch(`${assets}city/${version}/signs.json`, { signal: AbortSignal.timeout(20_000) })
    .then(async (response) => {
      if (response.ok) signs = (await response.json()).signs ?? [];
    })
    .catch((e) => console.error('signs', e));

  const canvas = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });
  const texture = (source: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(source);
    // shortcut: no smaller copies for far off, as remaking them for every new sign costs more than the shimmer.
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.colorSpace = THREE.SRGBColorSpace;
    // A slot is written as the canvas has it, top row first.
    t.flipY = false;
    return t;
  };
  const atlas = texture(canvas(wide * ACROSS, tall * DOWN));
  renderer.initTexture(atlas);
  const pen = canvas(wide, tall);
  const lettered = texture(pen);
  const c = pen.getContext('2d') as CanvasRenderingContext2D;

  const slots: (Sign | undefined)[] = new Array(ACROSS * DOWN);
  const positions = new THREE.BufferAttribute(new Float32Array(slots.length * 12), 3);
  const uvs = new THREE.BufferAttribute(new Float32Array(slots.length * 8), 2);
  const normals = new THREE.BufferAttribute(new Float32Array(slots.length * 12), 3);
  /** 1 on the corners of a board that is lit all night. */
  const nights = new THREE.BufferAttribute(new Float32Array(slots.length * 4), 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uvs);
  geometry.setAttribute('normal', normals);
  geometry.setAttribute('_night', nights);
  geometry.setIndex([...slots.keys()].flatMap((i) => [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner)));
  // By day a board is lit as the wall behind it; after dark it shines by itself, unless the shop has shut.
  const material = new THREE.MeshLambertMaterial({ map: atlas, color: 0xdddddd });
  const late = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.dark = ctx.stage.day.dark;
    shader.uniforms.late = late;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _night; varying float vNight;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNight = _night;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float dark; uniform float late; varying float vNight;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * dark * mix(1.0, vNight, late);',
      );
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = quality.tier !== 'low';
  // The boards stand all around: a sphere around them all says nothing.
  mesh.frustumCulled = false;
  scene.add(mesh);

  /** Letters a slot's sign and stands its board on the wall; an empty slot has a board of no size. */
  function put(i: number) {
    const sign = slots[i];
    const corners = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    if (sign) {
      const [x, y, z, nx, nz, width, name, night] = sign;
      normals.array.set([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz], i * 12);
      nights.array.fill(night, i * 4, i * 4 + 4);
      normals.needsUpdate = nights.needsUpdate = true;
      // As much of the slot as has the shape of the board, so that the letters are not squeezed.
      const px = Math.min(wide, Math.round((tall * width) / BOARD));
      const hash = [...name].reduce((h, letter) => (h * 31 + letter.charCodeAt(0)) >>> 0, 0);
      c.fillStyle = COLOURS[hash % COLOURS.length];
      c.fillRect(0, 0, wide, tall);
      c.fillStyle = '#fff';
      c.font = `600 ${Math.round(tall * 0.7)}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(name, px / 2, tall * 0.54, px - tall / 4);
      const [column, row] = [i % ACROSS, Math.floor(i / ACROSS)];
      renderer.copyTextureToTexture(lettered, atlas, null, new THREE.Vector2(column * wide, row * tall));
      const [left, right] = [column / ACROSS, (column + px / wide) / ACROSS];
      const [top, bottom] = [row / DOWN, (row + 1) / DOWN];
      uvs.array.set([left, bottom, right, bottom, right, top, left, top], i * 8);
      uvs.needsUpdate = true;
      // Just off the wall; to the right of one who reads it is (nz, -nx).
      const [cx, cz, rx, rz] = [x + nx * 0.12, z + nz * 0.12, (nz * width) / 2, (-nx * width) / 2];
      const [low, high] = [y - BOARD / 2, y + BOARD / 2];
      corners.splice(
        0,
        12,
        cx - rx,
        low,
        cz - rz,
        cx + rx,
        low,
        cz + rz,
        cx + rx,
        high,
        cz + rz,
        cx - rx,
        high,
        cz - rz,
      );
    }
    positions.array.set(corners, i * 12);
    positions.needsUpdate = true;
  }

  const last = new THREE.Vector2(Infinity, Infinity);
  const waiting = new Set<number>();
  return () => {
    const { hour } = ctx.stage.day;
    late.value = hour >= SHUT || hour < OPEN ? 1 : 0;
    const { x, z } = camera.position;
    if (signs.length && Math.hypot(x - last.x, z - last.y) > range / 20) {
      last.set(x, z);
      for (const i of seat(slots, choose(signs, x, z, range, slots.length))) waiting.add(i);
    }
    let lettering = 0;
    for (const i of waiting) {
      if (slots[i] && ++lettering > A_FRAME) continue;
      put(i);
      waiting.delete(i);
    }
  };
}
