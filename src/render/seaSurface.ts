import * as THREE from 'three';
import { WAVES_GLSL } from '../sim/waves';
import { material } from './shared';

/** Море: сетка лежит ровно под кадром, гребни рвутся в пену, огни отражаются дорожками. */
export class SeaSurface {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uGrid: { value: new THREE.Vector4(0, 0, 100, 100) }, uGridX: { value: new THREE.Vector2(1, 0) },
    uTugInv: { value: new THREE.Matrix4() }, uTrInv: { value: new THREE.Matrix4() },
  };
  constructor(foam: Record<string, THREE.IUniform>, nx: number, ny: number) {
    this.mesh = new THREE.Mesh(this.grid(nx, ny), material(/* glsl */ `
${WAVES_GLSL}
uniform vec4 uGrid;
uniform vec2 uGridX;
varying vec3 vP;
varying vec2 vQ;
void main(){
  vec2 l = position.xy * uGrid.zw;
  vQ = uGrid.xy + uGridX * l.x + vec2(-uGridX.y, uGridX.x) * l.y;
  vP = vec3(vQ.x, 0.0, vQ.y) + waveOffset(vQ);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`, /* glsl */ `
${WAVES_GLSL}
varying vec3 vP;
varying vec2 vQ;
uniform sampler2D uFoam;
uniform vec3 uFoamAt;
uniform mat4 uTugInv, uTrInv;
/** Расстояние до борта в плане: меньше нуля — внутри корпуса. */
float hull(vec3 p, float half_, float beam){
  float f = -p.z, t = clamp((f - 1.0) / (half_ - 1.0), 0.0, 1.0);
  float w = beam * pow(max(1.0 - pow(t, 2.3), 0.0), 0.62);
  return max(abs(p.x) - w, max(f - half_, -f - half_ + 0.5));
}
void main(){
  vec3 a = (uTugInv * vec4(vP, 1.0)).xyz, b = (uTrInv * vec4(vP, 1.0)).xyz;
  float ha = hull(a, 11.8, 4.0), hb = hull(b, 13.7, 4.2);
  if ((ha < -0.15 && a.y < 4.5) || (hb < -0.15 && b.y < 4.5)) discard;
  float fold, lag;
  vec3 N = waveNormal(vQ, fold, lag), V = normalize(uCam - vP);
  float st = uSea.y * shelter(vQ);
  vec2 w = WIND, wp = vec2(-w.y, w.x);
  // Рябь двух размеров бежит по ветру
  vec2 r1 = texture2D(uNoiseB, vQ * 0.031 - w * uTime * 0.050).rg - 0.5, r2 = texture2D(uNoiseB, vec2(dot(vQ, wp) * 0.05, dot(vQ, w) * 0.115 - uTime * 0.21)).rg - 0.5;
  float near = 0.35 + 0.65 * st;
  vec3 D = normalize(N + vec3(r1.x + r2.x * w.y, 0.0, r1.y + r2.y) * 1.05 * near);

  // Пена: гребень, кружево за гребнем, полосы по ветру, следы судов
  float big = texture2D(uNoiseA, vQ * 0.011 + 0.3).r;
  vec2 dq = vQ + (texture2D(uNoiseB, vQ * 0.021).rg - 0.5) * 6.0;
  float l1 = 1.0 - texture2D(uNoiseA, dq * 0.030).g, l2 = 1.0 - texture2D(uNoiseA, dq * 0.095 + 0.31).g, fine = texture2D(uNoiseA, vQ * 0.33).r;
  float lace = l1 * 0.42 + l2 * 0.34 + fine * 0.42;
  float streak = texture2D(uNoiseA, vec2(dot(dq, wp) * 0.055, dot(dq, w) * 0.0065)).r;
  float crest = sst(0.78, 0.46, fold), tail = sst(0.90, 0.52, lag);
  float wake = texture2D(uFoam, (vQ - uFoamAt.xy) * uFoamAt.z + 0.5).r;
  float cover = crest * (0.75 + 0.6 * big) + tail * 0.62 * (0.35 + big) + sst(0.48, 0.80, streak) * 0.46 * st * (0.4 + 0.6 * tail) + wake * 1.05;
  float foam = sst(1.02 - cover, 1.36 - cover, lace) * min(cover * 2.4, 1.0);
  foam = clamp(foam * (0.62 + 0.6 * sst(0.25, 0.7, l2 * 0.6 + fine * 0.5)) + sst(0.85, 1.25, cover) * 0.45, 0.0, 1.0);
  float mist = clamp(cover, 0.0, 1.0) * 0.10;

  vec3 F = normalize(mix(D, N, 0.35));
  float dark = mix(0.30, 1.0, sst(-0.2, 3.6, min(ha, hb)));
  vec3 E = lightAt(vP, F, 0.18, vec2(0.0)) * dark;
  // Тело воды: почти чёрное, на просвет в гребне зелёное
  float thin = sst(0.9, 0.45, fold);
  vec3 body = mix(vec3(0.013, 0.023, 0.032), vec3(0.040, 0.080, 0.082), thin * 0.8 + mist);
  vec3 col = body * (E + vec3(0.020, 0.026, 0.040) * sst(-0.05, 0.42, dot(N.xz, -WIND)));
  float fr = 0.030 + 0.85 * pow(1.0 - max(dot(D, V), 0.0), 5.0);
  vec3 R = reflect(-V, D), L;
  vec3 spec = (vec3(0.052, 0.064, 0.098) + vec3(0.5, 0.6, 0.85) * uFlash) * (0.35 + 2.2 * sst(0.92, 0.25, R.y)) * (0.45 + 0.55 * sst(-0.5, 0.6, dot(R.xz, -WIND)));
  float s = spotAt(vP, L);
  if (s > 0.002) spec += uSpotCol * s * shadowAt(vP) * (pow(max(dot(R, L), 0.0), 90.0) * 16.0 + pow(max(dot(R, L), 0.0), 9.0) * 0.8);
  for (int i = 0; i < NL; i++) { float k = lampK(i, vP, L); spec += uLC[i] * sqrt(k) * 0.5 * (pow(max(dot(R, L), 0.0), 130.0) * 20.0 + pow(max(dot(R, L), 0.0), 14.0) * 0.6); }
  col += spec * fr * dark;
  vec3 foamC = vec3(0.46, 0.52, 0.58) * (0.22 + 0.62 * fine + 0.42 * l2);
  E /= 1.0 + 0.16 * max(E.r, E.b); // яркая пена не выгорает в белое
  col = mix(col, foamC * E, foam * (0.9 - 0.25 * (1.0 - fine)));
  gl_FragColor = vec4(applyFog(col, vP), 1.0);
}`, { ...this.uniforms, ...foam }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }
  private grid(nx: number, ny: number): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), p = new Float32Array((nx + 1) * (ny + 1) * 3), id = new Uint32Array(nx * ny * 6);
    for (let j = 0, k = 0; j <= ny; j++) for (let i = 0; i <= nx; i++, k += 3) { p[k] = i / nx - 0.5; p[k + 1] = j / ny - 0.5; }
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; id[k++] = a; id[k++] = b; id[k++] = a + 1; id[k++] = a + 1; id[k++] = b; id[k++] = b + 1; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(new THREE.BufferAttribute(id, 1));
    return g;
  }
  resize(nx: number, ny: number): void { this.mesh.geometry.dispose(); this.mesh.geometry = this.grid(nx, ny); }
}
