import * as THREE from 'three';

const WIDTH = 512, HEIGHT = 200, LIFE = 3.4;

interface Bubble { sprite: THREE.Sprite; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; age: number; at: () => { x: number; y: number; z: number } }

/** A few reusable speech bubbles. */
export class Bubbles {
  private readonly pool: Bubble[] = [];

  constructor(parent: THREE.Object3D, size = 5) {
    for (let i = 0; i < size; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = WIDTH; canvas.height = HEIGHT;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      sprite.center.set(0.5, 0); sprite.renderOrder = 20; sprite.visible = false;
      parent.add(sprite);
      this.pool.push({ sprite, canvas, texture, age: Infinity, at: () => sprite.position });
    }
  }

  /** `at` is asked every frame, so the bubble follows whoever speaks. */
  show(text: string, at: Bubble['at']) {
    const bubble = this.pool.reduce((oldest, b) => (b.age > oldest.age ? b : oldest));
    draw(bubble.canvas, text);
    bubble.texture.needsUpdate = true;
    bubble.at = at; bubble.age = 0; bubble.sprite.visible = true;
  }

  update(dt: number) {
    for (const b of this.pool) if (b.sprite.visible && (b.age += dt) > LIFE) { b.sprite.visible = false; b.age = Infinity; }
  }

  /** Sizes the bubbles for the camera that looks next: they grow with distance, and none covers another in the picture. */
  face(camera: THREE.PerspectiveCamera, share: number) {
    const placed: { left: number; right: number; bottom: number; top: number }[] = [], eye = camera.position, sideways = camera.projectionMatrix.elements[0], upwards = camera.projectionMatrix.elements[5];
    for (const { sprite, age, at } of [...this.pool].sort((p, q) => p.age - q.age)) {
      if (!sprite.visible) continue;
      const { x, y, z } = at(), distance = Math.hypot(x - eye.x, y - eye.y, z - eye.z), width = Math.min(16, Math.max(1, distance * share)), height = (width * HEIGHT) / WIDTH;
      sprite.scale.set(width, height, 1);
      sprite.position.set(x, y + 0.15, z);
      sprite.material.opacity = Math.min(1, age * 8, (LIFE - age) * 4);
      spot.copy(sprite.position).applyMatrix4(camera.matrixWorldInverse);
      const depth = -spot.z;
      if (depth < 0.3) continue;
      const half = (width / 2 / depth) * sideways, tall = (height / depth) * upwards, middle = (spot.x / depth) * sideways;
      let bottom = (spot.y / depth) * upwards;
      // Older bubbles move up above the newer ones they would cover.
      for (const other of placed) if (middle - half < other.right && middle + half > other.left && bottom < other.top && bottom + tall > other.bottom) bottom = other.top;
      sprite.position.y += ((bottom - (spot.y / depth) * upwards) * depth) / upwards;
      placed.push({ left: middle - half, right: middle + half, bottom, top: bottom + tall * 0.92 });
      placed.sort((p, q) => p.bottom - q.bottom);
    }
  }
}

const spot = new THREE.Vector3();

/** The look of the subtitles: a dark see-through strip, light letters, a thin pointer. Told, not spoken, lines are in italics. */
function draw(canvas: HTMLCanvasElement, text: string) {
  const ctx = canvas.getContext('2d')!, told = text.startsWith('(');
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  let size = 44, lines: string[] = [];
  for (; size > 26; size -= 3) {
    ctx.font = `${told ? 'italic ' : ''}400 ${size}px Optima, Candara, "Noto Sans", "Segoe UI", sans-serif`;
    lines = wrap(ctx, told ? text.slice(1, -1) : text, WIDTH - 60);
    if (lines.length <= 2) break;
  }
  const wide = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 48, tall = lines.length * size * 1.22 + 26;
  const left = (WIDTH - wide) / 2, bottom = HEIGHT - 26, top = bottom - tall;
  ctx.fillStyle = '#17111ad0';
  ctx.fillRect(left, top, wide, tall);
  if (!told) { ctx.beginPath(); ctx.moveTo(WIDTH / 2 - 11, bottom); ctx.lineTo(WIDTH / 2 + 11, bottom); ctx.lineTo(WIDTH / 2, HEIGHT - 6); ctx.fill(); }
  ctx.fillStyle = told ? '#ffc27d' : '#fff5e8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, WIDTH / 2, top + 13 + size * 1.22 * (i + 0.5)));
}

function wrap(ctx: CanvasRenderingContext2D, text: string, limit: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && ctx.measureText(joined).width <= limit) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}
