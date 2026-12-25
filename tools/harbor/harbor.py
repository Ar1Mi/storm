"""Гавань. Координаты — мировые: x вправо, z назад от моря. Часть 0 — берег и дома, 1 — маяк с островком."""
from ship import *
import rocks

CONC, PLANK = (0.16, 0.155, 0.15), (0.15, 0.105, 0.065)
WALLS = [(0.30, 0.075, 0.035), (0.30, 0.19, 0.055), (0.055, 0.12, 0.15), (0.33, 0.31, 0.26), (0.10, 0.15, 0.09), (0.26, 0.12, 0.05)]
LAMPS, SPOTS = [], []       # точки света для запекания: (место, сила)
LIGHTHOUSE = (-52, -26); LANTERN = (-52, 25.2, -26)


def ground(x, z):
    """Высота берега."""
    s = 23.4 + 1.6 * math.sin(x * 0.11) + 1.1 * math.sin(x * 0.27 + 2) + max(0, abs(x) - 38) ** 1.35 * -0.10
    d = z - s
    if abs(x) < 36: d = z - 23.6
    h = -2.5 + 5.0 * min(max(d / 2.2 + 0.5, 0), 1)
    if d > 2: h += (d - 2) ** 1.25 * 0.085 + 1.0 * math.sin(x * 0.09 + 1) * min(d / 25, 1) + 0.5 * math.sin(x * 0.21 + z * 0.17) * min(d / 12, 1)
    # Улица и двор расчищены
    k = math.exp(-((z - 34) / 5) ** 2)
    return h * (1 - k) + (2.6 + 0.02 * abs(x)) * k if d > 2 else h


def post(m, x, z, look, h=6.4, e=520):
    y = ground(x, z) if z > 24 else 2.4
    a = np.array(look, float) - (x, z); a /= np.linalg.norm(a)
    pipe(m, [(x, y - 0.3, z), (x, y + h, z), (x + a[0] * 1.3, y + h + 0.15, z + a[1] * 1.3)], 0.11, GREY, seg=6, dens=0.6, round_=0.6)
    p = (x + a[0] * 1.45, y + h - 0.02, z + a[1] * 1.45)
    lamp(m, *p, (p[0], 0, p[2]), 0.34)
    SPOTS.append((p, (p[0] + a[0] * 1.0, 0, p[2] + a[1]), e))


