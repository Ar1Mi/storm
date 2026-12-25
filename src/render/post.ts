import * as THREE from 'three';
import { LIGHT, MINIATURE, type QualityPreset } from '../config';
import { screenTriangle } from './shared';

const VS = 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const HEAD = `precision highp float; varying vec2 vUv; uniform sampler2D tA; uniform vec2 uPx;
float sst(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
uniform vec2 uBand;
/** Полоса резкости поперёк кадра, как у объектива со сдвигом. */
float coc(vec2 uv){ return sst(${MINIATURE.band.toFixed(3)}, ${MINIATURE.soft.toFixed(3)}, abs(uv.y - uBand.x)) * uBand.y; }
`;

/** HDR-кадр → размытие макета (боке) → сдержанный bloom → ACES, виньетка, зерно, дизеринг. */
export class Post {
  readonly target: THREE.WebGLRenderTarget;
  /** x — центр резкой полосы, y — сила размытия. */
  readonly band = new THREE.Vector2(0.5, 1);
  private readonly soft: THREE.WebGLRenderTarget; private readonly soft2: THREE.WebGLRenderTarget; private readonly soft3: THREE.WebGLRenderTarget; private readonly gap: number;
  private readonly mips: THREE.WebGLRenderTarget[] = [];
  private readonly scene = new THREE.Scene(); private readonly cam = new THREE.Camera();
  private readonly quad: THREE.Mesh;
  private readonly half: THREE.ShaderMaterial; private readonly bokeh: THREE.ShaderMaterial; private readonly clean: THREE.ShaderMaterial; private readonly down: THREE.ShaderMaterial; private readonly up: THREE.ShaderMaterial; private readonly final: THREE.ShaderMaterial;

