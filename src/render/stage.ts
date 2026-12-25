import * as THREE from 'three';
import harborLamps from '../assets/harbor-lamps.json';
import { CAMERA, LIGHT, QUALITY, type QualityPreset } from '../config';
import { clamp, lerp, smooth, turn } from '../sim/math';
import { Ev, Phase, type World } from '../sim/world';
import type { Boat } from '../sim/boat';
import { Glows, Line, Puffs, makeBeam, makeSnow, makeTowerBeam } from './air';
import { Foam } from './foam';
import { partNode, type Model } from './model';
import { makeNoise } from './noiseTex';
import { Post } from './post';
import { propMaterial } from './propMaterial';
import { SeaSurface } from './seaSurface';
import { U } from './shared';

export interface Assets { tug: Model; trawler: Model; harbor: Model; rocks: Model }
export interface View { /** Точка прицела прожектора в долях кадра (−1…1) или null. */ aim: { x: number; y: number } | null; zoom: number }
const CASTER = 1, MOLE: readonly [number, number, number] = [47, 8.6, -13];
const WARM: readonly [number, number, number] = [1, 0.60, 0.27], AMBER: readonly [number, number, number] = [1, 0.46, 0.10];
const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), v2 = new THREE.Vector3(), q4 = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ'), one = new THREE.Vector3();

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(20, 1, 60, 900);
  readonly info = { calls: 0, triangles: 0 };
  quality: QualityPreset = QUALITY[2]!;
  fade = 0;
  yaw: number = CAMERA.yawHome;
  /** Где буксир и цель на экране (−1…1) — для указателя. */
  readonly tugAt = new THREE.Vector2(); readonly goalAt = new THREE.Vector3();
  /** Заставка: гавань на фоне, прожектор прямо по носу. */
  title = true;

  private readonly scene = new THREE.Scene();
  private readonly tug = new THREE.Group(); private readonly trawler = new THREE.Group();
  private readonly lampYaw: THREE.Group; private readonly radar: THREE.Group;
  private readonly harbor: THREE.Object3D[] = [];
  private readonly wake = { value: 0.05 }; private readonly wakeLamp = { value: 0 };
  private readonly rocks: THREE.InstancedMesh[] = []; private readonly rockAt: { x: number; z: number; m: THREE.Matrix4 }[][] = []; private buoys: THREE.InstancedMesh | null = null; private flash = new Float32Array(0);
  private readonly foam: Foam; private readonly sea: SeaSurface; private snow: THREE.Mesh; private readonly beam: THREE.Mesh; private readonly tower: THREE.Mesh;
  private readonly glows = new Glows(); private readonly puffs = new Puffs(); private readonly line = new Line();
  private post: Post;
  private shadow: THREE.WebGLRenderTarget | null = null; private readonly shadowCam = new THREE.PerspectiveCamera((LIGHT.spotOuter * 2.1 * 180) / Math.PI, 1, 1.4, 150);
  private readonly depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  private world!: World; private cursor = 0; private t = 0; private smoke = 0; private surf = 0; private w = 1; private h = 1;
  private readonly focus = new THREE.Vector3(); private readonly shake = { p: 0 };
  private span = 150; private ly = 0; private lp = -0.2; private zoom = 1;
  private readonly statics: { x: number; y: number; z: number; phase: number }[] = [];

  constructor(canvas: HTMLCanvasElement, private readonly assets: Assets) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.info.autoReset = false; r.setClearColor(0x000000, 1);
    const n = makeNoise(); U.uNoiseA.value = n.a; U.uNoiseB.value = n.b;
    this.foam = new Foam(n.a);
    this.sea = new SeaSurface(this.foam.uniforms, this.quality.gridX, this.quality.gridY);

    const tm = propMaterial(assets.tug, { own: [0, 3], lampK: { value: 1.5 }, ice: 0.10, snow: 0.7 });
    const [hull, lamp, radar] = assets.tug.parts.map((p) => partNode(p, tm)) as [ReturnType<typeof partNode>, ReturnType<typeof partNode>, ReturnType<typeof partNode>];
    this.tug.add(hull.group, lamp.group, radar.group);
    this.lampYaw = lamp.turn; this.lampYaw.rotation.order = 'YXZ'; this.radar = radar.turn;
    const wm = propMaterial(assets.trawler, { own: [3, 5], lampK: this.wakeLamp, wake: this.wake, ice: 0.5 });
    const tr = partNode(assets.trawler.parts[0]!, wm); this.trawler.add(tr.group);
    const hm = propMaterial(assets.harbor, { own: [7, 10], lampK: { value: 1.6 } });
    for (const p of assets.harbor.parts) { const k = partNode(p, hm); this.harbor.push(k.group); this.scene.add(k.group); k.mesh.layers.enable(CASTER); }
    for (const k of [hull, tr]) k.mesh.layers.enable(CASTER);

    this.snow = makeSnow(this.quality.snow); this.beam = makeBeam(); this.tower = makeTowerBeam();
    this.scene.add(this.sea.mesh, this.tug, this.trawler, this.line.mesh, this.beam, this.tower, this.puffs.mesh, this.glows.mesh, this.snow);
    this.post = new Post(2, 2, this.quality);
    this.shadowCam.layers.set(CASTER);
  }

  setWorld(w: World): void {
    this.world = w; this.cursor = w.head; this.puffs.clear(); this.foam.reset();
    for (const r of this.rocks) { this.scene.remove(r); r.dispose(); }
    this.rocks.length = this.rockAt.length = 0;
    if (this.buoys) { this.scene.remove(this.buoys); this.buoys.dispose(); }
    const A = this.assets.rocks, rm = propMaterial(A, { ice: 0.05 }), s0 = A.parts[0]!.pose.getMaxScaleOnAxis();
    for (let k = 0; k < 5; k++) {
      const list = w.chart.rocks.filter((q) => q.kind === k), m = new THREE.InstancedMesh(A.parts[k]!.geo, rm, Math.max(1, list.length));
      m.count = list.length;
      this.rockAt.push(list.map((q) => ({ x: q.x, z: q.z, m: new THREE.Matrix4().compose(v.set(q.x, 0, q.z), q4.setFromEuler(eu.set(0, q.turn, 0)), one.setScalar(q.size * 1.12 * s0)) })));
      m.frustumCulled = false; m.layers.enable(CASTER); this.rocks.push(m); this.scene.add(m);
    }
    const n = w.chart.buoys.length, geo = A.parts[5]!.geo.clone();
    this.flash = new Float32Array(n); geo.setAttribute('aFlash', new THREE.InstancedBufferAttribute(this.flash, 1));
    this.buoys = new THREE.InstancedMesh(geo, propMaterial(A, { ice: 0.3, defines: { FLASH: '1' } }), n);
    this.buoys.frustumCulled = false; this.buoys.layers.enable(CASTER); this.scene.add(this.buoys);
    this.statics.length = 0;
    for (const [x, y, z] of harborLamps.slice(0, 2)) this.statics.push({ x: x!, y: y!, z: z!, phase: -1 });
    this.statics.push({ x: MOLE[0], y: MOLE[1], z: MOLE[2], phase: -1 });
    for (const b of w.chart.buoys) this.statics.push({ x: b.x, y: 4, z: b.z, phase: b.phase });
    this.focus.set(w.tug.x, 0, w.tug.z); this.wake.value = 0.05; this.wakeLamp.value = 0;
  }

  setQuality(q: QualityPreset): void {
    if (this.quality !== q) {
      this.quality = q; this.sea.resize(q.gridX, q.gridY);
      this.scene.remove(this.snow); this.snow.geometry.dispose(); (this.snow.material as THREE.Material).dispose(); this.snow = makeSnow(q.snow); this.scene.add(this.snow);
    }
    this.shadow?.dispose(); this.shadow = null; U.uShadowOn.value = 0;
    if (q.shadow) {
      this.shadow = new THREE.WebGLRenderTarget(q.shadow, q.shadow, { depthTexture: new THREE.DepthTexture(q.shadow, q.shadow, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      U.uShadowMap.value = this.shadow.depthTexture; U.uShadowPx.value = 1 / q.shadow; U.uShadowOn.value = 1;
    }
    this.resize(this.w, this.h);
  }
  resize(w: number, h: number): void {
    this.w = Math.max(1, w); this.h = Math.max(1, h);
    const pr = Math.min(this.quality.pixelRatio, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(this.w, this.h, false);
    const W = Math.floor(this.w * pr), H = Math.floor(this.h * pr);
    this.post.dispose(); this.post = new Post(W, H, this.quality);
    U.uRes.value.set(W, H); this.camera.aspect = this.w / this.h;
  }
  /** Контекст вернулся: карты пены и тени пересоздаются. */
  restore(): void { this.foam.reset(); this.setQuality(this.quality); }

  private place(g: THREE.Group, b: Boat, k: number): void {
    const p = b.prev;
    g.position.set(lerp(p[0]!, b.x, k), lerp(p[1]!, b.y, k), lerp(p[2]!, b.z, k));
    g.rotation.set(lerp(p[4]!, b.pitch, k), -(p[3]! + turn(b.h, p[3]!) * k), -lerp(p[5]!, b.roll, k), 'YXZ');
    g.updateMatrixWorld(true);
  }
  private light(i: number, x: number, y: number, z: number, fall: number, c: readonly [number, number, number], k: number, dx = 0, dy = 0, dz = 0): void {
    U.uLP.value[i]!.set(x, y, z, fall); U.uLC.value[i]!.set(c[0] * k, c[1] * k, c[2] * k); U.uLD.value[i]!.set(dx, dy, dz);
  }
  /** Лампа на судне: место и сторона в его осях. */
  private shipLight(i: number, g: THREE.Group, x: number, y: number, z: number, fall: number, c: readonly [number, number, number], k: number, dx: number, dy: number, dz: number): void {
    v.set(x, y, z).applyMatrix4(g.matrixWorld); v2.set(dx, dy, dz).normalize().transformDirection(g.matrixWorld);
    this.light(i, v.x, v.y, v.z, fall, c, k, dx || dy || dz ? v2.x : 0, v2.y, v2.z);
  }
  private glow(g: THREE.Group, x: number, y: number, z: number, s: number, r: number, gr: number, b: number): void { v.set(x, y, z).applyMatrix4(g.matrixWorld); this.glows.add(v.x, v.y, v.z, s, r, gr, b); }

  frame(dt: number, view: View, alpha: number): void {
    const w = this.world, r = this.renderer, g = w.tug, sea = w.sea;
    this.t += dt; const t = this.t;
    U.uTime.value = t; U.uSea.value.set(sea.t - (1 - alpha) / 60, w.storm);
    this.fade += (1 - this.fade) * Math.min(1, dt * 0.9);
    this.place(this.tug, g, alpha); this.place(this.trawler, w.trawler, alpha);
    this.radar.rotation.y = t * 1.7;

    this.moveCamera(dt, view, w);
    this.aim(dt, view, w);
    this.lights(w, t, dt);
    this.water(dt, w);

    // Ветер и снег
    const gust = 1 + 0.35 * Math.sin(t * 0.31) * Math.sin(t * 0.17 + 1), ws = (9 + 10 * w.storm) * gust;
    U.uWindVel.value.set(0.5 * ws, -4.2, 0.866 * ws); U.uWindOff.value.addScaledVector(U.uWindVel.value, dt);
    U.uSnow.value = clamp(0.25 + w.storm * 0.7, 0, 1);
    U.uFog.value = 0.0022 + 0.0030 * w.storm;
    U.uFlash.value = w.flash * w.flash * 0.55;
    this.puffs.update(dt, ws * 0.55);
    this.glows.end();

    const near = Math.hypot(this.focus.x, this.focus.z) < 400;
    for (const h of this.harbor) h.visible = near;
    this.tower.visible = Math.hypot(this.focus.x + 52, this.focus.z + 26) < 420;
    this.line.mesh.visible = w.phase >= Phase.Tow || w.rig > 0.02;
    if (this.line.mesh.visible) {
      v.set(0, 2.9, 7.0).applyMatrix4(this.tug.matrixWorld); v2.set(0, 4.4, -13.3).applyMatrix4(this.trawler.matrixWorld);
      this.line.update(v, v2, Math.max(0, 36 - v.distanceTo(v2)) * 0.16 + 1.5 * Math.max(0, 1 - w.tension), w.tension, w.phase >= Phase.Tow ? 1 : w.rig, t, (x, z) => sea.at(x, z));
    }

    // Рисуются только скалы у кадра
    this.rocks.forEach((m, k) => { let n = 0; for (const q of this.rockAt[k]!) if ((q.x - this.focus.x) ** 2 + (q.z - this.focus.z) ** 2 < this.span * this.span) m.setMatrixAt(n++, q.m); m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; });
    r.info.reset();
    if (this.shadow) {
      for (const h of this.harbor) h.visible = near && Math.hypot(this.focus.x, this.focus.z) < 170;
      const old = this.scene.overrideMaterial; this.scene.overrideMaterial = this.depthMat;
      r.autoClear = true; r.setRenderTarget(this.shadow); r.render(this.scene, this.shadowCam); this.scene.overrideMaterial = old; for (const h of this.harbor) h.visible = near;
    }
    this.foam.render(r, dt, this.focus.x, this.focus.z, t);
    r.autoClear = true; r.setRenderTarget(this.post.target); r.render(this.scene, this.camera);
    this.post.render(r, t, this.fade);
    this.info.calls = r.info.render.calls; this.info.triangles = r.info.render.triangles;
  }

  private moveCamera(dt: number, view: View, w: World): void {
    const c = this.camera, home = this.title || w.phase >= Phase.Tow, want = home ? CAMERA.yawHome : CAMERA.yawOut;
    const d = want - this.yaw; this.yaw += clamp(d * dt * 0.5, -dt * 0.42, dt * 0.42);
    const T = this.tug.position, land = smooth(0.7, 1.5, this.w / this.h);
    // Буксир чуть ниже середины, впереди больше места
    const ahead = (this.title ? -14 : lerp(17, 10, land)) + (this.title ? 0 : g2(w) * 2), fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), k = Math.min(1, dt * (this.title ? 9 : 1.6));
    this.focus.x += (T.x + fx * ahead - this.focus.x) * k; this.focus.z += (T.z + fz * ahead - this.focus.z) * k;
    if (Math.hypot(T.x - this.focus.x, T.z - this.focus.z) > 90) this.focus.set(T.x, 0, T.z);
    this.shake.p *= Math.exp(-dt * 5);
    this.zoom += (view.zoom - this.zoom) * Math.min(1, dt * 6);
    const p = CAMERA.pitch, s = this.shake.p * Math.sin(this.t * 41) * 0.9;
    v.set(Math.sin(this.yaw) * Math.cos(p), Math.sin(p), Math.cos(this.yaw) * Math.cos(p));
    c.position.copy(this.focus).addScaledVector(v, CAMERA.dist); c.position.y += s; v2.copy(this.focus); v2.y += s;
    c.up.set(0, 1, 0); c.lookAt(v2);
    c.fov = lerp(CAMERA.fovPortrait, CAMERA.fovLandscape, land) * this.zoom; c.updateProjectionMatrix(); c.updateMatrixWorld();
    U.uCam.value.copy(c.position); U.uFocus.value.copy(this.focus); U.uFogFrom.value = CAMERA.dist - 25;
    const H = 2 * CAMERA.dist * Math.tan((c.fov * Math.PI) / 360), W = H * c.aspect, G = this.sea.uniforms;
    G.uGridX.value.set(Math.cos(this.yaw), -Math.sin(this.yaw));
    this.span = Math.hypot(W, H / Math.sin(p)) * 0.5 + 34; const cell = 1; G.uGrid.value.set(Math.round((this.focus.x + fx * H * 0.09) / cell) * cell, Math.round((this.focus.z + fz * H * 0.09) / cell) * cell, W * 1.28 + 22, (H / Math.sin(p)) * 1.38 + 26);
    G.uTugInv.value.copy(this.tug.matrixWorld).invert(); G.uTrInv.value.copy(this.trawler.matrixWorld).invert();
    v.copy(T).setY(T.y + 4).project(c); this.tugAt.set(v.x, v.y);
    const tow = w.phase === Phase.Tow ? 1 : 0; this.post.band.x += (clamp(v.y * 0.5 + 0.5 - 0.07 * tow, 0.32, 0.66) - this.post.band.x) * Math.min(1, dt * 3); this.post.band.y += (1 - 0.35 * tow - this.post.band.y) * Math.min(1, dt);
    v.set(w.goalX, 6, w.goalZ).project(c); this.goalAt.set(v.x, v.y, v.z);
  }

  /** Точка моря под точкой кадра. */
  pick(x: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(x, y, 0.5).unproject(this.camera).sub(this.camera.position);
    return out.multiplyScalar(-this.camera.position.y / Math.min(out.y, -0.01)).add(this.camera.position);
  }
  private aim(dt: number, view: View, w: World): void {
    const g = w.tug, L = LIGHT.spotLocal;
    if (view.aim && !this.title) this.pick(view.aim.x, view.aim.y, v);
    else { const h = Math.abs(w.order.power) > 0.05 ? g.h + clamp(turn(w.order.heading, g.h), -0.9, 0.9) : g.h; v.set(this.tug.position.x + Math.sin(h) * 40, 0, this.tug.position.z - Math.cos(h) * 40); }
    v.applyMatrix4(this.sea.uniforms.uTugInv.value); v.x -= L[0]; v.y -= L[1]; v.z += L[2];
    const yaw = Math.atan2(-v.x, -v.z), pitch = clamp(Math.atan2(v.y, Math.hypot(v.x, v.z)), LIGHT.pitchMin, LIGHT.pitchMax);
    const d = turn(yaw, this.ly); this.ly += Math.sign(d) * Math.min(Math.abs(d) * Math.min(1, dt * 7), LIGHT.turn * dt); this.lp += (pitch - this.lp) * Math.min(1, dt * 7);
    this.lampYaw.rotation.set(this.lp, this.ly, 0); this.tug.updateMatrixWorld(true);
    U.uSpotPos.value.set(0, 0, -0.45).applyMatrix4(this.lampYaw.matrixWorld);
    U.uSpotDir.value.set(0, 0, -1).transformDirection(this.lampYaw.matrixWorld);
    const s = this.shadowCam; s.position.copy(U.uSpotPos.value); s.up.set(0, 1, 0); s.lookAt(v.copy(s.position).add(U.uSpotDir.value)); s.updateMatrixWorld(); s.updateProjectionMatrix();
    U.uShadowMat.value.multiplyMatrices(s.projectionMatrix, s.matrixWorldInverse);
  }

  private lights(w: World, t: number, dt: number): void {
    const G = this.glows, T = this.tug, W = this.trawler; G.begin();
    this.shipLight(0, T, 4.2, 3.7, -1.2, 0.011, WARM, 2.6, 0.8, -0.6, 0); this.shipLight(1, T, -4.2, 3.7, -1.2, 0.011, WARM, 2.6, -0.8, -0.6, 0); this.shipLight(2, T, 0, 9.4, 4.5, 0.0065, WARM, 2.3, 0, -0.55, 0.84);
    this.glow(T, 0, 11.9, 0.3, 3.6, 1.5, 0.95, 0.45); this.glow(T, 2.45, 7.65, -4.3, 1.7, 0.05, 1.3, 0.3); this.glow(T, -2.45, 7.65, -4.3, 1.7, 1.6, 0.08, 0.04);
    for (const s of [-1, 1]) this.glow(T, s * 1.35, 9.9, 0.85, 1.9, 1.2, 0.7, 0.32);
    v.copy(U.uSpotDir.value).multiplyScalar(0.6).add(U.uSpotPos.value); G.add(v.x, v.y, v.z, 4.2, 3.2, 2.8, 2.1);

    // Траулер оживает, когда взят трос: с буксира подали питание
    const on = w.phase >= Phase.Tow ? 1 : 0.05; this.wake.value += (on - this.wake.value) * Math.min(1, dt * 0.35);
    const k = smooth(0.08, 0.6, this.wake.value) * (this.wake.value < 0.5 ? 0.6 + 0.4 * Math.sin(t * 31) * Math.sin(t * 17) : 1); this.wakeLamp.value = k * 1.2;
    this.shipLight(3, W, 4.4, 4.0, 2, 0.011, WARM, 2.4 * k, 0.8, -0.6, 0); this.shipLight(4, W, -4.4, 4.0, 2, 0.011, WARM, 2.4 * k, -0.8, -0.6, 0);
    const blink = Math.pow(0.5 + 0.5 * Math.sin(t * 3.4), 3);
    this.shipLight(5, W, 0.9, 9.4, 2.0, 0.018, AMBER, (1 - 0.7 * k) * (0.25 + 1.9 * blink), 0, 0, 0); this.glow(W, 0.9, 7.95, 2.0, 3.4, (0.3 + 2 * blink), (0.3 + 2 * blink) * 0.42, 0.05);
    if (k > 0.05) { this.glow(W, 0, 13.85, 1.6, 3.2, 1.4 * k, 0.9 * k, 0.42 * k); this.glow(W, 2.45, 7.75, 1.4, 1.6, 0.05 * k, 1.2 * k, 0.3 * k); this.glow(W, -2.45, 7.75, 1.4, 1.6, 1.5 * k, 0.08 * k, 0.04 * k); }

    const f = w.flare, fl = f.life > 0 ? smooth(0, 0.18, f.life) * (0.85 + 0.15 * Math.sin(t * 47) * Math.sin(t * 29)) : 0;
    this.light(6, f.x, Math.max(f.y, 2), f.z, 0.00042, [1, 0.17, 0.07], 1.9 * fl);
    if (fl > 0) { G.add(f.x, f.y, f.z, 20, 5 * fl, 0.95 * fl, 0.4 * fl); if (f.y > 10) this.puffs.add(f.x, f.y, f.z, 0, 1, 0, 0.8, 2.6, 0.25, 2); }

    // Три ближних огня из буёв и береговых
    let a = -1, b = -1, c = -1, da = 1e9, db = 1e9, dc = 1e9;
    this.statics.forEach((s, i) => { const d = (s.x - this.focus.x) ** 2 + (s.z - this.focus.z) ** 2; if (d < da) { c = b; dc = db; b = a; db = da; a = i; da = d; } else if (d < db) { c = b; dc = db; b = i; db = d; } else if (d < dc) { c = i; dc = d; } });
    for (const [n, i] of [[7, a], [8, b], [9, c]] as const) {
      const s = this.statics[i]!, e = s.phase < 0 ? 1 : pulse(t, s.phase);
      this.light(n, s.x, s.y + (s.phase < 0 ? 0 : 0.6), s.z, s.phase < 0 ? 0.008 : 0.012, s.phase < 0 ? WARM : AMBER, (s.phase < 0 ? 2.6 : 2.4) * e);
    }
    const m = this.buoys!, B = w.chart.buoys, scale = this.assets.rocks.parts[5]!.pose.getMaxScaleOnAxis();
    for (let i = 0; i < B.length; i++) {
      const o = B[i]!, y = w.sea.at(o.x, o.z), sx = (w.sea.at(o.x + 2, o.z) - y) * 0.5, sz = (w.sea.at(o.x, o.z + 2) - y) * 0.5, e = pulse(t, o.phase);
      m.setMatrixAt(i, m4.compose(v.set(o.x, y + 0.1, o.z), q4.setFromEuler(eu.set(sz * 0.9, o.phase * 6, -sx * 0.9)), one.setScalar(scale * 1.25))); this.flash[i] = 0.05 + e;
      if (e > 0.02 && Math.abs(o.z - this.focus.z) < 260) G.add(o.x + sx * -4, y + 5, o.z + sz * -4, 5.5, 2.4 * e, 1.1 * e, 0.22 * e);
    }
    m.instanceMatrix.needsUpdate = true; (m.geometry.getAttribute('aFlash') as THREE.BufferAttribute).needsUpdate = true;
    U.uTower.value.w = t * 0.62;
    if (Math.hypot(this.focus.x, this.focus.z) < 400) {
      const L = U.uTower.value; v.copy(U.uCam.value).sub(this.focus).setY(0).normalize(); const face = Math.max(0, Math.sin(L.w) * v.x - Math.cos(L.w) * v.z) ** 24;
      G.add(L.x, L.y - 1.6, L.z, 7 + 6 * face, 2.2 + 2.2 * face, 1.75 + 1.7 * face, 1.05 + 1.0 * face); G.add(MOLE[0], MOLE[1], MOLE[2], 5, 2.2, 1.0, 0.2);
      for (const q of harborLamps) G.add(q[0]!, q[1]! - 0.1, q[2]!, 4.2, 1.5, 0.95, 0.48);
    }
  }

  /** Пена, брызги и дым. */
  private water(dt: number, w: World): void {
    const F = this.foam, P = this.puffs, sea = w.sea, st = w.storm;
    const ship = (b: Boat, wash: number, len: number): void => {
      sea.at(b.x, b.z); const ox = sea.qx - b.x, oz = sea.qz - b.z, sp = clamp(Math.abs(b.v) / 8, 0, 1);
      const at = (s: number, f: number, rx: number, rz: number, p: number, k: number): void => F.stamp(b.px(s, f) + ox, b.pz(s, f) + oz, rx, rz, b.h, p, k);
      at(0, -len - 0.8, 2.6, 3.4, wash, 0); at(0, 0, 9.5, len + 1.5, sp * 0.95, 2);
      for (const s of [-1, 1]) { at(s * 4.3, len * 0.35, 1.3, 2.6, 0.18 + sp * 0.5, 0); at(s * 4.0, -len * 0.5, 0.9, 3.0, 0.16 + sp * 0.35, 0); }
    };
    ship(w.tug, 0.25 + 0.8 * Math.abs(w.phase === Phase.Done ? 0 : w.order.power) * clamp(0.5 + Math.abs(w.tug.v) / 6, 0, 1), 11.8); ship(w.trawler, clamp(Math.abs(w.trawler.v) / 9, 0.12, 0.7), 13.7);
    const near = (x: number, z: number): boolean => Math.abs(x - this.focus.x) < 120 && Math.abs(z - this.focus.z) < 120;
    this.surf -= dt; const burst = this.surf <= 0; if (burst) this.surf = 0.10;
    const beat = (x: number, z: number, r: number, i: number, k: number): void => {
      if (!near(x, z)) return;
      const y = sea.at(x - 0.5 * r, z - 0.866 * r), hit = smooth(0.2, 2.4, y);
      F.stamp(sea.qx + 0.5 * r, sea.qz + 0.866 * r, r * 1.62, r * 1.62, i, k * (0.42 + 0.55 * hit), 1);
      // Волна бьёт в наветренную сторону
      if (burst && hit > 0.3 && Math.random() < hit * 0.55 * k) for (let j = 0; j < 5; j++) {
        const a = Math.atan2(-0.866, -0.5) + (Math.random() - 0.5) * 1.8, q = r * (0.92 + Math.random() * 0.2), px = x + Math.cos(a) * q, pz = z + Math.sin(a) * q;
        P.add(px, Math.max(y, 0.4), pz, (Math.random() - 0.5) * 3, (4 + Math.random() * 5.5) * hit, (Math.random() - 0.5) * 3, j < 2 ? 1.5 + Math.random() * 1.6 : 0.09 + Math.random() * 0.13, 1.5 + Math.random(), j < 2 ? 0.30 : 0.8, j < 2 ? 0 : 1);
      }
    };
    w.chart.rocks.forEach((q, i) => beat(q.x, q.z, q.r, i, st)); w.chart.shore.forEach((q, i) => { if (i < 4) beat(q.x, q.z, q.r, i, 0.42); });
    for (const b of w.chart.buoys) if (near(b.x, b.z)) { sea.at(b.x, b.z); F.stamp(sea.qx, sea.qz, 2.9, 2.9, 0, 0.5, 1); }

    for (this.cursor = w.catchUp(this.cursor); this.cursor < w.head; this.cursor++) {
      const i = w.slot(this.cursor), e = w.evType[i]!, p = w.evPower[i]!, x = w.evX[i]!, z = w.evZ[i]!, b = Math.hypot(x - w.tug.x, z - w.tug.z) < 20 ? w.tug : w.trawler;
      if (e !== Ev.Slam && e !== Ev.Hit) continue;
      this.shake.p = Math.max(this.shake.p, e === Ev.Hit ? p : p * 0.35);
      sea.at(x, z); F.stamp(sea.qx, sea.qz, 5 + 5 * p, 4 + 4 * p, b.h, 0.7 + 0.4 * p, 0);
      const y = b.y + 2.2, n = Math.round(14 + 34 * p), sh = Math.sin(b.h), ch = Math.cos(b.h);
      for (let j = 0; j < n; j++) {
        const s = j % 2 ? 1 : -1, d = j % 5 < 2, o = s * (1 + Math.random() * 3.6), f = Math.random() * 7 - 6, out = s * (1.5 + Math.random() * 6) * (0.5 + p * 0.6), up = (2.5 + Math.random() * 7.5) * (0.45 + 0.7 * p);
        P.add(x + ch * o + sh * f, y, z + sh * o - ch * f, ch * out + sh * b.v * 0.5, up, sh * out - ch * b.v * 0.5, d ? 1.1 + Math.random() * 1.9 : 0.08 + Math.random() * 0.13, d ? 1.3 + Math.random() * 1.2 : 1.1 + Math.random() * 1.1, d ? 0.42 : 0.95, d ? 0 : 1);
      }
    }
    this.smoke -= dt;
    if (this.smoke <= 0) {
      this.smoke = 0.12; const k = 0.10 + 0.16 * Math.abs(w.order.power);
      v.set(0, 7.7, 2.1).applyMatrix4(this.tug.matrixWorld); P.add(v.x, v.y, v.z, 0, 2.4, 0, 0.5, 2.8, k, 2);
      if (w.phase >= Phase.Tow) { v.set(0, 8.2, 7.6).applyMatrix4(this.trawler.matrixWorld); P.add(v.x, v.y, v.z, 0, 1.8, 0, 0.5, 2.4, 0.12, 2); }
    }
  }
}
const g2 = (w: World): number => clamp(w.tug.v / 8, 0, 1);
const pulse = (t: number, ph: number): number => { const f = (t * 0.42 + ph) % 1; return f < 0.34 ? smooth(0, 0.03, f) * smooth(0.34, 0.24, f) : 0; };
