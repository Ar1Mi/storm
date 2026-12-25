"""Маленькая библиотека форм: всё собирается из прямоугольных лоскутов со своей развёрткой.

Координаты как в игре: x вправо, y вверх, −z вперёд, начало в точке глаза, метры.
"""
import math
import numpy as np

# Типы материалов. Номер уходит в альфу цвета вершины, свойства описаны в шейдерах рубки и судов.
PAINT, WALL, RUBBER, STEEL, PLASTIC, BRASS, VINYL, WOOD, GLOW, PRINT, BACKLIT, PAPER, CERAMIC = range(13)
# Только для судов: корпус, палуба, тёмное стекло, горящее окно, трос, брезент, лёд.
HULL, DECK, GLASS, WINDOW, ROPE, CANVAS, ICE = range(13, 20)


def rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1.0]])


def ry(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1.0]])


def rz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1.0]])


def at(x, y, z):
    m = np.eye(4)
    m[:3, 3] = (x, y, z)
    return m


class Mesh:
    def __init__(self):
        self.patches = []
        self.stack = [np.eye(4)]
        self.part = 0
        self.labels = []

    # ── преобразования ──
    def push(self, m):
        self.stack.append(self.stack[-1] @ m)
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.stack.pop()

    # ── лоскут ──
    def patch(self, P, N, UV, tris, col, mat, edge=None, dens=1.0, uv2=None):
        P, N, UV, tris = np.asarray(P, float), np.asarray(N, float), np.asarray(UV, float), np.asarray(tris, int)
        a, b, c = P[tris[:, 0]], P[tris[:, 1]], P[tris[:, 2]]
        g = np.cross(b - a, c - a)
        area = np.linalg.norm(g, axis=1)
        tris, g = tris[area > 1e-10], g[area > 1e-10]
        flip = np.einsum('ij,ij->i', g, N[tris].sum(1)) < 0
        tris[flip] = tris[flip][:, ::-1]
        M = self.stack[-1]
        P = P @ M[:3, :3].T + M[:3, 3]
        N = N @ M[:3, :3].T
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        UV = UV - UV.min(0)
        self.patches.append(dict(P=P, N=N, UV=UV, tris=tris, col=col, mat=mat, dens=dens, part=self.part,
                                 edge=np.zeros(len(P)) if edge is None else np.asarray(edge, float),
                                 uv2=np.zeros((len(P), 2)) if uv2 is None else np.asarray(uv2, float)))

    def grid(self, P, N, UV, col, mat, edge=None, dens=1.0):
        """P: (m, n, 3)."""
        m, n = P.shape[:2]
        i = np.arange(m * n).reshape(m, n)
        a, b, c, d = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
        # Диагональ выбирается так, чтобы скругления не ломались.
        tris = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])
        self.patch(P.reshape(-1, 3), N.reshape(-1, 3), UV.reshape(-1, 2), tris, col, mat,
                   None if edge is None else edge.ravel(), dens)

    # ── формы ──
    def box(self, x, y, z, w, h, d, col, mat, r=0.004, dens=1.0, skip='', m=None, s=1):
        """Коробка со скруглёнными кромками. skip: грани, которых не видно (x X y Y z Z)."""
        self.push(at(x, y, z) @ (np.eye(4) if m is None else m))
        half = np.array([w, h, d]) / 2
        r = min(r, half.min() * 0.98)
        for ax in range(3):
            for sg in (-1, 1):
                if 'xyz'[ax] in skip and sg < 0 or 'XYZ'[ax] in skip and sg > 0:
                    continue
                u, v = (ax + 1) % 3, (ax + 2) % 3
                def line(H):
                    if r <= 0:
                        return np.array([-H, H]), np.zeros(2)
                    k = np.arange(s + 1) / s  # 0 на 45°, 1 на плоскости
                    off = H - r + r * np.tan((1 - k) * math.pi / 4)
                    return np.concatenate([-off, off[::-1]]), np.concatenate([1 - k, (1 - k)[::-1]])
                lu, eu = line(half[u])
                lv, ev = line(half[v])
                Q = np.zeros((len(lu), len(lv), 3))
                Q[..., ax] = sg * half[ax]
                Q[..., u] = lu[:, None]
                Q[..., v] = lv[None]
                if r > 0:
                    inner = np.clip(Q, -(half - r), half - r)
                    D = Q - inner
                    D /= np.linalg.norm(D, axis=2, keepdims=True)
                    P, N = inner + D * r, D
                else:
                    P = Q
                    N = np.zeros_like(Q)
                    N[..., ax] = sg
                UV = np.stack(np.broadcast_arrays(lu[:, None], lv[None]), -1)
                E = np.maximum(eu[:, None], ev[None])
                self.grid(P, N, UV, col, mat, E * 1.0, dens)
        self.stack.pop()

    def lathe(self, prof, seg, col, mat, dens=1.0, hard=0.6, edge=None, arc=2 * math.pi):
        """Тело вращения вокруг локальной оси z. prof: [(r, z)], сгруппирован по гладким участкам."""
        prof = np.array(prof, float)
        d = np.diff(prof, axis=0)
        d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
        nrm = np.stack([d[:, 1], -d[:, 0]], 1)  # наружу при обходе снизу вверх
        run = [0]
        for i in range(1, len(d)):
            if np.dot(d[i], d[i - 1]) < hard:
                run.append(i)
        run.append(len(d))
        a = np.linspace(0, arc, seg + 1)
        for k in range(len(run) - 1):
            i0, i1 = run[k], run[k + 1]
            pr = prof[i0:i1 + 1]
            n = np.zeros_like(pr)
            for j in range(len(pr)):
                if j > 0: n[j] += nrm[i0 + j - 1]
                if j < len(pr) - 1: n[j] += nrm[i0 + j]
            n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
            P = np.stack([pr[:, None, 0] * np.cos(a)[None], pr[:, None, 0] * np.sin(a)[None], np.broadcast_to(pr[:, None, 1], (len(pr), len(a)))], -1)
            N = np.stack([n[:, None, 0] * np.cos(a)[None], n[:, None, 0] * np.sin(a)[None], np.broadcast_to(n[:, None, 1], (len(pr), len(a)))], -1)
            L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
            R = max(pr[:, 0].max(), 1e-4)
            UV = np.stack(np.broadcast_arrays(L[:, None], (a * R)[None]), -1)
            E = np.zeros((len(pr), len(a)))
            if edge is not None:
                E[:] = np.array(edge, float)[i0:i1 + 1, None]
            self.grid(P, N, UV, col, mat, E, dens)

    def tube(self, pts, r, col, mat, seg=8, dens=1.0, closed=False, round_=0, bend=5):
        """Труба вдоль ломаной; round_ скругляет углы."""
        pts = [np.array(p, float) for p in pts]
        if round_ > 0 and not closed:
            out = [pts[0]]
            for a, b, c in zip(pts, pts[1:], pts[2:]):
                la, lc = np.linalg.norm(a - b), np.linalg.norm(c - b)
                q = min(round_, la * 0.49, lc * 0.49)
                p0, p2 = b + (a - b) / la * q, b + (c - b) / lc * q
                for t in np.linspace(0, 1, bend + 1):
                    out.append((1 - t) ** 2 * p0 + 2 * t * (1 - t) * b + t * t * p2)
            pts = out + [pts[-1]]
        P = np.array(pts)
        if closed:
            P = np.vstack([P, P[:1]])
        T = np.gradient(P, axis=0)
        if closed:
            T[0] = T[-1] = P[1] - P[-2]
        T /= np.linalg.norm(T, axis=1, keepdims=True)
        up = np.array([0, 1.0, 0]) if abs(T[0][1]) < 0.9 else np.array([1.0, 0, 0])
        n = np.cross(T[0], up)
        n /= np.linalg.norm(n)
        a = np.linspace(0, 2 * math.pi, seg + 1)
        V, NN = [], []
        for i in range(len(P)):
            n = n - T[i] * np.dot(n, T[i])
            n /= np.linalg.norm(n)
            b = np.cross(T[i], n)
            D = np.cos(a)[:, None] * n + np.sin(a)[:, None] * b
            V.append(P[i] + D * r)
            NN.append(D)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        UV = np.stack(np.broadcast_arrays(L[:, None], (a * r)[None]), -1)
        self.grid(np.array(V), np.array(NN), UV, col, mat, None, dens)

    def extrude(self, prof, x0, x1, col, mat, dens=1.0, caps=True, hard=0.75, r=0.004):
        """Профиль (y, z) вдоль x. Замкнутый, обход любой; кромки снимаются фаской r."""
        p = np.array(prof, float)
        area = np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1])
        if area < 0:
            p = p[::-1]
        out = []
        n = len(p)
        for i in range(n):
            a, b, c = p[i - 1], p[i], p[(i + 1) % n]
            q = min(r, np.linalg.norm(a - b) * 0.45, np.linalg.norm(c - b) * 0.45)
            out += [b + (a - b) / np.linalg.norm(a - b) * q, b + (c - b) / np.linalg.norm(c - b) * q]
        f = np.array(out)
        m = len(f)
        fn = np.zeros_like(f)
        for i in range(m):  # нормаль вершины = нормаль большой грани, фаска плавная
            j = (i + 1) % m if i % 2 else i - 1
            d = (f[j] - f[i]) * (1 if i % 2 else -1)
            d /= np.linalg.norm(d)
            fn[i] = (d[1], -d[0])
        for i in range(m):
            j = (i + 1) % m
            P = np.array([[[x, *f[k]] for x in (x0, x1)] for k in (i, j)])
            N = np.array([[[0, *fn[k]] for x in (x0, x1)] for k in (i, j)])
            l = np.linalg.norm(f[j] - f[i])
            UV = np.array([[[t, x] for x in (x0, x1)] for t in (0, l)])
            self.grid(P, N, UV, col, mat, np.ones((2, 2)) * (i % 2 == 0), dens)
        if caps:
            tri = _ears(f)
            for x, s in ((x0, -1), (x1, 1)):
                P = np.column_stack([np.full(m, x), f])
                self.patch(P, np.tile([s, 0, 0], (m, 1)), f, tri, col, mat, None, dens)

    def ring(self, hx, hy, rad, prof, col, mat, nc=6, dens=1.0, edge=None, hard=0.6):
        """Профиль (наружу, z) вдоль скруглённого прямоугольника в плоскости xy."""
        c, d = rpath(hx, hy, rad, nc)
        c, d = np.vstack([c, c[:1]]), np.vstack([d, d[:1]])
        prof = np.array(prof, float)
        t = np.diff(prof, axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        nn = np.stack([-t[:, 1], t[:, 0]], 1)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
        run = [0] + [i for i in range(1, len(t)) if np.dot(t[i], t[i - 1]) < hard] + [len(t)]
        for k in range(len(run) - 1):
            i0, i1 = run[k], run[k + 1]
            pr = prof[i0:i1 + 1]
            n = np.zeros_like(pr)
            for j in range(len(pr)):
                if j > 0: n[j] += nn[i0 + j - 1]
                if j < len(pr) - 1: n[j] += nn[i0 + j]
            n /= np.linalg.norm(n, axis=1, keepdims=True)
            P = np.stack([np.column_stack([c + d * o, np.full(len(c), z)]) for o, z in pr])
            N = np.stack([np.column_stack([d * a, np.full(len(c), b)]) for a, b in n])
            S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
            UV = np.stack(np.broadcast_arrays(S[:, None], L[None]), -1)
            E = np.zeros(P.shape[:2])
            if edge is not None:
                E[:] = np.array(edge, float)[i0:i1 + 1, None]
            self.grid(P, N, UV, col, mat, E, dens)

    def ringfill(self, hx, hy, rad, HX, HY, z, col, mat, nc=6, dens=1.0):
        """Плоская стенка от скруглённого проёма до прямоугольной ячейки."""
        c, d = rpath(hx, hy, rad, nc)
        R = np.zeros_like(c)
        for i in range(len(c)):
            k, j = divmod(i, nc + 1)
            sx, sy = [(1, 1), (-1, 1), (-1, -1), (1, -1)][k]
            if j * 2 == nc:
                R[i] = (sx * HX, sy * HY)
            elif abs(d[i][0]) * (HY - hy + rad) > abs(d[i][1]) * (HX - hx + rad):
                R[i] = (sx * HX, np.clip(c[i][1] + d[i][1] * (HX - hx) * 1.0, -HY, HY))
            else:
                R[i] = (np.clip(c[i][0] + d[i][0] * (HY - hy) * 1.0, -HX, HX), sy * HY)
        c, R = np.vstack([c, c[:1]]), np.vstack([R, R[:1]])
        P = np.stack([np.column_stack([q, np.full(len(q), z)]) for q in (c, R)])
        N = np.zeros_like(P)
        N[..., 2] = 1
        i = np.arange(P.shape[0] * P.shape[1]).reshape(P.shape[:2])
        a, b, e, f = i[0, :-1], i[1, :-1], i[1, 1:], i[0, 1:]
        tris = np.concatenate([np.stack([a, b, e], 1), np.stack([a, e, f], 1)])
        self.patch(P.reshape(-1, 3), N.reshape(-1, 3), P.reshape(-1, 3)[:, :2], tris, col, mat, None, dens)

    def disc(self, r, z, seg, col, mat, dens=1.0):
        a = np.linspace(0, 2 * math.pi, seg, endpoint=False)
        P = np.vstack([[0, 0, z], np.column_stack([np.cos(a) * r, np.sin(a) * r, np.full(seg, z)])])
        t = [[0, i + 1, (i + 1) % seg + 1] for i in range(seg)]
        self.patch(P, np.tile([0, 0, 1.0], (seg + 1, 1)), P[:, :2], t, col, mat, None, dens)

    def bolt(self, x, y, z, r=0.006, seg=7, col=(0.42, 0.42, 0.42), mat=STEEL, h=None):
        """Головка болта: один крошечный лоскут развёртки."""
        h = r * 0.62 if h is None else h
        a = np.linspace(0, 2 * math.pi, seg, endpoint=False) + x * 7 + y * 3
        c, s = np.cos(a), np.sin(a)
        rows = [(r, 0.0, 1, 0.1), (r * 0.94, h * 0.7, 0.8, 0.6), (r * 0.55, h, 0.25, 0.97)]
        P, N, UV = [], [], []
        for q, zz, nr, nz in rows:
            P.append(np.column_stack([x + c * q, y + s * q, np.full(seg, z + zz)]))
            N.append(np.column_stack([c * nr, s * nr, np.full(seg, nz)]))
            UV.append(np.column_stack([c, s]) * (q + (r * 0.4 if zz == 0 else 0)))
        P.append([[x, y, z + h]]); N.append([[0, 0, 1]]); UV.append([[0, 0]])
        t = []
        for k in range(2):
            for i in range(seg):
                j = (i + 1) % seg
                t += [[k * seg + i, k * seg + j, (k + 1) * seg + j], [k * seg + i, (k + 1) * seg + j, (k + 1) * seg + i]]
        t += [[2 * seg + i, 2 * seg + (i + 1) % seg, 3 * seg] for i in range(seg)]
        e = np.concatenate([np.zeros(seg), np.ones(seg) * 0.8, np.zeros(seg + 1)])
        self.patch(np.vstack(P), np.vstack(N), np.vstack(UV), t, col, mat, e, 0.8)

    def label(self, text, x, y, z, w, h, base, mat=PRINT, kind='text', dens=0.6):
        """Прямоугольник с надписью. Рисует её сама игра, здесь только место в атласе."""
        i = len(self.labels)
        self.labels.append(dict(t=text, k=kind, w=w, h=h))
        P = [[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]]
        self.patch(P, np.tile([0, 0, 1.0], (4, 1)), np.array(P)[:, :2], [[0, 1, 2], [0, 2, 3]], base, mat, None, dens,
                   [[i, 0], [i, 1], [i, 2], [i, 3]])  # углы; настоящие координаты ставит упаковщик


def rpath(hx, hy, rad, nc):
    P, D = [], []
    for k, (sx, sy) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
        for j in range(nc + 1):
            a = (k + j / nc) * math.pi / 2
            D.append((math.cos(a), math.sin(a)))
            P.append((sx * (hx - rad) + math.cos(a) * rad, sy * (hy - rad) + math.sin(a) * rad))
    return np.array(P), np.array(D)


def _ears(p):
    idx, out = list(range(len(p))), []
    cr = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    guard = 0
    while len(idx) > 3 and guard < 9999:
        guard += 1
        for k in range(len(idx)):
            i, j, l = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            if cr(p[i], p[j], p[l]) <= 1e-12:
                continue
            if any(cr(p[i], p[j], p[q]) >= 0 and cr(p[j], p[l], p[q]) >= 0 and cr(p[l], p[i], p[q]) >= 0 for q in idx if q not in (i, j, l)):
                continue
            out.append([i, j, l]); idx.pop(k)
            break
        else:
            break
    return out + [idx[:3]]


def pack(patches, size, pad=3):
    """Раскладывает прямоугольники развёртки по полкам, масштаб подбирается делением пополам."""
    dim = np.array([np.maximum(p['UV'].max(0), 1e-4) * p['dens'] for p in patches])
    rot = dim[:, 1] > dim[:, 0]
    long_, short = np.where(rot, dim[:, 1], dim[:, 0]), np.where(rot, dim[:, 0], dim[:, 1])

    def tryfit(k):
        W, H = np.ceil(long_ * k) + 1 + pad, np.ceil(short * k) + 1 + pad
        if W.max() > size:
            W = np.minimum(W, size)
        order = np.lexsort((-W, -H))
        # Полки с повторным использованием хвостов: небольшие лоскуты добирают остатки строк.
        shelves, y, pos = [], 0, np.zeros((len(W), 2))
        for i in order:
            for s in shelves:
                if s[2] + W[i] <= size and s[1] >= H[i]:
                    pos[i] = (s[2], s[0]); s[2] += W[i]
                    break
            else:
                if y + H[i] > size:
                    return None
                shelves.append([y, H[i], W[i]]); pos[i] = (0, y); y += H[i]
        return pos, W, H
    lo, hi = 0.5, 4000.0
    for _ in range(22):
        k = (lo + hi) / 2
        if tryfit(k): lo = k
        else: hi = k
    pos, W, H = tryfit(lo)
    rects = []
    for i, p in enumerate(patches):
        uv = p['UV'] / np.maximum(p['UV'].max(0), 1e-9)
        if rot[i]:
            uv = uv[:, ::-1]
        w, h = W[i] - pad - 1, H[i] - pad - 1
        p['uv'] = (pos[i] + 0.5 + pad / 2 + uv * [max(w, 0.01), max(h, 0.01)]) / size
        rects.append((int(pos[i][0]), int(pos[i][1]), int(W[i]), int(H[i])))
    return lo, rects
