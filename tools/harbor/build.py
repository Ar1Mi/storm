import os, sys, math, json
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H, os.path.join(H, '..', 'lib'), os.path.join(H, '..', 'rocks')]
import bake, ship, harbor
import numpy as np
m, pose = harbor.build(); ship.raw_uv2(bake)
L = []
for p, q, e in harbor.SPOTS:
    d = np.array(q, float) - p; d /= np.linalg.norm(d)
    L.append(bake.light('SPOT', np.array(p) + d * 0.2, e * (1.5 if e != 700 else 2.2), d, spot_size=math.radians(104 if e != 700 else 62), spot_blend=0.9, shadow_soft_size=0.08))
for p, e in harbor.LAMPS: L.append(bake.light('POINT', p[:3], e, shadow_soft_size=0.08))
json.dump([[round(float(v), 2) for v in p[:3]] for p, _, e in harbor.SPOTS if e != 700], open(os.path.join(bake.OUT, 'harbor-lamps.json'), 'w'))
if bake.PREVIEW: bake.Sky().set(0.12, 0.12)
def on(v):
    for o in L: o.hide_render = not v
bake.run('harbor', m, pose, [dict(name='lamp', kind='light', on=on, blur=1, q=84), dict(name='ao', kind='ao', dist=4.0, blur=1, q=70), dict(name='wear', kind='wear', q=55)],
         size=2048, atlas=(8, 8), wear=(0.05, 0.5), pad=2, spp=112, views=[('a', 1400, 900, 22, (-70, 170, -215), (-8, 4, 22)), ('b', 900, 900, 16, (-140, 70, -110), (-50, 12, -24))])
