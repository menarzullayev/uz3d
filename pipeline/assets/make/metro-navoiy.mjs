// Alisher Navoiy metro station (Uzbekistan line, 1984) as one finds it: a nave of white marble columns and pointed
// arches, a painted dome with a ring of light in every bay, and on the walls behind the tracks tall turquoise
// ceramic frames with scenes from Navoiy's Khamsa. Platform, stair, corridor and street entrance: station.mjs.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as THREE from 'three';
import {
  CEIL,
  COLUMN,
  COLUMNS,
  corridor,
  ends,
  FACE,
  HALF,
  platform,
  RAIL,
  stairHall,
  stairs,
  street,
  sun,
  surfaces,
  textured,
  track,
  train,
  WALL,
  WEST,
} from './station.mjs';

/** The bays between the column pairs, west to east: the middle x of each, all 6 m long. */
const BAYS = Array.from({ length: 16 }, (_, i) => WEST + 3 + 6 * i);
const DOME = { radius: 2.3, rise: 0.9, around: 20 };
/** An arch leaves its column at `spring` and comes to a point at `apex`. */
const ARCH = { spring: 2.75, apex: 4.5, foot: 0.3 };
const STONE = '#e9e6de';

/** The four poems shown, each with the cut (x, y, width, height) of its medallion in a photo of the station. */
const PANELS = [
  { title: 'САДДИ ИСКАНДАРИЙ', photo: 'n4', cut: [172, 155, 353, 356] },
  { title: 'САБЪАИ САЙЁР', photo: 'n4', cut: [967, 277, 146, 225] },
  { title: 'ФАРҲОД ВА ШИРИН', photo: 'n5', cut: [96, 243, 195, 244] },
  { title: 'ЛАЙЛИ ВА МАЖНУН', photo: 'n5', cut: [813, 177, 333, 316] },
];
/** Eight frames a side, every other bay; the middle one is left to the station's name. */
const FRAMES = [-42, -30, -18, -6, 6, 18, 30, 42];

/** The wall of the stone over a pointed arch of `span` metres, as an outline in (along, height). */
function spandrel(span) {
  const a = span / 2 - ARCH.foot;
  const h = ARCH.apex - ARCH.spring;
  const half = [
    [1, 0],
    [0.97, 0.42],
    [0.82, 0.7],
    [0.5, 0.86],
  ].map(([u, v]) => [-u * a, ARCH.spring + v * h]);
  return [
    [-span / 2, ARCH.spring],
    ...half,
    [0, ARCH.apex],
    ...half.map(([x, y]) => [-x, y]).reverse(),
    [span / 2, ARCH.spring],
    [span / 2, CEIL],
    [-span / 2, CEIL],
  ];
}

function nave(k) {
  const along = spandrel(6);
  for (const z of [-COLUMN, COLUMN]) for (const x of BAYS) k.slab(along, 0.3, STONE, [x, 0, z - 0.15]);
  // Across: over the platform between the two rows, and from each row to its wall.
  const across = [
    [0, spandrel(COLUMN * 2)],
    ...[-1, 1].map((side) => [(side * (COLUMN + WALL)) / 2, spandrel(WALL - COLUMN)]),
  ];
  for (const x of [WEST, ...COLUMNS])
    for (const [z, outline] of across) k.slab(outline, 0.3, STONE, [x - 0.15, 0, z], [0, Math.PI / 2, 0]);

  for (const x of COLUMNS)
    for (const z of [-COLUMN, COLUMN]) {
      k.box(0.78, 0.3, 0.78, '#8d5a50', [x, 0, z]);
      k.cylinder(0.31, 0.33, ARCH.spring - 0.55, 8, STONE, [x, 0.3, z], [0, Math.PI / 8, 0]);
      k.box(0.72, 0.25, 0.72, '#d8d3c6', [x, ARCH.spring - 0.25, z]);
    }
}

