import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Point } from '../city/load.ts';
import { hitBox, type Contact, type Segment } from './ballistics.ts';
import { along, type Footing } from './footing.ts';
import type { Routes } from './routes.ts';
import { curve, loft } from './loft.ts';
import { stopsAlong } from './traffic.ts';
import { box, mark, standing, tube } from './shapes.ts';

const LENGTH = 14, COUPLING = 14.7, SPEED = 9, STEP = 2;
/** Seconds at a stop, and height of the contact wire. */
const DWELL = 9, WIRE = 5.32;

interface Track { line: string; points: { x: number; y: number; z: number }[]; length: number; stops: number[] }
export interface TramCar { x: number; y: number; z: number; yaw: number; pitch: number }
export interface Tram { track: Track; at: number; speed: number; stopFor: number; /** Index into the stops of the track. */ next: number; flash: number; /** 0 closed, 1 open. */ doors: number; id: number; cars: TramCar[] }

/** Evenly spaced points with a smooth height, so trams do not jump over bridge joints. */
export function layTrack(line: string, path: Point[], footing: Footing): Track {
  const points: Track['points'] = [];
  let due = 0;
  along(path, 0.25, (x, z, distance) => { if (distance >= due) { points.push({ x, y: footing.floor(x, z), z }); due += STEP; } });
  const raw = points.map((p) => p.y);
  // The median drops railings and other single bumps, the mean rounds the rest.
  const median = raw.map((_, i) => raw.slice(Math.max(0, i - 3), i + 4).sort((a, b) => a - b)).map((w) => w[Math.floor(w.length / 2)]);
  points.forEach((p, i) => { const w = median.slice(Math.max(0, i - 4), i + 5); p.y = w.reduce((a, b) => a + b, 0) / w.length; });
  return { line, points, length: (points.length - 1) * STEP, stops: [] };
}

export function trackAt(track: Track, distance: number) {
  const at = Math.max(0, Math.min(track.points.length - 1.001, distance / STEP)), i = Math.floor(at), t = at - i, a = track.points[i], b = track.points[i + 1];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

export class Trams {
  readonly group = new THREE.Group();
  readonly trams: Tram[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly signs: THREE.InstancedMesh;
  private readonly flash: THREE.InstancedBufferAttribute;

  constructor(routes: Routes, footing: Footing) {
    const tracks: Track[] = [];
    for (const { line, path } of routes.trams) {
      const track = layTrack(line, path, footing);
      // A tram stops with its nose at the mapped spot.
      track.stops = stopsAlong(track.points, STEP, routes.stops).map((s) => s.at).filter((d) => d > COUPLING + 12 && d < track.length - 5);
      tracks.push(track);
      for (let at = 60 + Math.random() * 200; at < track.length - 40; at += 650) {
        // Lines share tracks; leave out trams that would start inside another one.
        const here = trackAt(track, at);
        if (this.trams.some((t) => t.cars.some((c) => Math.hypot(c.x - here.x, c.z - here.z) < 45))) continue;
        const tram: Tram = { track, at, speed: SPEED, stopFor: 0, next: track.stops.findIndex((d) => d > at + 12), flash: 0, doors: 0, id: this.trams.length, cars: [] };
        tram.cars = [carAt(track, at), carAt(track, at - COUPLING)];
        this.trams.push(tram);
      }
    }
    const count = this.trams.length * 2, geometry = tramGeometry();
    this.flash = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 2), 2);
    geometry.setAttribute('aTram', this.flash);
    this.mesh = new THREE.InstancedMesh(geometry, tramMaterial(), Math.max(1, count));
    this.mesh.count = count;
    const lines = [...new Set(this.trams.map((t) => t.track.line))], sign = new THREE.PlaneGeometry(0.62, 0.3).rotateY(Math.PI).rotateX(-0.26).translate(0, 2.62, -LENGTH / 2 + 0.24);
    const cell = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count)), 1);
    this.trams.forEach((t, i) => { cell.array[i * 2] = cell.array[i * 2 + 1] = lines.indexOf(t.track.line); });
    sign.setAttribute('cell', cell);
    this.signs = new THREE.InstancedMesh(sign, signMaterial(lines), Math.max(1, count));
    this.signs.count = count;
    for (const mesh of [this.mesh, this.signs]) { mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(mesh); }
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.group.add(wires(tracks, footing));
  }

  update(dt: number) {
    this.trams.forEach((tram, i) => {
      if (tram.flash > 0) tram.flash -= dt;
      if (tram.stopFor > 0) tram.stopFor -= dt;
      const { stops } = tram.track, stop = tram.next >= 0 && tram.next < stops.length ? stops[tram.next] : Infinity, left = stop - tram.at;
      // Brakes evenly so that it comes to rest at the stop.
      const wanted = tram.stopFor > 0 || this.blocked(tram) ? 0 : Math.min(SPEED, Math.sqrt(Math.max(0, 2 * 1.1 * left)) + 0.15);
      tram.speed += Math.max(-4 * dt, Math.min(1.1 * dt, wanted - tram.speed));
      tram.at += tram.speed * dt;
      if (left < 0.35 && tram.stopFor <= 0) { tram.stopFor = DWELL; tram.next++; }
      // The doors open once it stands and close before it leaves.
      const open = tram.stopFor > 1.6 && tram.stopFor < DWELL - 0.6 && tram.speed < 0.1 && tram.flash <= 0 ? 1 : 0;
      tram.doors += Math.max(-dt / 0.9, Math.min(dt / 0.9, open - tram.doors));
      if (tram.at > tram.track.length) { tram.at = COUPLING + 8; tram.next = stops.length ? 0 : -1; }
      tram.cars.forEach((car, k) => {
        Object.assign(car, carAt(tram.track, tram.at - k * COUPLING));
        const matrix = standing(car.x, car.y, car.z, car.yaw, car.pitch);
        this.mesh.setMatrixAt(i * 2 + k, matrix); this.signs.setMatrixAt(i * 2 + k, matrix);
        this.flash.setXY(i * 2 + k, tram.flash > 0 && (tram.flash * 3) % 1 > 0.5 ? 1 : 0, tram.doors * tram.doors * (3 - 2 * tram.doors));
      });
    });
    this.mesh.instanceMatrix.needsUpdate = this.signs.instanceMatrix.needsUpdate = this.flash.needsUpdate = true;
  }

  /** True when another tram stands just ahead on the same track. */
  private blocked(tram: Tram): boolean {
    const ahead = trackAt(tram.track, tram.at + 14), yaw = tram.cars[0].yaw;
    return this.trams.some((other) => other !== tram && other.cars.some((c) => Math.abs(c.x - ahead.x) < 10 && Math.hypot(c.x - ahead.x, c.z - ahead.z) < 9 && Math.cos(c.yaw - yaw) > 0.5));
  }

  trace(s: Segment): { contact: Contact; tram: Tram; car: TramCar } | null {
    let found: { contact: Contact; tram: Tram; car: TramCar } | null = null;
    for (const tram of this.trams) for (const car of tram.cars) {
      if (Math.abs(car.x - s.x1) > 12 || Math.abs(car.z - s.z1) > 12) continue;
      const contact = hitBox(s, car.x, car.y, car.z, car.yaw, 1.25, 3.12, LENGTH / 2);
      if (contact && (!found || contact.t < found.contact.t)) found = { contact, tram, car };
    }
    return found;
  }
}

