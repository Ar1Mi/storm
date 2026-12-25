"""Детали судов и домов поверх mesh.py: простые коробки, окна, леера, трапы, светильники, сосульки."""
import math, random
import numpy as np
from mesh import *

ROCK, SNOW = 20, 21
GREY, DARK, WHITE = (0.17, 0.18, 0.18), (0.03, 0.03, 0.032), (0.40, 0.40, 0.375)
ICEC, WARMG, RUBB = (0.62, 0.70, 0.78), (0.55, 0.30, 0.105), (0.018, 0.018, 0.019)
FACE = {'Z': np.eye(4), 'z': ry(math.pi), 'X': ry(math.pi / 2), 'x': ry(-math.pi / 2)}
rnd = random.Random(7)


def lerp(a, b, t):
    return a + (b - a) * min(max(t, 0), 1)


def quad(m, P, col, mat, dens=1.0, raw=None):
    """Четырёхугольник против часовой (снаружи). raw — готовые uv2."""
    P = np.array(P, float)
    n = np.cross(P[1] - P[0], P[2] - P[0]); n /= np.linalg.norm(n)
    u = P[1] - P[0]; u /= np.linalg.norm(u); v = np.cross(n, u)
    m.patch(P, np.tile(n, (4, 1)), np.column_stack([(P - P[0]) @ u, (P - P[0]) @ v]), [[0, 1, 2], [0, 2, 3]], col, mat, None, dens)
    if raw is not None: m.patches[-1]['raw2'] = np.array(raw, float)


def bx(m, x0, x1, y0, y1, z0, z1, col, mat, dens=1.0, skip='y'):
    a, b = np.minimum((x0, y0, z0), (x1, y1, z1)), np.maximum((x0, y0, z0), (x1, y1, z1))
    X, Y, Z = (a[0], b[0]), (a[1], b[1]), (a[2], b[2])
    F = {'x': [(0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)], 'X': [(1, 0, 1), (1, 0, 0), (1, 1, 0), (1, 1, 1)],
         'y': [(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)], 'Y': [(0, 1, 1), (1, 1, 1), (1, 1, 0), (0, 1, 0)],
         'z': [(1, 0, 0), (0, 0, 0), (0, 1, 0), (1, 1, 0)], 'Z': [(0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)]}
    for k, f in F.items():
        if k not in skip: quad(m, [(X[i], Y[j], Z[l]) for i, j, l in f], col, mat, dens)


def surf(m, P, col, mat, dens=1.0, flip=False, face=None):
    """Гладкая сетка (m, n, 3). face=(ось, знак) — куда смотреть."""
    P = np.asarray(P, float)
    N = np.cross(np.gradient(P, axis=0), np.gradient(P, axis=1)) * (-1 if flip else 1)
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    if face is not None and N[..., face[0]].mean() * face[1] < 0: N = -N
    la = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1))])
    lb = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=1), axis=2).mean(0))])
    m.grid(P, N, np.stack(np.broadcast_arrays(la[:, None], lb[None]), -1), col, mat, None, dens)


def pipe(m, pts, r, col, mat=PAINT, seg=4, dens=0.35, **k):
    m.tube(pts, r, col, mat, seg, dens, **k)


def cyl(m, x, y0, y1, z, r, col, mat=PAINT, seg=10, dens=0.7, cap=True, r2=None):
    r2 = r if r2 is None else r2
    with m.push(at(x, y0, z) @ rx(-math.pi / 2)):
        m.lathe([(r, 0), (r2, y1 - y0)] + ([(0.001, y1 - y0)] if cap else []), seg, col, mat, dens)


def turned(m, x, y, z, prof, seg, col, mat=PAINT, dens=0.7):
    """Тело вращения вокруг вертикали: prof = [(радиус, высота)]."""
    with m.push(at(x, y, z) @ rx(-math.pi / 2)):
        m.lathe(prof, seg, col, mat, dens)


def window(m, x, y, z, side, w, h, power, tone=0.3, wake=0.0, M=None, d=0.09, g=0.07, col=GREY):
    """Окно в выступающей раме. Цвет стекла: сила, оттенок, порог загорания."""
    with m.push(at(x, y, z) @ FACE[side] @ (np.eye(4) if M is None else M)):
        W, H = w / 2 + g, h / 2 + g
        P = [(-W, -H), (W, -H), (W, H), (-W, H)]; Q = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        for k in range(4):
            n = (k + 1) % 4
            quad(m, [(*P[k], 0), (*P[n], 0), (*P[n], d), (*P[k], d)], col, PAINT, 0.4)
            quad(m, [(*P[k], d), (*P[n], d), (*Q[n], d - 0.03), (*Q[k], d - 0.03)], col, PAINT, 0.4)
        quad(m, [(*q, d - 0.03) for q in Q], (power, tone, wake), WINDOW, 0.4, raw=[(0, 0), (1, 0), (1, 1), (0, 1)])


