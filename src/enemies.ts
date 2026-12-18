import * as THREE from 'three';
import type { Game } from './game';
import { clamp, damp, easeOutCubic, lerp, TAU } from './math';
import { createEnemyModel } from './enemyModels';
import type { CharParts } from './models';
import { heightAt, World } from './world';

export type EnemyType = 'grunt' | 'runner' | 'brute' | 'shooter' | 'boss';

interface EnemyConfig {
  hp: number;
  speed: number;
  damage: number;
  radius: number;
  xp: number;
  attackRange: number;
  attackCd: number;
  windup: number;
  height: number;
  mass: number;
  color: number;
}

const CONFIG: Record<EnemyType, EnemyConfig> = {
  grunt: {
    hp: 46,
    speed: 3.2,
    damage: 11,
    radius: 0.52,
    xp: 8,
    attackRange: 1.9,
    attackCd: 1.35,
    windup: 0.42,
    height: 1.85,
    mass: 1,
    color: 0x9c6bd6,
  },
  runner: {
    hp: 28,
    speed: 5.5,
    damage: 8,
    radius: 0.44,
    xp: 7,
    attackRange: 1.7,
    attackCd: 1.0,
    windup: 0.3,
    height: 1.7,
    mass: 0.8,
    color: 0xe0604a,
  },
  brute: {
    hp: 190,
    speed: 2.25,
    damage: 24,
    radius: 0.95,
    xp: 24,
    attackRange: 2.6,
    attackCd: 1.9,
    windup: 0.7,
    height: 2.9,
    mass: 3,
    color: 0xc98a4a,
  },
  shooter: {
    hp: 52,
    speed: 2.9,
    damage: 12,
    radius: 0.58,
    xp: 13,
    attackRange: 24,
    attackCd: 2.6,
    windup: 0.6,
    height: 2.15,
    mass: 0.9,
    color: 0x62d8ff,
  },
  boss: {
    hp: 430,
    speed: 2.4,
    damage: 30,
    radius: 1.7,
    xp: 240,
    attackRange: 4.4,
    attackCd: 2.2,
    windup: 0.8,
    height: 5.4,
    mass: 9,
    color: 0xff5a3c,
  },
};

let nextId = 1;

// Weicher Kontaktschatten unter jedem Gegner (geteilt, wird nie entsorgt)
let blobGeo: THREE.PlaneGeometry | null = null;
let blobMat: THREE.MeshBasicMaterial | null = null;
function makeBlobShadow(radius: number): THREE.Mesh {
  if (!blobGeo || !blobMat) {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.75)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.4)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    blobGeo = new THREE.PlaneGeometry(1, 1);
    blobGeo.rotateX(-Math.PI / 2);
    blobMat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }
  const m = new THREE.Mesh(blobGeo, blobMat);
  m.userData.shared = true;
  m.scale.setScalar(radius * 3.2);
  m.position.y = 0.07;
  m.renderOrder = 1;
  return m;
}

export class Enemy {
  readonly id = nextId++;
  readonly type: EnemyType;
  readonly pos = new THREE.Vector3();
  readonly group = new THREE.Group();
  readonly radius: number;
  readonly height: number;
  readonly mass: number;
  readonly cfg: EnemyConfig;

  maxHp: number;
  hp: number;
  damage: number;
  speed: number;
  xpValue: number;

  dead = false;
  deadT = 0;
  private spawnT = 0;
  private flash = 0;
  private walkPhase = Math.random() * TAU;
  private attackCdT = 0.5 + Math.random() * 0.8;
  private action: 'none' | 'windup' | 'slam' | 'volley' = 'none';
  private actionT = 0;
  private slamCdT = 2;
  private volleyCdT = 4;
  private summonStage = 0;
  private lungeT = 0;
  private lungeCdT = 2 + Math.random() * 3;
  private groundY = 0;
  private kb = new THREE.Vector3();
  private parts: CharParts;
  private mats: THREE.MeshStandardMaterial[] = [];
  private ownedMats: THREE.Material[] = [];
  private time = Math.random() * 10;

  // Statuseffekte
  private slowT = 0;
  private slowAmt = 0;
  private stunT = 0;
  private burnT = 0;
  private burnDps = 0;
  private burnTick = 0;

