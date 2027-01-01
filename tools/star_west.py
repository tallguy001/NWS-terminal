"""Where NOAA's two GOES-18 regional crops (psw, pnw) sit in its full-size picture of the western states: the numbers in ST_W.sec of app.js.
By matching the middle of each 1200-pixel crop to the 5000 x 3000 picture of the same scan.   python3 tools/star_west.py <scan, such as 20263652001>"""
import io, sys
import numpy as np
import requests
from numpy.fft import irfft2, rfft2
from PIL import Image

B, T = 'https://cdn.star.nesdis.noaa.gov/GOES18/ABI/', sys.argv[1]
grey = lambda u: np.asarray(Image.open(io.BytesIO(requests.get(u, timeout=120).content)).convert('L'), float)
C = grey(f'{B}CONUS/GEOCOLOR/{T}_GOES18-ABI-CONUS-GEOCOLOR-5000x3000.jpg')
C -= C.mean()
for s in ('psw', 'pnw'):
    t = grey(f'{B}SECTOR/{s}/GEOCOLOR/{T}_GOES18-ABI-{s}-GEOCOLOR-1200x1200.jpg')[100:900, 200:1100]
    t -= t.mean()
    one = np.conj(rfft2(np.ones_like(t), C.shape))
    v = irfft2(rfft2(C * C) * one, C.shape) - irfft2(rfft2(C) * one, C.shape) ** 2 / t.size
    q = irfft2(rfft2(C) * np.conj(rfft2(t, C.shape)), C.shape) / np.sqrt(np.maximum(v, 1) * (t * t).sum())
    q = q[:C.shape[0] - t.shape[0], :C.shape[1] - t.shape[1]]
    j, i = np.unravel_index(q.argmax(), q.shape)
    print(s, [int(i) - 200, int(j) - 100], 'match', round(float(q.max()), 3))