def porthole(m, x, y, z, side, r, power, tone=0.3, wake=0.0):
    with m.push(at(x, y, z) @ FACE[side]):
        m.lathe([(r + 0.09, 0), (r + 0.06, 0.12), (r, 0.12), (r - 0.01, 0.08)], 8, GREY, PAINT, 0.5)
        a = np.linspace(0, 2 * math.pi, 8, endpoint=False)
        m.patch(np.column_stack([np.cos(a) * r, np.sin(a) * r, np.full(8, 0.09)]), np.tile([0, 0, 1.0], (8, 1)), np.column_stack([np.cos(a), np.sin(a)]) * r, [[0, j, j + 1] for j in range(1, 7)], (power, tone, wake), WINDOW, None, 0.4)
        m.patches[-1]['raw2'] = np.column_stack([0.5 + 0.5 * np.cos(a), 0.5 + 0.5 * np.sin(a)])


def door(m, x, y, z, side, col=(0.24, 0.24, 0.22), w=0.8, h=1.9):
    with m.push(at(x, y, z) @ FACE[side]):
        bx(m, -w / 2 - 0.09, w / 2 + 0.09, 0.1, h + 0.2, 0, 0.06, GREY, PAINT, 0.6, 'zy')
        bx(m, -w / 2, w / 2, 0.18, h + 0.1, 0.06, 0.12, col, PAINT, 0.6, 'zy')
        bx(m, w / 2 - 0.2, w / 2 - 0.12, h * 0.45, h * 0.6, 0.12, 0.18, DARK, PAINT, 0.3, 'zy')


def lamp(m, x, y, z, look, s=0.2, wake=0.0, post=None, col=WARMG):
    d = np.array(look, float) - (x, y, z); d /= np.linalg.norm(d)
    r = np.cross([0, 1, 0], d) if abs(d[1]) < 0.95 else np.array([1.0, 0, 0]); r /= np.linalg.norm(r)
    M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = r, np.cross(d, r), d, (x, y, z)
    if post: pipe(m, [post, (x, y, z)], 0.07, GREY, seg=5)
    with m.push(M):
        bx(m, -s, s, -s * 0.72, s * 0.72, -s * 0.9, 0, DARK, PAINT, 0.4, 'Z')
        k = s * 0.86
        quad(m, [(-k, -k * 0.7, 0.01), (k, -k * 0.7, 0.01), (k, k * 0.7, 0.01), (-k, k * 0.7, 0.01)], col, GLOW, 0.2, raw=[(wake, 0)] * 4)


def bulb(m, x, y, z, r, col, wake=0.0):
    """Огонь на мачте: светится со всех сторон."""
    turned(m, x, y, z, [(r * 0.7, -r), (r, 0), (r * 0.7, r), (0.001, r * 1.1)], 7, col, GLOW, 0.2)
    p = m.patches[-1]; p['raw2'] = np.tile([wake, 0.0], (len(p['P']), 1))
    turned(m, x, y - r * 1.5, z, [(r * 1.1, 0), (r * 1.1, r * 0.5), (0.001, r * 0.5)], 7, DARK, PAINT, 0.2)


def icicles(m, a, b, per, lo, hi, r=0.04):
    a, b = np.array(a, float), np.array(b, float)
    for _ in range(int(np.linalg.norm(b - a) * per + 0.5)):
        p = a + (b - a) * rnd.random(); l = rnd.uniform(lo, hi) * (0.5 + rnd.random()); R = r * (0.7 + l)
        A = np.array([0, 2.1, 4.2]) + p[0] * 5
        D = np.column_stack([np.cos(A), np.zeros(3), np.sin(A)])
        P = np.vstack([p + D * R, [p - (0, l, 0)]])
        m.patch(P, np.vstack([D, [[0, -1, 0]]]), np.column_stack([P[:, 0] + P[:, 2], P[:, 1]]), [[i, (i + 1) % 3, 3] for i in range(3)], ICEC, ICE, None, 0.2)


def rail(m, pts, h=1.05, step=1.9, rows=2, ice=0.35, r=0.05, col=(0.34, 0.35, 0.35)):
    """Леера толще настоящих: на макете тонкое только рябит."""
    pts = [np.array(p, float) for p in pts]
    for k in range(rows):
        y = h * (k + 1) / rows
        pipe(m, [p + (0, y, 0) for p in pts], r if k == rows - 1 else r * 0.7, col, PAINT, 4, 0.12)
    for a, b in zip(pts, pts[1:]):
        n = max(1, round(np.linalg.norm(b - a) / step))
        for i in range(n + 1):
            if i == n and b is not pts[-1]: continue
            p = a + (b - a) * i / n
            pipe(m, [p, p + (0, h, 0)], r * 0.8, col, PAINT, 4, 0.12)
        if ice: icicles(m, a + (0, h - 0.03, 0), b + (0, h - 0.03, 0), ice, 0.08, 0.34)


