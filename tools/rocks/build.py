import os, sys
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H, os.path.join(H, '..', 'lib')]
import bake, ship, rocks
m, pose = rocks.build(); ship.raw_uv2(bake)
L = [bake.light('SUN', (0, 20, 0), 3, (0.7, -0.6, -0.5))]
if bake.PREVIEW: bake.Sky().set(0.2, 0.2)
def on(v): L[0].hide_render = not v
bake.run('rocks', m, pose, [dict(name='ao', kind='ao', dist=1.2, blur=1, q=78), dict(name='wear', kind='wear', q=66)] + ([dict(name='x', kind='light', on=on)] if bake.PREVIEW else []),
         size=1024, atlas=(8, 8), wear=(0.03, 0.25), pad=2, views=[('a', 1500, 500, 13, (15, 30, 40), (15, 0.5, 0))])