  constructor(scene: THREE.Scene, type: EnemyType, pos: THREE.Vector3, wave: number) {
    this.type = type;
    this.cfg = CONFIG[type];
    const hpScale = 1 + (wave - 1) * 0.17 + Math.pow(wave, 1.75) * 0.012;
    const dmgScale = 1 + (wave - 1) * 0.075;
    const spdScale = 1 + Math.min(0.42, wave * 0.017);
    this.maxHp = Math.round(this.cfg.hp * hpScale);
    this.hp = this.maxHp;
    this.damage = this.cfg.damage * dmgScale;
    this.speed = this.cfg.speed * spdScale;
    this.radius = this.cfg.radius;
    this.height = this.cfg.height;
    this.mass = this.cfg.mass;
    this.xpValue = Math.round(this.cfg.xp * (1 + wave * 0.04));
    this.pos.copy(pos);
    this.groundY = heightAt(pos.x, pos.z);
    this.pos.y = this.groundY;
    this.parts = this.buildMesh(type);
    this.group.position.copy(this.pos);
    this.group.add(this.parts.visual);
    this.group.add(makeBlobShadow(this.radius));
    this.parts.visual.scale.setScalar(0.01);
    scene.add(this.group);
  }

  // ------------------------------------------------------------ Modelle
  private buildMesh(type: EnemyType): CharParts {
    const model = createEnemyModel(type);
    this.mats.push(model.body);
    this.ownedMats.push(model.body, ...model.owned);
    return model.parts;
  }