/** The walls behind the tracks: courses of warm marble over a dark red granite plinth, a pilaster at each column. */
function marble(k, wall) {
  const tints = ['#d9ceb8', '#cbbfaa', '#e2d8c6', '#d2c6b4'];
  const [course, long, foot] = [0.515, 1.3, -0.35];
  for (const side of [-1, 1]) {
    const face = side > 0 ? '-z' : '+z';
    const z = side * WALL;
    wall(face, z, -HALF, HALF, RAIL, foot, '#6d3f37');
    for (let row = 0; row < 10; row++) {
      const y = foot + row * course;
      for (let i = 0, x = -HALF; x < HALF - 0.01; i++) {
        const next = Math.min(HALF, -HALF + long * (i + (row % 2 ? 0.5 : 1)));
        wall(face, z, x, next, y, y + course, tints[(i * 7 + row * 5) % tints.length]);
        x = next;
      }
    }
    // The pilasters end under the arches, which come down on them.
    for (const x of [WEST, ...COLUMNS]) k.box(0.5, ARCH.spring - RAIL, 0.12, '#c9c3b6', [x, RAIL, z - side * 0.06]);
  }
}

/** A tall frame of turquoise ceramic with its crest and the plate that names the poem; the medallion is textured. */
function frame(k, wall, side, x, title) {
  const face = side > 0 ? '-z' : '+z';
  const at = (depth) => side * (WALL - depth);
  const panel = (depth, u0, u1, y0, y1, colour) => wall(face, at(depth), x + u0, x + u1, y0, y1, colour);
  panel(0.015, -1.3, 1.3, 0.3, 4.1, '#3f9e92');
  panel(0.027, -1.18, 1.18, 0.42, 3.98, '#b89d55');
  panel(0.039, -1.11, 1.11, 0.49, 3.91, '#3f9e92');
  panel(0.051, -0.99, 0.99, 0.61, 3.79, '#b7ab98');
  panel(0.015, -1.3, 1.3, 4.1, 4.3, '#24408c');
  for (let u = -1.2; u < 1.25; u += 0.3)
    k.face(
      [
        [-0.15, 0],
        [0.15, 0],
        [0, 0.24],
      ],
      '#3f9e92',
      [x + u, 4.3, at(0.015)],
      FACE[face],
    );
  k.face(
    [
      [-1.02, 0],
      [-0.86, 0.19],
      [-0.14, 0.19],
      [0, 0.27],
      [0.14, 0.19],
      [0.86, 0.19],
      [1.02, 0],
      [0.86, -0.19],
      [0.14, -0.19],
      [0, -0.27],
      [-0.14, -0.19],
      [-0.86, -0.19],
    ],
    '#4fb8a8',
    [x, 1.25, at(0.063)],
    FACE[face],
  );
  k.text(title, Math.min(0.17, 1.72 / (title.length * 0.93)), '#ffffff', [x, 1.25, at(0.075)], FACE[face]);
}

function book(k, at, turn) {
  for (const side of [-1, 1]) {
    k.face(
      [
        [0, -0.28],
        [side * 0.46, -0.2],
        [side * 0.46, 0.3],
        [0, 0.22],
      ].sort(() => side),
      '#f4ecd2',
      at(),
      turn,
    );
    for (const y of [-0.1, 0.02, 0.14])
      k.face(
        [
          [side * 0.08 - 0.04, y],
          [side * 0.32 + 0.04, y + 0.02],
          [side * 0.32 + 0.04, y + 0.05],
          [side * 0.08 - 0.04, y + 0.03],
        ],
        '#6b4426',
        at(1),
        turn,
      );
  }
}

function hall(k) {
  const { floor, wall } = surfaces(k);
  platform(floor);
  // The yellow line one waits behind.
  for (const side of [-1, 1]) {
    floor(-HALF, side * 4.4 - 0.07, HALF, side * 4.4 + 0.07, 0.016, '#d9b23a');
    track(k, floor, wall, side);
  }
  ends(wall);
  marble(k, wall);
  nave(k);
  for (const side of [-1, 1]) {
    for (const [i, x] of FRAMES.entries()) frame(k, wall, side, x, PANELS[(i + (side > 0 ? 2 : 0)) % 4].title);
    k.text('АЛИШЕР НАВОИЙ', 0.42, '#4a3a22', [0, 2.9, side * (WALL - 0.02)], FACE[side > 0 ? '-z' : '+z']);
  }
  stairHall(floor, wall);
  stairs(k);
  corridor(k, floor, wall, {
    name: 'ALIŞER NAVOIY',
    posters: [
      ['XAMSA', '#14235c', book],
      ['NAVRÖZ', '#2e7d5b', sun],
      ['METRO 1984', '#8c2f2f', train],
    ],
    stands: [-0.5, 0.25],
  });
}