/** Contact wires over every track, each shared one only once, and the cross wires that hold them between the houses. */
function wires(tracks: Track[], footing: Footing): THREE.LineSegments {
  const positions: number[] = [], done = new Set<string>();
  const key = (p: { x: number; z: number }) => `${Math.round(p.x / 1.6)},${Math.round(p.z / 1.6)}`;
  for (const { points } of tracks) for (let i = 2; i < points.length; i += 2) {
    const a = points[i - 2], b = points[i], id = key(b);
    if (done.has(id)) continue;
    done.add(id);
    positions.push(a.x, a.y + WIRE, a.z, b.x, b.y + WIRE, b.z);
    if (i % 14) continue;
    // Out to the nearest wall on both sides, up to 14 m, a little higher at the ends.
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, rx = -(b.z - a.z) / l, rz = (b.x - a.x) / l;
    for (const side of [-1, 1]) {
      let reach = 2;
      while (reach < 14 && !footing.building(b.x + rx * side * reach, b.z + rz * side * reach)) reach += 0.5;
      if (reach >= 14) reach = 3;
      positions.push(b.x, b.y + WIRE + 0.04, b.z, b.x + rx * side * reach, b.y + WIRE + 0.25 + reach * 0.06, b.z + rz * side * reach);
    }
  }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)), new THREE.LineBasicMaterial({ color: 0x15131a, transparent: true, opacity: 0.7 }));
  lines.frustumCulled = false; lines.name = 'tram wires';
  return lines;
}

function carAt(track: Track, front: number): TramCar {
  const a = trackAt(track, front - 3.5), b = trackAt(track, front - LENGTH + 3.5);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, yaw: Math.atan2(a.x - b.x, b.z - a.z), pitch: Math.atan2(a.y - b.y, Math.hypot(a.x - b.x, a.z - b.z)) };
}

