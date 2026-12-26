/** Turns a surface model (roofs and tree tops included) into bare ground. All grids are row by row, w cells wide. */

/** Lowest (or highest) value within `radius` cells, one direction at a time. */
function extreme(from: Float32Array, w: number, h: number, radius: number, pick: (a: number, b: number) => number) {
  const pass = (src: Float32Array, n: number, lines: number, step: number, line: number) => {
    const out = new Float32Array(src.length);
    for (let l = 0; l < lines; l++)
      for (let i = 0; i < n; i++) {
        let v = src[l * line + i * step];
        for (let k = Math.max(0, i - radius); k <= Math.min(n - 1, i + radius); k++)
          v = pick(v, src[l * line + k * step]);
        out[l * line + i * step] = v;
      }
    return out;
  };
  return pass(pass(from, w, h, 1, w), h, w, w, 1);
}

/** Fills the unknown cells smoothly from the known ones: coarse first, then finer. */
function fill(data: Float32Array, known: Uint8Array, w: number, h: number) {
  if (w <= 2 && h <= 2) {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < data.length; i++)
      if (known[i]) {
        sum += data[i];
        n++;
      }
    for (let i = 0; i < data.length; i++) if (!known[i]) data[i] = n ? sum / n : 0;
    return;
  }
  const cw = Math.ceil(w / 2);
  const ch = Math.ceil(h / 2);
  const coarse = new Float32Array(cw * ch);
  const count = new Uint8Array(cw * ch);
  for (let z = 0; z < h; z++)
    for (let x = 0; x < w; x++)
      if (known[z * w + x]) {
        const c = (z >> 1) * cw + (x >> 1);
        coarse[c] += data[z * w + x];
        count[c]++;
      }
  for (let c = 0; c < coarse.length; c++) if (count[c]) coarse[c] /= count[c];
  fill(coarse, count, cw, ch);
  // Bilinear from the coarse level, whose cell centres sit between the fine ones.
  const at = (x: number, z: number) => coarse[Math.min(ch - 1, Math.max(0, z)) * cw + Math.min(cw - 1, Math.max(0, x))];
  for (let z = 0; z < h; z++)
    for (let x = 0; x < w; x++) {
      if (known[z * w + x]) continue;
      const fx = x / 2 - 0.25;
      const fz = z / 2 - 0.25;
      const x0 = Math.floor(fx);
      const z0 = Math.floor(fz);
      const u = fx - x0;
      const v = fz - z0;
      data[z * w + x] =
        (at(x0, z0) * (1 - u) + at(x0 + 1, z0) * u) * (1 - v) + (at(x0, z0 + 1) * (1 - u) + at(x0 + 1, z0 + 1) * u) * v;
    }
}

export interface GroundOptions {
  /** Half side of the opening window in cells: wider than the widest thing standing on the ground. */
  radius: number;
  /** A cell this far above the opened surface is something standing on the ground, metres. */
  tolerance: number;
  /** Smoothing passes. */
  smooth: number;
}

/**
 * Opening keeps slopes and takes away whatever is narrower than the window. The grid is first carried on past its
 * edges along the slope (point reflection), or a hill rising towards an edge would look like something standing on it.
 */
function opening(surface: Float32Array, w: number, h: number, radius: number) {
  const W = w + 2 * radius;
  const H = h + 2 * radius;
  // Index inside the grid, and how far outside of it.
  const mirror = (i: number, n: number) => {
    const edge = Math.min(n - 1, Math.max(0, i));
    return [edge, Math.min(n - 1, Math.max(0, 2 * edge - i))] as const;
  };
  const across = new Float32Array(W * h);
  for (let z = 0; z < h; z++)
    for (let x = 0; x < W; x++) {
      const [edge, back] = mirror(x - radius, w);
      across[z * W + x] = 2 * surface[z * w + edge] - surface[z * w + back];
    }
  const wide = new Float32Array(W * H);
  for (let z = 0; z < H; z++) {
    const [edge, back] = mirror(z - radius, h);
    for (let x = 0; x < W; x++) wide[z * W + x] = 2 * across[edge * W + x] - across[back * W + x];
  }
  const opened = extreme(extreme(wide, W, H, radius, Math.min), W, H, radius, Math.max);
  const out = new Float32Array(w * h);
  for (let z = 0; z < h; z++) out.set(opened.subarray((z + radius) * W + radius, (z + radius) * W + radius + w), z * w);
  return out;
}

export function ground(surface: Float32Array, covered: Uint8Array, w: number, h: number, o: GroundOptions) {
  const opened = opening(surface, w, h, o.radius);
  const known = new Uint8Array(surface.length);
  for (let i = 0; i < surface.length; i++) known[i] = !covered[i] && surface[i] - opened[i] <= o.tolerance ? 1 : 0;
  let out = Float32Array.from(surface);
  fill(out, known, w, h);
  // A filled cell never rises above what was measured there.
  for (let i = 0; i < out.length; i++) if (!known[i]) out[i] = Math.min(out[i], surface[i]);
  for (let pass = 0; pass < o.smooth; pass++) {
    const next = new Float32Array(out.length);
    for (let z = 0; z < h; z++)
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let weight = 0;
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) {
            if (x + dx < 0 || x + dx >= w || z + dz < 0 || z + dz >= h) continue;
            const k = (2 - Math.abs(dx)) * (2 - Math.abs(dz));
            sum += out[(z + dz) * w + x + dx] * k;
            weight += k;
          }
        next[z * w + x] = sum / weight;
      }
    out = next;
  }
  return out;
}
