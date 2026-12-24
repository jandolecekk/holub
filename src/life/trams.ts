import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Point } from '../city/load.ts';
import { hitBox, type Contact, type Segment } from './ballistics.ts';
import { along, type Footing } from './footing.ts';
import type { Routes } from './routes.ts';
import { box, join, piece, standing, tube } from './shapes.ts';

const LENGTH = 14, COUPLING = 14.7, SPEED = 9, STEP = 2;

interface Track { line: string; points: { x: number; y: number; z: number }[]; length: number }
export interface TramCar { x: number; y: number; z: number; yaw: number; pitch: number }
export interface Tram { track: Track; at: number; speed: number; stopFor: number; nextStop: number; flash: number; cars: TramCar[] }

/** Evenly spaced points with a smooth height, so trams do not jump over bridge joints. */
export function layTrack(line: string, path: Point[], footing: Footing): Track {
  const points: Track['points'] = [];
  let due = 0;
  along(path, 0.25, (x, z, distance) => { if (distance >= due) { points.push({ x, y: footing.floor(x, z), z }); due += STEP; } });
  const raw = points.map((p) => p.y);
  // The median drops railings and other single bumps, the mean rounds the rest.
  const median = raw.map((_, i) => raw.slice(Math.max(0, i - 3), i + 4).sort((a, b) => a - b)).map((w) => w[Math.floor(w.length / 2)]);
  points.forEach((p, i) => { const w = median.slice(Math.max(0, i - 4), i + 5); p.y = w.reduce((a, b) => a + b, 0) / w.length; });
  return { line, points, length: (points.length - 1) * STEP };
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
    for (const { line, path } of routes.trams) {
      const track = layTrack(line, path, footing);
      for (let at = 60 + Math.random() * 200; at < track.length - 40; at += 650) {
        // Lines share tracks; leave out trams that would start inside another one.
        const here = trackAt(track, at);
        if (this.trams.some((t) => t.cars.some((c) => Math.hypot(c.x - here.x, c.z - here.z) < 45))) continue;
        const tram: Tram = { track, at, speed: SPEED, stopFor: 0, nextStop: at + 100 + Math.random() * 200, flash: 0, cars: [] };
        tram.cars = [carAt(track, at), carAt(track, at - COUPLING)];
        this.trams.push(tram);
      }
    }
    const count = this.trams.length * 2, geometry = tramGeometry();
    this.flash = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count)), 1);
    geometry.setAttribute('flash', this.flash);
    this.mesh = new THREE.InstancedMesh(geometry, tramMaterial(), Math.max(1, count));
    this.mesh.count = count;
    const lines = [...new Set(this.trams.map((t) => t.track.line))], sign = new THREE.PlaneGeometry(0.9, 0.45).rotateY(Math.PI).translate(0, 2.85, -LENGTH / 2 - 0.03);
    const cell = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count)), 1);
    this.trams.forEach((t, i) => { cell.array[i * 2] = cell.array[i * 2 + 1] = lines.indexOf(t.track.line); });
    sign.setAttribute('cell', cell);
    this.signs = new THREE.InstancedMesh(sign, signMaterial(lines), Math.max(1, count));
    this.signs.count = count;
    for (const mesh of [this.mesh, this.signs]) { mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(mesh); }
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  update(dt: number) {
    this.trams.forEach((tram, i) => {
      if (tram.flash > 0) tram.flash -= dt;
      if (tram.stopFor > 0) tram.stopFor -= dt;
      const wanted = tram.stopFor > 0 || this.blocked(tram) ? 0 : SPEED;
      tram.speed += Math.max(-4 * dt, Math.min(1.6 * dt, wanted - tram.speed));
      tram.at += tram.speed * dt;
      if (tram.at > tram.nextStop) { tram.stopFor = 7; tram.nextStop = tram.at + 260 + Math.random() * 120; }
      if (tram.at > tram.track.length) { tram.at = COUPLING + 8; tram.nextStop = tram.at + 150; }
      tram.cars.forEach((car, k) => {
        Object.assign(car, carAt(tram.track, tram.at - k * COUPLING));
        const matrix = standing(car.x, car.y, car.z, car.yaw, car.pitch);
        this.mesh.setMatrixAt(i * 2 + k, matrix); this.signs.setMatrixAt(i * 2 + k, matrix);
        this.flash.array[i * 2 + k] = tram.flash > 0 && (tram.flash * 3) % 1 > 0.5 ? 1 : 0;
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

function carAt(track: Track, front: number): TramCar {
  const a = trackAt(track, front - 3.5), b = trackAt(track, front - LENGTH + 3.5);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, yaw: Math.atan2(a.x - b.x, b.z - a.z), pitch: Math.atan2(a.y - b.y, Math.hypot(a.x - b.x, a.z - b.z)) };
}

function tramGeometry() {
  const parts = [
    piece(new RoundedBoxGeometry(2.5, 2.75, LENGTH, 3, 0.42).translate(0, 1.72, 0), 0xffffff),
    piece(box(1.3, 0.2, 2.6, 0, 3.15, 1.2), 0x77736b), piece(box(1.2, 0.22, 1.6, 0, 3.15, -3.4), 0x77736b),
    piece(tube(0.02, 0.02, 1.7, 0, 0, 0, 4).rotateX(0.95).translate(0, 3.7, -1.5), 0x202020), piece(tube(0.02, 0.02, 1.6, 0, 0, 0, 4).rotateX(-0.95).translate(0, 4.65, -1.5), 0x202020),
    piece(box(1.6, 0.04, 0.1, 0, 5.1, -2.1), 0x202020),
  ];
  for (const z of [-3.2, 3.2]) parts.push(piece(box(2.1, 0.5, 2.4, 0, 0.32, z), 0x1a1a1c));
  return join(parts);
}

/** Red and cream like the classic Prague cars; windows, doors and lights are drawn in the shader. */
function tramMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.1 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float flash; varying float vFlash; varying vec3 vAt; varying vec3 vSide;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlash = flash; vAt = position; vSide = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFlash; varying vec3 vAt; varying vec3 vSide; float pane = 0.0; float lampFront = 0.0; float lampBack = 0.0;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vColor.r > 0.9 && vColor.g > 0.9) {
          vec3 paint = vAt.y < 1.62 ? vec3(0.50, 0.018, 0.022) : vec3(0.80, 0.72, 0.52);
          if (vAt.y < 0.62) paint = vec3(0.06);
          if (abs(vAt.y - 1.62) < 0.04) paint = vec3(0.85, 0.8, 0.65);
          bool end = abs(vSide.z) > 0.6;
          float across = end ? vAt.x : vAt.z;
          float cell = end ? 0.0 : abs(fract(across / 1.55) - 0.5);
          if (vAt.y > 1.74 && vAt.y < 2.62 && cell < 0.44 && (!end || abs(across) < 1.0) && abs(vSide.y) < 0.6) pane = 1.0;
          if (!end && vSide.x > 0.5 && vAt.y > 0.7 && vAt.y < 2.6 && min(abs(vAt.z + 5.2), min(abs(vAt.z), abs(vAt.z - 4.6))) < 0.6) { paint = vec3(0.35, 0.015, 0.02); pane = abs(fract(vAt.z * 1.66) - 0.5) < 0.38 && vAt.y > 1.1 ? 1.0 : 0.0; }
          paint = mix(paint, vec3(0.05, 0.045, 0.04), pane);
          float lamp = 1.0 - smoothstep(0.12, 0.15, min(length(vAt.xy - vec2(0.72, 1.12)), length(vAt.xy + vec2(0.72, -1.12))));
          if (vSide.z < -0.6) lampFront = lamp; if (vSide.z > 0.6) lampBack = lamp;
          diffuseColor.rgb = paint;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.08, pane);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.66, 0.3) * pane * 0.14 + vec3(1.0, 0.85, 0.6) * lampFront * (1.6 + vFlash * 9.0) + vec3(1.0, 0.05, 0.02) * lampBack * (0.8 + vFlash * 6.0);`);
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
