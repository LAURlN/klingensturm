import * as THREE from 'three';
import type { Game } from './game';
import { TAU, clamp } from './math';

interface Orb {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  value: number;
  kind: 'xp' | 'heal';
  age: number;
  attract: boolean;
  phase: number;
  collectT: number;
}

export class PickupManager {
  private orbs: Orb[] = [];
  private geo = new THREE.OctahedronGeometry(0.17, 0);
  private tmpTarget = new THREE.Vector3();
  private pickupSoundCd = 0;

  constructor(private scene: THREE.Scene) {}

  spawnOrb(pos: THREE.Vector3, kind: 'xp' | 'heal', value: number): void {
    let o = this.orbs.find((x) => !x.active);
    if (!o) {
      if (this.orbs.length >= 280) o = this.orbs[0];
      else {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xffd36e,
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const mesh = new THREE.Mesh(this.geo, mat);
        mesh.visible = false;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        o = {
          active: false,
          mesh,
          mat,
          pos: new THREE.Vector3(),
          vel: new THREE.Vector3(),
          value: 0,
          kind: 'xp',
          age: 0,
          attract: false,
          phase: 0,
          collectT: 0,
        };
        this.orbs.push(o);
      }
    }
    const a = Math.random() * TAU;
    const rr = Math.random() * 0.6;
    o.active = true;
    o.kind = kind;
    o.value = value;
    o.pos.set(pos.x + Math.cos(a) * rr, pos.y + 0.9 + Math.random() * 0.5, pos.z + Math.sin(a) * rr);
    o.vel.set((Math.random() - 0.5) * 4.5, 3.5 + Math.random() * 3.5, (Math.random() - 0.5) * 4.5);
    o.age = 0;
    o.attract = false;
    o.phase = Math.random() * TAU;
    o.collectT = 0;
    o.mat.color.setHex(kind === 'xp' ? 0xffd36e : 0x7dffb0);
    o.mat.opacity = 1;
    o.mesh.scale.setScalar(kind === 'xp' ? 1 : 1.35);
    o.mesh.position.copy(o.pos);
    o.mesh.visible = true;
  }

  /** Zerstäubt einen XP-Wert in mehrere Orbs. */
  spawnXpBurst(pos: THREE.Vector3, total: number, count: number): void {
    const n = Math.max(1, Math.min(count, 10));
    const each = Math.max(1, Math.round(total / n));
    for (let i = 0; i < n; i++) this.spawnOrb(pos, 'xp', each);
  }

  update(dt: number, game: Game): void {
    const player = game.player;
    this.pickupSoundCd = Math.max(0, this.pickupSoundCd - dt);
    const tx = player.pos.x;
    const ty = player.pos.y + 1.0;
    const tz = player.pos.z;
    const magnet = player.stats.magnet;

    for (const o of this.orbs) {
      if (!o.active) continue;
      o.age += dt;

      if (o.collectT > 0) {
        o.collectT -= dt;
        const k = clamp(o.collectT / 0.15, 0, 1);
        o.mesh.scale.setScalar(k * 0.8);
        o.mat.opacity = k;
        if (o.collectT <= 0) {
          o.active = false;
          o.mesh.visible = false;
        }
        continue;
      }

      const dx = tx - o.pos.x;
      const dy = ty - o.pos.y;
      const dz = tz - o.pos.z;
      const dist = Math.hypot(dx, dy, dz) || 0.0001;

      if (!o.attract) {
        // kurzer Aufprall-Physikflug
        if (o.age < 0.4) {
          o.vel.y -= 18 * dt;
          o.pos.addScaledVector(o.vel, dt);
          const ground = game.world.heightAt(o.pos.x, o.pos.z) + 0.5;
          if (o.pos.y < ground) {
            o.pos.y = ground;
            o.vel.y = Math.abs(o.vel.y) * 0.35;
            o.vel.x *= 0.6;
            o.vel.z *= 0.6;
          }
        } else {
          const ground = game.world.heightAt(o.pos.x, o.pos.z) + 0.75;
          o.pos.y += (ground + Math.sin(o.age * 3 + o.phase) * 0.14 - o.pos.y) * Math.min(1, dt * 8);
        }
        if (o.age > 0.25 && dist < magnet * (o.kind === 'heal' ? 0.55 : 1)) {
          o.attract = true;
        }
      } else {
        const speed = 7 + (o.age - 0.25) * 26;
        const step = speed * dt;
        if (step >= dist - 0.9) {
          // einsammeln
          if (o.kind === 'xp') {
            player.gainXp(o.value);
            if (this.pickupSoundCd <= 0) {
              game.audio.pickup();
              this.pickupSoundCd = 0.045;
            }
          } else {
            game.healPlayer(player.stats.maxHp * o.value);
          }
          o.collectT = 0.15;
          o.mesh.visible = true;
          o.mesh.position.copy(o.pos);
          game.effects.burst(o.pos, o.kind === 'xp' ? 0xffd36e : 0x7dffb0, 3, 2.5, {
            up: 0.8,
            life: 0.3,
            size: 0.09,
            gravity: 0,
          });
          continue;
        }
        const inv = 1 / dist;
        o.pos.x += dx * inv * step;
        o.pos.y += dy * inv * step;
        o.pos.z += dz * inv * step;
      }

      o.mesh.position.copy(o.pos);
      o.mesh.rotation.y += dt * 2.6;
      o.mesh.rotation.x = Math.sin(o.age * 2 + o.phase) * 0.4;
      const pulse = 1 + Math.sin(o.age * 5 + o.phase) * 0.12;
      o.mesh.scale.setScalar((o.kind === 'xp' ? 1 : 1.35) * pulse);
    }
  }

  clear(): void {
    for (const o of this.orbs) {
      o.active = false;
      o.mesh.visible = false;
    }
  }
}