  // ------------------------------------------------------------- Update
  update(dt: number, player: { pos: THREE.Vector3; radius: number }, game: Game, all: Enemy[]): void {
    this.time += dt;

    if (this.dead) {
      this.deadT += dt;
      const k = clamp(1 - this.deadT / 0.45, 0, 1);
      this.parts.visual.scale.setScalar(0.01 + k * 0.99);
      this.group.position.y = this.pos.y - (1 - k) * 0.5;
      this.group.rotation.z = (1 - k) * 0.6;
      if (this.deadT > 0.45) this.group.visible = false;
      return;
    }

    this.spawnT += dt;
    const spawnK = easeOutCubic(clamp(this.spawnT / 0.45, 0, 1));
    this.parts.visual.scale.setScalar(0.05 + spawnK * 0.95);
    if (this.spawnT < 0.5) return;

    // Statuseffekte
    if (this.slowT > 0) this.slowT -= dt;
    if (this.stunT > 0) this.stunT -= dt;
    if (this.burnT > 0) {
      this.burnT -= dt;
      this.burnTick -= dt;
      if (this.burnTick <= 0) {
        this.burnTick = 0.5;
        game.damageEnemy(this, this.burnDps * 0.5, false, 0, 0, 0, 'dot');
        game.effects.burst(new THREE.Vector3(this.pos.x, this.pos.y + this.height * 0.6, this.pos.z), 0xff6a1a, 3, 1.5, {
          up: 1.4,
          life: 0.45,
          size: 0.13,
          gravity: -3,
        });
        if (this.dead) return;
      }
    }
    const statusSpeed = this.stunT > 0 ? 0 : this.slowT > 0 ? 1 - this.slowAmt : 1;

    // Treffer-Flash
    if (this.flash > 0) {
      this.flash -= dt;
      const f = Math.max(0, this.flash / 0.14);
      for (const mat of this.mats) {
        mat.emissive.setRGB(f * 0.9, f * 0.16, f * 0.1);
        mat.emissiveIntensity = 1;
      }
    } else {
      // Statusfärbung: Brennen orange flackernd, Frost/Lähmung bläulich
      let r = 0;
      let g = 0;
      let b = 0;
      if (this.burnT > 0) {
        const f = 0.13 + Math.sin(this.time * 18) * 0.05;
        r += f;
        g += f * 0.35;
      }
      if (this.slowT > 0 || this.stunT > 0) {
        const f = this.stunT > 0 ? 0.25 : this.slowAmt * 0.3;
        r += f * 0.25;
        g += f * 0.6;
        b += f;
      }
      for (const mat of this.mats) {
        mat.emissive.setRGB(r, g, b);
        mat.emissiveIntensity = 1;
      }
      this.flash = -0.002;
    }

    this.attackCdT = Math.max(0, this.attackCdT - dt);
    this.slamCdT = Math.max(0, this.slamCdT - dt);
    this.volleyCdT = Math.max(0, this.volleyCdT - dt);
    this.lungeCdT = Math.max(0, this.lungeCdT - dt);
    if (this.lungeT > 0) this.lungeT -= dt;

    const px = player.pos.x;
    const pz = player.pos.z;
    let dx = px - this.pos.x;
    let dz = pz - this.pos.z;
    let dist = Math.hypot(dx, dz) || 0.0001;
    const nx = dx / dist;
    const nz = dz / dist;

    // Ausrichtung
    const targetYaw = Math.atan2(nx, nz);
    this.group.rotation.y = targetYaw;

    // Boss-Sonderaktionen
    if (this.type === 'boss' && this.stunT <= 0) {
      this.updateBoss(dt, player, game, dist, nx, nz);
      dx = player.pos.x - this.pos.x;
      dz = player.pos.z - this.pos.z;
      dist = Math.hypot(dx, dz) || 0.0001;
    }

    // Bewegung
    let moveSpeed = this.speed * statusSpeed;
    let wantMove = true;
    if (this.type === 'shooter') {
      if (dist < 10) {
        wantMove = true;
        moveSpeed *= -0.75;
      } else if (dist < 17) {
        wantMove = false;
      }
    } else if (this.type === 'boss') {
      if (this.action !== 'none') wantMove = false;
      else if (dist < 4.2) wantMove = false;
    } else if (this.action !== 'none') {
      wantMove = false;
    } else if (dist < this.cfg.attackRange + 0.2) {
      wantMove = false;
    }

    if (this.type === 'runner' && this.lungeCdT <= 0 && dist > 3 && dist < 9) {
      this.lungeCdT = 3.5 + Math.random() * 2;
      this.lungeT = 0.35;
    }
    if (this.lungeT > 0) moveSpeed *= 2.4;

    if (wantMove) {
      const dirX = nx * moveSpeed;
      const dirZ = nz * moveSpeed;
      this.pos.x += dirX * dt;
      this.pos.z += dirZ * dt;
    }

    // Gegenseitige Abstoßung
    for (const other of all) {
      if (other === this || other.dead) continue;
      const ox = this.pos.x - other.pos.x;
      const oz = this.pos.z - other.pos.z;
      const minD = this.radius + other.radius;
      const d2 = ox * ox + oz * oz;
      if (d2 < minD * minD && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = (minD - d) * 0.5;
        const w = other.mass / (other.mass + this.mass);
        this.pos.x += (ox / d) * push * w;
        this.pos.z += (oz / d) * push * w;
      }
    }

    // Spieler nicht überrennen
    const pdx = this.pos.x - player.pos.x;
    const pdz = this.pos.z - player.pos.z;
    const pMin = this.radius + player.radius * 0.8;
    const pd2 = pdx * pdx + pdz * pdz;
    if (pd2 < pMin * pMin && pd2 > 0.0001) {
      const pd = Math.sqrt(pd2);
      const push = (pMin - pd) * 0.7;
      this.pos.x += (pdx / pd) * push;
      this.pos.z += (pdz / pd) * push;
    }

    // Rückstoß
    this.pos.x += this.kb.x * dt;
    this.pos.z += this.kb.z * dt;
    const decay = Math.exp(-7 * dt);
    this.kb.x *= decay;
    this.kb.z *= decay;

    // Terrain & Hindernisse
    game.world.resolve(this.pos, this.radius * 0.72);
    this.groundY = damp(this.groundY, game.world.heightAt(this.pos.x, this.pos.z), 12, dt);
    const hover = this.type === 'shooter' ? 0.35 + Math.sin(this.time * 2.2) * 0.12 : 0;
    this.pos.y = this.groundY + hover;

    // Angriffe
    if (this.type === 'shooter') {
      if (this.action === 'none' && this.stunT <= 0 && dist < this.cfg.attackRange && this.attackCdT <= 0) {
        this.action = 'windup';
        this.actionT = this.cfg.windup;
        this.attackCdT = this.cfg.attackCd;
      }
      if (this.action === 'windup') {
        this.actionT -= dt;
        if (this.actionT <= 0) {
          this.action = 'none';
          this.fireOrb(game, player);
        }
      }
    } else if (this.type !== 'boss') {
      if (this.action === 'none' && this.stunT <= 0 && dist < this.cfg.attackRange + player.radius && this.attackCdT <= 0) {
        this.action = 'windup';
        this.actionT = this.cfg.windup;
        this.attackCdT = this.cfg.attackCd;
      }
      if (this.action === 'windup') {
        this.actionT -= dt;
        if (this.actionT <= 0) {
          this.action = 'none';
          if (dist < this.cfg.attackRange + player.radius + 0.9) {
            game.player.takeDamage(this.damage, game);
            game.onEnemyMelee(this);
          }
        }
      }
    }

    this.group.position.copy(this.pos);
    this.animate(dt * Math.max(0.05, statusSpeed), dist);
  }