def house(m, x, z, w, d, h, col, turn=0.0, lit=(1, 1, 1, 1), chimney=True, porch=True):
    """Дом фасадом к морю: стены, скаты под толстым снегом, окна."""
    y = min(ground(x + i * w / 2, z + j * d / 2) for i in (-1, 1) for j in (-1, 1)) - 0.2
    top = max(ground(x, z - d / 2), y) + 0.1
    M = at(x, 0, z) @ ry(turn)
    with m.push(M):
        H = top + h; R = H + w * 0.36
        bx(m, -w / 2, w / 2, y, H, -d / 2, d / 2, col, WALL, 1.6, 'yY'); bx(m, -w / 2 - 0.08, w / 2 + 0.08, y, top + 0.35, -d / 2 - 0.08, d / 2 + 0.08, CONC, PAINT, 0.8, 'yY')
        for s in (-1, 1):
            zz = s * d / 2
            m.patch([(-w / 2, H, zz), (w / 2, H, zz), (0, R, zz)], np.tile([0, 0, s], (3, 1)), [(-w / 2, 0), (w / 2, 0), (0, R - H)], [[0, 1, 2]], col, WALL, None, 1.6)
            # Скат со свесом: доска снизу, снежная подушка сверху
            o = 0.55; a = np.array([s * (w / 2 + o), H - o * 0.72]); b = np.array([0, R]); n = np.array([s * 0.584, 0.812])
            for z0, z1 in ((-d / 2 - o, d / 2 + o),):
                th = 0.14
                P = lambda q, zz_: (q[0], q[1], zz_)
                quad(m, [P(a, z1), P(a + n * th, z1), P(a + n * th, z0), P(a, z0)][::s], (0.2, 0.18, 0.15), WOOD, 0.8)
                quad(m, [P(a, z0), P(b, z0), P(b, z1), P(a, z1)][::s], (0.10, 0.08, 0.06), WOOD, 0.5)
                for zz_, sg in ((z0, -1), (z1, 1)): quad(m, [P(a, zz_), P(b, zz_), P(b + n * th, zz_), P(a + n * th, zz_)][::s * sg], (0.2, 0.18, 0.15), WOOD, 0.8)
                u = np.linspace(0, 1, 6); v = np.linspace(z0, z1, 9)
                G = np.zeros((6, 9, 3))
                for i, q in enumerate(u):
                    for j, zz_ in enumerate(v):
                        e = min(1, 4 * min(q + 0.02, 1.25 - q)) ** 0.5 * min(1, 5 * min(j, 8 - j) / 8 + 0.25) ** 0.5
                        c = a + (b - a) * q + n * (th + 0.42 * e * (0.85 + 0.25 * math.sin(zz_ * 1.7 + x + q * 3)))
                        G[i, j] = (c[0], c[1], zz_)
                surf(m, G, (0.72, 0.78, 0.85), SNOW, 1.0, face=(1, 1))
            icicles(m, (s * (w / 2 + o), H - o * 0.72, -d / 2), (s * (w / 2 + o), H - o * 0.72, d / 2), 1.6, 0.2, 0.6, 0.05)
        # фасад смотрит на −z
        k = len(lit); xs = [(i + 0.5 - k / 2) * (w - 0.8) / k for i in range(k)]
        dr = k // 2 if porch else -1
        for i, q in enumerate(xs):
            if i == dr:
                door(m, q, top, -d / 2, 'z', (0.10, 0.06, 0.035), 0.95, 2.0); bx(m, q - 0.8, q + 0.8, top + 2.5, top + 2.65, -d / 2 - 1.1, -d / 2, (0.2, 0.18, 0.15), WOOD, 0.8, ''); drift(m, q, top + 2.65, -d / 2 - 0.55, 0.85, 0.6, 0.22)
                bulb(m, q + 0.75, top + 2.25, -d / 2 - 0.35, 0.13, (0.95, 0.60, 0.20)); LAMPS.append((M @ (q + 0.75, top + 2.1, -d / 2 - 0.75, 1), 46))
            else: window(m, q, top + 1.55, -d / 2, 'z', 0.95, 1.1, 0.95 * lit[i], 0.35, g=0.13, col=(0.42, 0.42, 0.40))
        if h > 4: 
            for i, q in enumerate(xs): window(m, q, top + 4.2, -d / 2, 'z', 0.95, 1.1, 0.9 * lit[(i + 1) % k], 0.3, g=0.13, col=(0.42, 0.42, 0.40))
        for s, f in ((-1, 'x'), (1, 'X')):
            for i in range(max(1, int(d / 3))): window(m, s * w / 2, top + 1.55, (i + 0.5) * d / max(1, int(d / 3)) - d / 2, f, 0.9, 1.05, 0.9 * lit[(i + (s > 0)) % k], 0.35, g=0.13, col=(0.42, 0.42, 0.40))
        window(m, 0, H + 0.75, -d / 2, 'z', 0.6, 0.6, 0.8 * lit[0], 0.3, g=0.12, col=(0.42, 0.42, 0.40))
        if chimney: bx(m, w * 0.16, w * 0.16 + 0.8, H, R + 0.9, 0.4, 1.2, (0.17, 0.07, 0.045), WALL, 1.0); drift(m, w * 0.16 + 0.4, R + 0.9, 0.8, 0.5, 0.5, 0.2)
        if lit[0]: LAMPS.append((M @ (xs[0], top + 1.5, -d / 2 - 0.9, 1), 16))


def pier(m, x0, x1, z0, z1, y=2.4):
    n = int((z1 - z0) / 0.5)
    for i in range(n):
        z = z0 + (i + 0.5) * (z1 - z0) / n; j = rnd.uniform(-0.12, 0.12)
        bx(m, x0 + j, x1 + j, y - 0.12, y + rnd.uniform(0, 0.03), z - 0.22, z + 0.22, tuple(c * rnd.uniform(0.7, 1.2) for c in PLANK), WOOD, 0.9, 'yZ')
    for z in np.arange(z0 + 0.6, z1, 3.6):
        for x in (x0 + 0.3, x1 - 0.3): cyl(m, x, -2.5, y + 0.75, z, 0.26, (0.09, 0.07, 0.05), WOOD, 8, 0.6); drift(m, x, y + 0.75, z, 0.27, 0.27, 0.16, seg=6)
        bx(m, x0, x1, y - 0.55, y - 0.15, z - 0.16, z + 0.16, (0.09, 0.07, 0.05), WOOD, 0.5, '')
    for z in np.arange(z0 + 2, z1 - 1, 4.4): tyre(m, x0 - 0.15, y - 0.9, z, 'x', 0.5, 0.2)


