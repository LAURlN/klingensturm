import * as THREE from 'three';
import { mulberry32 } from './noise';

/** Geländedaten als GPU-Textur: R = Höhe, G = Grasdichte, B = Farbvariation, A = Trockenheit. */
export interface TerrainField {
  texture: THREE.DataTexture;
  size: number; // Texel pro Seite
  extent: number; // Weltbreite in Metern
}

export const GRASS_PATCH = 58;
const GRASS_COUNT = 78000;

/**
 * Prozedurales Gras auf der GPU: ein Feld aus Halmen, das den Spieler
 * "umwickelt" (toroidales Kacheln), mit Wind, Spieler-Verdrängung und
 * Gegenlicht-Durchscheinen.
 */
export class Grass {
  readonly mesh: THREE.Mesh;
  private uniforms: {
    uTime: { value: number };
    uCenter: { value: THREE.Vector2 };
    uPlayer: { value: THREE.Vector3 };
    uField: { value: THREE.Texture };
    uFieldSize: { value: number };
    uFieldExtent: { value: number };
    uPatch: { value: number };
  };

  constructor(scene: THREE.Scene, field: TerrainField, sunDir: THREE.Vector3) {
    // ---- Halm-Geometrie (Höhe 0..1, Breite 1, wird im Shader skaliert)
    const segs = 4;
    const verts: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < segs; i++) {
      const h = i / segs;
      const w = 0.5 * Math.pow(1 - h, 0.75);
      verts.push(-w, h, 0, w, h, 0);
    }
    verts.push(0, 1, 0);
    for (let i = 0; i < segs - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const last = (segs - 1) * 2;
    idx.push(last, last + 1, segs * 2);

    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(verts.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(idx);

    const rng = mulberry32(99173);
    const off = new Float32Array(GRASS_COUNT * 4);
    const rnd = new Float32Array(GRASS_COUNT);
    for (let i = 0; i < GRASS_COUNT; i++) {
      // leichte Büschelung: Halme um zufällige Zentren streuen
      off[i * 4] = rng() * GRASS_PATCH;
      off[i * 4 + 1] = rng() * GRASS_PATCH;
      off[i * 4 + 2] = rng() * Math.PI * 2;
      off[i * 4 + 3] = 0.32 + Math.pow(rng(), 1.8) * 0.5;
      rnd[i] = rng();
    }
    geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
    geo.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 1));
    geo.instanceCount = GRASS_COUNT;