  private updateBoss(
    dt: number,
    player: { pos: THREE.Vector3; radius: number },
    game: Game,
    dist: number,
    nx: number,
    nz: number,
  ): void {
    if (this.action === 'slam') {
      this.actionT -= dt;
      if (this.actionT <= 0) {
        this.action = 'none';
        const d = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
        game.effects.ring(this.pos, 0xff5a3c, 1, 8, 0.55, 0.9, true);
        game.effects.burst(new THREE.Vector3(this.pos.x, this.pos.y + 0.3, this.pos.z), 0xff7a4a, 40, 12, {
          up: 0.5,
          life: 0.7,
          size: 0.22,
          gravity: 8,
        });
        game.shake(0.9);
        game.audio.bossSlam();
        if (d < 7.2) game.player.takeDamage(this.damage * 1.5, game);
      }
      return;
    }
    if (this.action === 'volley') {
      this.actionT -= dt;
      if (this.actionT <= 0) {
        this.action = 'none';
        this.volley(game, player);
      }
      return;
    }
    if (this.action === 'windup') {
      this.actionT -= dt;
      if (this.actionT <= 0) {
        this.action = 'none';
        if (dist < this.cfg.attackRange + 1.2) {
          game.player.takeDamage(this.damage, game);
          game.onEnemyMelee(this);
        }
      }
      return;
    }

    // Aktionen wählen
    if (dist < 8 && this.slamCdT <= 0) {
      this.action = 'slam';
      this.actionT = 1.0;
      this.slamCdT = 5.5;
      game.effects.telegraph(new THREE.Vector3(this.pos.x, this.pos.y, this.pos.z), 7.2, 1.0, 0xff4a3a);
      game.audio.bossSpawn();
      return;
    }
    if (dist < 32 && this.volleyCdT <= 0) {
      this.action = 'volley';
      this.actionT = 0.65;
      this.volleyCdT = 6;
      return;
    }
    if (dist < this.cfg.attackRange + player.radius && this.attackCdT <= 0) {
      this.action = 'windup';
      this.actionT = this.cfg.windup;
      this.attackCdT = this.cfg.attackCd;
      return;
    }

    // Adds beschwören
    const frac = this.hp / this.maxHp;
    if ((this.summonStage === 0 && frac < 0.66) || (this.summonStage === 1 && frac < 0.33)) {
      this.summonStage++;
      const types: EnemyType[] = ['runner', 'grunt', 'runner', 'grunt'];
      for (let i = 0; i < types.length; i++) {
        const a = (i / types.length) * TAU + Math.random();
        const rr = 3.5 + Math.random() * 2.5;
        const pos = new THREE.Vector3(this.pos.x + Math.cos(a) * rr, 0, this.pos.z + Math.sin(a) * rr);
        pos.y = game.world.heightAt(pos.x, pos.z);
        game.spawnEnemy(types[i], pos);
      }
      game.effects.ring(this.pos, 0xa855f7, 1, 6, 0.6, 0.9, true);
      game.shake(0.5);
    }
  }

  private volley(game: Game, player: { pos: THREE.Vector3 }): void {
    const origin = new THREE.Vector3(this.pos.x, this.pos.y + 3.6, this.pos.z);
    const target = new THREE.Vector3(player.pos.x, player.pos.y + 1.2, player.pos.z);
    const base = target.sub(origin).normalize();
    const count = 7;
    for (let i = 0; i < count; i++) {
      const a = (i / (count - 1) - 0.5) * 0.7;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const dir = new THREE.Vector3(base.x * c + base.z * s, base.y + 0.08, -base.x * s + base.z * c).normalize();
      game.spawnEnemyProjectile(origin, dir, this.damage * 0.8, 16, 0xff7a3c, 0.26);
    }
    game.audio.bossSlam();
    game.effects.burst(origin, 0xff7a3c, 16, 5, { up: 0.6, life: 0.5, size: 0.16 });
  }

