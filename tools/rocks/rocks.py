"""Скалы (части 0–4, радиус 1) и буй (часть 5, метры)."""
from ship import *


def stone(m, seed, n=21, k=16):
    R = np.random.default_rng(seed)
    a = np.linspace(0, 2 * math.pi, 2 * n + 1); t = np.linspace(0.02, 1, n) ** 0.9 * math.pi * 0.66
    D = np.stack([np.sin(t)[:, None] * np.cos(a), np.broadcast_to(np.cos(t)[:, None], (n, len(a))), np.sin(t)[:, None] * np.sin(a)], -1)
    # Сколотый валун: пересечение случайных плоскостей, верх вытянут в гребень
    r = np.full(D.shape[:2], 1.25)
    for i in range(k):
        q = R.normal(size=3); q[1] = abs(q[1]) * 0.75; q /= np.linalg.norm(q)
        c = D @ q; h = R.uniform(0.62, 0.98)
        r = np.minimum(r, np.where(c > 0.05, h / np.maximum(c, 0.05), 9))
    for f, amp in ((3, 0.07), (7, 0.045), (15, 0.022)):
        q = R.normal(size=(4, 3)) * f; ph = R.uniform(0, 6, 4)
        r = r * (1 + amp * sum(np.abs(np.sin(D @ q[i] + ph[i])) - 0.6 for i in range(4)) / 1.6)
    r[:, -1] = r[:, 0]
    P = D * r[..., None] * [1, R.uniform(0.62, 1.05), R.uniform(0.72, 1.0)]
    surf(m, P - [0, 0.10, 0], (0.075, 0.072, 0.075), ROCK, 1.0)
    p = m.patches[-1]
    c = p['P'].mean(0) - (0, 0.4, 0)
    if ((p['P'] - c) * p['N']).sum(1).mean() < 0: p['N'] *= -1; p['tris'] = p['tris'][:, ::-1]


def buoy(m):
    O, W = (0.42, 0.15, 0.03), (0.45, 0.45, 0.42)
    turned(m, 0, 0, 0, [(0.7, -0.9), (1.35, -0.4), (1.45, 0.25), (1.3, 0.5), (0.5, 0.62)], 14, O, PAINT, 0.5)
    for i in range(4):
        a = i * math.pi / 2 + 0.4; c, s = math.cos(a), math.sin(a)
        pipe(m, [(c * 0.75, 0.5, s * 0.75), (c * 0.3, 3.4, s * 0.3)], 0.075, W, seg=5, dens=0.4)
        b = a + math.pi / 2
        for y in (1.4, 2.4): k = 0.75 - 0.45 * (y - 0.5) / 2.9; pipe(m, [(c * k, y, s * k), (math.cos(b) * k, y, math.sin(b) * k)], 0.05, W, seg=4, dens=0.3)
    turned(m, 0, 3.4, 0, [(0.42, 0), (0.42, 0.14), (0.16, 0.2)], 10, O, PAINT, 0.5); bulb(m, 0, 3.95, 0, 0.27, (0.95, 0.50, 0.10))
    drift(m, 0.2, 0.55, 0.3, 0.9, 0.7, 0.2)


def build():
    m = Mesh()
    for i in range(5): m.part = i; stone(m, 11 + i * 7)
    m.part = 5; buoy(m)
    # в сцене запекания части стоят врозь
    return m, [at(i * 6, 0, 0) for i in range(6)]