def rowboat(m, x, y, z, turn, col, s=1.0):
    with m.push(at(x, y, z) @ ry(turn)):
        t = np.linspace(-1, 1, 9); a = np.linspace(-1.35, 1.35, 7)
        P = np.array([[(math.sin(q) * 0.95 * s * (1 - abs(f) ** 2.6) ** 0.7 + 0, 0.95 * s * (1 - math.cos(q)) * 1.1 + 0.18 * f * f, f * 2.6 * s) for q in a] for f in t])
        surf(m, P, col, PAINT, 1.0, face=(1, -1)); surf(m, P * [0.93, 1, 0.97] + [0, 0.06, 0], (0.16, 0.11, 0.07), WOOD, 0.6, face=(1, 1)); drift(m, 0, 0.35 * s, 0, 0.65 * s, 1.7 * s, 0.4 * s)


def truck(m, x, z, turn):
    with m.push(at(x, ground(x, z), z) @ ry(turn)):
        m.box(0, 1.35, -1.9, 2.1, 1.5, 1.7, (0.30, 0.10, 0.03), PAINT, 0.2, 1.2, s=2); m.box(0, 0.95, 1.1, 2.2, 0.25, 4.2, DARK, PAINT, 0.04, 1.0)
        window(m, 0, 1.65, -2.75, 'z', 1.6, 0.6, 0, g=0.05, d=0.04); [window(m, sx * 1.05, 1.65, -1.9, f, 0.9, 0.55, 0, g=0.05, d=0.04) for sx, f in ((-1, 'x'), (1, 'X'))]
        for sx in (-1, 1): bx(m, sx * 1.05, sx * 1.12, 1.07, 1.6, -0.9, 3.2, (0.15, 0.11, 0.07), WOOD, 1.0, ''); [tyre(m, sx * 0.95, 0.45, q, 'X' if sx > 0 else 'x', 0.3, 0.17) for q in (-1.9, 2.0)]
        for sx in (-1, 1): quad(m, [(sx * 0.75 + 0.16, 0.95, -2.78), (sx * 0.75 - 0.16, 0.95, -2.78), (sx * 0.75 - 0.16, 1.2, -2.78), (sx * 0.75 + 0.16, 1.2, -2.78)], (0.9, 0.75, 0.5), GLOW, 0.4, raw=[(0, 0)] * 4)
        drift(m, 0, 2.1, -1.9, 1.0, 0.8, 0.25); drift(m, 0, 1.08, 1.2, 1.0, 1.8, 0.45)
        SPOTS.append((tuple((np.array([*(m.stack[-1] @ (0, 1.2, -3.0, 1))[:3]]))), tuple((m.stack[-1] @ (0, -0.6, -11, 1))[:3]), 700))


def mound(m, cx, cz, r, h, seed, nx=26, base=ROCK):
    """Каменный островок со снегом: радиальная сетка."""
    R = np.random.default_rng(seed); ph = R.uniform(0, 6, 8)
    a = np.linspace(0, 2 * math.pi, 2 * nx + 1); q = np.linspace(0, 1.12, nx)
    P = np.zeros((nx, len(a), 3))
    for i, t in enumerate(q):
        for j, w in enumerate(a):
            k = 1 + 0.10 * math.sin(3 * w + ph[0]) + 0.06 * math.sin(7 * w + ph[1]) + 0.035 * math.sin(13 * w + ph[2])
            y = h * (1 - min(t, 1) ** 3.2) - max(t - 0.9, 0) * 14
            if t > 0.45: y += (abs(math.sin(9 * w + t * 7 + ph[3])) - 0.5) * 1.1 * min((t - 0.45) * 4, 1) + (abs(math.sin(21 * w - t * 13 + ph[4])) - 0.5) * 0.5 * min((t - 0.45) * 4, 1)
            P[i, j] = (cx + math.cos(w) * r * t * k, y, cz + math.sin(w) * r * t * k)
    P[:, -1] = P[:, 0]
    surf(m, P, (0.075, 0.072, 0.075), base, 0.6, face=(1, 1))