  private fireOrb(game: Game, player: { pos: THREE.Vector3 }): void {
    const origin = new THREE.Vector3(this.pos.x, this.pos.y + 1.45, this.pos.z);
    const target = new THREE.Vector3(player.pos.x, player.pos.y + 1.1, player.pos.z);
    const dir = target.sub(origin).normalize();
    game.spawnEnemyProjectile(origin, dir, this.damage, 13, 0x7fe8ff, 0.2);
    game.effects.burst(origin, 0x7fe8ff, 8, 3, { up: 0.4, life: 0.35, size: 0.1 });
    if (this.parts.orb) {
      (this.parts.orb.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5;
    }
  }

  private animate(dt: number, dist: number): void {
    const p = this.parts;
    const t = this.time;
    const speed = this.type === 'shooter' ? 0 : this.speed;
    this.walkPhase += dt * (3 + speed * 1.2);
    const sw = Math.sin(this.walkPhase);
    const moving = dist > this.cfg.attackRange;
    const windup = this.action === 'windup' || this.action === 'slam';

    if (this.type === 'shooter') {
      if (p.orb) {
        const mat = p.orb.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = damp(mat.emissiveIntensity, 0.9 + Math.sin(t * 5) * 0.3, 6, dt);
        p.orb.position.y = 1.45 + Math.sin(t * 3.2) * 0.06;
      }
      p.visual.position.y = 0.06 + Math.sin(t * 2.2) * 0.05;
      if (p.spin) {
        p.spin.rotation.y = t * 1.6;
        p.spin.position.y = 1.45 + Math.sin(t * 1.3) * 0.08;
      }
      if (p.armL) p.armL.rotation.x = Math.sin(t * 2) * 0.12 - 0.25;
      if (p.armR) p.armR.rotation.x = -Math.sin(t * 2) * 0.12 - (this.attackCdT > this.cfg.attackCd - 0.4 ? 1.2 : 0.25);
      if (p.head) p.head.rotation.x = Math.sin(t * 1.1) * 0.06;
      return;
    }

    const amp = this.action === 'windup' ? 0.2 : moving ? 0.7 : 0.25;
    const lift = moving ? 1 : 0.4;
    if (p.legL) p.legL.rotation.x = sw * amp * 0.8;
    if (p.legR) p.legR.rotation.x = -sw * amp * 0.8;
    // Knie beugen sich in der Schwungphase
    if (p.shinL) p.shinL.rotation.x = 0.08 + Math.max(0, sw) * amp * 1.2 * lift;
    if (p.shinR) p.shinR.rotation.x = 0.08 + Math.max(0, -sw) * amp * 1.2 * lift;

    if (p.armL) {
      if (this.action === 'windup') {
        p.armL.rotation.x = lerp(p.armL.rotation.x, -1.9, dt * 14);
        p.armL.rotation.z = 0.25;
      } else {
        p.armL.rotation.x = -sw * amp * 0.7;
        p.armL.rotation.z = 0;
      }
    }
    if (p.foreL) p.foreL.rotation.x = this.action === 'windup' ? -0.9 : -0.25 - Math.max(0, sw) * 0.45 * amp;
    if (p.armR) {
      if (windup) {
        p.armR.rotation.x = lerp(p.armR.rotation.x, -2.1, dt * 14);
        p.armR.rotation.z = -0.2;
      } else if (this.action === 'volley') {
        p.armR.rotation.x = -1.2;
      } else {
        p.armR.rotation.x = sw * amp * 0.7;
        p.armR.rotation.z = 0;
      }
    }
    if (p.foreR) p.foreR.rotation.x = windup ? -1.0 : -0.25 - Math.max(0, -sw) * 0.45 * amp;

    // Rumpf: Atmen, Vorbeugen beim Ausholen, Kopf wippt
    if (p.torso) {
      const base = p.torso.userData.baseX ?? (p.torso.userData.baseX = p.torso.rotation.x);
      p.torso.rotation.x = base + (windup ? -0.25 : 0) + Math.sin(t * 2.1) * 0.025 + (moving ? 0.05 : 0);
      p.torso.rotation.y = Math.sin(this.walkPhase) * 0.08 * amp;
    }
    if (p.head) p.head.rotation.y = Math.sin(t * 0.9 + this.id) * 0.18;
    if (p.tail) {
      p.tail.rotation.y = Math.sin(t * 3.1 + this.id) * 0.35;
      p.tail.rotation.x = Math.sin(t * 2.3) * 0.1;
    }
    if (p.cape) p.cape.rotation.x = 0.12 + (moving ? 0.18 : 0.04) + Math.sin(t * 2.4) * 0.05;

    // leichte Auf-/Abbewegung
    const bob = Math.abs(Math.cos(this.walkPhase)) * 0.05 * (moving ? 1 : 0.4);
    p.visual.position.y = bob;

    if (this.type === 'brute' || this.type === 'boss') {
      p.visual.rotation.z = Math.sin(this.walkPhase) * 0.03;
    }

    // Boss-Kern pulsieren
    if (this.type === 'boss' && p.core) {
      const mat = p.core.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = 1.1 + Math.sin(t * 4) * 0.45;
    }
  }

  applySlow(amount: number, dur: number): void {
    const a = this.type === 'boss' ? amount * 0.5 : amount;
    this.slowAmt = this.slowT > 0 ? Math.max(this.slowAmt, a) : a;
    this.slowT = Math.max(this.slowT, dur);
  }

  applyStun(dur: number): void {
    this.stunT = Math.max(this.stunT, this.type === 'boss' ? dur * 0.3 : dur);
    if (this.type !== 'boss') {
      this.action = 'none';
      this.actionT = 0;
    }
  }

  applyBurn(dps: number, dur: number): void {
    this.burnDps = Math.max(this.burnT > 0 ? this.burnDps : 0, dps);
    this.burnT = Math.max(this.burnT, dur);
    if (this.burnTick <= 0) this.burnTick = 0.5;
  }

  /** Zieht den Gegner in Richtung (x, z) (Sense). */
  pull(x: number, z: number, strength: number): void {
    const dx = x - this.pos.x;
    const dz = z - this.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const k = strength / this.mass;
    this.kb.x += (dx / d) * k;
    this.kb.z += (dz / d) * k;
  }

  takeDamage(dmg: number, dirX: number, dirZ: number, knockback: number, game: Game, flash = true): void {
    if (this.dead) return;
    this.hp -= dmg;
    if (flash) this.flash = 0.14;
    if (this.type !== 'boss') {
      this.action = 'none';
      this.actionT = 0;
    }
    const kbScale = (1 / this.mass) * (this.type === 'boss' ? 0.25 : 1);
    this.kb.x += dirX * knockback * kbScale;
    this.kb.z += dirZ * knockback * kbScale;
    if (flash) game.effects.burst(new THREE.Vector3(this.pos.x, this.pos.y + this.height * 0.55, this.pos.z), this.cfg.color, 5, 4, {
      up: 0.6,
      life: 0.35,
      size: 0.12,
      dir: new THREE.Vector3(dirX, 0.25, dirZ),
      spread: 0.7,
    });
    if (this.hp <= 0) {
      this.hp = 0;
      this.die(game);
    }
  }

  private die(game: Game): void {
    this.dead = true;
    this.deadT = 0;
    const isBoss = this.type === 'boss';
    game.effects.burst(
      new THREE.Vector3(this.pos.x, this.pos.y + this.height * 0.5, this.pos.z),
      this.cfg.color,
      isBoss ? 70 : 18,
      isBoss ? 14 : 6,
      { up: 0.9, life: isBoss ? 1.1 : 0.6, size: isBoss ? 0.28 : 0.14, gravity: 8 },
    );
    game.effects.ring(this.pos, this.cfg.color, 0.4, isBoss ? 8 : 2.4, isBoss ? 0.7 : 0.4, 0.7, true);
    game.onEnemyKilled(this);
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.group);
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !mesh.userData.shared) mesh.geometry.dispose();
    });
    for (const mat of this.ownedMats) mat.dispose();
  }
}

