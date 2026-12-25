"""Packs CC0 PBR textures into detail pictures: R, G = slope of the surface, B = brightness against its surroundings (0.5 = same).
Usage: python3 bake_detail.py folder_with_1k_jpgs out_folder"""
import sys
import numpy as np
from PIL import Image

LAYERS = {'cobble': ('patterned_cobblestone', 48), 'plaster': ('painted_plaster_wall', 40), 'stone': ('sandstone_cracks', 40), 'roof': ('clay_roof_tiles_02', 60)}
for name, (source, sigma) in LAYERS.items():
    read = lambda kind: np.asarray(Image.open(f'{sys.argv[1]}/{source}_{kind}.jpg').convert('RGB'), np.float32) / 255
    c = read('diff') ** 2.2; light = c @ np.array([.25, .6, .15], np.float32); n = light.shape[0]
    f = np.fft.fftfreq(n); g = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None] ** 2))  # repeats at the edges
    low = np.fft.ifft2(np.fft.fft2(light) * g).real; ratio = light / np.maximum(low, 1e-3)
    ratio /= ratio.mean(); normal = read('nor_gl')
    out = np.stack([normal[..., 0] - normal[..., 0].mean() + .5, normal[..., 1] - normal[..., 1].mean() + .5, np.clip(ratio * .5, 0, 1)], -1)
    print(name, 'spread', ratio.std().round(3), 'slope', normal[..., :2].std().round(3))
    Image.fromarray((np.clip(out, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{sys.argv[2]}/{name}.jpg', quality=86, subsampling=0)
