import * as THREE from 'three';

/** Тайлящийся шум, запекается один раз при старте. */
const N = 512;
export interface NoiseTextures { a: THREE.DataTexture; b: THREE.DataTexture }

function hash(x: number, y: number, s: number): number {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(s + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Периодический value noise, слоями прибавляется в out. */
function addOctave(out: Float32Array, px: number, py: number, amp: number, seed: number): void {
  for (let j = 0; j < N; j++) {
    const v = (j / N) * py, iy = Math.floor(v), fy = v - iy, sy = fy * fy * (3 - 2 * fy), y1 = (iy + 1) % py;
    for (let i = 0; i < N; i++) {
      const u = (i / N) * px, ix = Math.floor(u), fx = u - ix, sx = fx * fx * (3 - 2 * fx), x1 = (ix + 1) % px;
      const a = hash(ix, iy, seed), b = hash(x1, iy, seed), c = hash(ix, y1, seed), d = hash(x1, y1, seed);
      out[j * N + i]! += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
    }
  }
}

function normalize(a: Float32Array): void {
  let lo = Infinity, hi = -Infinity;
  for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < a.length; i++) a[i] = (a[i]! - lo) / (hi - lo);
}

export function makeNoise(): NoiseTextures {
  const n2 = N * N;
  const fbm = new Float32Array(n2);
  for (let o = 0, f = 6, a = 1; o < 6; o++, f *= 2, a *= 0.5) addOctave(fbm, f, f, a, o);
  normalize(fbm);

  // Заструги: вытянутый гребнистый шум.
  const sas = new Float32Array(n2);
  addOctave(sas, 4, 18, 1, 21); addOctave(sas, 9, 44, 0.55, 22); addOctave(sas, 20, 96, 0.25, 23);
  normalize(sas);
  for (let i = 0; i < n2; i++) { const r = 1 - Math.abs(2 * sas[i]! - 1); sas[i] = r * r; }

  // Вороной: границы льдин и номер ячейки.
  const G = 20;
  const edge = new Float32Array(n2), cell = new Float32Array(n2);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i / N) * G + (fbm[j * N + i]! - 0.5) * 0.5, v = (j / N) * G + (fbm[((j + 97) % N) * N + ((i + 211) % N)]! - 0.5) * 0.5;
    const cx = Math.floor(u), cy = Math.floor(v);
    let f1 = 9, f2 = 9, id = 0;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
      const gx = (cx + x + G) % G, gy = (cy + y + G) % G;
      const dx = cx + x + 0.15 + 0.7 * hash(gx, gy, 51) - u, dy = cy + y + 0.15 + 0.7 * hash(gx, gy, 52) - v;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < f1) { f2 = f1; f1 = d; id = hash(gx, gy, 53); } else if (d < f2) f2 = d;
    }
    edge[j * N + i] = Math.min(1, (f2 - f1) * 1.6);
    cell[j * N + i] = id;
  }

  const A = new Uint8Array(n2 * 4), B = new Uint8Array(n2 * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const q = j * N + i, r = j * N + ((i + 1) % N), l = j * N + ((i + N - 1) % N), u = ((j + 1) % N) * N + i, d = ((j + N - 1) % N) * N + i;
    A[q * 4] = fbm[q]! * 255; A[q * 4 + 1] = edge[q]! * 255; A[q * 4 + 2] = cell[q]! * 255; A[q * 4 + 3] = hash(i, j, 77) * 255;
    const e = (x: number): number => Math.max(0, Math.min(255, 127.5 + x * 127.5));
    B[q * 4] = e((fbm[r]! - fbm[l]!) * 9); B[q * 4 + 1] = e((fbm[u]! - fbm[d]!) * 9);
    B[q * 4 + 2] = e((sas[r]! - sas[l]!) * 4); B[q * 4 + 3] = e((sas[u]! - sas[d]!) * 4);
  }
  const mk = (d: Uint8Array): THREE.DataTexture => {
    const t = new THREE.DataTexture(d as unknown as BufferSource & Uint8Array<ArrayBuffer>, N, N, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  return { a: mk(A), b: mk(B) };
}
