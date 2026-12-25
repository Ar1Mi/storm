import * as THREE from 'three';
import { LIGHT, SEA } from '../config';
import { LIGHTS, material, sprites } from './shared';

const ADD: THREE.ShaderMaterialParameters = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide };
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, order: number): THREE.Mesh => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; return o; };

/** Снег: объём вокруг буксира, каждая снежинка сама считает свой свет. Несколько хлопьев летят у самого объектива. */
export function makeSnow(count: number): THREE.Mesh {
  const g = sprites(count), s = new Float32Array(count * 4);
  for (let i = 0; i < s.length; i++) s[i] = Math.random();
  g.setAttribute('iSeed', new THREE.InstancedBufferAttribute(s, 4));
  return mesh(g, material(/* glsl */ `
attribute vec4 iSeed;
uniform vec3 uWindOff, uWindVel;
uniform vec2 uRes;
varying vec2 vQ;
varying vec3 vC;
void main(){
  vQ = position.xy;
  vec3 B = vec3(190.0, 64.0, 230.0);
  vec3 center = uFocus + vec3(0.0, 27.0, 0.0);
  float fall = 0.7 + 0.6 * iSeed.w;
  vec3 P = iSeed.xyz * B + uWindOff * vec3(1.0, fall, 1.0);
  P.xz += sin(uTime * (0.6 + iSeed.x) + iSeed.y * 40.0) * 0.9;
  P = mod(P - center, B) - 0.5 * B + center;
  float shown = step(iSeed.w, 0.15 + uSnow * 0.85) * step(0.3, P.y);
  vec3 L, c = uSpotCol * spotAt(P, L) * 1.1;
  for (int i = 0; i < NL; i++) c += uLC[i] * lampK(i, P, L) * 0.9;
  c += towerAt(P, normalize(uTower.xyz - P)) * 0.5;
  c += vec3(0.085, 0.098, 0.135) + vec3(0.4, 0.5, 0.7) * uFlash;
  vec4 v = viewMatrix * vec4(P, 1.0);
  float ja = (iSeed.x - 0.5) * 0.9, jc = cos(ja), js = sin(ja);
  vec3 wv = uWindVel * vec3(1.0, fall, 1.0); wv.xz = vec2(jc * wv.x - js * wv.z, js * wv.x + jc * wv.z);
  vec3 vel = mat3(viewMatrix) * wv;
  float len = length(vel.xy) * (0.018 + 0.05 * iSeed.y * iSeed.y);
  vec2 dir = normalize(vel.xy + vec2(0.0001));
  float size = 0.060 + 0.13 * iSeed.z * iSeed.z * iSeed.z;
  vec3 e = abs(P - center) / (0.5 * B);
  float fade = sst(1.0, 0.8, max(e.x, e.z)) * sst(1.0, 0.7, e.y);
  vC = c * fade * shown * (size / (size + len * 0.16));
  vec2 o = dir * position.y * (size + len * 0.5) + vec2(dir.y, -dir.x) * position.x * size;
  if (iSeed.z < 0.006) {
    // Хлопья не в фокусе перед самой камерой
    vec2 q = fract(iSeed.xy + vec2(0.23, -0.31) * uTime * (0.5 + iSeed.w)) * 2.6 - 1.3;
    float r = 0.012 + 0.03 * iSeed.w;
    vC = vec3(0.0075, 0.0085, 0.012) * uSnow;
    gl_Position = vec4(q + position.xy * r * vec2(uRes.y / uRes.x, 1.0) * vec2(1.0, 1.0 + 0.3 * iSeed.x), 0.0, 1.0);
    return;
  }
  if (shown * fade <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = projectionMatrix * (v + vec4(o, 0.0, 0.0));
}`, /* glsl */ `
varying vec2 vQ;
varying vec3 vC;
void main(){ float a = sst(1.0, 0.2, length(vQ)); gl_FragColor = vec4(vC * a, 1.0); }`, {}, ADD), 30);
}

