// The people's picture atlas, PNG to KTX2 (ETC1S: a phone holds it compressed). `node atlas.mjs in.png out.ktx2 [scale]`
// The encoder and the PNG reader are those of pipeline/assets.
import { readFile, writeFile } from 'node:fs/promises';

// By path: the packages export only to `import`, which looks from this folder and would not find them.
const from_ = new URL('../assets/node_modules/', import.meta.url);
const { encodeToKTX2 } = await import(new URL('ktx2-encoder/dist/node/index.js', from_));
const { default: sharp } = await import(new URL('sharp/dist/index.mjs', from_));

const [from, to, scale = '1'] = process.argv.slice(2);
const log = console.log;
console.log = () => {}; // the encoder prints every mip level
const ktx2 = await encodeToKTX2(new Uint8Array(await readFile(from)), {
  isUASTC: false,
  isPerceptual: true,
  isSetKTX2SRGBTransferFunc: true,
  generateMipmap: true,
  qualityLevel: 200,
  compressionLevel: 2,
  imageDecoder: async (bytes) => {
    const picture = sharp(bytes);
    const width = Math.round((await picture.metadata()).width * Number(scale));
    const { data, info } = await picture.resize({ width }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(data), width: info.width, height: info.height };
  },
});
console.log = log;
await writeFile(to, ktx2);
console.log(`${to}: ${Math.round(ktx2.length / 1000)} kB`);
