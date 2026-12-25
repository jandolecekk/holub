import * as THREE from 'three';

const PLAIN = new THREE.Color(0xfff5e8), LOCKED = new THREE.Color(0xffb84d);

/**
 * Shows where a dropping would land. Its place is eased, so it glides instead of trembling, and it turns golden
 * and closes in when the dropping will hit something. When the spot is out of the picture, which is usual high up,
 * a small sign at the lower edge says so and turns golden just the same.
 */
export class LandingMark {
  readonly group = new THREE.Group();
  private readonly ring: THREE.Mesh; private readonly sign: THREE.Mesh;
  private readonly look = { uColor: { value: PLAIN.clone() }, uLock: { value: 0 }, uGoal: { value: new THREE.Vector3() }, uAspect: { value: 1 }, uBeat: { value: 0 } };
  private readonly normal = new THREE.Vector3(0, 1, 0); private lastX = 0; private lastZ = 0; private shown = false;

  constructor() {
    const material = (vertexShader: string, fragmentShader: string) => new THREE.ShaderMaterial({ uniforms: this.look, vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    // A light ring with a dark rim on both sides reads on sunlit paving and on dark roofs alike.
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4).rotateX(-Math.PI / 2), material(
      'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      `uniform vec3 uColor; uniform float uLock, uBeat; varying vec2 at;
        void main() {
          float r = length(at), w = fwidth(r) + 0.004, size = mix(1.0, 0.86 + 0.05 * sin(uBeat), uLock);
          float ring = 1.0 - smoothstep(0.045, 0.045 + w, abs(r - size)), rim = 1.0 - smoothstep(0.09, 0.13 + w, abs(r - size));
          float dot_ = 1.0 - smoothstep(0.09, 0.09 + w, r), around = 1.0 - smoothstep(0.13, 0.19 + w, r);
          // Four ticks appear on a sure hit.
          float tick = uLock * (1.0 - smoothstep(0.035, 0.035 + w, min(abs(at.x), abs(at.y)))) * step(0.5, r) * step(r, size);
          float light = max(max(ring, dot_), tick), dark = max(rim, around) * 0.5;
          gl_FragColor = vec4(mix(vec3(0.05, 0.03, 0.05), uColor, light / max(light + dark * (1.0 - light), 0.001)), max(light * 0.95, dark) + uLock * 0.10 * step(r, size));
          #include <colorspace_fragment>
        }`));
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material(
      `uniform vec3 uGoal; uniform float uAspect; varying vec2 at;
        void main() {
          vec4 spot = projectionMatrix * viewMatrix * vec4(uGoal, 1.0); vec2 p = spot.xy / max(spot.w, 0.001);
          bool seen = spot.w > 0.1 && p.y > -0.93 && abs(p.x) < 1.0;
          float side = spot.w > 0.1 ? clamp(p.x, -0.5, 0.5) : 0.0;
          at = position.xy; gl_Position = seen ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(side + position.x * 0.036 / uAspect, -0.62 + position.y * 0.036, 0.0, 1.0);
        }`,
      `uniform vec3 uColor; uniform float uLock; varying vec2 at;
        void main() {
          vec2 p = vec2(abs(at.x), at.y + 0.35); float w = fwidth(at.y) + 0.01;
          float chevron = abs(p.y - p.x * 0.75 + 0.3) * 0.8, tip = step(p.x, 0.75);
          float light = (1.0 - smoothstep(0.1, 0.1 + w, chevron)) * tip, dot_ = 1.0 - smoothstep(0.17, 0.17 + w, length(at - vec2(0.0, 0.62)));
          light = max(light, dot_ * uLock);
          float dark = max((1.0 - smoothstep(0.18, 0.3, chevron)) * step(p.x, 0.85), (1.0 - smoothstep(0.2, 0.34, length(at - vec2(0.0, 0.62)))) * uLock) * 0.45;
          gl_FragColor = vec4(mix(vec3(0.05, 0.03, 0.05), uColor, light), max(light, dark));
          #include <colorspace_fragment>
        }`));
    this.sign.onBeforeRender = (renderer) => { this.look.uAspect.value = renderer.domElement.width / renderer.domElement.height; };
    this.group.add(this.ring, this.sign);
    for (const mesh of [this.ring, this.sign]) { mesh.frustumCulled = false; mesh.renderOrder = 6; }
    // Pictures of the scene taken by other parts leave it out, and the game finds it by these two.
    this.group.renderOrder = 6; this.group.userData.playerOnly = true;
    this.group.visible = false;
  }

  hide() { this.group.visible = this.shown = false; }

  /** `from` is where the pigeon is. */
  show(goal: { x: number; y: number; z: number }, normal: { nx: number; ny: number; nz: number }, locked: boolean, from: { x: number; y: number; z: number }, dt: number) {
    const place = this.look.uGoal.value, far = Math.hypot(goal.x - place.x, goal.z - place.z) > 40;
    if (!this.shown || far) place.set(goal.x, goal.y, goal.z);
    else {
      // The mark travels along with the pigeon; only the difference is eased.
      place.x += from.x - this.lastX; place.z += from.z - this.lastZ;
      const ease = 1 - Math.exp(-(locked ? 14 : 9) * dt);
      place.x += (goal.x - place.x) * ease; place.y += (goal.y - place.y) * ease; place.z += (goal.z - place.z) * ease;
    }
    this.lastX = from.x; this.lastZ = from.z;
    this.normal.lerp(tilt.set(normal.nx, normal.ny, normal.nz), 1 - Math.exp(-8 * dt)).normalize();
    // On a wall the ring would be seen edge-on, so it never tilts all the way.
    tilt.copy(this.normal); tilt.y = Math.max(tilt.y, 0.45); tilt.normalize();
    this.ring.position.copy(place).addScaledVector(tilt, 0.1);
    this.ring.quaternion.setFromUnitVectors(UP, tilt);
    this.ring.scale.setScalar(Math.min(3.4, Math.max(0.5, Math.hypot(place.x - from.x, place.y - from.y, place.z - from.z) * 0.032)));
    this.look.uLock.value += ((locked ? 1 : 0) - this.look.uLock.value) * (1 - Math.exp(-16 * dt));
    this.look.uColor.value.copy(PLAIN).lerp(LOCKED, this.look.uLock.value);
    this.look.uBeat.value += dt * 9;
    this.group.visible = this.shown = true;
  }
}

const UP = new THREE.Vector3(0, 1, 0), tilt = new THREE.Vector3();
