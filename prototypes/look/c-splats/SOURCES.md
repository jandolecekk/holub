# Technique C: sources

Nothing here is in the game. Files in `big/` are not in the repo.

| What | Source | Author | Licence |
|---|---|---|---|
| Spark 2.4.0, splat renderer, needs three >= 0.180 | https://registry.npmjs.org/@sparkjsdev/spark/-/spark-2.4.0.tgz (sha1 465990d1aa43c0222c56eb6ed235494019ec8382) | sparkjsdev | MIT |
| Test splats `mesh-*.spz`, made by `sample-mesh.py` from the photo mesh | IPR Praha 3D mesh, see scripts/build-photo.mjs | IPR Praha | CC BY |
| 86 photos of Old Town Square, prepared for training, never trained or shown; the list is not in the repo | Wikimedia Commons | various | CC BY, CC BY-SA |
| Brush 0.3.0, trainer | https://github.com/ArthurBrussee/brush/releases/download/v0.3.0/brush-app-aarch64-apple-darwin.tar.xz (sha256 65b2631398c839be3c1d4d7160fe2326389dec87830aac0710985e6690a1048c) | ArthurBrussee | Apache-2.0 |
| pycolmap 4.2.1, camera positions | PyPI | COLMAP | BSD |

Looked at and not used: 14 videos of the square, the bridge and the river from Wikimedia Commons (CC BY-SA 4.0, one CC BY 3.0).

## Getting `big/` back

```bash
cd prototypes/look/c-splats && mkdir -p big/spark
curl -L https://registry.npmjs.org/@sparkjsdev/spark/-/spark-2.4.0.tgz | tar xz -C big/spark --strip-components 1
# Python 3.12 with numpy, opencv-python-headless, DracoPy
python sample-mesh.py ../../.. big/mesh-square-1500k.spz 545 -95 80 1500000
python sample-mesh.py ../../.. big/mesh-square-3000k.spz 545 -95 80 3000000
python sample-mesh.py ../../.. big/mesh-bridge-1500k.spz 0 28 80 1500000
```

`index.ts` loads Spark from `big/spark/dist/` by address, so the root package.json stays as it is.