def stones(m, spots):
    """Валуны из набора скал, впечатанные в берег."""
    src = Mesh(); src.part = 0
    for i in range(3): rocks.stone(src, 40 + i, 11, 13)
    for i, (x, y, z, s) in enumerate(spots):
        p = src.patches[i % 3]; M = ry(i * 2.1)[:3, :3]
        m.patches.append({**p, 'P': p['P'] * s @ M.T + (x, y, z), 'N': p['N'] @ M.T, 'UV': p['UV'] * s, 'dens': 0.45, 'part': m.part})


def lighthouse(m):
    m.part = 1
    x, z = LIGHTHOUSE; W, B = (0.46, 0.45, 0.41), (0.30, 0.055, 0.03)
    mound(m, x, z, 15.5, 5.2, 5)
    turned(m, x, 5.0, z, [(4.2, -0.6), (4.2, 0.5), (3.5, 0.7), (3.3, 0.7)], 24, CONC, PAINT, 1.0)
    H, r0, r1 = 16.5, 3.0, 1.95
    for i in range(5):
        a, b = i / 5, (i + 1) / 5
        turned(m, x, 5.6 + H * a, z, [(r0 + (r1 - r0) * a, 0), (r0 + (r1 - r0) * b, H / 5)], 24, B if i % 2 else W, WALL, 1.3)
    turned(m, x, 5.6 + H, z, [(1.95, -0.5), (2.9, 0.0), (2.9, 0.25), (1.6, 0.26)], 24, W, PAINT, 1.0)
    rail(m, [(x + math.cos(a) * 2.75, 5.85 + H, z + math.sin(a) * 2.75) for a in np.linspace(0, 2 * math.pi, 13)], 1.1, 1.5, 2, 1.0, 0.06)
    turned(m, x, 5.85 + H, z, [(1.55, 0), (1.55, 0.7), (1.42, 0.72)], 16, W, PAINT, 1.0)
    turned(m, x, 6.55 + H, z, [(0.75, 0.1), (0.95, 0.9), (0.95, 1.6), (0.75, 2.3)], 14, (0.95, 0.80, 0.50), GLOW, 0.3); p = m.patches[-1]; p['raw2'] = np.zeros((len(p['P']), 2))
    for a in np.linspace(0, 2 * math.pi, 9)[:-1]: pipe(m, [(x + math.cos(a) * 1.45, 6.5 + H, z + math.sin(a) * 1.45), (x + math.cos(a) * 1.45, 9.0 + H, z + math.sin(a) * 1.45)], 0.07, DARK, seg=4, dens=0.4)
    turned(m, x, 9.0 + H, z, [(1.9, -0.05), (1.9, 0.1), (1.1, 0.95), (0.25, 1.4), (0.25, 1.8), (0.001, 1.95)], 18, B, PAINT, 1.0); drift(m, x + 0.4, 9.7 + H, z - 0.3, 1.1, 0.9, 0.45)
    for i, (a, y) in enumerate(((0.9, 9), (2.3, 13), (0.6, 17), (3.9, 11), (5.2, 15))):
        R = r0 + (r1 - r0) * (y - 5.6) / H
        window(m, x + math.sin(a) * (R - 0.04), y, z + math.cos(a) * (R - 0.04), 'Z', 0.6, 0.95, 0.9, 0.35, M=ry(a), g=0.12, col=W) if False else None
        with m.push(at(x, y, z) @ ry(a)): window(m, 0, 0, R - 0.06, 'Z', 0.6, 0.95, 0.9, 0.35, g=0.12, col=W)
    with m.push(at(x, 5.6, z) @ ry(2.6)): door(m, 0, 0.1, r0 - 0.03, 'Z', B, 1.0, 2.0); bulb(m, 0.9, 2.6, r0 + 0.35, 0.13, (0.95, 0.60, 0.20)); LAMPS.append((m.stack[-1] @ (0.9, 2.4, r0 + 0.8, 1), 60))
    LAMPS.append(((x, 12, z - 9), 190))
    # домик смотрителя
    global ground
    g, ground = ground, lambda a, b: 4.95
    house(m, x + 8.6, z + 3.5, 5.0, 4.4, 2.5, WALLS[3], math.pi * 0.86, (1, 1, 1)); ground = g
    stones(m, [(x - 14, 0.4, z + 6, 3.2), (x + 13.5, 0.2, z - 8, 3.4), (x + 3, 0.1, z - 15.5, 3.0), (x - 10, 0.2, z - 12, 2.6), (x + 10, 0, z + 13, 2.6)])