  constructor(w: number, h: number, q: QualityPreset) {
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.target = new THREE.WebGLRenderTarget(w, h, { ...opt, samples: q.msaa });
    let mw = Math.max(2, w >> 1), mh = Math.max(2, h >> 1);
    this.soft = new THREE.WebGLRenderTarget(mw, mh, { ...opt, depthBuffer: false }); this.soft2 = new THREE.WebGLRenderTarget(mw, mh, { ...opt, depthBuffer: false }); this.soft3 = new THREE.WebGLRenderTarget(mw, mh, { ...opt, depthBuffer: false }); this.gap = 0.95 / Math.sqrt(q.bokeh);
    for (let i = 0; i < q.bloomLevels; i++) { this.mips.push(new THREE.WebGLRenderTarget(mw, mh, { ...opt, depthBuffer: false })); mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1); }
    const mk = (fs: string, u: Record<string, THREE.IUniform>, add = false): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: HEAD + fs, uniforms: { tA: { value: null }, uPx: { value: new THREE.Vector2() }, uBand: { value: this.band }, ...u }, depthTest: false, depthWrite: false,
      ...(add ? { blending: THREE.AdditiveBlending, transparent: true } : {}),
    });
    this.half = mk('void main(){ vec3 c = min(texture2D(tA, vUv).rgb, vec3(14.0)); gl_FragColor = vec4(c, 1.0); }', {});
    // Диск с золотым углом: яркие точки расплываются в кружки
    this.bokeh = mk(/* glsl */ `
uniform float uR;
void main(){
  float k = coc(vUv);
  vec3 s = texture2D(tA, vUv).rgb; float n = 1.0;
  if (k > 0.01) for (int i = 1; i < ${q.bokeh}; i++) {
    float f = float(i), r = sqrt(f / ${q.bokeh}.0), a = f * 2.39996;
    vec2 p = vUv + vec2(cos(a), sin(a)) * r * k * uR * uPx;
    float w = sst(-0.02, 0.10, coc(p));
    s += texture2D(tA, p).rgb * w; n += w;
  }
  gl_FragColor = vec4(s / n, 1.0);
}`, { uR: { value: 10 } });
    this.clean = mk(/* glsl */ `
uniform float uR;
void main(){
  float k = coc(vUv) * uR;
  vec3 s = texture2D(tA, vUv).rgb;
  if (k > 0.2) { for (int i = 1; i < 13; i++) { float a = float(i) * 2.39996; s += texture2D(tA, vUv + vec2(cos(a), sin(a)) * sqrt(float(i) / 12.0) * 1.55 * k * uPx).rgb; } s /= 13.0; }
  gl_FragColor = vec4(s, 1.0);
}`, { uR: { value: 3 } });
    this.down = mk(/* glsl */ `
uniform float uFirst;
vec3 s(vec2 o){ vec3 c = texture2D(tA, vUv + o * uPx).rgb; if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= sst(0.35, 1.8, l); c /= 1.0 + l * 0.08; } return c; }
void main(){ gl_FragColor = vec4(s(vec2(0.0)) * 0.25 + (s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0))) * 0.125 + (s(vec2(-1.0, 0.0)) + s(vec2(1.0, 0.0)) + s(vec2(0.0, 1.0)) + s(vec2(0.0, -1.0))) * 0.0625, 1.0); }`, { uFirst: { value: 0 } });
    this.up = mk(/* glsl */ `
vec3 s(vec2 o){ return texture2D(tA, vUv + o * uPx).rgb; }
void main(){ gl_FragColor = vec4((s(vec2(-1.0, 0.0)) + s(vec2(1.0, 0.0)) + s(vec2(0.0, 1.0)) + s(vec2(0.0, -1.0))) * 0.17 + (s(vec2(-1.0)) + s(vec2(1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, -1.0))) * 0.08, 1.0); }`, {}, true);
    this.final = mk(/* glsl */ `
uniform sampler2D tBloom, tSoft;
uniform float uT, uExp, uFade;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 c = mix(texture2D(tA, vUv).rgb, texture2D(tSoft, vUv).rgb, sst(0.02, 0.16, coc(vUv)));
  c += texture2D(tBloom, vUv).rgb * 0.040;
  vec2 q = vUv - 0.5;
  c *= mix(1.0, 0.40, sst(0.32, 0.84, length(q * vec2(0.92, 0.92))));
  c = aces(c * uExp);
  c = pow(c, vec3(1.0 / 2.2));
  // Насыщеннее и контрастнее — как снимок макета
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  c = mix(vec3(l), c, ${MINIATURE.saturation.toFixed(2)});
  c = clamp(mix(vec3(0.30), c, ${MINIATURE.contrast.toFixed(2)}) + vec3(0.012, 0.010, 0.022) * (1.0 - l), 0.0, 1.0);
  vec2 g = gl_FragCoord.xy + fract(uT * 7.31) * vec2(913.0, 517.0);
  c += (h(g) + h(g + 51.7) - 1.0) * (0.010 + 0.026 * l * (1.0 - l));
  c += (vec3(h(g + 3.1), h(g + 7.7), h(g + 11.3)) + vec3(h(g + 23.1), h(g + 37.7), h(g + 41.3)) - 1.0) / 255.0;
  gl_FragColor = vec4(c * uFade, 1.0);
}`, { tBloom: { value: null }, tSoft: { value: null }, uT: { value: 0 }, uExp: { value: LIGHT.exposure }, uFade: { value: 1 } });
    this.quad = new THREE.Mesh(screenTriangle(), this.final);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  private pass(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, src: THREE.WebGLRenderTarget, dst: THREE.WebGLRenderTarget | null): void {
    m.uniforms.tA!.value = src.texture;
    (m.uniforms.uPx!.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
    this.quad.material = m; r.setRenderTarget(dst); r.render(this.scene, this.cam);
  }
  render(r: THREE.WebGLRenderer, time: number, fade: number): void {
    const n = this.mips.length, old = r.autoClear;
    r.autoClear = false;
    this.pass(r, this.half, this.target, this.soft2);
    this.bokeh.uniforms.uR!.value = this.soft.height * 0.0125 * MINIATURE.blur;
    this.pass(r, this.bokeh, this.soft2, this.soft3);
    this.clean.uniforms.uR!.value = (this.bokeh.uniforms.uR!.value as number) * this.gap;
    this.pass(r, this.clean, this.soft3, this.soft);
    for (let i = 0; i < n; i++) { this.down.uniforms.uFirst!.value = i === 0 ? 1 : 0; this.pass(r, this.down, i === 0 ? this.soft : this.mips[i - 1]!, this.mips[i]!); }
    for (let i = n - 1; i > 0; i--) this.pass(r, this.up, this.mips[i]!, this.mips[i - 1]!);
    const u = this.final.uniforms;
    u.tBloom!.value = this.mips[0]!.texture; u.tSoft!.value = this.soft.texture; u.uT!.value = time % 64; u.uFade!.value = fade;
    this.pass(r, this.final, this.target, null);
    r.autoClear = old;
  }
  dispose(): void {
    for (const t of [this.target, this.soft, this.soft2, this.soft3, ...this.mips]) t.dispose();
    for (const m of [this.half, this.bokeh, this.clean, this.down, this.up, this.final]) m.dispose();
    this.quad.geometry.dispose();
  }
}
