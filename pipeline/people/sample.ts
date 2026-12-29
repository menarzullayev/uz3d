// A stand-in people.glb for runs without the real models (the browser test): the file format of build.py, one triangle
// per mesh, bones that stand still.
/** The meshes of the grown-ups' own clothes and hair, as build.py names them. */
export const OWN = [
  ...['', '_b', '_c', '_d', '_e'].flatMap((o) => ['', '_coat', '_jacket', '_vest'].map((u) => `m_body${o}${u}`)),
  ...['', '_b', '_c', '_d'].flatMap((o) => ['', '_long', '_coat', '_jacket', '_vest'].map((u) => `f_body${o}${u}`)),
  ...['m', 'f'].flatMap((body) => ['', '_b', '_c', '_d'].flatMap((h) => [`${body}_hair${h}`, `${body}_hair${h}_cut`])),
];
const MESHES = [
  ...OWN,
  ...['m_doppi', 'm_chapan', 'm_hood', 'f_romol', 'f_koylak', 'f_kamzul', 'm_apron', 'f_apron', 'm_sumka', 'f_sumka'],
  ...['m_karnay', 'm_surnay', 'm_doira', 'm_telefon', 'f_telefon'],
  ...['m', 'f'].flatMap((body) =>
    ['kurtka', 'palto', 'telpak', 'shapka', 'nimcha', 'xalat'].map((layer) => `${body}_${layer}`),
  ),
  ...['boy7', 'boy11'].flatMap((body) => ['body', 'kurtka', 'telpak', 'doppi'].map((part) => `${body}_${part}`)),
  ...['girl7', 'girl11'].flatMap((body) =>
    ['body', 'kurtka', 'telpak', 'skirt', 'bib'].map((part) => `${body}_${part}`),
  ),
];
const CLIPS =
  'idle idle_back idle_hip walk stroll phone jog run phonestand wave talk bow door sitdown sit standup getin drive getout jump dance sitground onground riseground karnay surnay doira clap stir kite film lookup'.split(
    ' ',
  );
const WIDTH = 64;
const BONES = 21;

export function peopleSample(): Buffer {
  const clips = ['m', 'f', 'boy7', 'boy11', 'girl7', 'girl11'].flatMap((body) =>
    CLIPS.map((clip) => `${body}_${clip}`),
  );
  const anim = new Uint16Array(clips.length * WIDTH * 4);
  const one = 0x3c00; // 1.0 as a half float
  for (let row = 0; row < clips.length; row++)
    for (let texel = 0; texel < BONES * 3; texel++) anim[(row * WIDTH + texel) * 4 + (texel % 3)] = one;

  const parts = [
    { name: 'POSITION', data: new Float32Array([0, 0, 0, 0.3, 0, 0, 0, 1.7, 0]), type: 'VEC3', kind: 5126 },
    { name: 'NORMAL', data: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), type: 'VEC3', kind: 5126 },
    { name: 'COLOR_0', data: new Uint8Array(12).fill(128), type: 'VEC4', kind: 5121 },
    { name: 'JOINTS_0', data: new Uint8Array(12), type: 'VEC4', kind: 5121 },
    { name: 'WEIGHTS_0', data: new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0]), type: 'VEC4', kind: 5121 },
    { name: 'TEXCOORD_0', data: new Float32Array(6), type: 'VEC2', kind: 5126 },
    { name: 'indices', data: new Uint16Array([0, 1, 2, 0]), type: 'SCALAR', kind: 5123 },
  ];
  const chunks: Uint8Array[] = [];
  const bufferViews: object[] = [];
  let length = 0;
  for (const data of [...parts.map((p) => p.data), anim]) {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length });
    chunks.push(bytes, new Uint8Array(-bytes.length & 3));
    length += bytes.length + (-bytes.length & 3);
  }

  // Accessors of its own for every mesh: the loader would otherwise hand all of them one geometry.
  const accessors: object[] = [];
  const meshes = MESHES.flatMap((mesh) => [0, 1, 2].map((lod) => `${mesh}_${lod}`)).map((name) => {
    const at = parts.map(
      (p, view) =>
        accessors.push({
          bufferView: view,
          componentType: p.kind,
          type: p.type,
          count: 3,
          ...(p.name === 'POSITION' ? { min: [0, 0, 0], max: [0.3, 1.7, 0] } : {}),
          ...(p.name === 'COLOR_0' || p.name === 'WEIGHTS_0' ? { normalized: true } : {}),
        }) - 1,
    );
    const attributes = Object.fromEntries(parts.slice(0, -1).map((p, i) => [p.name, at[i]]));
    return { name, primitives: [{ attributes, indices: at.at(-1) }] };
  });

  const head = {
    asset: { version: '2.0' },
    extras: {
      version: 1,
      fps: 30,
      bones: BONES,
      width: WIDTH,
      rows: clips.length,
      clips: Object.fromEntries(clips.map((name, start) => [name, { start, frames: 1, speed: 0 }])),
      animView: parts.length,
    },
    scene: 0,
    scenes: [{ nodes: meshes.map((_, i) => i) }],
    nodes: meshes.map((m, mesh) => ({ name: m.name, mesh })),
    meshes,
    accessors,
    bufferViews,
    buffers: [{ byteLength: length }],
  };
  const json = Buffer.from(JSON.stringify(head));
  const text = Buffer.concat([json, Buffer.alloc(-json.length & 3, ' ')]);
  const chunk = (size: number, type: string) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(size, 0);
    b.write(type, 4, 'latin1');
    return b;
  };
  const start = Buffer.from('glTF\x02\0\0\0\0\0\0\0', 'latin1');
  start.writeUInt32LE(12 + 8 + text.length + 8 + length, 8);
  return Buffer.concat([start, chunk(text.length, 'JSON'), text, chunk(length, 'BIN\0'), ...chunks]);
}
