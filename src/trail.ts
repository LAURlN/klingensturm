import * as THREE from 'three';

const MAX = 72;
const MAX_AGE = 0.17;

/**
 * Leuchtende Schwungspur einer Waffe: ein Band zwischen Griffnähe und
 * Klingenspitze, das über die letzten Frames aufgezeichnet wird und
 * schnell ausblendet. Große Sprünge zwischen zwei Frames werden mit
 * Zwischenpunkten (Kreisbogen um den Griff) aufgefüllt, damit die Spur
 * auch bei sehr schnellen Hieben rund aussieht.
 */
export class WeaponTrail {
  readonly mesh: THREE.Mesh;
  private base = new Float32Array(MAX * 3);
  private tip = new Float32Array(MAX * 3);
  private age = new Float32Array(MAX);
  private count = 0;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private color = new THREE.Color(0x9fe8ff);
  private intensity = 1;
  private lastBase = new THREE.Vector3();
  private lastTip = new THREE.Vector3();
  private hasLast = false;
  private tA = new THREE.Vector3();
  private tB = new THREE.Vector3();
  private dA = new THREE.Vector3();
  private dB = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(MAX * 2 * 3), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(MAX * 2 * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.col.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('color', this.col);
    const idx: number[] = [];
    for (let i = 0; i < MAX - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  setColor(hex: number, intensity = 1): void {
    this.color.setHex(hex);
    this.intensity = intensity;
  }

  private push(b: THREE.Vector3, t: THREE.Vector3, age: number): void {
    // älteste Einträge nach hinten schieben
    const n = Math.min(this.count, MAX - 1);
    this.base.copyWithin(3, 0, n * 3);
    this.tip.copyWithin(3, 0, n * 3);
    this.age.copyWithin(1, 0, n);
    this.base[0] = b.x;
    this.base[1] = b.y;
    this.base[2] = b.z;
    this.tip[0] = t.x;
    this.tip[1] = t.y;
    this.tip[2] = t.z;
    this.age[0] = age;
    this.count = n + 1;
  }

  /**
   * @param active ob gerade geschwungen wird (neue Punkte aufzeichnen)
   */
  update(dt: number, active: boolean, base: THREE.Vector3, tip: THREE.Vector3): void {
    for (let i = 0; i < this.count; i++) this.age[i] += dt;
    while (this.count > 0 && this.age[this.count - 1] > MAX_AGE) this.count--;

    if (active) {
      if (this.hasLast) {
        // Zwischenpunkte entlang eines Bogens um den Griff
        const gap = this.lastTip.distanceTo(tip);
        const steps = Math.min(10, Math.floor(gap / 0.12));
        for (let s = 1; s <= steps; s++) {
          const k = s / (steps + 1);
          this.tA.lerpVectors(this.lastBase, base, k);
          this.dA.subVectors(this.lastTip, this.lastBase);
          this.dB.subVectors(tip, base);
          const len = this.dA.length() * (1 - k) + this.dB.length() * k;
          this.dA.normalize().lerp(this.dB.normalize(), k).normalize().multiplyScalar(len);
          this.tB.copy(this.tA).add(this.dA);
          this.push(this.tA, this.tB, dt * (1 - k));
        }
      }
      this.push(base, tip, 0);
      this.lastBase.copy(base);
      this.lastTip.copy(tip);
      this.hasLast = true;
    } else {
      this.hasLast = false;
    }

    const pa = this.pos.array as Float32Array;
    const ca = this.col.array as Float32Array;
    const c = this.color;
    for (let i = 0; i < this.count; i++) {
      const k = Math.max(0, 1 - this.age[i] / MAX_AGE);
      const fade = k * k * this.intensity;
      // Spitze hell, Griffseite fast transparent
      pa.set([this.base[i * 3], this.base[i * 3 + 1], this.base[i * 3 + 2]], i * 6);
      pa.set([this.tip[i * 3], this.tip[i * 3 + 1], this.tip[i * 3 + 2]], i * 6 + 3);
      const fb = fade * 0.0;
      const ft = fade * 0.95;
      ca[i * 6] = c.r * fb;
      ca[i * 6 + 1] = c.g * fb;
      ca[i * 6 + 2] = c.b * fb;
      ca[i * 6 + 3] = c.r * ft;
      ca[i * 6 + 4] = c.g * ft;
      ca[i * 6 + 5] = c.b * ft;
    }
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, this.count - 1) * 6);
  }
}