def build():
    m = Mesh()
    xs, zs = np.linspace(-120, 120, 97), np.concatenate([np.linspace(16, 40, 25), np.linspace(42, 96, 18)])
    P = np.array([[(x, ground(x, z), z) for z in zs] for x in xs])
    surf(m, P, (0.72, 0.78, 0.85), SNOW, 0.55, face=(1, 1))
    # набережная
    bx(m, -36, 36, -2.5, 2.75, 22.6, 24.4, CONC, PAINT, 0.7, 'yZ'); bx(m, -36.1, 36.1, 2.75, 3.05, 22.4, 24.5, (0.2, 0.195, 0.19), PAINT, 0.8, '')
    for x in range(-33, 36, 6): tyre(m, x, 1.4, 22.45, 'z', 0.55, 0.2)
    for x in (-24, -8, 4, 27): bitts(m, x, 3.05, 23.4, 1.1)
    pier(m, 10.5, 19.5, 0, 22.8); post(m, 18.6, 3.0, (12, 3), 5.6, 620); post(m, 18.6, 17, (12, 17), 5.6, 480)
    for x, z, w, t in ((17.6, 8, 1.5, 0.1), (17.5, 10, 1.2, -0.2), (17.7, 13.4, 1.6, 0.05)): m.box(x, 2.4 + w * 0.35, z, w, w * 0.7, w, ((0.05, 0.10, 0.07), (0.22, 0.15, 0.07))[z > 9], WOOD, 0.05, 1.0, m=ry(t)); drift(m, x, 2.4 + w * 0.7, z, w * 0.5, w * 0.5, 0.2)
    for i in range(4): cyl(m, 12 + (i % 2) * 0.95, 2.4, 3.6, 19 + (i // 2) * 1.0, 0.42, ((0.25, 0.08, 0.03), (0.05, 0.10, 0.14))[i % 2], PAINT, 10, 0.9)
    # улица
    for (x, z, w, d, h, c, t, l) in ((-29, 42, 7, 7, 3.0, 0, 0.08, (1, 1, 0)), (-17, 43, 8.5, 7, 5.6, 3, -0.04, (1, 0, 1, 1)), (-4.5, 42, 7, 6.5, 3.0, 1, 0.05, (1, 1, 1)), (7.5, 43.5, 8, 7, 3.2, 4, -0.08, (0, 1, 1)), (21, 42.5, 9.5, 7.5, 5.6, 5, 0.03, (1, 1, 1, 1)), (34, 44, 7, 6.5, 3.0, 2, -0.1, (1, 1, 0)),
                                     (-42, 47, 7, 7, 3.0, 5, 0.25, (1, 1, 0)), (-22, 60, 7.5, 7, 3.0, 2, -0.1, (1, 1, 1)), (-8, 62, 7, 7, 3.0, 0, 0.12, (1, 0, 1)), (8, 61, 8, 7, 5.4, 1, 0.0, (1, 1, 0)), (24, 63, 7, 7, 3.0, 3, -0.12, (0, 1, 1)), (47, 52, 7, 7, 3.0, 4, -0.3, (1, 1, 1))): house(m, x, z, w, d, h, WALLS[c], t, l)
    for x in (-36, -23, -10.5, 1.5, 14.5, 28, 41): post(m, x, 36.8, (x, 30), 6.2, 560)
    post(m, -15, 54, (-15, 48), 5.8, 420); post(m, 16, 55, (16, 48), 5.8, 420)
    truck(m, -13, 32.5, 1.35); truck(m, 24.5, 31, -1.8)
    rowboat(m, -28, 2.75, 29, 1.2, (0.05, 0.13, 0.19)); rowboat(m, -32.5, 2.75, 28, 1.5, (0.33, 0.10, 0.03)); rowboat(m, 6, 2.75, 28.4, 0.4, (0.30, 0.28, 0.22), 0.9)
    # портовый кран
    with m.push(at(29.5, 0, 26.4)):
        bx(m, -1.4, 1.4, 2.6, 3.7, -1.4, 1.4, CONC, PAINT, 0.8); cyl(m, 0, 3.7, 6.2, 0, 0.7, (0.42, 0.20, 0.03), PAINT, 12, 0.9); m.box(0.3, 7.3, 0.6, 2.4, 2.2, 3.0, (0.42, 0.20, 0.03), PAINT, 0.12, 1.0, s=2); window(m, 0.3, 7.6, -0.9, 'z', 1.5, 1.0, 0, g=0.1)
        for s in (-0.6, 0.6): pipe(m, [(s + 0.3, 7.0, -0.8), (s * 0.4 + 0.3, 15.5, -10.5)], 0.12, (0.42, 0.20, 0.03), seg=5, dens=0.5)
        for i in range(7): t = 0.1 + i * 0.13; u = t + 0.07; pipe(m, [(0.3 - 0.6 * (1 - 0.6 * t), 7 + 8.5 * t, -0.8 - 9.7 * t), (0.3 + 0.6 * (1 - 0.6 * u), 7 + 8.5 * u, -0.8 - 9.7 * u)], 0.06, (0.42, 0.20, 0.03), seg=4, dens=0.3)
        pipe(m, [(0.3, 15.4, -10.5), (0.3, 6.5, -10.5)], 0.045, DARK, ROPE, 3, 0.2); pipe(m, [(0.3, 8.4, 1.8), (0.3, 15.4, -10.5)], 0.045, DARK, ROPE, 3, 0.2); drift(m, 0.3, 8.4, 0.6, 1.1, 1.4, 0.35); icicles(m, (0.3, 8.0, -2), (0.3, 15, -10), 1.0, 0.2, 0.6)
    # мол справа: валуны и огонь
    S = []
    for i in range(34):
        t = i / 33; x, z = 62 - 17 * t + rnd.uniform(-3, 3), 24 - 40 * t + rnd.uniform(-3, 3); S.append((x, rnd.uniform(-0.6, 0.9), z, rnd.uniform(2.6, 4.6)))
    for i in range(22): S.append((-62 - rnd.uniform(-9, 9), rnd.uniform(-0.8, 0.6), 20 - i * 1.6, rnd.uniform(2.4, 4.8)))
    for x in list(range(-60, -36, 5)) + list(range(39, 60, 5)): S.append((x, 0.1, 21.5 + rnd.uniform(-2, 1), rnd.uniform(1.8, 3.2)))
    stones(m, S)
    turned(m, 47, 1.5, -13, [(1.9, -2), (1.8, 1.5), (1.1, 1.8), (0.75, 1.9), (0.6, 6.0), (0.95, 6.1), (0.95, 6.3), (0.3, 6.3)], 12, (0.42, 0.40, 0.36), PAINT, 0.9); bulb(m, 47, 8.35, -13, 0.42, (0.95, 0.50, 0.10)); LAMPS.append(((47, 9.2, -13), 300))
    # ёлки на склоне
    for i in range(34):
        x, z = rnd.uniform(-85, 85), rnd.uniform(70, 92) if i % 3 else rnd.uniform(48, 92)
        if abs(x) < 54 and z < 69: continue
        y, s = ground(x, z), rnd.uniform(0.8, 1.5)
        for j in range(3):
            r, a = (2.0 - j * 0.55) * s, 1.0 + j * 1.55
            turned(m, x, y + a * s, z, [(r, 0), (r * 0.5, 0.95 * s), (0.02, 2.2 * s)], 8, (0.018, 0.035, 0.028), CANVAS, 0.35); 
        cyl(m, x, y - 0.5, y + 1.2 * s, z, 0.22 * s, (0.06, 0.04, 0.03), WOOD, 5, 0.3)
    lighthouse(m)
    return m, [np.eye(4), np.eye(4)]