/** Луч прожектора: полотно вдоль оси, развёрнутое к камере, с бегущим в нём снегом. */
export function makeBeam(): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const R = 78, T = Math.tan(LIGHT.spotOuter * 1.05);
  return mesh(g, material(/* glsl */ `
varying vec3 vP;
varying vec2 vS;
void main(){
  vec3 side = normalize(cross(uSpotDir, uCam - uSpotPos));
  float r = 0.45 + position.x * ${R}.0, h = 0.42 + r * ${T.toFixed(4)};
  vP = uSpotPos + uSpotDir * r + side * position.y * h;
  vS = vec2(r, position.y * h);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`, /* glsl */ `
varying vec3 vP;
varying vec2 vS;
uniform vec3 uWindOff;
void main(){
  float h = 0.42 + vS.x * ${T.toFixed(4)}, e = abs(vS.y) / h;
  float prof = pow(max(1.0 - e * e, 0.0), 1.6);
  vec2 q = vP.xz - uWindOff.xz * 0.6;
  float n = texture2D(uNoiseA, q * 0.013 + vP.y * 0.02).r * 0.6 + texture2D(uNoiseA, q * 0.05).r * 0.5;
  float k = prof * (0.35 + 1.1 * n * n) * 1.7 / (1.6 + vS.x) * sst(${R}.0, 22.0, vS.x) * sst(0.0, 3.4, vP.y + 0.4);
  gl_FragColor = vec4(uSpotCol * uSpotI * k * (0.045 + 0.075 * uSnow), 1.0);
}`, {}, ADD), 24);
}

/** Веер маяка над водой. */
export function makeTowerBeam(): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  return mesh(g, material(/* glsl */ `
varying vec2 vS;
varying vec3 vP;
void main(){
  vec3 d = normalize(vec3(sin(uTower.w), -0.075, -cos(uTower.w))), s = normalize(cross(d, uCam - uTower.xyz));
  float r = 1.0 + position.x * 210.0, h = 0.9 + r * 0.075;
  vP = uTower.xyz + d * r + s * position.y * h; vS = vec2(r, position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`, /* glsl */ `
varying vec2 vS;
varying vec3 vP;
uniform vec3 uWindOff;
void main(){
  float n = texture2D(uNoiseA, (vP.xz - uWindOff.xz * 0.6) * 0.016).r;
  float k = pow(max(1.0 - vS.y * vS.y, 0.0), 2.0) * (0.3 + 1.1 * n * n) * (4.0 / (7.0 + vS.x)) * sst(210.0, 90.0, vS.x);
  gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * k * (0.35 + 0.5 * uSnow), 1.0);
}`, {}, ADD), 24);
}

const GLOWS = 56;
/** Ореолы вокруг ламп: снежный воздух светится. */
export class Glows {
  readonly mesh: THREE.Mesh;
  private readonly p = new Float32Array(GLOWS * 4); private readonly c = new Float32Array(GLOWS * 3);
  private n = 0;
  constructor() {
    const g = sprites(GLOWS);
    g.setAttribute('iP', new THREE.InstancedBufferAttribute(this.p, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(this.c, 3));
    this.mesh = mesh(g, material(/* glsl */ `
attribute vec4 iP;
attribute vec3 iC;
varying vec2 vQ;
varying vec3 vC;
void main(){
  vQ = position.xy; vC = iC;
  vec4 v = viewMatrix * vec4(iP.xyz, 1.0);
  v.z += 2.5;
  gl_Position = projectionMatrix * (v + vec4(position.xy * iP.w, 0.0, 0.0));
}`, /* glsl */ `
varying vec2 vQ;
varying vec3 vC;
void main(){
  float r = length(vQ), k = max(1.0 - r, 0.0);
  gl_FragColor = vec4(vC * (k * k * 0.11 + 0.9 * exp(-r * r * 260.0)), 1.0);
}`, {}, ADD), 26);
  }
  begin(): void { this.n = 0; }
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number): void {
    if (this.n >= GLOWS) return;
    const i = this.n++;
    this.p[i * 4] = x; this.p[i * 4 + 1] = y; this.p[i * 4 + 2] = z; this.p[i * 4 + 3] = size;
    this.c[i * 3] = r; this.c[i * 3 + 1] = g; this.c[i * 3 + 2] = b;
  }
  end(): void {
    const g = this.mesh.geometry as THREE.InstancedBufferGeometry;
    g.instanceCount = this.n;
    (g.getAttribute('iP') as THREE.BufferAttribute).needsUpdate = true; (g.getAttribute('iC') as THREE.BufferAttribute).needsUpdate = true;
  }
}

