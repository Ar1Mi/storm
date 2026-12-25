"""Общий конвейер: сетка → сцена Blender → запечённые карты → файл для игры.

Модель описывается в tools/<имя>/<имя>.py, собирается коротким build.py рядом:

    import bake
    bake.run('bow', mesh, pose, layers=[...])

Ключи после «--»: --draft (быстро и грубо), --preview папка (серые кадры, ничего не пишет), --nobake (только геометрия).
"""
import json, math, os, struct, subprocess, sys, time
import numpy as np
import bpy
from mathutils import Vector
from mesh import pack

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'assets')
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
DRAFT, NOBAKE = '--draft' in args, '--nobake' in args
PREVIEW = args[args.index('--preview') + 1] if '--preview' in args else None
# игра (x, y, z) → blender (x, −z, y)
toB = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)

bpy.ops.wm.read_factory_settings(use_empty=True)


def light(kind, loc, energy, look=None, **k):
    """Лампа в координатах игры. look — куда светит. Возвращает объект: включать через hide_render."""
    d = bpy.data.lights.new(kind, kind); d.energy = energy
    for a, b in k.items(): setattr(d, a, b)
    o = bpy.data.objects.new(kind, d); bpy.context.scene.collection.objects.link(o)
    o.location = toB @ np.array(loc, float)
    if look is not None:
        o.rotation_euler = Vector(toB @ np.array(look, float)).to_track_quat('-Z', 'Y').to_euler()
    o.hide_render = True
    return o


class Sky:
    """Свет неба через проёмы или на открытую палубу: низ и верх задаются отдельно."""
    def __init__(self):
        wd = bpy.data.worlds.new('w'); bpy.context.scene.world = wd; wd.use_nodes = True
        t = wd.node_tree; bg = t.nodes['Background']
        tc, sx, self.mr = t.nodes.new('ShaderNodeTexCoord'), t.nodes.new('ShaderNodeSeparateXYZ'), t.nodes.new('ShaderNodeMapRange')
        self.mr.inputs['From Min'].default_value, self.mr.inputs['From Max'].default_value = -0.05, 0.05
        t.links.new(tc.outputs['Generated'], sx.inputs[0]); t.links.new(sx.outputs['Z'], self.mr.inputs['Value']); t.links.new(self.mr.outputs[0], bg.inputs['Strength'])
        self.set(0, 0)

    def set(self, low, high):
        self.mr.inputs['To Min'].default_value, self.mr.inputs['To Max'].default_value = low, high


