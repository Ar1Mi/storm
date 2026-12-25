import * as THREE from 'three';
import type { Model } from './model';
import { material } from './shared';

export type PropMaps = 'ao' | 'wear' | 'lamp';
export interface PropOptions {
  /** Номера собственных ламп [от, до): их свет уже запечён. */
  own?: [number, number];
  lampK?: { value: number };
  /** Какие окна и огни горят: 0…1 против порога в модели. */
  wake?: { value: number };
  snow?: number;
  /** Насколько обледенел. */
  ice?: number;
  defines?: Record<string, string>;
}

const VS = /* glsl */ `
attribute vec4 aCol;
attribute vec2 aUv2;
varying vec3 vP, vN, vO, vC, vNo;
varying vec2 vUv, vUv2;
varying float vFlash;
flat varying int vT;
uniform float uSize;
#ifdef FLASH
attribute float aFlash;
#endif
void main(){
  mat4 M = modelMatrix;
  vO = position * uSize;
  vFlash = 1.0;
#ifdef USE_INSTANCING
  M = M * instanceMatrix;
  vO = vO * length(instanceMatrix[0].xyz) + instanceMatrix[3].zxy * 0.37;
#endif
#ifdef FLASH
  vFlash = aFlash;
#endif
  vNo = normal;
  vN = mat3(M) * normal;
  vC = aCol.rgb * aCol.rgb;
  vT = int(aCol.a * 255.0 + 0.5);
  vUv = uv; vUv2 = aUv2;
  vP = (M * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;

const FS = /* glsl */ `
varying vec3 vP, vN, vO, vC, vNo;
varying vec2 vUv, vUv2;
varying float vFlash;
flat varying int vT;
uniform sampler2D tAo, tLamp, tWear;
uniform float uLampS, uLampK, uSnowLay, uIce, uWake;
uniform vec2 uOwn;
const int PAINT = 0, WALL = 1, RUBBER = 2, STEEL = 3, PLASTIC = 4, WOOD = 7, GLOW = 8, HULL = 13, DECK = 14, GLASS = 15, WINDOW = 16, ROPE = 17, CANVAS = 18, ICE = 19, ROCK = 20, SNOW = 21;
const float ROUGH[22] = float[22](0.42, 0.75, 0.80, 0.34, 0.40, 0.32, 0.60, 0.80, 0.5, 0.45, 0.4, 0.95, 0.2, 0.40, 0.70, 0.06, 0.2, 0.9, 0.85, 0.12, 0.62, 0.92);
const float BUMP[22] = float[22](0.10, 0.22, 0.08, 0.05, 0.05, 0.02, 0.15, 0.25, 0.0, 0.08, 0.0, 0.0, 0.0, 0.16, 0.25, 0.0, 0.0, 0.40, 0.5, 0.10, 0.85, 0.35);
void main(){
  vec3 N = normalize(vN), V = normalize(uCam - vP), an = abs(normalize(vNo));
  vec2 p;
  if (an.x > an.y && an.x > an.z) p = vO.zy; else if (an.y > an.z) p = vO.xz; else p = vO.xy;
  float n1 = texture2D(uNoiseA, p * 0.11 + 0.13).r;
  float n2 = texture2D(uNoiseA, p * 0.62 + vec2(1.9, 1.3) * (n1 - 0.5)).r;
  float ao = texture2D(tAo, vUv).r, w = texture2D(tWear, vUv).r, lm = texture2D(tLamp, vUv).r;
  float edge = sst(0.5, 0.95, w), cav = sst(0.5, 0.12, w);
  vec3 alb = vC, emit = vec3(0.0);
  float rough = ROUGH[vT], metal = vT == STEEL ? 1.0 : 0.0;
  if (vT == PAINT || vT == HULL) {
    float side = 1.0 - sst(0.5, 0.8, an.y);
    float run = texture2D(uNoiseA, p * vec2(0.62, 0.04) + 0.37).r;
    float rust = sst(0.56, 0.76, run * 0.72 + n2 * 0.22 + cav * 0.22) * side * (vT == PAINT ? 0.45 : 0.9);
    float chip = sst(0.56, 0.72, edge * 0.62 + n2 * 0.42);
    alb *= 0.7 + 0.6 * n1;
    alb = mix(alb, vec3(0.15, 0.058, 0.022), clamp(rust + chip * 0.45, 0.0, 1.0));
    rough = mix(rough + (n2 - 0.5) * 0.15, 0.85, rust);
  } else if (vT == WALL || vT == WOOD) {
    // Доски обшивки
    float line = abs(fract(p.y * 3.2) - 0.5);
    alb *= (0.62 + 0.7 * n2) * (vT == WALL ? 0.72 + 0.28 * sst(0.02, 0.10, line) : 1.0);
  } else if (vT == ROCK) {
    float layer = texture2D(uNoiseA, vec2(vO.y * 0.17 + n1 * 0.3, 0.4)).r;
    alb *= 0.45 + 0.9 * layer * n2 * 1.6;
    rough = 0.42 + 0.4 * n2;
    alb *= mix(0.45, 1.0, sst(0.8, 4.5, vP.y));
  } else if (vT == DECK || vT == ROPE || vT == CANVAS) alb *= 0.5 + 0.95 * n2;
  else alb *= 0.75 + 0.5 * n2;
  alb *= 1.0 - 0.6 * cav;

  // Снег: на горизонтальном и в углах. У воды его смывает
  float lay = N.y + (n2 - 0.5) * 0.45 + cav * 0.35;
  float snow = sst(0.52, 0.80, lay) * sst(0.24, 0.50, n1 * 0.7 + n2 * 0.25 + cav * 0.35) * uSnowLay;
  if (vT == ROCK) snow = sst(0.55, 0.78, lay) * sst(0.32, 0.50, n1 * 0.75 + n2 * 0.25) * sst(2.0, 5.5, vP.y + n2 * 3.0) * uSnowLay;
  if (vT == SNOW) { snow = 1.0; alb = vec3(0.72, 0.78, 0.85); }
  float rime = sst(0.58, 0.85, n1 * 0.6 + n2 * 0.5) * uIce * (1.0 - snow);
  if (vT == GLASS || vT == WINDOW || vT == GLOW) { snow = 0.0; rime = 0.0; }
  if (vT == WINDOW) {
    // Переплёт, занавеска и тёплая комната за стеклом
    vec2 q = vUv2;
    float bar = 1.0 - sst(0.03, 0.055, min(abs(q.x - 0.5), abs(q.y - 0.62)));
    float lit = vC.r * step(vC.b, uWake + 0.001);
    vec3 tone = mix(vec3(1.0, 0.50, 0.17), vec3(1.0, 0.72, 0.40), vC.g);
    emit = tone * lit * 1.55 * (0.45 + 0.75 * q.y) * (0.7 + 0.6 * n1) * (1.0 - 0.85 * bar);
    alb = vec3(0.015);
  }
  if (vT == GLOW) { emit = vC * 9.0 * step(vUv2.x, uWake + 0.001) * vFlash; alb = vec3(0.0); }
  alb = mix(alb, vec3(0.50, 0.56, 0.63), rime * 0.8);
  alb = mix(alb, vec3(0.43, 0.46, 0.51) * (0.78 + 0.42 * n2), snow);
  rough = mix(mix(rough, 0.45, rime), 0.92, snow);
  metal *= 1.0 - max(snow, rime);
  vec2 gr = texture2D(uNoiseB, p * mix(0.7, 0.24, max(snow, float(vT == ROCK)))).rg * 2.0 - 1.0;
  vec3 T = an.x > an.y && an.x > an.z ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 B = an.y > an.x && an.y > an.z ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
  N = normalize(N - (T * gr.x + B * gr.y) * mix(BUMP[vT], 0.45, snow));

  float open = 0.12 + 0.88 * ao * ao;
  vec3 E = lightAt(vP, N, 0.05, uOwn) * open + WARM * mix(vec3(1.0), vec3(1.0, 1.35, 2.1), 0.42) * uLampK * lm * lm * uLampS;
  vec3 col = alb * (1.0 - metal) * E;
  // Блики: прожектор и ближние огни
  vec3 R = reflect(-V, N), L;
  float a2 = max(rough * rough, 0.03), sh = min(2.0 / (a2 * a2) - 1.0, 400.0), nrm = min((sh + 2.0) * 0.12, 24.0);
  float sp = spotAt(vP, L);
  vec3 spec = E * 0.5 * (0.3 + metal);
  if (sp > 0.002) spec += uSpotCol * sp * shadowAt(vP) * pow(max(dot(R, L), 0.0), sh) * nrm;
  for (int i = 0; i < NL; i++) { float k = lampK(i, vP, L); spec += uLC[i] * k * pow(max(dot(R, L), 0.0), sh) * nrm * 0.5; }
  float fr = 0.04 + 0.6 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  col += spec * mix(vec3(fr), alb, metal) * (1.0 - 0.85 * snow) * open;
  gl_FragColor = vec4(applyFog(col, vP) + emit, 1.0);
}`;

let blank: THREE.DataTexture | null = null;
const black = (): THREE.DataTexture => {
  if (!blank) { blank = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat); blank.needsUpdate = true; }
  return blank;
};

export function propMaterial(m: Model, o: PropOptions = {}): THREE.ShaderMaterial {
  const maps = m.maps as Record<string, THREE.Texture | undefined>;
  return material(VS, FS, {
    tAo: { value: maps.ao }, tWear: { value: maps.wear }, tLamp: { value: maps.lamp ?? black() },
    uLampS: { value: m.light.lamp ?? 1 }, uLampK: o.lampK ?? { value: 0 }, uSnowLay: { value: o.snow ?? 1 }, uIce: { value: o.ice ?? 0.15 },
    uWake: o.wake ?? { value: 1 }, uOwn: { value: new THREE.Vector2(...(o.own ?? [0, 0])) }, uSize: { value: m.parts[0]!.pose.getMaxScaleOnAxis() },
  }, { defines: { ...o.defines } });
}