/** A Tatra T3 in real proportions: rounded ends that narrow towards the cab, standing on two bogies. */
function tramGeometry() {
  const half = LENGTH / 2, plan: [number, number][] = [[-half, 0.72], [-half + 0.12, 0.88], [-half + 0.7, 1.08], [-half + 1.9, 1.25], [half - 1.9, 1.25], [half - 0.7, 1.08], [half - 0.12, 0.88], [half, 0.72]];
  const at = [0, 0.05, 0.14, 0.32, 0.7, 1.2, 1.9].map((d) => d - half), stations = [...at, ...at.map((z) => -z).reverse()];
  const body = loft(stations.map((z) => {
    // The windscreen leans back, the lower front bulges.
    const w = curve(plan, z), end = Math.min(1, (half - Math.abs(z)) / 0.7), t = 3.02 - 0.24 * (1 - end) ** 2, f = 0.42 + 0.16 * (1 - end) ** 2;
    return { z, outline: [[0, f], [w * 0.93, f], [w, f + 0.12], [w * 1.0, 1.2], [w * 0.995, 1.75], [w * 0.97, 2.35], [w * 0.93, t - 0.33], [w * 0.82, t - 0.14], [w * 0.55, t - 0.03], [0, t]] as [number, number][] };
  }));
  // Pull the top of both ends inwards, which gives the slanted windscreen.
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i), near = Math.max(0, 1 - (half - Math.abs(z)) / 1.2), high = Math.max(0, p.getY(i) - 1.55); p.setZ(i, z - Math.sign(z) * near * high * 0.27); }
  body.computeVertexNormals();
  const tag = (g: THREE.BufferGeometry, kind: number) => { g.deleteAttribute('uv'); g.deleteAttribute('top'); return mark(g, 'kind', kind); };
  const parts = [tag(body, 0)];
  for (const z of [-3.2, 3.2]) {
    parts.push(tag(box(1.9, 0.34, 1.9, 0, 0.42, z), 1));
    for (const wheel of [-0.95, 0.95]) for (const x of [-0.75, 0.75]) parts.push(tag(new THREE.CylinderGeometry(0.35, 0.35, 0.12, 14).rotateZ(Math.PI / 2).translate(x, 0.35, z + wheel), 1));
  }
  for (const z of [-3.6, 0.2, 3.4]) parts.push(tag(box(1.25, 0.2, 1.5, 0, 3.08, z), 2));
  const bar = (from: [number, number], to: [number, number], x: number) => { const l = Math.hypot(to[0] - from[0], to[1] - from[1]); return tag(tube(0.018, 0.018, l, 0, 0, 0, 5).rotateX(Math.atan2(to[0] - from[0], to[1] - from[1])).translate(x, (from[1] + to[1]) / 2, (from[0] + to[0]) / 2), 1); };
  for (const x of [-0.45, 0.45]) parts.push(bar([-1.4, 3.1], [-0.3, 4.15], x), bar([-0.3, 4.15], [-1.3, 5.2], x));
  parts.push(tag(box(1.55, 0.03, 0.06, 0, 5.22, -1.3), 1), tag(box(1.55, 0.03, 0.06, 0, 5.22, -1.05), 1));
  return mergeGeometries(parts)!;
}