    this.uniforms = {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector2() },
      uPlayer: { value: new THREE.Vector3() },
      uField: { value: field.texture },
      uFieldSize: { value: field.size },
      uFieldExtent: { value: field.extent },
      uPatch: { value: GRASS_PATCH },
    };

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const sun = sunDir.clone().normalize();
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          attribute vec4 aOff;
          attribute float aRnd;
          uniform float uTime;
          uniform vec2 uCenter;
          uniform vec3 uPlayer;
          uniform sampler2D uField;
          uniform float uFieldSize;
          uniform float uFieldExtent;
          uniform float uPatch;
          varying vec3 vGrassCol;
          varying float vGrassTrans;
          vec4 sampleField(vec2 xz) {
            vec2 uv = (xz / uFieldExtent + 0.5) * ((uFieldSize - 1.0) / uFieldSize) + 0.5 / uFieldSize;
            return texture2D(uField, uv);
          }`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          /* glsl */ `vec3 objectNormal = normalize(vec3(sin(aOff.z) * 0.35, 1.0, cos(aOff.z) * 0.35));
          #ifdef USE_TANGENT
            vec3 objectTangent = vec3(1.0, 0.0, 0.0);
          #endif`,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          vec2 rel = mod(aOff.xy - uCenter + 0.5 * uPatch, uPatch) - 0.5 * uPatch;
          vec2 wxz = uCenter + rel;
          vec4 fld = sampleField(wxz);
          float dist = length(rel);
          float fade = 1.0 - smoothstep(uPatch * 0.3, uPatch * 0.48, dist);
          // direkt vor der Kamera ausblenden (sonst riesige Halme im Bild)
          float camD = length(wxz - cameraPosition.xz);
          fade *= smoothstep(0.6, 2.2, camD);
          float s = aOff.w * fld.g * fade;
          float h01 = position.y;

          vec3 transformed = vec3(position.x * (0.055 + 0.04 * aRnd) * (0.6 + 0.6 * s), position.y * s, 0.0);
          float ca = cos(aOff.z);
          float sa = sin(aOff.z);
          transformed.xz = vec2(ca * transformed.x - sa * transformed.z, sa * transformed.x + ca * transformed.z);

          // Wind: großräumige Böen + schnelles Flattern
          float gust = sin(uTime * 0.9 + wxz.x * 0.045 + wxz.y * 0.03) * 0.5 + 0.5;
          float wave = sin(uTime * 2.2 + wxz.x * 0.22 + wxz.y * 0.17 + aRnd * 2.0);
          float flutter = sin(uTime * 7.0 + aRnd * 30.0) * 0.08;
          vec2 bend = vec2(0.85, 0.5) * (0.12 + gust * 0.32 + wave * 0.12 + flutter);
          // vom Spieler wegdrücken
          vec2 away = wxz - uPlayer.xz;
          float pd = length(away);
          float push = 1.0 - smoothstep(0.35, 1.7, pd);
          bend += (away / max(pd, 0.001)) * push * 1.1;
          // natürliche Grundneigung je Halm
          bend += vec2(sa, ca) * 0.15 * (aRnd - 0.3);

          float k = h01 * h01;
          float bl = length(bend);
          transformed.xz += bend * k * s;
          transformed.y -= bl * bl * k * s * 0.28;

          transformed.xz += wxz;
          transformed.y += fld.r - 0.05;

          // Farbe: dunkler Ansatz, helle, warme Spitzen; folgt der Geländefarbe
          vec3 baseA = vec3(0.075, 0.14, 0.045);
          vec3 baseB = vec3(0.17, 0.29, 0.085);
          vec3 tipA = vec3(0.22, 0.38, 0.11);
          vec3 tipB = vec3(0.42, 0.50, 0.17);
          vec3 dryTip = vec3(0.55, 0.47, 0.24);
          float v = clamp(fld.b * 1.25 - 0.1 + (aRnd - 0.5) * 0.35, 0.0, 1.0);
          vec3 tip = mix(tipA, tipB, v);
          tip = mix(tip, dryTip, clamp((fld.a - 0.55) * 2.2, 0.0, 1.0) * 0.8);
          vec3 base = mix(baseA, baseB, v);
          vGrassCol = mix(base, tip, smoothstep(0.0, 1.0, h01)) * (0.85 + aRnd * 0.3);
          vec3 viewDirW = normalize(transformed - cameraPosition);
          vGrassTrans = pow(max(dot(viewDirW, vec3(${sun.x.toFixed(4)}, ${sun.y.toFixed(4)}, ${sun.z.toFixed(4)})), 0.0), 3.0) * h01 * 0.9;
          `,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          varying vec3 vGrassCol;
          varying float vGrassTrans;`,
        )
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vGrassCol, opacity );')
        .replace(
          '#include <normal_fragment_begin>',
          /* glsl */ `#include <normal_fragment_begin>
          normal = normalize( vNormal );`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `#include <emissivemap_fragment>
          totalEmissiveRadiance += vGrassCol * vec3(1.0, 0.85, 0.55) * vGrassTrans;`,
        );
    };

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    scene.add(this.mesh);
  }

  update(dt: number, center: THREE.Vector3, player: THREE.Vector3): void {
    this.uniforms.uTime.value += dt;
    this.uniforms.uCenter.value.set(center.x, center.z);
    this.uniforms.uPlayer.value.copy(player);
  }
}