export class EnemyManager {
  readonly list: Enemy[] = [];

  constructor(
    private scene: THREE.Scene,
    private world: World,
  ) {}

  get aliveCount(): number {
    let n = 0;
    for (const e of this.list) if (!e.dead) n++;
    return n;
  }

  spawn(type: EnemyType, pos: THREE.Vector3, wave: number): Enemy {
    const enemy = new Enemy(this.scene, type, pos, wave);
    this.list.push(enemy);
    return enemy;
  }

  update(dt: number, game: Game): void {
    const player = game.player;
    for (const e of this.list) {
      e.update(dt, { pos: player.pos, radius: 0.5 }, game, this.list);
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (e.dead && e.deadT > 0.5) {
        e.dispose(this.scene);
        this.list.splice(i, 1);
      }
    }
  }

  clear(): void {
    for (const e of this.list) e.dispose(this.scene);
    this.list.length = 0;
  }
}

/** Gewichtete Gegnerwahl je Welle. */
export function pickEnemyType(wave: number): EnemyType {
  const roll = Math.random();
  if (wave >= 4 && roll < 0.16) return 'brute';
  if (wave >= 3 && roll < 0.38) return 'shooter';
  if (wave >= 2 && roll < 0.62) return 'runner';
  return 'grunt';
}

export function enemyHeightAt(x: number, z: number): number {
  return heightAt(x, z);
}