def run(name, m, pose, layers, size=2048, atlas=(1024, 1024), print_scale=None, wear=(0.012, 0.055), views=(), spp=192, pad=3):
    """
    m, pose — Mesh и позы частей. layers — список слоёв:
      dict(name='sky', kind='light', on=функция(вкл), blur=3, q=86) — освещённость от включённых источников;
      dict(name='ao', kind='ao', dist=2.0) — открытость небу и соседям, 0…1;
      dict(name='wear', kind='wear') — 0,5 ровно, выше стёртая кромка, ниже грязь в углу.
    on вызывается при уже созданной сцене. views — кадры предпросмотра: (имя, ш, в, угол°, глаз, взгляд).
    """
    SIZE = size // 2 if DRAFT else size
    os.makedirs(OUT, exist_ok=True)
    dens, rects = pack(m.patches, size, pad)
    cells = _labels(m, atlas, print_scale or {})
    parts, (P, N, UV, UV2, C, E, PART, T) = _gather(m, pose)
    print(f'ГЕОМЕТРИЯ {len(T)} треуг., {len(P)} вершин, {dens:.0f} пикс/м', [q['count'] // 3 for q in parts], flush=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    pr = bpy.context.preferences.addons['cycles'].preferences
    pr.compute_device_type = 'METAL'; pr.get_devices()
    for d in pr.devices: d.use = d.type == 'METAL'
    sc.cycles.device = 'GPU'
    sc.cycles.sample_clamp_indirect = 0.6
    W = np.empty_like(P); WN = np.empty_like(N)
    for i, M in enumerate(pose):
        s = PART == i
        W[s] = P[s] @ M[:3, :3].T + M[:3, 3]; WN[s] = N[s] @ M[:3, :3].T
    W, WN = W @ toB.T, WN @ toB.T

    me = bpy.data.meshes.new(name)
    me.from_pydata(W.tolist(), [], T.tolist())
    li = T.ravel()
    uvl = me.uv_layers.new(name='bake')
    uvl.data.foreach_set('uv', np.column_stack([UV[li, 0], 1 - UV[li, 1]]).ravel())
    me.shade_smooth()
    me.normals_split_custom_set(WN[li].tolist())
    a = me.color_attributes.new('col', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.column_stack([C[:, :3], E]).ravel())
    a = me.attributes.new('mat', 'FLOAT', 'POINT'); a.data.foreach_set('value', C[:, 3])
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)

    mat = bpy.data.materials.new('m'); mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    nn = lambda t, **k: (lambda q: ([setattr(q, a, b) for a, b in k.items()], q)[1])(nt.nodes.new(t))
    out = nn('ShaderNodeOutputMaterial'); col = nn('ShaderNodeVertexColor', layer_name='col')
    diff = nn('ShaderNodeBsdfDiffuse'); nt.links.new(col.outputs['Color'], diff.inputs['Color'])
    # Кромки и впадины: 0,5 — ровное место, выше — стёртая кромка, ниже — грязь в углу
    bev = nn('ShaderNodeBevel', samples=8); bev.inputs['Radius'].default_value = wear[0]
    geo = nn('ShaderNodeNewGeometry')
    dot = nn('ShaderNodeVectorMath', operation='DOT_PRODUCT'); nt.links.new(bev.outputs[0], dot.inputs[0]); nt.links.new(geo.outputs['Normal'], dot.inputs[1])
    ao = nn('ShaderNodeAmbientOcclusion', samples=8, only_local=False); ao.inputs['Distance'].default_value = wear[1]
    def math_(op, a, b):
        q = nn('ShaderNodeMath', operation=op)
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)): q.inputs[i].default_value = v
            else: nt.links.new(v, q.inputs[i])
        return q.outputs[0]
    edge = math_('MINIMUM', math_('MULTIPLY', math_('SUBTRACT', 1.0, dot.outputs['Value']), 2.2), 1.0)
    edge = math_('MULTIPLY', edge, math_('GREATER_THAN', ao.outputs['AO'], 0.62))
    edge = math_('MAXIMUM', edge, math_('MULTIPLY', col.outputs['Alpha'], ao.outputs['AO']))
    cav = math_('SUBTRACT', 1.0, ao.outputs['AO'])
    val = math_('ADD', 0.5, math_('SUBTRACT', math_('MULTIPLY', edge, 0.5), math_('MULTIPLY', cav, 0.5)))
    emi = nn('ShaderNodeEmission'); nt.links.new(val, emi.inputs['Color'])
    me.materials.append(mat)
    ao2 = nn('ShaderNodeAmbientOcclusion', samples=16)
    emiao = nn('ShaderNodeEmission'); nt.links.new(ao2.outputs['AO'], emiao.inputs['Color'])

    model = name
    if PREVIEW:
        nt.links.new(diff.outputs[0], out.inputs['Surface'])
        for l in layers:
            if l['kind'] == 'light': l['on'](True)
        cam = bpy.data.cameras.new('c'); cam.clip_start = 0.05; cam.clip_end = 2000; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
        if sc.world is None: Sky().set(0.35, 0.35)
        sc.cycles.samples = 48; sc.cycles.use_denoising = True; sc.view_settings.view_transform = 'Standard'
        sc.render.image_settings.file_format = 'PNG'
        for vn, w, h, fov, eye, look in views:
            sc.render.resolution_x, sc.render.resolution_y = w, h
            cam.sensor_fit = 'VERTICAL'; cam.angle = math.radians(fov)
            co.location = toB @ np.array(eye, float)
            co.rotation_euler = Vector(toB @ (np.array(look, float) - np.array(eye, float))).to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(PREVIEW, f'{name}-{vn}.png'); bpy.ops.render.render(write_still=True)
        return

    # ── запекание ──
    sc.render.bake.margin = 0
    sc.render.bake.use_clear = True
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    tex = nn('ShaderNodeTexImage')
    nt.nodes.active = tex

    def bake(name, kind, spp):
        t = time.time()
        img = bpy.data.images.new(name, SIZE, SIZE, float_buffer=True, alpha=True); img.colorspace_settings.name = 'Non-Color'
        tex.image = img; nt.nodes.active = tex
        sc.cycles.samples = spp
        nt.links.new({'wear': emi, 'ao': emiao, 'light': diff}[kind].outputs[0], out.inputs['Surface'])
        if kind != 'light': bpy.ops.object.bake(type='EMIT')
        else: bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
        a = np.empty(SIZE * SIZE * 4, np.float32); img.pixels.foreach_get(a)
        a = a.reshape(SIZE, SIZE, 4)[::-1]  # строка 0 — верх
        print(f'ЗАПЕКАНИЕ {name}: {time.time() - t:.1f} с', flush=True)
        return a[..., 0].copy(), a[..., 3] > 0.5

    def blur1(a, w, r, axis):
        k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * (r / 2) ** 2))
        pad = [(r, r) if i == axis else (0, 0) for i in range(2)]
        A, B = np.pad(a * w, pad), np.pad(w, pad)
        s = lambda X: sum(q * np.take(X, range(i, i + a.shape[axis]), axis) for i, q in enumerate(k))
        return s(A), s(B)

    def finish(v, ok, r):
        """Сглаживание строго внутри своего лоскута, затем заливка полей."""
        out = np.zeros_like(v); f = SIZE / size
        for x, y, w, h in rects:
            x0, y0, x1, y1 = int(x * f), int(y * f), min(SIZE, math.ceil((x + w) * f)), min(SIZE, math.ceil((y + h) * f))
            a, k = v[y0:y1, x0:x1], ok[y0:y1, x0:x1].astype(np.float32)
            if not k.any(): continue
            q = a * k
            if r and min(a.shape) > 6:
                s, n = blur1(a, k, r, 0); s, n = blur1(np.where(n > 0, s / np.maximum(n, 1e-6), 0), (n > 0).astype(np.float32), r, 1)
                q = np.where(k > 0, s / np.maximum(n, 1e-6), 0)
            for _ in range(4):
                if k.all(): break
                s, n = blur1(q, k, 1, 0); s, n = blur1(np.where(n > 0, s / np.maximum(n, 1e-6), 0), (n > 0).astype(np.float32), 1, 1)
                q = np.where(k > 0, q, np.where(n > 0, s / np.maximum(n, 1e-6), 0)); k = np.maximum(k, (n > 0).astype(np.float32))
            out[y0:y1, x0:x1] = np.where(k > 0, q, a.mean())
        return out

    def save(name, v, q):
        v8 = (np.clip(v, 0, 1) * 255 + 0.5).astype(np.uint8)
        pgm = os.path.join(bpy.app.tempdir, name + '.ppm')
        with open(pgm, 'wb') as f: f.write(b'P6\n%d %d\n255\n' % (SIZE, SIZE) + np.repeat(v8[..., None], 3, 2).tobytes())
        subprocess.run(['cwebp', '-quiet', '-q', str(q), '-m', '6', pgm, '-o', os.path.join(OUT, f'{model}-{name}.webp')], check=True)

    meta_path = os.path.join(ROOT, 'tools', name, 'light.json')
    if NOBAKE:
        lit = json.load(open(meta_path))
    else:
        lit = {}
        for l in layers:
            if l['kind'] == 'light':
                l['on'](True)
                v, ok = bake(l['name'], 'light', (32 if DRAFT else spp))
                l['on'](False)
                v = finish(v, ok, 2 if DRAFT else l.get('blur', 3))
                top = max(float(np.percentile(v[ok], 99.8)), 1e-6); lit[l['name']] = top
                save(l['name'], np.sqrt(np.clip(v / top, 0, 1)), l.get('q', 86))
            else:
                if l['kind'] == 'ao': ao2.inputs['Distance'].default_value = l.get('dist', 2.0)
                v, ok = bake(l['name'], l['kind'], 16 if DRAFT else 48)
                save(l['name'], finish(v, ok, l.get('blur', 1)), l.get('q', 72))
        json.dump(lit, open(meta_path, 'w'))

    # ── файл геометрии ──
    S = float(np.abs(P).max()) * 1.0001
    q16 = lambda a: np.clip(np.round(a * 65535), 0, 65535).astype('<u2')
    nv = len(P)
    pos = np.zeros((nv, 4), '<i2'); pos[:, :3] = np.round(P / S * 32767)
    nrm = np.zeros((nv, 4), 'i1'); nrm[:, :3] = np.round(N * 127)
    colr = np.zeros((nv, 4), 'u1'); colr[:, :3] = np.round(np.sqrt(C[:, :3]) * 255); colr[:, 3] = C[:, 3]
    assert nv < 65536
    head = json.dumps(dict(v=nv, i=int(T.size), s=S, parts=parts, light=lit, labels=cells, atlas=list(atlas)), ensure_ascii=False, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    blob = struct.pack('<I', len(head)) + head + pos.tobytes() + nrm.tobytes() + q16(UV).tobytes() + q16(UV2).tobytes() + colr.tobytes() + T.astype('<u2').tobytes()
    open(os.path.join(OUT, f'{name}.bin'), 'wb').write(blob)
    print('ГОТОВО', len(blob) // 1024, 'КБ геометрия;', {f: os.path.getsize(os.path.join(OUT, f)) // 1024 for f in sorted(os.listdir(OUT)) if f.startswith(name)})


def _labels(m, atlas, extra):
    """Атлас надписей: простые полки. Масштаб — пикселей на метр для каждого вида надписи."""
    AT_W, AT_H = atlas
    scale = {'text': 2200, **extra}
    cells, x, y, row = [None] * len(m.labels), 0, 0, 0
    for i in sorted(range(len(m.labels)), key=lambda i: -m.labels[i]['h'] * scale[m.labels[i]['k']]):
        l = m.labels[i]
        w, h = math.ceil(l['w'] * scale[l['k']]), math.ceil(l['h'] * scale[l['k']])
        if x + w + 4 > AT_W:
            x, y, row = 0, y + row, 0
        cells[i] = dict(t=l['t'], k=l['k'], x=x + 2, y=y + 2, w=w, h=h)
        x += w + 4; row = max(row, h + 4)
    assert y + row <= AT_H, 'надписи не влезли'
    for p in m.patches:
        if p['uv2'].any():
            out = []
            for i, c in p['uv2']:
                q = cells[int(i)]
                out.append([(q['x'] + (q['w'] if c in (1, 2) else 0)) / AT_W, (q['y'] + (0 if c in (2, 3) else q['h'])) / AT_H])
            p['uv2'] = np.array(out)

    return cells


def _gather(m, pose):
    parts = []
    P, N, UV, UV2, C, E, PART, T = [], [], [], [], [], [], [], []
    base = 0
    for part in range(len(pose)):
        t0 = sum(len(t) for t in T)
        for p in m.patches:
            if p['part'] != part: continue
            k = len(p['P'])
            P.append(p['P']); N.append(p['N']); UV.append(p['uv']); UV2.append(p['uv2']); E.append(p['edge'])
            C.append(np.tile([*p['col'], p['mat']], (k, 1))); PART.append(np.full(k, part)); T.append(p['tris'] + base)
            base += k
        parts.append(dict(start=t0 * 3, count=(sum(len(t) for t in T) - t0) * 3, m=[float(v) for v in pose[part].T.ravel()]))
    P, N, UV, UV2, C, E, PART, T = (np.concatenate(a) for a in (P, N, UV, UV2, C, E, PART, T))
    return parts, (P, N, UV, UV2, C, E, PART, T)
