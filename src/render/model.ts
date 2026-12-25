import * as THREE from 'three';

/** Модель из Blender: файл геометрии и серые карты. Собирается скриптами в tools/. */
export interface LabelCell { t: string; k: string; x: number; y: number; w: number; h: number }
export interface Model<M extends string = string> {
  /** Часть 0 неподвижна, остальные — в порядке из pose в скрипте модели. */
  parts: { geo: THREE.BufferGeometry; pose: THREE.Matrix4 }[];
  /** Яркость, которой соответствует единица в картах света (карты хранят корень). */
  light: Record<string, number>;
  labels: LabelCell[];
  atlas: [number, number];
  maps: Record<M, THREE.Texture>;
}
interface Head {
  v: number; i: number; s: number; light: Record<string, number>; labels: LabelCell[]; atlas: [number, number];
  parts: { start: number; count: number; m: number[] }[];
}

async function map(url: string): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.format = THREE.RedFormat;
  t.flipY = false;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

export async function loadModel<M extends string>(binUrl: string, mapUrls: Record<M, string>): Promise<Model<M>> {
  const names = Object.keys(mapUrls) as M[];
  const bin = fetch(binUrl).then((r) => { if (!r.ok) throw new Error(`${binUrl}: ${r.status}`); return r.arrayBuffer(); });
  const [buf, ...tex] = await Promise.all([bin, ...names.map((n) => map(mapUrls[n]))]);
  const maps = Object.fromEntries(names.map((n, i) => [n, tex[i]!])) as Record<M, THREE.Texture>;
  const n = new DataView(buf).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Head;
  let o = 4 + n;
  const take = (bytes: number): number => { const p = o; o += bytes; return p; };
  const pos = new THREE.BufferAttribute(new Int16Array(buf, take(h.v * 8), h.v * 4), 4, true);
  const nrm = new THREE.BufferAttribute(new Int8Array(buf, take(h.v * 4), h.v * 4), 4, true);
  const uv = new THREE.BufferAttribute(new Uint16Array(buf, take(h.v * 4), h.v * 2), 2, true);
  const uv2 = new THREE.BufferAttribute(new Uint16Array(buf, take(h.v * 4), h.v * 2), 2, true);
  const col = new THREE.BufferAttribute(new Uint8Array(buf, take(h.v * 4), h.v * 4), 4, true);
  const idx = new THREE.BufferAttribute(new Uint16Array(buf, take(h.i * 2), h.i), 1);
  const parts = h.parts.map((p) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', pos); geo.setAttribute('normal', nrm);
    geo.setAttribute('uv', uv); geo.setAttribute('aUv2', uv2); geo.setAttribute('aCol', col);
    geo.setIndex(idx);
    geo.setDrawRange(p.start, p.count);
    // Масштаб целых координат входит в позу.
    return { geo, pose: new THREE.Matrix4().fromArray(p.m).multiply(new THREE.Matrix4().makeScale(h.s, h.s, h.s)) };
  });
  return { parts, light: h.light, labels: h.labels, atlas: h.atlas, maps };
}

/**
 * Часть модели как узел: group стоит на месте части, turn — поворачивать и двигать, mesh — сама сетка.
 * Масштаб живёт в mesh, поэтому повороты turn его не портят.
 */
export function partNode(part: Model['parts'][number], mat: THREE.Material): { group: THREE.Group; turn: THREE.Group; mesh: THREE.Mesh } {
  const group = new THREE.Group(), turn = new THREE.Group(), mesh = new THREE.Mesh(part.geo, mat);
  part.pose.decompose(group.position, group.quaternion, mesh.scale);
  mesh.frustumCulled = false;
  turn.add(mesh); group.add(turn);
  return { group, turn, mesh };
}
