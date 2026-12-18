import * as THREE from 'three';
import { TAU, clamp, easeOutCubic, lerp } from './math';

interface Particle {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  drag: number;
}

export interface BurstOptions {
  up?: number;
  life?: number;
  size?: number;
  gravity?: number;
  dir?: THREE.Vector3;
  spread?: number;
  drag?: number;
}

interface RingFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  t: number;
  dur: number;
  fromR: number;
  toR: number;
  opacity: number;
  ease: boolean;
}

interface ArcFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  t: number;
  dur: number;
  scale: number;
  baseYaw: number;
  sweep: number;
  opacity: number;
  tilt: number;
}

interface WarnFx {
  ring: THREE.Mesh;
  disc: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  discMat: THREE.MeshBasicMaterial;
  active: boolean;
  t: number;
  dur: number;
  radius: number;
}

interface BeamFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  t: number;
  dur: number;
  radius: number;
  height: number;
  opacity: number;
}

const MAX_PARTICLES = 900;
const MAX_BOLT_SEGS = 320;

interface BoltSeg {
  alive: boolean;
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  life: number;
  maxLife: number;
  thick: number;
}

export class Effects {
  private particles: THREE.InstancedMesh;
  private pData: Particle[] = [];
  private pCursor = 0;
  private colorsDirty = false;

  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  private rings: RingFx[] = [];
  private arcs: ArcFx[] = [];
  private warns: WarnFx[] = [];
  private beams: BeamFx[] = [];
  private boltMesh!: THREE.InstancedMesh;
  private boltSegs: BoltSeg[] = [];
  private boltCursor = 0;
  private tmpQ = new THREE.Quaternion();
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private yAxis = new THREE.Vector3(0, 1, 0);

