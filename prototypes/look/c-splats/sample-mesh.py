"""Frame-cost test only: covers the photo mesh of a place with flat gaussians and writes an .spz file.
It can never look better than the mesh it is sampled from. Needs: numpy, opencv-python-headless, DracoPy.
Usage: python sample-mesh.py <repo> <out.spz> <x> <z> <radius> <number of splats>"""
import sys, json, gzip, struct, os
import numpy as np, cv2, DracoPy
cv2.setNumThreads(4)
repo, out, X, Z, R, WANT = sys.argv[1], sys.argv[2], *map(float, sys.argv[3:6]), int(sys.argv[6])
data = os.path.join(repo, 'public/data'); info = json.load(open(f'{data}/city.json')); DATUM = 184
tree = json.load(gzip.open(f'{data}/photo/tree.json.gz')); nodes, grid, local = tree['nodes'], tree['grid'], set(tree['bundled'])
cx, cy, scale = info['center']['x'], info['center']['y'], info['scale']; ca, sa = np.cos(grid['angle']), np.sin(grid['angle'])
def cell(east, north, depth):
    s = grid['side'] * 2.0 ** (10 - depth)
    return np.floor((east * ca + north * sa - grid['u']) / s).astype(int), np.floor((north * ca - east * sa - grid['v']) / s).astype(int)
have, todo = {}, [(0, 0)]
while todo:
    i, d = todo.pop(); n = nodes.get(str(i))
    if not n: continue
    e, m = (n[0][0] - cx) * scale, (n[0][1] - cy) * scale
    if i in local and d >= 12: have[(d, *map(int, cell(np.float64(e), np.float64(m), d)))] = (i, e, m, n[0][2] - DATUM, np.hypot(n[1][0], n[1][1]) * scale)
    todo += [(c, d + 1) for c in n[5]]
near = [(k, v) for k, v in have.items() if np.hypot(v[1] - X, -v[2] - Z) < R + v[4]]
finer = {d: {k[1:] for k in have if k[0] == d} for d in range(12, 18)}
rng = np.random.default_rng(1); parts = []
def read(i):
    raw = open(f'{data}/photo/tiles/{i}.tile', 'rb').read(); n = struct.unpack('<I', raw[:4])[0]
    return DracoPy.decode(raw[4:4 + n]), cv2.cvtColor(cv2.imdecode(np.frombuffer(raw[4 + n:], np.uint8), 1), cv2.COLOR_BGR2RGB)
def visit(density):
    """One gaussian per 1/density square metres, where no finer tile is here."""
    for (d, _, _), (i, e, m, h, _) in near:
        mesh, photo = read(i); p = np.asarray(mesh.points, np.float64); f = np.asarray(mesh.faces); uv = np.asarray(mesh.tex_coord, np.float64)
        w = np.stack([p[:, 0] * scale + e, p[:, 2] + h, -(p[:, 1] * scale + m)], 1); a, b, c = (w[f[:, k]] for k in range(3))
        n = np.cross(b - a, c - a); area = np.linalg.norm(n, axis=1) / 2; ok = area > 1e-6
        if not ok.any(): continue
        n = n[ok] / (2 * area[ok, None]); f, a, b, c, area = f[ok], a[ok], b[ok], c[ok], area[ok]
        t = rng.choice(len(area), rng.poisson(area.sum() * density), p=area / area.sum()); r = rng.random((len(t), 2)); flip = r.sum(1) > 1; r[flip] = 1 - r[flip]
        u, v = r[:, :1], r[:, 1:]; at = a[t] * (1 - u - v) + b[t] * u + c[t] * v
        keep = np.hypot(at[:, 0] - X, at[:, 2] - Z) < R
        for deeper in range(d + 1, 17):
            q = cell(at[:, 0], -at[:, 2], deeper); s = finer[deeper]
            if s: keep &= ~np.fromiter(((x, y) in s for x, y in zip(*q)), bool, len(at))
        if not keep.any(): continue
        t, at, u, v = t[keep], at[keep], u[keep], v[keep]; st = uv[f[t, 0]] * (1 - u - v) + uv[f[t, 1]] * u + uv[f[t, 2]] * v
        H, W = photo.shape[:2]; yield at, n[t], cv2.blur(photo, (3, 3))[np.clip((st[:, 1] * H).astype(int), 0, H - 1), np.clip((st[:, 0] * W).astype(int), 0, W - 1)]
count = lambda density: sum(len(x[0]) for x in visit(density))
density = WANT / (count(2.0) / 2.0); parts = list(visit(density))
at, normal, color = (np.concatenate([p[k] for p in parts]) for k in range(3)); N = len(at); size = 0.62 / np.sqrt(density)
at = at - [X, 0, Z]
# Turns the flat z axis of a gaussian onto the normal.
q = np.stack([-normal[:, 1], normal[:, 0], np.zeros(N), 1 + normal[:, 2]], 1); bad = q[:, 3] < 1e-4; q[bad] = [1, 0, 0, 0]; q /= np.linalg.norm(q, axis=1, keepdims=True)
fixed = np.round(at * 4096).astype(np.int32); xyz = np.stack([fixed & 255, (fixed >> 8) & 255, (fixed >> 16) & 255], 2).astype(np.uint8)
byte = lambda v: np.clip(np.round(v), 0, 255).astype(np.uint8)
body = b''.join([xyz.tobytes(), np.full(N, 250, np.uint8).tobytes(), byte(((color / 255 - 0.5) / 0.28209479) * 0.15 * 255 + 127.5).tobytes(),
    np.tile(byte((np.log([size, size, size * 0.08]) + 10) * 16), (N, 1)).tobytes(), byte(q[:, :3] * 127.5 + 127.5).tobytes()])
open(out, 'wb').write(gzip.compress(struct.pack('<IIIBBBB', 0x5053474e, 2, N, 0, 12, 0, 0) + body, 6))
print(f'{out}: {N} splats, {density:.1f} per m2, radius {size * 100:.1f} cm, {os.path.getsize(out) / 1e6:.1f} MB, {len(near)} tiles, levels', sorted({k[0] for k, _ in near}), 'low/high', at.min(0).round(1), at.max(0).round(1))