/**
 * Everything painted is one picture, so that it is one draw call: a dome's inside, the vault of a bay around it, a spot
 * of plain light between them, and the four medallions in a row below.
 */
const SHEET = { width: 1024, height: 768, tile: 480, vault: 512, light: [496, 256], row: 512, medallion: 256 };

function paintings() {
  const { tile: t, vault, width, height } = SHEET;
  const c = t / 2;
  const spot = (r, turn) => [c + r * Math.cos(turn), c + r * Math.sin(turn)];
  const ring = (r, stroke, w) =>
    `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${w}"/>`;
  const line = (a, b, stroke, w) =>
    `<path d="M${a.join(' ')} L${b.join(' ')}" stroke="${stroke}" stroke-width="${w}"/>`;
  const dot = ([x, y], r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
  // A flower: eight petals round a heart, with two leaves.
  const flower = (r, turn, size, petal) => {
    const [x, y] = spot(r, turn);
    const petals = Array.from({ length: 8 }, (_, i) =>
      dot([x + size * Math.cos((i * Math.PI) / 4), y + size * Math.sin((i * Math.PI) / 4)], size * 0.45, petal),
    );
    return [
      ...[-1, 1].map((s) => dot(spot(r + size * 2, turn + (s * size) / r), size * 0.6, '#3f7d5e')),
      ...petals,
      dot([x, y], size * 0.55, '#d8b35a'),
    ].join('');
  };
  const dome = [`<rect width="${t}" height="${t}" fill="#efeee6"/>`];
  // The lattice: star polygons on two radii, and ribs to the rim.
  for (const [r, step, w] of [
    [232, 5, 5],
    [232, 3, 3],
    [128, 3, 4],
  ])
    for (let i = 0; i < 16; i++)
      dome.push(line(spot(r, (i * Math.PI) / 8), spot(r, ((i + step) * Math.PI) / 8), '#4b6a6e', w));
  for (let i = 0; i < 8; i++) {
    const turn = (i * Math.PI) / 4;
    dome.push(flower(182, turn, 11, '#2c5a8a'), flower(108, turn + Math.PI / 8, 9, '#2f6f62'));
    dome.push(flower(205, turn + Math.PI / 8, 7, '#2f6f62'), flower(62, turn, 6, '#2c5a8a'));
  }
  dome.push(flower(0.1, 0, 14, '#2c5a8a'), ring(232, '#2f5d62', 14), ring(218, '#d8b35a', 4));

  // The vault: pale blue facets folding from the corners to the dome, ribbed in white.
  const bay = [`<rect width="${t}" height="${t}" fill="#dcebf4"/>`];
  const star = Array.from({ length: 16 }, (_, i) =>
    spot(i % 2 ? c * 0.78 : i % 4 ? c * 1.38 : c * 0.99, (i * Math.PI) / 8),
  );
  for (let i = 0; i < 16; i++) {
    const [a, b] = [star[i], star[(i + 1) % 16]];
    bay.push(`<path d="M${c} ${c} L${a.join(' ')} L${b.join(' ')} Z" fill="${i % 2 ? '#c4dbe9' : '#d3e6f1'}"/>`);
    bay.push(line(a, b, '#ffffff', 7), line(a, [c, c], '#ffffff', 3));
  }
  bay.push(ring(c * 0.78, '#ffffff', 10));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<rect width="${width}" height="${height}" fill="#fffdf2"/>
<rect y="${SHEET.row}" width="${width}" height="${SHEET.medallion}" fill="#7fb3b0"/>
<svg width="${t}" height="${t}">${dome.join('')}</svg>
<svg x="${vault}" width="${t}" height="${t}">${bay.join('')}</svg>
</svg>`;
}

/** Domes, the vaults around them and their rings of light: painted, so that the game's shade leaves them bright. */
function vaults() {
  const { radius, rise, around } = DOME;
  const { width, height, tile, vault } = SHEET;
  const onTile = (x0, u, v) => [(x0 + u * tile) / width, (v * tile) / height];
  const light = () => [SHEET.light[0] / width, SHEET.light[1] / height];
  const down = (shape, x, y, z) => shape.rotateX(Math.PI / 2).translate(x, y, z);
  /** A level rectangle seen from below; with `open` a round hole for the dome in its middle. */
  const ceiling = (x, z, long, wide, open) => {
    const [a, b] = [long / 2, wide / 2];
    const shape = new THREE.Shape([
      new THREE.Vector2(-a, -b),
      new THREE.Vector2(a, -b),
      new THREE.Vector2(a, b),
      new THREE.Vector2(-a, b),
    ]);
    if (open)
      shape.holes.push(
        new THREE.Path(
          Array.from({ length: around }, (_, i) => {
            const turn = (i / around) * Math.PI * 2;
            return new THREE.Vector2(radius * Math.cos(turn), radius * Math.sin(turn));
          }),
        ),
      );
    return {
      shape: down(new THREE.ShapeGeometry(shape), x, CEIL, z),
      // A shape's own uv are its x, y in metres.
      uv: (u, v) => onTile(vault, u / long + 0.5, v / wide + 0.5),
    };
  };
  const pieces = [];
  for (const x of BAYS) {
    pieces.push(ceiling(x, 0, 6, COLUMN * 2, true));
    for (const side of [-1, 1]) pieces.push(ceiling(x, (side * (COLUMN + WALL)) / 2, 6, WALL - COLUMN, false));

    const cup = new THREE.RingGeometry(0.01, radius, around, 4);
    const p = cup.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, -rise * (1 - (Math.hypot(p.getX(i), p.getY(i)) / radius) ** 2));
    cup.computeVertexNormals();
    pieces.push({ shape: down(cup, x, CEIL, 0), uv: (u, v) => onTile(0, u, v) });
    pieces.push({
      shape: down(new THREE.RingGeometry(radius - 0.02, radius + 0.2, around), x, CEIL - 0.012, 0),
      uv: light,
    });
  }
  return pieces;
}

/** The medallions of the frames, cut out of photos of the station; plain ceramic where the photos are not at hand. */
async function medallions(assets) {
  const folder = path.join(assets ?? '', 'source', 'photos', 'metro-navoiy');
  const { width, height, row, medallion } = SHEET;
  const tiles = [];
  for (const [i, { photo, cut }] of PANELS.entries()) {
    const file = path.join(folder, `${photo}.jpg`);
    if (!assets || !fs.existsSync(file)) continue;
    const [left, top, w, h] = cut;
    // A medallion seen from the side is an ellipse: stretched back to a circle.
    const crop = sharp(file).extract({ left, top, width: w, height: h });
    const input = await crop.resize(medallion, medallion, { fit: 'fill' }).toBuffer();
    tiles.push({ input, left: i * medallion, top: row });
  }
  if (assets && tiles.length < PANELS.length)
    console.warn(`metro-navoiy: ${PANELS.length - tiles.length} medallions have no photo in ${folder}`);
  const pieces = [-1, 1].flatMap((side) =>
    FRAMES.map((x, i) => {
      const panel = (i + (side > 0 ? 2 : 0)) % 4;
      const shape = new THREE.CircleGeometry(0.86, 24);
      if (side > 0) shape.rotateY(Math.PI);
      return {
        shape: shape.translate(x, 2.7, side * (WALL - 0.063)),
        uv: (u, v) => [((panel + u) * medallion) / width, (row + (1 - v) * medallion) / height],
      };
    }),
  );
  return { tiles, pieces };
}

/** The domes and the medallions, textured with the one picture. */
async function painted(doc, assets) {
  const { tiles, pieces } = await medallions(assets);
  const image = await sharp(Buffer.from(paintings())).composite(tiles).png().toBuffer();
  textured(doc, 'paintings', image, [...vaults(), ...pieces]);
}

export default async function metroNavoiy(k, _level, spec, assets) {
  if (spec.part === 'street') return street(k, 'ALIŞER NAVOIY');
  hall(k);
  const doc = k.document();
  await painted(doc, assets);
  return doc;
}

export { place } from './station.mjs';
