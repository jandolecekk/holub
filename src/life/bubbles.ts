import * as THREE from 'three';

const WIDTH = 512, HEIGHT = 200, LIFE = 3.4;

interface Bubble { sprite: THREE.Sprite; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; age: number; at: () => { x: number; y: number; z: number } }

/** A few reusable comic bubbles. */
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

  /** Sizes the bubbles for whoever looks next: they grow with distance so the text stays readable. */
  face(viewer: { x: number; y: number; z: number }, share = 0.2) {
    const placed: THREE.Sprite[] = [];
    for (const { sprite, age, at } of [...this.pool].sort((p, q) => p.age - q.age)) {
      if (!sprite.visible) continue;
      const { x, y, z } = at(), distance = Math.hypot(x - viewer.x, y - viewer.y, z - viewer.z);
      const pop = Math.min(1, age * 7), width = Math.min(16, Math.max(1.2, distance * share)) * pop * (1 + Math.sin(pop * Math.PI) * 0.06);
      sprite.scale.set(width, (width * HEIGHT) / WIDTH, 1);
      sprite.position.set(x, y + 0.15, z);
      sprite.material.opacity = Math.min(1, (LIFE - age) * 3);
      // Older bubbles make room for newer ones next to them.
      for (const other of placed) if (Math.hypot(other.position.x - x, other.position.z - z) < width && Math.abs(other.position.y - sprite.position.y) < other.scale.y) sprite.position.y = other.position.y + other.scale.y;
      placed.push(sprite);
    }
  }
}

function draw(canvas: HTMLCanvasElement, text: string) {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  let size = 46, lines: string[] = [];
  for (; size > 26; size -= 4) {
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    lines = wrap(ctx, text, WIDTH - 72);
    if (lines.length <= 2) break;
  }
  const wide = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 56, tall = lines.length * size * 1.15 + 34;
  const left = (WIDTH - wide) / 2, bottom = HEIGHT - 34, top = bottom - tall;
  ctx.beginPath();
  ctx.roundRect(left, top, wide, tall, 18);
  ctx.moveTo(WIDTH / 2 - 20, bottom - 2); ctx.lineTo(WIDTH / 2 - 4, HEIGHT - 4); ctx.lineTo(WIDTH / 2 + 18, bottom - 2);
  ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = '#2b2130'; ctx.stroke();
  ctx.fillStyle = '#fffdf8'; ctx.fill();
  ctx.fillStyle = '#2b2130'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, WIDTH / 2, top + 17 + size * 1.15 * (i + 0.5)));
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
