import os, sys, math
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H, os.path.join(H, '..', 'lib')]
import bake, ship, trawler as tug
import numpy as np
m, pose = tug.build(); ship.raw_uv2(bake)
L = []
for p, q, e in tug.FLOODS:
    d = np.array(q, float) - p; d /= np.linalg.norm(d)
    L.append(bake.light('SPOT', np.array(p) + d * 0.15, e, d, spot_size=math.radians(120), spot_blend=0.7, shadow_soft_size=0.05))
for (x, y, z), e in tug.BULBS: L.append(bake.light('POINT', (x + math.copysign(0.4, x) * (abs(x) > 1), y, z + 0.4 * (abs(x) < 1)), e, shadow_soft_size=0.05))
L.append(bake.light('POINT', (0, 14.1, 1.6), 110, shadow_soft_size=0.06))
if bake.PREVIEW: bake.Sky().set(0.5, 0.5)
def on(v):
    for o in L: o.hide_render = not v
bake.run('trawler', m, pose, [dict(name='lamp', kind='light', on=on, blur=1, q=84), dict(name='ao', kind='ao', dist=2.2, blur=2, q=74), dict(name='wear', kind='wear', q=60)],
         size=1024, atlas=(8, 8), wear=(0.05, 0.4), pad=2, spp=128, views=[('a', 1100, 800, 25, (30, 34, -34), (0, 3.5, 0)), ('b', 1100, 800, 25, (-26, 32, 40), (0, 3.5, 0))])
