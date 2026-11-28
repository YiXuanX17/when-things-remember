import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { atmosphereConfig } from '../config/visualConfig';
import {
  BACKGROUND_LAYER,
  FOREGROUND_LAYER,
  PARTICLE_LAYER,
} from './renderLayers';

/** Single existing composer: linear scene → feathered perimeter → sRGB screen.
 * DOM typography sits above the canvas, so it never enters the blur kernel.
 * No global colour grade. Chalk tint is confined to the frosted perimeter.
 */
export const FrostedGlassShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uMaxBlur: { value: atmosphereConfig.blur.maxBlur },
    uClearRadius: { value: atmosphereConfig.blur.clearRadius },
    uFrost: { value: 1 },
    uExpand: { value: 0 },
    uGrain: { value: atmosphereConfig.grain.intensity },
    uPixelRatio: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime, uMaxBlur, uClearRadius, uFrost, uExpand, uGrain, uPixelRatio;
    varying vec2 vUv;
    vec3 linearToSrgb(vec3 c) {
      return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0/2.4)) - 0.055,
        step(vec3(0.0031308), c));
    }
    void main() {
      // Normalised axes: all four edge midpoints reach 1, corners sqrt(2).
      // Unlike shortest-axis scaling, this does not crop a circular spotlight.
      vec2 d = (vUv - 0.5) * 2.0;
      float distanceToEdge = length(d) - uExpand * 1.6;
      float mask = smoothstep(uClearRadius, 1.03, distanceToEdge) * uFrost;
      vec3 color = texture2D(tDiffuse, vUv).rgb;
      if (mask > 0.002) {
        // Vogel-disc samples avoid the grid echoes of a sparse square kernel.
        // Radius stays constant; only the feathered mask mix changes.
        vec2 stepUV = (uMaxBlur * uPixelRatio) / uResolution;
        vec3 sum = color;
        float weights = 1.0;
        for (int i = 0; i < 32; i++) {
          float r = sqrt((float(i) + 0.5) / 32.0);
          float angle = float(i) * 2.39996323;
          float w = exp(-r * r * 2.0);
          vec2 sampleUV = clamp(vUv + vec2(cos(angle), sin(angle)) * r * stepUV,
            vec2(0.0), vec2(1.0));
          sum += texture2D(tDiffuse, sampleUV).rgb * w;
          weights += w;
        }
        color = mix(color, sum / weights, mask);
        // #F0F0ED converted to linear; no tint in the clear centre.
        color = mix(color, vec3(0.871367, 0.871367, 0.846873), mask * 0.08);
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)) + uTime*0.1) * 43758.5453);
        color += (grain - 0.5) * uGrain * mask;
      }
      gl_FragColor = vec4(linearToSrgb(color), 1.0);
    }
  `,
};

export class FrostedGlassEffect {
  readonly composer: EffectComposer;
  readonly pass: ShaderPass;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.composer = new EffectComposer(renderer);
    // Composer tracks logical dimensions and DPR separately, avoiding DPR².
    this.composer.setPixelRatio(1);
    this.composer.addPass(new RenderPass(scene, camera));
    this.pass = new ShaderPass(FrostedGlassShader);
    this.pass.renderToScreen = true;
    this.composer.addPass(this.pass);
    this.pass.uniforms.uPixelRatio.value = renderer.getPixelRatio();
    this.setSize(renderer.domElement.width, renderer.domElement.height);
  }
  get frostUniform() { return this.pass.uniforms.uFrost; }
  get expandUniform() { return this.pass.uniforms.uExpand; }
  setSize(width: number, height: number) {
    this.composer.setSize(width, height);
    this.pass.uniforms.uResolution.value.set(width, height);
  }
  render(delta: number) {
    this.camera.layers.set(0);
    this.pass.uniforms.uTime.value += delta;
    this.composer.render();
  }

  /**
   * v2.9 presentation render. The existing frosted-glass shader is applied only
   * to layer 1 (background), then the audio-reactive particle layer is drawn
   * behind layer 2 (foreground object and its lights). `uFrost` controls blur
   * strength; `uExpand` pushes the feathered mask outward, so lowering it from
   * the settled entrance value (1) brings the frost back towards the centre.
   */
  renderPresentation(
    delta: number,
    frost: number,
    expand: number
  ) {
    this.pass.uniforms.uTime.value += delta;
    this.pass.uniforms.uFrost.value = frost;
    this.pass.uniforms.uExpand.value = expand;

    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = true;
    this.camera.layers.set(BACKGROUND_LAYER);
    this.composer.render();

    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.camera.layers.set(PARTICLE_LAYER);
    this.renderer.render(this.scene, this.camera);

    // The particle field never writes depth that could clip the foreground.
    this.renderer.clearDepth();
    this.camera.layers.set(FOREGROUND_LAYER);
    this.renderer.render(this.scene, this.camera);

    this.renderer.autoClear = autoClear;
    this.camera.layers.set(0);
  }
  dispose() {
    this.pass.material.dispose();
    this.composer.dispose();
  }
}