  constructor(private scene: THREE.Scene) {
    const pGeo = new THREE.BoxGeometry(1, 1, 1);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
    });
    this.particles = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particles.frustumCulled = false;
    this.particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pData.push({
        alive: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 0.1,
        gravity: 12,
        drag: 0,
      });
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.0001);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.particles.setMatrixAt(i, this.dummy.matrix);
      this.particles.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    this.scene.add(this.particles);

    // Ringe
    const ringGeo = new THREE.RingGeometry(0.82, 1, 56);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this.rings.push({ mesh, mat, active: false, t: 0, dur: 0.4, fromR: 1, toR: 3, opacity: 1, ease: true });
    }

    // Slash-Bögen (Basis: Bogen um +Z in XZ-Ebene)
    const arcSpan = Math.PI * 0.78;
    const arcGeo = new THREE.RingGeometry(0.72, 1, 40, 1, -Math.PI / 2 - arcSpan / 2, arcSpan);
    arcGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(arcGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.scene.add(mesh);
      this.arcs.push({
        mesh,
        mat,
        active: false,
        t: 0,
        dur: 0.22,
        scale: 2.5,
        baseYaw: 0,
        sweep: 1,
        opacity: 1,
        tilt: 0,
      });
    }

    // Warnkreise (Boss-Slam)
    const wRingGeo = new THREE.RingGeometry(0.9, 1, 64);
    wRingGeo.rotateX(-Math.PI / 2);
    const wDiscGeo = new THREE.CircleGeometry(1, 64);
    wDiscGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xff3b3b,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const discMat = new THREE.MeshBasicMaterial({
        color: 0xff2a2a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(wRingGeo, ringMat);
      const disc = new THREE.Mesh(wDiscGeo, discMat);
      ring.visible = false;
      disc.visible = false;
      ring.renderOrder = 2;
      disc.renderOrder = 1;
      this.scene.add(ring, disc);
      this.warns.push({ ring, disc, ringMat, discMat, active: false, t: 0, dur: 1, radius: 5 });
    }

    // Lichtsäulen (Spawn)
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
    beamGeo.translate(0, 0.5, 0);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x9b5cff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      this.beams.push({ mesh, mat, active: false, t: 0, dur: 0.6, radius: 0.8, height: 5, opacity: 1 });
    }

    // Blitzsegmente
    const segGeo = new THREE.BoxGeometry(1, 1, 1);
    segGeo.translate(0, 0.5, 0);
    this.boltMesh = new THREE.InstancedMesh(
      segGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      MAX_BOLT_SEGS,
    );
    this.boltMesh.frustumCulled = false;
    this.boltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_BOLT_SEGS; i++) {
      this.boltSegs.push({ alive: false, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, life: 0, maxLife: 1, thick: 0.05 });
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.0001);
      this.dummy.updateMatrix();
      this.boltMesh.setMatrixAt(i, this.dummy.matrix);
      this.boltMesh.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    this.scene.add(this.boltMesh);
  }

  /** Gezackter Blitz von a nach b (mit kleiner Verästelung). */
  bolt(a: THREE.Vector3, b: THREE.Vector3, color: number, thick = 0.06, life = 0.22): void {
    const len = a.distanceTo(b);
    const n = Math.max(4, Math.min(14, Math.round(len / 0.7)));
    const jag = Math.min(0.9, len * 0.08 + 0.15);
    let px = a.x;
    let py = a.y;
    let pz = a.z;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const edge = i === n ? 0 : 1;
      const nx = a.x + (b.x - a.x) * t + (Math.random() - 0.5) * jag * edge;
      const ny = a.y + (b.y - a.y) * t + (Math.random() - 0.5) * jag * edge;
      const nz = a.z + (b.z - a.z) * t + (Math.random() - 0.5) * jag * edge;
      this.boltSeg(px, py, pz, nx, ny, nz, color, thick, life);
      this.boltSeg(px, py, pz, nx, ny, nz, 0xffffff, thick * 0.4, life * 0.8);
      if (i > 1 && i < n - 1 && Math.random() < 0.25) {
        const bx = nx + (Math.random() - 0.5) * jag * 2.5;
        const by = ny + (Math.random() - 0.5) * jag * 2.5;
        const bz = nz + (Math.random() - 0.5) * jag * 2.5;
        this.boltSeg(nx, ny, nz, bx, by, bz, color, thick * 0.6, life * 0.7);
      }
      px = nx;
      py = ny;
      pz = nz;
    }
  }

  private boltSeg(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: number, thick: number, life: number): void {
    const i = this.boltCursor;
    this.boltCursor = (this.boltCursor + 1) % MAX_BOLT_SEGS;
    const s = this.boltSegs[i];
    s.alive = true;
    s.ax = ax;
    s.ay = ay;
    s.az = az;
    s.bx = bx;
    s.by = by;
    s.bz = bz;
    s.life = life;
    s.maxLife = life;
    s.thick = thick;
    const c = this.tmpColor.setHex(color).multiplyScalar(3);
    this.boltMesh.setColorAt(i, c);
    this.boltMesh.instanceColor!.needsUpdate = true;
  }

  // --------------------------------------------------------- Partikel
  burst(pos: THREE.Vector3, color: number, count: number, speed: number, opts: BurstOptions = {}): void {
    const up = opts.up ?? 0.7;
    const life = opts.life ?? 0.55;
    const size = opts.size ?? 0.13;
    const gravity = opts.gravity ?? 14;
    const drag = opts.drag ?? 1.5;
    const dir = opts.dir;
    const spread = opts.spread ?? 1;
    const col = this.tmpColor.setHex(color);
    const r = col.r;
    const g = col.g;
    const b = col.b;

    for (let n = 0; n < count; n++) {
      const i = this.pCursor;
      this.pCursor = (this.pCursor + 1) % MAX_PARTICLES;
      const p = this.pData[i];
      p.alive = true;
      const a = Math.random() * TAU;
      const sp = speed * (0.35 + Math.random() * 0.85);
      let vx = Math.cos(a) * sp * spread;
      let vz = Math.sin(a) * sp * spread;
      let vy = sp * up * (0.4 + Math.random() * 0.9);
      if (dir) {
        const d = spread;
        vx += dir.x * sp * 0.8;
        vy += dir.y * sp * 0.8;
        vz += dir.z * sp * 0.8;
        // Streuung quer zur Richtung
        vx += (Math.random() - 0.5) * sp * d;
        vy += (Math.random() - 0.5) * sp * d;
        vz += (Math.random() - 0.5) * sp * d;
      }
      p.x = pos.x + (Math.random() - 0.5) * 0.25;
      p.y = pos.y + (Math.random() - 0.5) * 0.25;
      p.z = pos.z + (Math.random() - 0.5) * 0.25;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.maxLife = life * (0.6 + Math.random() * 0.7);
      p.life = p.maxLife;
      p.size = size * (0.6 + Math.random() * 0.8);
      p.gravity = gravity;
      p.drag = drag;

      const c = this.particles.instanceColor!;
      c.setXYZ(i, r, g, b);
    }
    this.colorsDirty = true;
  }

  /** Kurzer Schweif hinter dem Spieler (Dash). */
  trail(pos: THREE.Vector3, color: number): void {
    this.burst(pos, color, 3, 2.5, { up: 0.3, life: 0.4, size: 0.16, gravity: -1, drag: 2.5 });
  }

  // ------------------------------------------------------------ Ringe
  ring(pos: THREE.Vector3, color: number, fromR: number, toR: number, dur: number, opacity = 0.9, ease = true): void {
    let fx = this.rings.find((r) => !r.active);
    if (!fx) fx = this.rings[0];
    fx.active = true;
    fx.t = 0;
    fx.dur = dur;
    fx.fromR = fromR;
    fx.toR = toR;
    fx.opacity = opacity;
    fx.ease = ease;
    fx.mat.color.setHex(color);
    fx.mesh.position.set(pos.x, pos.y + 0.09, pos.z);
    fx.mesh.visible = true;
  }

  slash(pos: THREE.Vector3, yaw: number, range: number, color: number, sweep = 1, dur = 0.22, opacity = 0.95, tilt = 0): void {
    let fx = this.arcs.find((a) => !a.active);
    if (!fx) fx = this.arcs[0];
    fx.active = true;
    fx.t = 0;
    fx.dur = dur;
    fx.scale = range;
    fx.baseYaw = yaw;
    fx.sweep = sweep;
    fx.opacity = opacity;
    fx.tilt = tilt;
    fx.mat.color.setHex(color);
    fx.mesh.position.set(pos.x, pos.y + 1.15, pos.z);
    fx.mesh.visible = true;
  }

  telegraph(pos: THREE.Vector3, radius: number, dur: number, color = 0xff3b3b): void {
    let fx = this.warns.find((w) => !w.active);
    if (!fx) fx = this.warns[0];
    fx.active = true;
    fx.t = 0;
    fx.dur = dur;
    fx.radius = radius;
    fx.ringMat.color.setHex(color);
    fx.discMat.color.setHex(color);
    fx.ring.position.set(pos.x, pos.y + 0.11, pos.z);
    fx.disc.position.set(pos.x, pos.y + 0.1, pos.z);
    fx.ring.scale.setScalar(radius);
    fx.disc.scale.setScalar(radius);
    fx.ring.visible = true;
    fx.disc.visible = true;
  }

  beam(pos: THREE.Vector3, color: number, radius: number, height: number, dur = 0.6): void {
    let fx = this.beams.find((b) => !b.active);
    if (!fx) fx = this.beams[0];
    fx.active = true;
    fx.t = 0;
    fx.dur = dur;
    fx.radius = radius;
    fx.height = height;
    fx.opacity = 1;
    fx.mat.color.setHex(color);
    fx.mesh.position.set(pos.x, pos.y, pos.z);
    fx.mesh.visible = true;
  }

  /** Portal-Effekt beim Gegner-Spawn. */
  portal(pos: THREE.Vector3, color = 0xa855f7, big = false): void {
    const s = big ? 2.2 : 1;
    this.ring(pos, color, 0.3 * s, 2.2 * s, 0.6, 0.9);
    this.ring(pos, 0xffffff, 0.1, 1.2 * s, 0.35, 0.5);
    this.beam(pos, color, 0.55 * s, 5 * s, 0.55);
    this.burst(new THREE.Vector3(pos.x, pos.y + 0.3, pos.z), color, big ? 26 : 10, 4.5 * s, {
      up: 1.6,
      life: 0.7,
      size: 0.14,
      gravity: -2,
      drag: 1.2,
    });
  }

  // ----------------------------------------------------------- Update
  update(dt: number): void {
    // Partikel
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pData[i];
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.setScalar(0.0001);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.particles.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * dt;
      if (p.drag > 0) {
        const f = Math.exp(-p.drag * dt);
        p.vx *= f;
        p.vz *= f;
        if (p.gravity < 0) p.vy *= f;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const k = clamp(p.life / p.maxLife, 0, 1);
      const s = p.size * Math.sqrt(k);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.x * 0.5, p.y * 0.5, 0);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.particles.setMatrixAt(i, this.dummy.matrix);
    }
    this.particles.instanceMatrix.needsUpdate = true;
    if (this.colorsDirty && this.particles.instanceColor) {
      this.particles.instanceColor.needsUpdate = true;
      this.colorsDirty = false;
    }

    // Blitze
    let boltsDirty = false;
    for (let i = 0; i < MAX_BOLT_SEGS; i++) {
      const s = this.boltSegs[i];
      if (!s.alive) continue;
      boltsDirty = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.alive = false;
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.setScalar(0.0001);
        this.dummy.quaternion.identity();
        this.dummy.updateMatrix();
        this.boltMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      const k = s.life / s.maxLife;
      this.tmpA.set(s.ax, s.ay, s.az);
      this.tmpB.set(s.bx - s.ax, s.by - s.ay, s.bz - s.az);
      const len = this.tmpB.length() || 0.001;
      this.tmpQ.setFromUnitVectors(this.yAxis, this.tmpB.multiplyScalar(1 / len));
      this.dummy.position.copy(this.tmpA);
      this.dummy.quaternion.copy(this.tmpQ);
      const th = s.thick * (0.4 + 0.6 * k) * (0.8 + Math.random() * 0.4);
      this.dummy.scale.set(th, len, th);
      this.dummy.updateMatrix();
      this.boltMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (boltsDirty) this.boltMesh.instanceMatrix.needsUpdate = true;
    this.dummy.quaternion.identity();

    // Ringe
    for (const fx of this.rings) {
      if (!fx.active) continue;
      fx.t += dt;
      const p = fx.t / fx.dur;
      if (p >= 1) {
        fx.active = false;
        fx.mesh.visible = false;
        continue;
      }
      const e = fx.ease ? easeOutCubic(p) : p;
      const r = lerp(fx.fromR, fx.toR, e);
      fx.mesh.scale.set(r, 1, r);
      fx.mat.opacity = fx.opacity * Math.pow(1 - p, 1.6);
    }

    // Slash-Bögen
    for (const fx of this.arcs) {
      if (!fx.active) continue;
      fx.t += dt;
      const p = fx.t / fx.dur;
      if (p >= 1) {
        fx.active = false;
        fx.mesh.visible = false;
        continue;
      }
      const e = easeOutCubic(p);
      const s = fx.scale * (0.72 + 0.34 * e);
      fx.mesh.scale.set(s, 1, s);
      fx.mesh.rotation.set(fx.tilt, fx.baseYaw + fx.sweep * (p - 0.45) * 1.1, 0);
      // weiches Ausblenden
      const fade = p < 0.25 ? p / 0.25 : Math.pow(1 - (p - 0.25) / 0.75, 1.3);
      fx.mat.opacity = fx.opacity * fade;
    }

    // Warnkreise
    for (const fx of this.warns) {
      if (!fx.active) continue;
      fx.t += dt;
      const p = fx.t / fx.dur;
      if (p >= 1) {
        fx.active = false;
        fx.ring.visible = false;
        fx.disc.visible = false;
        continue;
      }
      const pulse = 0.55 + 0.35 * Math.sin(fx.t * 18);
      fx.ringMat.opacity = Math.min(1, 0.35 + p * 0.65) * pulse;
      fx.discMat.opacity = 0.08 + p * 0.18;
      const s = fx.radius * (0.94 + 0.06 * Math.sin(fx.t * 10));
      fx.ring.scale.setScalar(s);
    }

    // Lichtsäulen
    for (const fx of this.beams) {
      if (!fx.active) continue;
      fx.t += dt;
      const p = fx.t / fx.dur;
      if (p >= 1) {
        fx.active = false;
        fx.mesh.visible = false;
        continue;
      }
      const grow = easeOutCubic(Math.min(1, p * 2.2));
      const rx = fx.radius * (0.5 + 0.5 * grow);
      fx.mesh.scale.set(rx, fx.height * (0.6 + 0.4 * grow), rx);
      fx.mat.opacity = fx.opacity * (1 - p) * 0.8;
    }
  }
}
