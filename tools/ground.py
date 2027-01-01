#!/usr/bin/env python3
"""
The shaded ground for the maps close in (v3.246.0): the same picture as the country's, as small squares.

geo/us-base.webp and geo/us-close/ (tools/us_base.py) are in the national frame's projection and have the sea in them. The regional maps, Storm
view and the radar close in draw their own coast, far finer than a picture's, in several projections. This script turns the same ground into
squares of longitude and latitude that hold land only: what was water is filled with the nearest land, so that a map can cut the ground with
its own coastline and no dark edge shows inside it.

  geo/ground/<south>_<west>.webp   one 2 x 2 degree square, 360 x 360 pixels
  geo/ground/all.webp              the whole of it at a sixth of the size (30 pixels a degree), for a map that shows half the country
  geo/ground/index.json            { deg, px, tiles: ["42_-90", ...] }: the squares that exist (open water has none)

Run from the repository root, after tools/us_base.py:  python3 tools/ground.py
"""
import json, math, os, sys
import numpy as np, cv2
from PIL import Image
sys.path.insert(0, 'tools'); import us_base as B

OUT = os.path.join('geo', 'ground'); W, S, E, N, DEG, PPD = -128, 22, -62, 52, 2, 180

def mosaic():   # the close tiles in one picture, and where its corner is in the national frame's units
    K = B.CLOSE; s = K['scale']; m = np.zeros((K['h'] * K['rows'] * s, K['w'] * K['cols'] * s, 3), np.uint8)
    for r in range(K['rows']):
        for c in range(K['cols']): m[r * K['h'] * s:(r + 1) * K['h'] * s, c * K['w'] * s:(c + 1) * K['w'] * s] = np.array(Image.open(os.path.join('geo', 'us-close', f'{c}-{r}.webp')).convert('RGB'))
    return m, K['x0'], K['y0'], s

def mask(polys, w, h):
    m = np.zeros((h, w), np.uint8)
    for rings in polys:
        pts = [np.stack([(np.array(r)[:, 0] - W) * PPD, (N - np.array(r)[:, 1]) * PPD], 1) for r in rings if len(r) > 2]
        if not pts: continue
        lo = np.maximum(np.floor(np.min([q.min(0) for q in pts], 0)).astype(int) - 1, 0); hi = np.minimum(np.ceil(np.max([q.max(0) for q in pts], 0)).astype(int) + 2, [w, h])
        if hi[0] <= lo[0] or hi[1] <= lo[1]: continue
        one = np.zeros((hi[1] - lo[1], hi[0] - lo[0]), np.uint8); cv2.fillPoly(one, [np.round((q - lo) * 16).astype(np.int32) for q in pts], 255, cv2.LINE_8, 4)
        np.maximum(m[lo[1]:hi[1], lo[0]:hi[0]], one, out=m[lo[1]:hi[1], lo[0]:hi[0]])
    return m

def main():
    w, h = (E - W) * PPD, (N - S) * PPD; os.makedirs(OUT, exist_ok=True); m, x0, y0, s = mosaic(); base = np.array(Image.open(os.path.join('geo', 'us-base.webp')).convert('RGB')); bs = base.shape[1] / 1600
    out = np.zeros((h, w, 3), np.uint8); lon = W + (np.arange(w) + 0.5) / PPD
    for a in range(0, h, 600):   # a band at a time
        b = min(h, a + 600); LO, LA = np.meshgrid(lon, N - (np.arange(a, b) + 0.5) / PPD); x, y = B.albers(LO, LA); u = (x - B.cx) / B.mpp + B.W / 2; v = B.H / 2 - (y - B.cy) / B.mpp
        fine = cv2.remap(m, ((u - x0) * s - 0.5).astype(np.float32), ((v - y0) * s - 0.5).astype(np.float32), cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT)
        wide = cv2.remap(base, ((u + 300) * bs - 0.5).astype(np.float32), ((v + 310) * bs - 0.5).astype(np.float32), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        inside = (u > x0 + 1) & (u < x0 + m.shape[1] / s - 1) & (v > y0 + 1) & (v < y0 + m.shape[0] / s - 1); out[a:b] = np.where(inside[..., None], fine, wide)
    nb = json.load(open(os.path.join('geo', 'na-base.json')))
    land = np.maximum(mask(B.states(), w, h), mask([[np.array(r).reshape(-1, 2) / 100] for c in nb['land'] for r in c[1]], w, h))
    lakes = mask([[np.array(r).reshape(-1, 2) / 1000 for r in k[4]] for k in nb['lakes']], w, h); land[lakes > 0] = 0
    sure = cv2.erode(land, np.ones((5, 5), np.uint8))   # clear of the shore, where the picture's own water has bled in
    dist, lab = cv2.distanceTransformWithLabels(np.where(sure > 0, 0, 255).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(sure); ix = np.zeros(lab.max() + 1, np.int64); ix[lab[ys, xs]] = ys * w + xs; full = out.reshape(-1, 3)[ix[lab]].reshape(h, w, 3)
    soft = cv2.GaussianBlur(full, (0, 0), 2.2); t = np.clip(dist / 3, 0, 1)[..., None]; out = np.where(sure[..., None] > 0, out, (full * (1 - t) + soft * t)).astype(np.uint8)
    near = cv2.dilate(land, np.ones((13, 13), np.uint8)); tiles, tot = [], 0; P = DEG * PPD
    for la in range(S, N, DEG):
        for lo in range(W, E, DEG):
            j, i = (N - la - DEG) * PPD, (lo - W) * PPD
            if not near[j:j + P, i:i + P].any(): continue
            f = os.path.join(OUT, f'{la}_{lo}.webp'); Image.fromarray(out[j:j + P, i:i + P]).save(f, quality=82, method=6); tiles.append(f'{la}_{lo}'); tot += os.path.getsize(f)
    f = os.path.join(OUT, 'all.webp'); Image.fromarray(cv2.resize(out, (w // 6, h // 6), interpolation=cv2.INTER_AREA)).save(f, quality=86, method=6); print('the whole', w // 6, 'x', h // 6, os.path.getsize(f) // 1024, 'KB')
    json.dump({'deg': DEG, 'px': P, 'all': [W, S, E, N], 'tiles': tiles}, open(os.path.join(OUT, 'index.json'), 'w'), separators=(',', ':')); print(len(tiles), 'squares,', tot // 1024, 'KB')
    return out

if __name__ == '__main__':
    o = main()
    if len(sys.argv) > 1: Image.fromarray(o).resize((o.shape[1] // 6, o.shape[0] // 6)).save(sys.argv[1])
