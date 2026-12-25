import * as THREE from 'three';
import type { Look, LookContext } from '../harness.ts';
import { setup as evening } from '../a-photo-light/index.ts';
import { hidePhoto } from '../b-rebuilt/cut.ts';
import { buildFacades } from '../b-rebuilt/facades.ts';
import { buildGround } from '../b-rebuilt/ground.ts';
import { eveningLight, eveningUniforms, type Evening } from './evening.ts';
import { cullTiles, remember } from './cull.ts';
import type { Setts } from './ground.ts';
import { matchWalls } from './match.ts';
import { DOTS, type Piece, type Survey } from './survey.ts';

/** Layers of the two shadow maps of technique A: the wide one and the sharp one. */
const WIDE = 1, SHARP = 2;

/** Black crust on old dark stone, in patches and streaks; light plaster has none. */
const crust = `if (vKind < 1.75) {
  float dark = 1.0 - smoothstep(0.15, 0.26, dot(diffuseColor.rgb, vec3(0.25, 0.60, 0.15)));
  float patches1 = texture2D(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y * 0.45) * 0.11).b * 0.6 + texture2D(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y * 0.12) * 0.7).b * 0.4;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.034, 0.032, 0.030), dark * 0.6 * smoothstep(0.50, 0.66, patches1));
}`;

export interface Mix { look: Look; /** Tiles that something was cut out of; only these need our own cut as well. */ touched: Set<THREE.Mesh>; /** Puts something of our own under the same light. */ add(mesh: THREE.Mesh, light: Evening): void }

/**
 * Walls, paving, parapets and gate of technique B near the camera, the photo mesh behind, and the evening of technique A over everything.
 * The order matters: B paints itself from the untouched photos, A then replaces their material, and only then holes are cut.
 */
export async function startMix(ctx: LookContext, survey: Survey, pieces: Piece[], setts: Setts | null, turn: number, radius: number): Promise<Mix> {
  const centre = ctx.camera.position.clone(), facades = await buildFacades(ctx, centre, radius), ground = await buildGround(ctx, centre, radius);
  const look = await evening(ctx);
  if (!look) throw new Error('technique A gave no picture');
  const untouched = remember(ctx.tiles), cut = hidePhoto(ctx, centre, radius, facades.faces, ground.paved, ground.onBridge);
  const { note, touched } = cullTiles(ctx.tiles, untouched, cut, survey);
  console.info('photo tiles', JSON.stringify(note));
  const shared = eveningUniforms(ctx.tiles[0].material as THREE.Material, ctx.renderer), dressed = new Set<THREE.Material>();
  const add = (mesh: THREE.Mesh, light: Evening) => {
    const material = mesh.material as THREE.Material;
    if (!dressed.has(material)) { dressed.add(material); eveningLight(material, shared, light); }
    if (mesh.castShadow) { mesh.layers.enable(WIDE); mesh.layers.enable(SHARP); }
  };
  const standard = (o: THREE.Object3D) => ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.isMeshStandardMaterial;
  facades.group.traverse((o) => {
    if (o.castShadow) o.layers.enable(SHARP); // plain solids, seen only by the sun
    else if (standard(o)) {
      console.info('walls', JSON.stringify(matchWalls(ctx.renderer, o as THREE.Mesh, pieces)));
      // Painted walls follow the photo, drawn stone and window frames have colours of their own.
      add(o as THREE.Mesh, { gain: '(vKind < 1.75 || (vKind > 2.75 && vKind < 3.5) ? vMatch : vKind > 3.5 ? vec3(1.10, 1.25, 1.48) : vec3(1.2))', seen: 'shade', sun: '(vKind > 4.5 ? shade : 1.0)', mirror: '(1.0 - pane)', last: crust });
    }
    // Clean things first: they cover most of the photo behind them, which then costs nothing.
    o.renderOrder = -2;
  });
  ground.group.traverse((o) => {
    if (!standard(o)) return;
    if (setts) sweep((o as THREE.Mesh).material as THREE.Material, survey, setts, turn, ctx.renderer.capabilities.getMaxAnisotropy());
    o.renderOrder = -1;
    add(o as THREE.Mesh, { gain: 1.4, seen: 'shade' });
  });
  ctx.scene.add(facades.group, ground.group);
  return { look, touched, add };
}

