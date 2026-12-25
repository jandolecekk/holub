// Rebuilds the near city: clean surfaces drawn instead of the photographed mesh. See scripts/near/README.md.
// node scripts/build-near.mjs [square] [bridge] [karlova] [--only=facades,ground] [--out=folder]
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Collector } from './near/out.ts';
import { openSite } from './near/site.ts';
import { sweep } from './near/sweep.ts';

const BUILDERS = ['facades', 'ground', 'bridge', 'trees', 'column', 'statues', 'tower', 'tyn', 'street'], args = process.argv.slice(2), option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const places = args.filter((a) => !a.startsWith('--')), only = option('only')?.split(','), folder = option('out') ? pathToFileURL(`${resolve(option('out'))}/`) : new URL('../public/data/near/', import.meta.url);
const started = performance.now(), took = () => `${((performance.now() - started) / 1000).toFixed(1)} s`, MB = (n) => (n / 1e6).toFixed(2);

// The narrow street is a trial and has to be asked for by name.
const site = await openSite(places.length ? places : ['square', 'bridge']), out = new Collector(site);
console.log(`Places: ${site.places.join(', ')} (${took()})`);
for (const name of only ?? BUILDERS) {
  if (name === 'street' && !site.places.includes('karlova')) continue;
  const file = new URL(`near/${name}.ts`, import.meta.url);
  if (!existsSync(file)) { console.log(`${name}: no such builder yet, skipped`); continue; }
  out.by = name;
  await (await import(file.href)).build(site, out);
  console.log(`${name}: done (${took()})`);
}
// Only makes sense once everybody has cut away their share.
if (!only) { await sweep(site, out); console.log(`sweep: done (${took()})`); }
const { sizes, cut, heights } = await out.write(folder), sum = (f) => sizes.reduce((s, c) => s + f(c), 0);
for (const c of sizes) console.log(`${c.cell.padEnd(8)} ${MB(c.bytes).padStart(6)} MB, pictures ${MB(c.pictures)} on ${c.pages}, ${c.triangles} triangles: ${Object.entries(c.by).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log(`Total ${MB(sum((c) => c.bytes) + cut + heights)} MB in ${sizes.length} cells (pictures ${MB(sum((c) => c.pictures))}, cut ${MB(cut)}, heights ${MB(heights)}), ${sum((c) => c.triangles)} triangles`);
console.log(`Photo tiles read ${site.photo.stats.tiles}, downloaded ${MB(site.photo.stats.downloaded)} MB, replaced by coarser ones ${site.photo.stats.coarser} (${took()})`);
