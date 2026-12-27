// Every near car's own number, drawn over the one painted into its model (all cars of a model share that one).
import { PLATE_LETTERS } from '@uz3d/core/physics/plates';
import * as THREE from 'three';

/** Where a model carries its plates, metres: heights, and how far ahead of and behind the middle. */
export interface PlateSpot {
  front: number;
  frontY: number;
  back: number;
  backY: number;
}

/**
 * Finds the plates of a model by their texture: the pipeline puts them into the last of 4 x 4 cells and points every
 * other corner of that cell at one white texel. The taxi sign lies there too, high up on the roof.
 */
export function plateSpot(g: THREE.BufferGeometry, height: number): PlateSpot | undefined {
  const { position, uv } = g.attributes,
    ends = [
      { y: 0, z: 0, n: 0 },
      { y: 0, z: 0, n: 0 },
    ];
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i);
    if (u < 0.75 || v < 0.75 || (Math.abs(u - 0.875) < 0.002 && v > 0.995) || position.getY(i) > height * 0.6) continue;
    const end = ends[position.getZ(i) > 0 ? 0 : 1];
    end.y += position.getY(i);
    end.z += position.getZ(i);
    end.n++;
  }
  const [a, b] = ends;
  if (!a.n || !b.n) return undefined;
  return { front: a.z / a.n, frontY: a.y / a.n, back: -b.z / b.n, backY: b.y / b.n };
}

/** The plate in the pixels of the pipeline's drawing, 512 x 112, and in metres. */
const W = 512,
  H = 112,
  SIZE = [0.52, 0.114],
  /** Middle of each character of `01 A 123 BC`, spaces left out. */
  PLACES = [38, 80, 160, 222, 262, 302, 370, 414],
  GLYPH = [44, 84],
  /** On every plate of the country, in every language. */
  COUNTRY = 'UZ',
  CHARS = `0123456789${PLATE_LETTERS}`;
/** In the texture of 512 x 512: the empty plate on top, the characters in cells under it. */
const cell = (x: number, y: number, w: number, h: number) => [x / 512, 1 - (y + h) / 512, w / 512, h / 512];
const glyphCell = (i: number) => cell((i % 8) * 64, H + Math.floor(i / 8) * 96, 64, 96);

/** The quads of one plate: middle and size in metres from the plate's middle, and the piece of the texture. */
export function layout(text: string) {
  const metres = (px: number, w: number, h: number, i: number) => ({
    x: (px / W - 0.5) * SIZE[0],
    w: (w / W) * SIZE[0],
    h: (h / H) * SIZE[1],
    cell: i < 0 ? cell(0, 0, W, H) : glyphCell(i),
  });
  return [
    metres(W / 2, W, H, -1),
    ...[...text.replaceAll(' ', '')]
      .slice(0, PLACES.length)
      .map((c, n) => metres(PLACES[n], ...(GLYPH as [number, number]), Math.max(0, CHARS.indexOf(c)))),
  ];
}

function drawing() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d')!;
  // White behind every character too. Cut out of a clear background, a stroke thinner than a pixel of the screen was
  // dropped whole in one place and kept in another: at a distance a V showed as a triangle and digits as blobs.
  c.fillStyle = '#f7f7f4';
  c.fillRect(0, 0, 512, 512);
  c.fillStyle = '#111';
  c.fillRect(0, 0, W, H);
  c.fillStyle = '#f7f7f4';
  c.fillRect(4, 4, W - 8, H - 8);
  c.fillStyle = '#111';
  c.fillRect(110, 6, 5, H - 12);
  c.font = '700 28px Arial';
  c.textAlign = 'center';
  c.fillText(COUNTRY, 478, 92);
  for (const [i, colour] of ['#1a9fd0', '#ffffff', '#1eb53a'].entries()) {
    c.fillStyle = colour;
    c.fillRect(460, 22 + 12 * i, 36, 12);
  }
  c.fillStyle = '#111';
  c.font = '700 80px Arial';
  c.textBaseline = 'middle';
  for (const [i, glyph] of [...CHARS].entries())
    c.fillText(glyph, (i % 8) * 64 + 32, H + Math.floor(i / 8) * 96 + 52, 60);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Quads of one car: two plates, each the empty one and its characters. */
const QUADS = 2 * (1 + PLACES.length);

/** `most`: every car that can be near enough at once, so that none is left with the number painted on its model. */
export function createPlates(most: number) {
  const geometry = new THREE.PlaneGeometry(1, 1),
    cells = new THREE.InstancedBufferAttribute(new Float32Array(most * QUADS * 4), 4),
    material = new THREE.MeshLambertMaterial({ map: drawing() });
  geometry.setAttribute('cell', cells);
  material.onBeforeCompile = (s) => {
    s.vertexShader = `attribute vec4 cell;\n${s.vertexShader}`.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\nvMapUv = uv * cell.zw + cell.xy;',
    );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, most * QUADS);
  mesh.count = 0;
  mesh.frustumCulled = false;
  const M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    P = new THREE.Vector3(),
    S = new THREE.Vector3(),
    UP = new THREE.Vector3(0, 1, 0);
  const known = new Map<string, ReturnType<typeof layout>>();
  let used = 0;
  return {
    mesh,
    begin() {
      used = 0;
    },
    /** Both plates of a car standing at `car`. */
    add(text: string, car: THREE.Matrix4, { front, frontY, back, backY }: PlateSpot) {
      if (used + QUADS > most * QUADS) return;
      let quads = known.get(text);
      if (!quads) {
        if (known.size > 500) known.clear();
        known.set(text, (quads = layout(text)));
      }
      for (const [turn, out, y] of [
        [0, front, frontY],
        [Math.PI, back, backY],
      ]) {
        Q.setFromAxisAngle(UP, turn);
        for (const [n, q] of quads.entries()) {
          // Just in front of the painted plate, the characters just in front of the empty one.
          P.set(q.x, y, out + (n ? 0.006 : 0.004)).applyQuaternion(Q);
          mesh.setMatrixAt(used, M.compose(P, Q, S.set(q.w, q.h, 1)).premultiply(car));
          cells.array.set(q.cell, used * 4);
          used++;
        }
      }
    },
    end() {
      mesh.count = used;
      mesh.instanceMatrix.needsUpdate = cells.needsUpdate = true;
    },
  };
}