/**
 * Swaps the paving tint of technique B for the one of survey.ts, where the old midday shadows and people are taken out, and lays
 * scanned setts of 14 cm, each in the colour of the photo under its middle.
 */
function sweep(material: THREE.Material, { area, albedo }: Survey, setts: Setts, turn: number, anisotropy: number) {
  const tint = new THREE.DataTexture(albedo, DOTS, DOTS, THREE.RGBAFormat);
  tint.colorSpace = THREE.SRGBColorSpace; tint.generateMipmaps = true; tint.minFilter = THREE.LinearMipmapLinearFilter; tint.magFilter = THREE.LinearFilter; tint.anisotropy = anisotropy; tint.needsUpdate = true;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey(), old = 'texture2D(uTint, vec2(1.0 - spot.x, spot.y)).rgb / 0.36', mixed = 'vec3 paving = granite * tone * light * (0.74 + 0.52 * dirt.b) * (0.80 + 0.40 * soft.a);', upright = 'normalize(normalize(vOut)';
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    if (![old, mixed, upright].every((text) => shader.fragmentShader.includes(text))) { console.warn('hybrid: the paving of technique B changed, its own tint stays'); return; }
    Object.assign(shader.uniforms, { uSettA: { value: setts.a }, uSettN: { value: setts.n }, uSettId: { value: setts.id }, uSwept: { value: tint }, uSweptArea: { value: new THREE.Vector3(area.x0, area.z0, area.side) } });
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `uniform sampler2D uSwept, uSettA, uSettN, uSettId; uniform vec3 uSweptArea;
      vec3 sweptTone(vec2 at, vec2 stepX, vec2 stepY, vec3 own) {
        vec2 uv = (at - uSweptArea.xy) / uSweptArea.z; vec3 c = textureGrad(uSwept, uv, stepX / uSweptArea.z, stepY / uSweptArea.z).rgb; vec2 e = min(uv, 1.0 - uv) * uSweptArea.z;
        // 0.14 is about the middle of the setts in both places. Black means the photo showed no ground there.
        return mix(own, c / 0.14, smoothstep(0.5, 6.0, min(e.x, e.y)) * smoothstep(0.008, 0.02, c.g));
      }
      void main() {`)
      .replace(`vec3 tone = ${old};`, `vec3 ownTone = ${old};
        const float LAID = 2.3; vec2 e1 = vec2(${Math.cos(turn).toFixed(5)}, ${Math.sin(turn).toFixed(5)}), e2 = vec2(-e1.y, e1.x), laid = vec2(dot(p, e1), dot(p, e2)) / LAID;
        vec3 sett = texture2D(uSettA, laid).rgb, settTilt = texture2D(uSettN, laid).xyz * 2.0 - 1.0, settId = textureLod(uSettId, laid, 0.0).xyz;
        float whole = 1.0 - smoothstep(0.025, 0.08, pixel); vec2 toMiddle = (settId.xy * 255.0 - 127.5) * 0.5 / 1024.0 * LAID * whole;
        vec3 tone = sweptTone(p + e1 * toMiddle.x + e2 * toMiddle.y, dFdx(p), dFdy(p), ownTone);`)
      .replace(mixed, `
        // Further away the picture of the stones averages out; more contrast keeps them readable for longer.
        light = 1.0 + (sett.r / 0.4 - 1.0) * (1.0 + 1.6 * smoothstep(0.01, 0.06, pixel));
        light = max(light * mix(1.0, 0.72 + 0.56 * settId.z, whole), 0.15) * (1.0 - 0.75 * (1.0 - sett.g));
        lean = (e1 * settTilt.x - e2 * settTilt.y) * mix(0.5, 1.1, whole);
        vec3 paving = granite * tone * light * (0.86 + 0.28 * dirt.b) * (0.90 + 0.20 * soft.a);`)
      // Pieces of the bridge model lean a little, each its own way: in low sun that drew a straight edge across the deck.
      .replace(upright, 'normalize(vec3(0.0, 1.0, 0.0) * step(0.6, vOut.y) * vBridge + normalize(vOut) * (1.0 - step(0.6, vOut.y) * vBridge)');
  };
  material.customProgramCacheKey = () => `${key}-swept`;
}