const PUFFS = 420;
/** Брызги, водяная пыль и дым из труб. Свет берут от прожектора и ближних ламп. */
export class Puffs {
  readonly mesh: THREE.Mesh;
  private readonly p = new Float32Array(PUFFS * 4); private readonly q = new Float32Array(PUFFS * 4);
  private readonly v = new Float32Array(PUFFS * 3); private readonly life = new Float32Array(PUFFS); private readonly ttl = new Float32Array(PUFFS).fill(1);
  private readonly kind = new Uint8Array(PUFFS); private readonly floor = new Float32Array(PUFFS);
  private n = 0;
  constructor() {
    const g = sprites(PUFFS);
    g.setAttribute('iP', new THREE.InstancedBufferAttribute(this.p, 4)); g.setAttribute('iQ', new THREE.InstancedBufferAttribute(this.q, 4));
    this.mesh = mesh(g, material(/* glsl */ `
attribute vec4 iP, iQ;
varying vec2 vQ;
varying vec3 vC;
varying vec2 vS;
void main(){
  if (iQ.x <= 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vQ = position.xy; vS = iQ.yz;
  vec3 L, c = uSpotCol * spotAt(iP.xyz, L) * 0.55;
  for (int i = 0; i < NL; i++) c += uLC[i] * lampK(i, iP.xyz, L) * 0.75;
  c += towerAt(iP.xyz, normalize(uTower.xyz - iP.xyz)) * 0.4 + vec3(0.034, 0.040, 0.058) + vec3(0.3, 0.36, 0.5) * uFlash;
  vC = min(c, vec3(1.6)) * iQ.x;
  gl_Position = projectionMatrix * (viewMatrix * vec4(iP.xyz, 1.0) + vec4(position.xy * iP.w, 0.0, 0.0));
}`, /* glsl */ `
varying vec2 vQ;
varying vec3 vC;
varying vec2 vS;
void main(){
  float r = length(vQ);
  if (vS.y > 0.5) { gl_FragColor = vec4(vC * sst(1.0, 0.4, r) * 1.4, 1.0); return; }
  float n = texture2D(uNoiseA, vQ * 0.13 + vS.x).r * 0.6 + texture2D(uNoiseA, vQ * 0.42 + vS.x * 3.0).r * 0.4;
  gl_FragColor = vec4(vC * sst(1.0, 0.1, r) * sst(0.30, 0.72, n), 1.0);
}`, {}, ADD), 25);
  }
  /** kind: 0 — водяная пыль, 1 — капли, 2 — дым. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, ttl: number, a: number, kind: number): void {
    const i = this.n; this.n = (i + 1) % PUFFS;
    this.p[i * 4] = x; this.p[i * 4 + 1] = y; this.p[i * 4 + 2] = z; this.p[i * 4 + 3] = size;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.life[i] = this.ttl[i] = ttl; this.kind[i] = kind; this.floor[i] = y - 3.5;
    this.q[i * 4 + 1] = Math.random(); this.q[i * 4 + 2] = kind === 1 ? 1 : 0; this.q[i * 4 + 3] = a;
  }
  clear(): void { this.life.fill(0); }
  update(dt: number, wind: number): void {
    for (let i = 0; i < PUFFS; i++) {
      const o = i * 4, k = i * 3;
      if (this.life[i]! <= 0) { this.q[o] = 0; continue; }
      this.life[i]! -= dt;
      const a = 1 - this.life[i]! / this.ttl[i]!, kd = this.kind[i]!, d = kd === 1 ? 0.35 : 1.5;
      this.v[k]! += (SEA.dir[0] * wind - this.v[k]!) * d * dt; this.v[k + 2]! += (SEA.dir[1] * wind - this.v[k + 2]!) * d * dt;
      this.v[k + 1]! += (kd === 2 ? 0.8 - this.v[k + 1]! : kd === 1 ? -9.8 : -5.5) * dt;
      this.p[o]! += this.v[k]! * dt; this.p[o + 1]! += this.v[k + 1]! * dt; this.p[o + 2]! += this.v[k + 2]! * dt;
      if (kd !== 1) this.p[o + 3]! += dt * (kd === 2 ? 1.1 : 1.5);
      if (this.p[o + 1]! < this.floor[i]!) this.life[i] = 0;
      this.q[o] = this.q[o + 3]! * Math.min(1, a * (kd === 2 ? 5 : 12)) * Math.max(0, 1 - a) ** 1.4;
    }
    const g = this.mesh.geometry;
    (g.getAttribute('iP') as THREE.BufferAttribute).needsUpdate = true; (g.getAttribute('iQ') as THREE.BufferAttribute).needsUpdate = true;
  }
}

const SEG = 28;
/** Буксирный трос: провисает в покое, выпрямляется и звенит под нагрузкой. */
export class Line {
  readonly mesh: THREE.Mesh;
  private readonly p = new Float32Array((SEG + 1) * 6);
  private readonly heat = { value: 0 };
  constructor() {
    const g = new THREE.BufferGeometry(), side = new Float32Array((SEG + 1) * 2), id: number[] = [];
    for (let i = 0; i <= SEG; i++) { side[i * 2] = -1; side[i * 2 + 1] = 1; if (i < SEG) id.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('aSide', new THREE.BufferAttribute(side, 1)); g.setIndex(id);
    this.mesh = mesh(g, material(/* glsl */ `
attribute float aSide;
varying vec3 vP;
varying float vS;
uniform mat4 uAxis;
void main(){ vP = position; vS = aSide; vec4 v = viewMatrix * vec4(position, 1.0); v.xy += normalize((viewMatrix * vec4(uAxis[0].xyz, 0.0)).yx * vec2(-1.0, 1.0)) * aSide * 0.17; v.z += 0.25; gl_Position = projectionMatrix * v; }`, /* glsl */ `
varying vec3 vP;
varying float vS;
uniform float uHeat;
void main(){
  vec3 E = lightAt(vP, normalize(vec3(0.0, 0.8, 0.2) + (uCam - vP) * 0.002), 0.6, vec2(0.0));
  vec3 alb = vec3(0.42, 0.33, 0.19) * (1.0 - 0.5 * vS * vS);
  gl_FragColor = vec4(applyFog(alb * (E + 0.02), vP) + vec3(1.0, 0.16, 0.03) * uHeat * uHeat * 0.9, 1.0);
}`, { uHeat: this.heat, uAxis: { value: new THREE.Matrix4() } }, { side: THREE.DoubleSide }), 6);
  }
  update(a: THREE.Vector3, b: THREE.Vector3, slack: number, tension: number, part: number, t: number, sea: (x: number, z: number) => number): void {
    const m = (this.mesh.material as THREE.ShaderMaterial).uniforms.uAxis!.value as THREE.Matrix4;
    m.elements[0] = b.x - a.x; m.elements[1] = b.y - a.y; m.elements[2] = b.z - a.z;
    this.heat.value = Math.min(1, Math.max(0, (tension - 0.72) * 1.7));
    for (let i = 0; i <= SEG; i++) {
      const k = (i / SEG) * part, w = 4 * k * (1 - k), o = i * 6, ring = Math.sin(t * 55 + i) * 0.10 * Math.max(0, tension - 0.7) * w;
      const x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k;
      let y = a.y + (b.y - a.y) * k - slack * w + ring + (part < 1 ? Math.sin(k * 3.1) * 3 : 0);
      if (i % 4 === 0 || y < 2.5) y = Math.max(y, sea(x, z) + 0.05);
      this.p[o] = this.p[o + 3] = x; this.p[o + 1] = this.p[o + 4] = y; this.p[o + 2] = this.p[o + 5] = z;
    }
    (this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }
}
export { LIGHTS };