/** Dark red under light grey, a scheme of its own and no real company's. Windows, doors, seams, dirt and lights are drawn in the shader. */
function tramMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.12 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTram; attribute float kind; varying float vFlash, vOpen, vKind, vCar; varying vec3 vAt; varying vec3 vSide;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlash = aTram.x; vOpen = aTram.y; vKind = kind; vAt = position; vSide = normal; vCar = float(gl_InstanceID);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vFlash, vOpen, vKind, vCar; varying vec3 vAt; varying vec3 vSide; float inner = 0.0; float pane = 0.0, rubber = 0.0, lampFront = 0.0, lampBack = 0.0, warm = 0.0;
        float inside(float v, float a, float b) { float w = fwidth(v) + 1e-4; return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
        float line(float v, float at) { float w = max(fwidth(v), 0.006); return 1.0 - smoothstep(0.006, 0.006 + w * 1.4, abs(v - at)); }
        float speck(vec2 p) { return fract(sin(dot(floor(p), vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vKind > 1.5) diffuseColor.rgb = vec3(0.16, 0.155, 0.15);
        else if (vKind > 0.5) { diffuseColor.rgb = vec3(0.02); rubber = 1.0; }
        else {
          vec3 n = normalize(vSide); float ax = abs(vAt.x), y = vAt.y, z = vAt.z, end = smoothstep(0.62, 0.7, abs(n.z)), side = 1.0 - end;
          vec3 red = vec3(0.25, 0.012, 0.024), cream = vec3(0.50, 0.485, 0.44), roof = vec3(0.23, 0.225, 0.215);
          vec3 paint = mix(red, cream, smoothstep(1.49, 1.51, y));
          paint = mix(paint, vec3(0.03, 0.028, 0.03), inside(y, 1.5, 1.56));
          paint = mix(paint, roof, smoothstep(2.72, 2.8, y));
          // Side windows with rounded corners, an upper vent bar and dark rubber around them.
          vec2 cell = vec2((fract(z / 1.42 + 0.5) - 0.5) * 1.42, y - 2.03);
          vec2 q = abs(cell) - vec2(0.60, 0.40) + 0.09; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.09, w = fwidth(d) + 1e-4;
          float run = 1.0 - step(5.95, abs(z)), glass = (1.0 - smoothstep(-w, w, d)) * run * side, frame = (1.0 - smoothstep(-w, w, d - 0.035)) * run * side - glass;
          glass *= 1.0 - line(y, 2.27);
          // Three folding doors on the right-hand side.
          float door = 0.0; vec2 leaf = vec2(9.0);
          for (int i = 0; i < 3; i++) { float at = i == 0 ? -5.05 : i == 1 ? 0.0 : 5.05; if (abs(z - at) < 0.68 && vAt.x > 0.4 && y > 0.6 && y < 2.55) { door = 1.0; float gap = 0.62 * vOpen, u = abs(z - at); inner = step(u, gap); u = (u - gap) / max(0.68 - gap, 0.05) * 0.68; leaf = vec2((fract(u / 0.34) - 0.5) * 0.34, y); } }
          if (door > 0.5) { glass = inside(leaf.x, -0.115, 0.115) * inside(leaf.y, 1.0, 2.38); frame = 1.0 - glass; paint = red * 0.9; frame *= inside(abs(leaf.x), 0.15, 0.3); }
          // Wide windscreen and rear window.
          float screen = end * inside(y, 1.62, 2.42) * (1.0 - smoothstep(0.74, 0.75, ax)) * (z < 0.0 ? 1.0 : 1.0 - line(ax, 0.0)), rim = end * inside(y, 1.58, 2.46) * (1.0 - smoothstep(0.78, 0.79, ax)) - screen;
          if (inner > 0.5) { glass = 0.0; frame = 0.0; }
          pane = max(glass, screen); rubber = max(max(frame, rim), 1.0 - smoothstep(0.6, 0.62, y));
          paint *= 1.0 - 0.45 * side * line(fract(z / 2.84 + 0.25) * 2.84, 1.42) * step(y, 1.5);
          float dirt = 0.35 * (1.0 - smoothstep(0.5, 1.25, y)) + 0.05 * speck(vAt.zy * vec2(2.0, 9.0) + vCar);
          paint = mix(paint, vec3(0.10, 0.085, 0.07), dirt);
          paint = mix(paint, vec3(0.014), rubber);
          // Rows of seats and a few passengers show as uneven light behind the glass.
          float people = smoothstep(0.35, 0.8, speck(vec2(z * 1.7 + vCar * 7.0, 1.0))) * smoothstep(2.1, 1.9, y);
          warm = pane * (0.55 + 0.45 * smoothstep(1.7, 2.4, y)) * (1.0 - 0.65 * people);
          float lamps = 1.0 - smoothstep(0.105, 0.115, length(vec2(ax - 0.47, y - 1.12))), bezel = 1.0 - smoothstep(0.13, 0.14, length(vec2(ax - 0.47, y - 1.12)));
          if (abs(z) > 6.3) { paint = mix(paint, vec3(0.35), bezel * end); if (z < 0.0) lampFront = lamps * end; else lampBack = lamps * end; }
          diffuseColor.rgb = mix(paint, vec3(0.02, 0.02, 0.018), pane);
          // Behind the open doors: steps below, a lit floor and yellow handrails.
          if (inner > 0.5) diffuseColor.rgb = y < 0.95 ? vec3(0.05) * (0.6 + 0.8 * step(0.5, fract(y * 5.0))) : mix(vec3(0.10, 0.085, 0.07), vec3(0.5, 0.33, 0.03), line(fract(z * 1.47) - 0.5, 0.0));
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.85, rubber), 0.05, pane);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.72, 0.4) * (warm * 0.09 + inner * smoothstep(0.7, 2.4, vAt.y) * 0.16) + vec3(1.0, 0.86, 0.62) * lampFront * (1.8 + vFlash * 8.0) + vec3(0.9, 0.03, 0.015) * lampBack * (0.7 + vFlash * 5.0);`);
  };
  return material;
}

function signMaterial(lines: string[]) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, columns = Math.max(1, lines.length);
  canvas.width = columns * 128; canvas.height = 64;
  ctx.fillStyle = '#101010'; ctx.fillRect(0, 0, canvas.width, 64);
  ctx.fillStyle = '#ffb52e'; ctx.font = '700 56px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, i * 128 + 64, 35));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float cell;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((uv.x + cell) / ${columns.toFixed(1)}, uv.y);`);
  };
  return material;
}
