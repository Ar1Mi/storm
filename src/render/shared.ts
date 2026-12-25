import * as THREE from 'three';
import { LIGHT, SEA } from '../config';

const v3 = (x = 0, y = 0, z = 0): { value: THREE.Vector3 } => ({ value: new THREE.Vector3(x, y, z) });
const f = (x: number): { value: number } => ({ value: x });
const tex = (): { value: THREE.Texture | null } => ({ value: null });
export const LIGHTS = 10;

/** Единый набор uniform: все материалы ссылаются на одни и те же объекты. */
export const U = {
  uTime: f(0), uSea: { value: new THREE.Vector2(0, 0.7) },
  uCam: v3(), uFocus: v3(),
  uSpotPos: v3(), uSpotDir: v3(0, 0, -1), uSpotCol: v3(1.0, 0.90, 0.70), uSpotI: f(LIGHT.spotIntensity),
  uShadowMap: tex(), uShadowMat: { value: new THREE.Matrix4() }, uShadowOn: f(0), uShadowPx: f(1 / 1024),
  /** Точечные огни: место и спад, цвет, сторона (нулевая — во все стороны). 0–2 буксир, 3–5 траулер, 6 ракета, дальше — ближайшие береговые и буи. */
  uLP: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4(0, -999, 0, 1)) },
  uLC: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) },
  uLD: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) },
  /** Маяк: место фонаря и угол луча. */
  uTower: { value: new THREE.Vector4(-52, 25.5, -26, 0) },
  uAmb: v3(0.0052, 0.0060, 0.0105), uFlash: f(0),
  uFog: f(0.004), uFogCol: v3(0.0050, 0.0058, 0.0095), uFogFrom: f(290),
  uSnow: f(0.8), uWindOff: v3(), uWindVel: v3(),
  uNoiseA: tex(), uNoiseB: tex(),
  uRes: { value: new THREE.Vector2(1, 1) },
};

export const COMMON = /* glsl */ `
precision highp float;
#define NL ${LIGHTS}
uniform float uTime, uSpotI, uShadowOn, uShadowPx, uFlash, uFog, uFogFrom, uSnow;
uniform vec3 uCam, uFocus, uSpotPos, uSpotDir, uSpotCol, uAmb, uFogCol;
uniform vec4 uLP[NL], uTower;
uniform vec3 uLC[NL], uLD[NL];
uniform sampler2D uShadowMap, uNoiseA, uNoiseB;
uniform mat4 uShadowMat;
const vec2 WIND = vec2(${SEA.dir[0]}, ${SEA.dir[1]});
const vec3 WARM = vec3(1.0, 0.56, 0.2);

/** smoothstep, определённый и для убывающих границ. */
float sst(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }

float cone(float c){
  float e = clamp((c - ${Math.cos(LIGHT.spotOuter).toFixed(5)}) / ${(Math.cos(LIGHT.spotInner) - Math.cos(LIGHT.spotOuter)).toFixed(5)}, 0.0, 1.0);
  return e * (0.35 + 0.65 * e);
}
float spotAt(vec3 P, out vec3 L){
  vec3 d = uSpotPos - P;
  float r = length(d);
  L = d / r;
  return uSpotI * cone(dot(-L, uSpotDir)) / (1.0 + r * r * ${(1 / LIGHT.spotRange ** 2).toExponential(3)});
}
float shadowAt(vec3 P){
  if (uShadowOn < 0.5) return 1.0;
  vec4 q = uShadowMat * vec4(P, 1.0);
  if (q.w < 0.0) return 1.0;
  vec3 s = q.xyz / q.w * 0.5 + 0.5;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) return 1.0;
  float z = s.z - 0.0006, r = 0.0;
  r += step(z, texture2D(uShadowMap, s.xy + vec2(-0.7, -0.4) * uShadowPx).r);
  r += step(z, texture2D(uShadowMap, s.xy + vec2(0.7, -0.6) * uShadowPx).r);
  r += step(z, texture2D(uShadowMap, s.xy + vec2(-0.5, 0.8) * uShadowPx).r);
  r += step(z, texture2D(uShadowMap, s.xy + vec2(0.6, 0.6) * uShadowPx).r);
  return r * 0.25;
}
/** Луч маяка: узкий вращающийся веер. */
vec3 towerAt(vec3 P, vec3 N){
  vec3 d = uTower.xyz - P;
  float r = length(d), a = atan(-d.x, d.z) - uTower.w;
  a = abs(mod(a + 3.14159, 6.28318) - 3.14159);
  float b = exp(-a * a * 260.0) + 0.10 * exp(-a * a * 14.0);
  return vec3(1.0, 0.88, 0.66) * 2.2 * b * max(dot(N, d / r) * 0.9 + 0.1, 0.0) / (1.0 + r * r * 0.00007) * sst(10.0, 34.0, r);
}
float lampK(int i, vec3 P, out vec3 L){
  vec3 d = uLP[i].xyz - P;
  float r2 = dot(d, d);
  L = d / sqrt(r2);
  float k = 1.0 / (1.0 + r2 * uLP[i].w);
  k *= k * (1.0 + 0.15 * r2 * uLP[i].w);
  if (dot(uLD[i], uLD[i]) > 0.01) k *= 0.03 + 0.97 * sst(-0.05, 0.55, dot(-L, uLD[i]));
  return k;
}
/** Весь рассеянный свет. wrap — мягкость, skip — номера своих ламп (их свет запечён). */
vec3 lightAt(vec3 P, vec3 N, float wrap, vec2 skip){
  vec3 L;
  float s = spotAt(P, L);
  if (s > 0.002) s *= max((dot(N, L) + wrap) / (1.0 + wrap), 0.0) * shadowAt(P);
  vec3 c = uSpotCol * s + towerAt(P, N);
  for (int i = 0; i < NL; i++) {
    float n = float(i);
    if (n >= skip.x && n < skip.y) continue;
    float k = lampK(i, P, L);
    c += uLC[i] * k * max((dot(N, L) + wrap) / (1.0 + wrap), 0.0);
  }
  // Небо: слабый холодный отсвет с наветренной стороны, рисует форму волн и крыш
  vec3 K = normalize(vec3(-0.62, 0.52, -0.58));
  c += uAmb * (0.55 + 0.45 * N.y) + vec3(0.036, 0.044, 0.070) * pow(max(dot(N, K), 0.0), 1.5);
  c += vec3(0.42, 0.50, 0.72) * uFlash * max(dot(N, K) * 0.8 + 0.12, 0.0);
  return c;
}
vec3 applyFog(vec3 col, vec3 P){
  float t = exp(-uFog * max(distance(P, uCam) - uFogFrom, 0.0));
  return col * t + (uFogCol + vec3(0.05, 0.06, 0.09) * uFlash) * (1.0 - t);
}
`;

export function material(vs: string, fs: string, extra: Record<string, THREE.IUniform> = {}, opts: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: COMMON + vs, fragmentShader: COMMON + fs, uniforms: { ...(U as unknown as Record<string, THREE.IUniform>), ...extra }, ...opts });
}
export function screenTriangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}
/** Заготовка для множества квадратиков, обращённых к камере. */
export function sprites(n: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = n;
  return g;
}