def tyre(m, x, y, z, side, R=0.55, r=0.2):
    with m.push(at(x, y, z) @ FACE[side]):
        a = np.linspace(0, 2 * math.pi, 7)
        m.lathe([(R + r * math.cos(t), r * 0.8 * math.sin(t)) for t in a], 10, RUBB, RUBBER, 0.35, hard=-2)


def bitts(m, x, y, z, s=1.0):
    for e in (-1, 1):
        turned(m, x, y, z + e * 0.4 * s, [(0.17 * s, 0), (0.17 * s, 0.55 * s), (0.25 * s, 0.6 * s), (0.22 * s, 0.72 * s), (0.001, 0.74 * s)], 8, DARK, STEEL, 0.5)


def drift(m, x, y, z, a, b, h, turn=0.0, seg=10):
    """Намёт снега: пологий холм a на b."""
    with m.push(at(x, y, z) @ ry(turn)):
        t = np.linspace(0, 1, 4); w = np.linspace(0, 2 * math.pi, seg + 1)
        k = 1 + 0.13 * np.sin(w * 3 + x * 3) + 0.08 * np.sin(w * 5 + z)
        k[-1] = k[0]
        P = np.stack([np.stack([np.cos(w) * k * a * q, np.full(len(w), h * (1 - q * q) ** 0.8 if q < 1 else -0.03), np.sin(w) * k * b * q], -1) for q in t[::-1]])
        surf(m, P, (0.72, 0.78, 0.85), SNOW, 0.4, face=(1, 1))


def boat_hull(m, S, width, top, deck, levels, col, belt, cap=0.26, inner=GREY, mat=HULL):
    """Корпус из сечений S (вперёд от центра): борта, планширь, изнанка фальшборта, палуба. width(f, y) — полуширина."""
    n = len(S)
    for s in (-1, 1):
        P = np.zeros((n, len(levels) + 1, 3))
        for i, f in enumerate(S):
            for j, y in enumerate([*levels, None]):
                Y = max(top(f), levels[-1] + 0.05) if y is None else y
                g = S_at(f, Y, width)
                P[i, j] = (s * width(g, Y), Y, -g)
        surf(m, P, col, mat, 0.9, face=(0, s))
        T = P[:, -1]; I = T.copy(); I[:, 0] -= s * np.minimum(cap, np.abs(I[:, 0]) * 0.8); I[-1, 2] += cap
        O = T.copy(); O[:, 0] += s * 0.10; O[-1, 2] -= 0.12
        up = np.array([0, 0.10, 0])
        surf(m, np.stack([T, O], 1), belt, PAINT, 0.4, face=(1, -1)); surf(m, np.stack([O, O + up], 1), belt, PAINT, 0.4, face=(0, s))
        surf(m, np.stack([O + up, I + up], 1), belt, PAINT, 0.5, face=(1, 1))
        D = I.copy(); D[:, 1] = [deck(f) for f in S]
        surf(m, np.stack([I + up, D], 1), inner, PAINT, 0.6, face=(0, -s))
    # транец
    f = S[0]
    for a, b in zip(levels, [*levels[1:], top(f)]):
        A, B = S_at(f, a, width), S_at(f, b, width)
        quad(m, [(-width(A, a), a, -A), (width(A, a), a, -A), (width(B, b), b, -B), (-width(B, b), b, -B)], col, mat, 0.9)
    W = width(S_at(f, top(f), width), top(f)); y1, y0 = top(f), deck(f); z = -S_at(f, y1, width)
    quad(m, [(W, y0, z - cap), (-W, y0, z - cap), (-W, y1 + 0.1, z - cap), (W, y1 + 0.1, z - cap)], inner, PAINT, 0.6)
    quad(m, [(-W, y1 + 0.1, z + 0.1), (W, y1 + 0.1, z + 0.1), (W, y1 + 0.1, z - cap), (-W, y1 + 0.1, z - cap)], belt, PAINT, 0.5)
    quad(m, [(-W, y1, z + 0.1), (W, y1, z + 0.1), (W, y1 + 0.1, z + 0.1), (-W, y1 + 0.1, z + 0.1)], belt, PAINT, 0.5)


def S_at(f, y, width):
    return width.shift(f, y) if hasattr(width, 'shift') else f


def deck_plate(m, S, width, deck, col=(0.10, 0.10, 0.095), step=5):
    P = np.zeros((len(S), step, 3))
    for i, f in enumerate(S):
        w = max(width(f, deck(f) + 0.6) - 0.2, 0.02)
        for j, k in enumerate(np.linspace(-1, 1, step)): P[i, j] = (k * w, deck(f) + 0.06 * (1 - k * k), -f)
    surf(m, P, col, DECK, 0.8, face=(1, 1))


def raw_uv2(bake):
    """uv2 с готовыми числами (окна, порог загорания) не должны попасть в атлас надписей."""
    base = bake._labels
    def f(m, atlas, extra):
        cells = base(m, atlas, extra)
        for p in m.patches:
            if 'raw2' in p: p['uv2'] = p['raw2']
        return cells
    bake._labels = f
