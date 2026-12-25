import * as THREE from 'three';
import { screenTriangle, sprites } from './shared';

const SPAN = 256, N = 640, MAX = 64;
/** Карта пены вокруг буксира: следы штампуются, медленно тают и рвутся в кружево уже в шейдере моря. */
export class Foam {
  readonly uniforms = { uFoam: { value: null as THREE.Texture | null }, uFoamAt: { value: new THREE.Vector3(0, 0, 1 / SPAN) } };
  private a: THREE.WebGLRenderTarget; private b: THREE.WebGLRenderTarget;
  private readonly cam = new THREE.Camera();
  private readonly fade: THREE.ShaderMaterial; private readonly fadeScene = new THREE.Scene(); private readonly stampScene = new THREE.Scene();
  private readonly s0 = new Float32Array(MAX * 4); private readonly s1 = new Float32Array(MAX * 4);
  private readonly geo: THREE.InstancedBufferGeometry;
  private count = 0; private cx = 0; private cz = 0; private fresh = true;

  constructor(noise: THREE.Texture) {
    const mk = (): THREE.WebGLRenderTarget => { const t = new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }); return t; };
    this.a = mk(); this.b = mk();
    this.fade = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tA; uniform vec2 uShift; uniform float uKeep, uSub;
void main(){
  vec2 p = vUv + uShift, e = vec2(${(1 / N).toFixed(6)}, 0.0);
  float v = 0.0;
  if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) {
    float c = texture2D(tA, p).r, n = (texture2D(tA, p + e).r + texture2D(tA, p - e).r + texture2D(tA, p + e.yx).r + texture2D(tA, p - e.yx).r) * 0.25;
    v = max(mix(c, n, 0.045) * uKeep - uSub, 0.0);
  }
  gl_FragColor = vec4(v, 0.0, 0.0, 1.0);
}`,
      uniforms: { tA: { value: null }, uShift: { value: new THREE.Vector2() }, uKeep: { value: 1 }, uSub: { value: 0 } }, depthTest: false, depthWrite: false,
    });
    const q = new THREE.Mesh(screenTriangle(), this.fade); q.frustumCulled = false; this.fadeScene.add(q);
    const g = this.geo = sprites(MAX);
    g.setAttribute('i0', new THREE.InstancedBufferAttribute(this.s0, 4)); g.setAttribute('i1', new THREE.InstancedBufferAttribute(this.s1, 4));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `attribute vec4 i0, i1; varying vec2 vQ, vW; varying vec4 vI;
void main(){ vQ = position.xy; vI = i1; float c = cos(i1.x), s = sin(i1.x); vec2 o = position.xy * i0.zw; vec2 p = i0.xy + vec2(c * o.x + s * o.y, s * o.x - c * o.y); vW = p; gl_Position = vec4((p - vec2(uC.x, uC.y)) * ${(2 / SPAN).toFixed(6)}, 0.0, 1.0); }`.replace('attribute vec4 i0', 'uniform vec2 uC; attribute vec4 i0'),
      fragmentShader: /* glsl */ `precision highp float; varying vec2 vQ, vW; varying vec4 vI; uniform sampler2D tN; uniform float uT;
void main(){
  float n = texture2D(tN, vW * 0.045 + uT * 0.03).r, m = texture2D(tN, vW * 0.17 - uT * 0.05).r, v;
  float r = length(vQ);
  if (vI.z < 0.5) v = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.9);
  else if (vI.z < 1.5) v = smoothstep(0.30, 0.05, abs(r - 0.72 + (n - 0.5) * 0.35)) * (0.45 + 0.9 * m);
  else { float arm = abs(abs(vQ.x) - (0.10 + 0.40 * (1.0 - vQ.y))); v = smoothstep(0.13, 0.0, arm + (m - 0.5) * 0.12) * smoothstep(-1.0, 0.2, vQ.y) * (0.4 + m); }
  gl_FragColor = vec4(v * vI.y, 0.0, 0.0, 1.0);
}`,
      uniforms: { uC: { value: new THREE.Vector2() }, tN: { value: noise }, uT: { value: 0 } }, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));
    m.frustumCulled = false; this.stampScene.add(m);
  }
  /** kind: 0 — пятно, 1 — кольцо, 2 — усы от носа. */
  stamp(x: number, z: number, rx: number, rz: number, turn: number, power: number, kind: number): void {
    if (this.count >= MAX || power < 0.02) return;
    const i = this.count++ * 4;
    this.s0[i] = x; this.s0[i + 1] = z; this.s0[i + 2] = rx; this.s0[i + 3] = rz;
    this.s1[i] = turn; this.s1[i + 1] = power; this.s1[i + 2] = kind;
  }
  reset(): void { this.fresh = true; }
  render(r: THREE.WebGLRenderer, dt: number, x: number, z: number, t: number): void {
    const px = SPAN / N, nx = Math.round(x / px) * px, nz = Math.round(z / px) * px, u = this.fade.uniforms;
    if (this.fresh) { this.cx = nx + 1e4; this.fresh = false; }
    (u.uShift!.value as THREE.Vector2).set((nx - this.cx) / SPAN, (nz - this.cz) / SPAN);
    this.cx = nx; this.cz = nz;
    u.uKeep!.value = Math.exp(-dt * 0.17); u.uSub!.value = dt * 0.018; u.tA!.value = this.a.texture;
    const old = r.autoClear; r.autoClear = false;
    r.setRenderTarget(this.b); r.render(this.fadeScene, this.cam);
    this.geo.instanceCount = this.count;
    if (this.count) {
      for (const n of ['i0', 'i1']) (this.geo.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true;
      const su = ((this.stampScene.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
      (su.uC!.value as THREE.Vector2).set(nx, nz); su.uT!.value = t % 100;
      r.render(this.stampScene, this.cam);
    }
    r.autoClear = old; this.count = 0;
    [this.a, this.b] = [this.b, this.a];
    this.uniforms.uFoam.value = this.a.texture;
    this.uniforms.uFoamAt.value.set(nx, nz, 1 / SPAN);
  }
}
