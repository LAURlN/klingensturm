import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** Finaler Look: Vignette, leichte Farbkorrektur, Filmkorn, Treffer-Aberration. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uHurt: { value: 0 },
    uAim: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uHurt;
    uniform float uAim;
    uniform vec2 uRes;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);

      // chromatische Aberration zum Rand hin (stärker bei Treffern)
      float ca = (0.0018 + uHurt * 0.012) * r2 * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + c * ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - c * ca).b;

      // sanfte Farbkorrektur: etwas mehr Sättigung, kühle Schatten, warme Lichter
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.12);
      col += vec3(-0.012, 0.0, 0.02) * (1.0 - smoothstep(0.0, 0.45, l));
      col += vec3(0.02, 0.008, -0.012) * smoothstep(0.5, 1.0, l);
      col = (col - 0.5) * 1.04 + 0.5;

      // Vignette (beim Zielen etwas stärker)
      float vig = smoothstep(0.85, 0.18 - uAim * 0.05, length(c * vec2(1.0, 0.85)));
      col *= mix(0.62 - uAim * 0.08, 1.0, vig);

      // roter Rand bei Treffern
      col = mix(col, vec3(0.55, 0.02, 0.02), uHurt * smoothstep(0.12, 0.6, r2 * 2.2) * 0.55);

      // Filmkorn
      float g = hash(vUv * uRes + fract(uTime * 7.13) * 100.0) - 0.5;
      col += g * 0.028;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class PostFX {
  readonly composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private hurt = 0;

  constructor(
    private renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));

    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.62, 0.55, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.onResize();
  }

  onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    (this.grade.uniforms.uRes.value as THREE.Vector2).set(w, h);
  }

  pulseHurt(amount = 1): void {
    this.hurt = Math.min(1, this.hurt + amount);
  }

  render(dt: number, aim: number): void {
    this.hurt = Math.max(0, this.hurt - dt * 2.4);
    const u = this.grade.uniforms;
    u.uTime.value += dt;
    u.uHurt.value = this.hurt;
    u.uAim.value = aim;
    this.composer.render(dt);
  }
}
