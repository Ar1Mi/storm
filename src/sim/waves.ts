import { SEA } from '../config';
import { smooth } from './math';

/** Волны Герстнера. Одна таблица и для физики, и для шейдера: суда качаются ровно на той воде, что в кадре. */
const N = SEA.waves.length;
const W0 = Math.atan2(SEA.dir[1], SEA.dir[0]);
const DX = new Float64Array(N), DZ = new Float64Array(N), K = new Float64Array(N), A = new Float64Array(N), OM = new Float64Array(N), PH = new Float64Array(N);
SEA.waves.forEach(([deg, len, amp, ph], i) => {
  const a = W0 + (deg * Math.PI) / 180;
  DX[i] = Math.cos(a); DZ[i] = Math.sin(a); K[i] = (2 * Math.PI) / len; A[i] = amp; OM[i] = Math.sqrt(SEA.g * K[i]!); PH[i] = ph;
});

/** Доля высоты волны: в гавани тихо. */
export const shelter = (x: number, z: number): number => SEA.calm + (1 - SEA.calm) * smooth(SEA.calmFrom, SEA.calmTo, Math.hypot(x, z));

export class Sea {
  t = 0;
  storm = 0.7;
  /** Откуда вода пришла в последнюю точку at(): к этому месту прибита пена. */
  qx = 0; qz = 0;
  at(x: number, z: number): number {
    const s = this.storm * shelter(x, z);
    let px = x, pz = z, y = 0;
    for (let k = 0; k < 4; k++) {
      let dx = 0, dz = 0;
      y = 0;
      for (let i = 0; i < N; i++) {
        const th = K[i]! * (DX[i]! * px + DZ[i]! * pz) - OM[i]! * this.t + PH[i]!, a = A[i]! * s, c = Math.cos(th) * a * SEA.sharp;
        dx += DX[i]! * c; dz += DZ[i]! * c; y += Math.sin(th) * a;
      }
      px = x - dx; pz = z - dz;
    }
    this.qx = px; this.qz = pz;
    return y;
  }
}

const f = (x: number): string => x.toFixed(6);
/** uSea: x — время, y — шторм. Точка p до смещения. */
export const WAVES_GLSL = /* glsl */ `
uniform vec2 uSea;
float shelter(vec2 p){ float t = clamp((length(p) - ${f(SEA.calmFrom)}) / ${f(SEA.calmTo - SEA.calmFrom)}, 0.0, 1.0); return ${f(SEA.calm)} + ${f(1 - SEA.calm)} * t * t * (3.0 - 2.0 * t); }
vec3 waveOffset(vec2 p){
  vec3 o = vec3(0.0);
  float t;
${[...DX].map((_, i) => `  t = ${f(K[i]!)} * dot(vec2(${f(DX[i]!)}, ${f(DZ[i]!)}), p) - ${f(OM[i]!)} * uSea.x + ${f(PH[i]!)}; o += vec3(${f(DX[i]! * A[i]! * SEA.sharp)} * cos(t), ${f(A[i]!)} * sin(t), ${f(DZ[i]! * A[i]! * SEA.sharp)} * cos(t));`).join('\n')}
  return o * uSea.y * shelter(p);
}
/** Нормаль; fold — насколько сжат гребень (меньше — острее), lag — то же для воды сразу за гребнем. */
vec3 waveNormal(vec2 p, out float fold, out float lag){
  vec3 n = vec3(0.0);
  float t, s, l = 0.0, k = uSea.y * shelter(p);
${[...DX].map((_, i) => `  t = ${f(K[i]!)} * dot(vec2(${f(DX[i]!)}, ${f(DZ[i]!)}), p) - ${f(OM[i]!)} * uSea.x + ${f(PH[i]!)}; s = ${f(K[i]! * A[i]!)}; n += vec3(${f(DX[i]!)} * s * cos(t), ${f(SEA.sharp)} * s * sin(t), ${f(DZ[i]!)} * s * cos(t)); l += ${f(SEA.sharp)} * s * sin(t + ${i < 3 ? '0.85' : '0.4'});`).join('\n')}
  fold = 1.0 - n.y * k; lag = 1.0 - l * k;
  return normalize(vec3(-n.x * k, max(fold, 0.12), -n.z * k));
}`;
