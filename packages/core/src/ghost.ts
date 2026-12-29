// The ghost of a best run: where the car was, five times a second. Only the server makes one, from the places it has
// accepted; the page reads it. Each sample is three int16, little end first: how far x and z went since the one before,
// in tenths of a metre (the first from the start line), and the heading in ten-thousandths of a radian. Deflated, base64.
export const GHOST = { hz: 5, most: 5 * 60 * 15 } as const;
export interface GhostAt {
  x: number;
  z: number;
  yaw: number;
}

const through = async (bytes: Uint8Array<ArrayBuffer>, by: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(by)).arrayBuffer());
const int16 = (v: number) => Math.max(-32768, Math.min(32767, v));

/** `from` is the start line. What is past `most` samples is left out. */
export async function encodeGhost(from: { x: number; z: number }, path: readonly GhostAt[]): Promise<string> {
  const n = Math.min(path.length, GHOST.most);
  const view = new DataView(new ArrayBuffer(n * 6));
  let x = Math.round(from.x * 10);
  let z = Math.round(from.z * 10);
  for (let i = 0; i < n; i++) {
    const at = path[i]!;
    // counted from what the reader will have, so rounding never adds up, and a jump too long is caught up
    const dx = int16(Math.round(at.x * 10) - x);
    const dz = int16(Math.round(at.z * 10) - z);
    x += dx;
    z += dz;
    view.setInt16(i * 6, dx, true);
    view.setInt16(i * 6 + 2, dz, true);
    view.setInt16(i * 6 + 4, Math.round(Math.atan2(Math.sin(at.yaw), Math.cos(at.yaw)) * 10_000), true);
  }
  const packed = await through(new Uint8Array(view.buffer), new CompressionStream('deflate'));
  let text = '';
  for (const byte of packed) text += String.fromCharCode(byte);
  return btoa(text);
}

/** Throws for what is not a ghost. */
export async function decodeGhost(from: { x: number; z: number }, data: string): Promise<GhostAt[]> {
  const packed = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const bytes = await through(packed, new DecompressionStream('deflate'));
  if (bytes.length % 6 !== 0 || bytes.length > GHOST.most * 6) throw new Error('not a ghost');
  const view = new DataView(bytes.buffer);
  let x = Math.round(from.x * 10);
  let z = Math.round(from.z * 10);
  return Array.from({ length: bytes.length / 6 }, (_, i) => {
    x += view.getInt16(i * 6, true);
    z += view.getInt16(i * 6 + 2, true);
    return { x: x / 10, z: z / 10, yaw: view.getInt16(i * 6 + 4, true) / 10_000 };
  });
}
