"""Turns a Poly Haven equirect .hdr into sky.jpg (upper half, sun in the middle) and prints the light constants for light.ts.
Usage: python3 bake_sky.py in_4k.hdr out_folder"""
import json, os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rgbe import load

np.seterr(all='ignore')
def grade(a,el):
  """Golden hour: greyer blue, gold and rose low down, peach clouds. a = linear, rows from the zenith; el = height angle per row."""
  l=(a@np.array([.21,.72,.07],np.float32))[...,None]; sat=(a.max(-1)-a.min(-1))/np.maximum(a.max(-1),1e-4); blue=np.clip((a[...,2]/np.maximum(a[...,0],1e-4)-1.02)/.45,0,1)[...,None]
  deg=np.degrees(el)[:,None,None]; low=np.exp(-deg/11.); mid=np.exp(-((deg-18)/16.)**2)
  c=l+(a-l)*.78
  c=c*(1-low+low*np.array([1.75,.92,.50]))*(1-mid*.5+mid*.5*np.array([1.42,.96,.82]))
  cloud=(1-blue)*np.clip((deg-3)/6,0,1); c=c*(1-cloud+cloud*np.array([1.55,.95,.62]))
  return (c*(.95+.25*low)).astype(np.float32)

a = load(sys.argv[1]); h, w, _ = a.shape
lum = a[..., 0] * .21 + a[..., 1] * .72 + a[..., 2] * .07
row, col = np.unravel_index(np.argmax(np.where(np.arange(h)[:, None] < h // 2, lum, 0)), lum.shape)
a = np.roll(a, w // 2 - col, 1)[:h // 2]
el = (np.pi / 2) * (1 - (np.arange(h // 2) + .5) / (h // 2)); az = ((np.arange(w) + .5) / w - .5) * 2 * np.pi
a = grade(a, el)
area = np.cos(el) * (np.pi / h) * (2 * np.pi / w)
up = (a * (area * np.sin(el))[:, None, None]).sum((0, 1)) / np.pi
k = .45 / float(up @ [.21, .72, .07]); a = (a * k).astype(np.float32)
# World directions: sun bearing 288 degrees, x east, z south; to the right of the sun bearing grows.
b = np.radians(288) + az
x = np.cos(el)[:, None] * np.sin(b); y = np.repeat(np.sin(el)[:, None], w, 1); z = -np.cos(el)[:, None] * np.cos(b)
basis = [np.full_like(x, .282095), .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * y * y - 1), 1.092548 * x * z, .546274 * (x * x - z * z)]
conv = [1, 2 / 3, 2 / 3, 2 / 3, .25, .25, .25, .25, .25]
sh = [((a * (f * area[:, None])[..., None]).sum((0, 1)) * c).round(4).tolist() for f, c in zip(basis, conv)]
band = a[(el > np.radians(.6)) & (el < np.radians(4))].mean(0); s = np.cos(az) * .5 + .5
fit = np.linalg.lstsq(np.stack([np.ones(w), s, s * s, s ** 3], 1), band, rcond=None)[0]
print(json.dumps({'scale': k, 'sh (irradiance / pi)': sh, 'horizon': fit.round(4).tolist()}))
ends = [(fit * np.array([1, q, q * q, q ** 3])[:, None]).sum(0).round(3).tolist() for q in (0, .25, .5, .75, 1)]; print('horizon at 0..1', ends)
for name, n in {'up': (0, 1, 0), 'to the sun': (-.951, 0, -.309), 'away': (.951, 0, .309)}.items():
    X, Y, Z = n; b = [.282095, .488603 * Y, .488603 * Z, .488603 * X, 1.092548 * X * Y, 1.092548 * Y * Z, .315392 * (3 * Y * Y - 1), 1.092548 * X * Z, .546274 * (X * X - Z * Z)]
    print(name, (np.array(sh) * np.array(b)[:, None]).sum(0).round(3))
e = np.sqrt(a / (a + 1)); im = Image.fromarray((np.clip(e, 0, 1) * 255 + .5).astype(np.uint8))
im.save(os.path.join(sys.argv[2], 'sky.jpg'), quality=88, subsampling=0)
