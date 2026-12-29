import * as THREE from 'three';
import { fxSettings } from '../core/fxSettings';

/**
 * GPU-instanced billboard particles for fire, smoke, dust and sparks (one draw call).
 *
 * Every particle carries a `heat` value: while hot it is shaded with a black-body ramp and blended
 * additively, and as it cools it turns into lit, opaque smoke. That lets a fireball burn out into
 * its own smoke instead of being a coloured ball that fades away.
 */
export interface ParticleInit {
  x: number;
  y: number;
  z?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  life: number;
  size: number;
  /** Size at the end of life. */
  sizeEnd?: number;
  /** 0 = plain smoke, 1 = orange flame, 2+ = white hot. */
  heat?: number;
  /** Exponential cooling rate per second. */
  cooling?: number;
  /** Colour once cooled down. */
  smoke?: THREE.ColorRepresentation;
  alpha?: number;
  drag?: number;
  gravity?: number;
  /** Recolours the hot phase (plasma, EMP, cryo ...). */
  tint?: THREE.Color | null;
  /** Seconds before the particle appears. */
  delay?: number;
  /** > 0 draws a streak along the velocity, used for sparks. */
  streak?: number;
  /** Share of the wind this particle picks up. */
  wind?: number;
}

const MAX = 2400;
const TEX = 256;

/** 2x2 atlas of billowing puffs. R = density, G = light from above. */
function createPuffAtlas(): THREE.DataTexture {
  const cell = TEX / 2;
  const data = new Uint8Array(TEX * TEX * 4);
  const density = new Float32Array(cell * cell);
  for (let v = 0; v < 4; v++) {
    // Billowing turbulence (folded value noise) carved out of a soft round falloff
    const grid = Float32Array.from({ length: 64 * 64 }, () => Math.random());
    const noise = (x: number, y: number) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const u = (x - xi) ** 2 * (3 - 2 * (x - xi));
      const w = (y - yi) ** 2 * (3 - 2 * (y - yi));
      const g = (i: number, j: number) => grid[((yi + j) & 63) * 64 + ((xi + i) & 63)];
      return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - w) + (g(0, 1) * (1 - u) + g(1, 1) * u) * w;
    };
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const nx = (x / (cell - 1)) * 2 - 1;
        const ny = (y / (cell - 1)) * 2 - 1;
        let turb = 0;
        let amp = 0.5;
        let f = 3.2;
        for (let o = 0; o < 4; o++) {
          turb += amp * (1 - Math.abs(noise(nx * f + 20 + o * 9, ny * f + 20 + o * 5) * 2 - 1));
          amp *= 0.52;
          f *= 2.05;
        }
        const r = Math.hypot(nx, ny);
        const body = Math.max(0, 1 - r * r);
        density[y * cell + x] = Math.max(0, Math.min(1, body * (0.35 + turb * 1.05) - (1 - body) * 0.12));
      }
    }
    const ox = (v % 2) * cell;
    const oy = Math.floor(v / 2) * cell;
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const d = density[y * cell + x];
        const above = density[Math.min(cell - 1, y + 5) * cell + x];
        const left = density[y * cell + Math.max(0, x - 4)];
        const light = 0.5 + (d - above) * 1.7 + (d - left) * 0.7 + (y / cell - 0.5) * 0.35;
        const i = ((oy + y) * TEX + ox + x) * 4;
        data[i] = d * 255;
        data[i + 1] = Math.max(0, Math.min(1, light)) * 255;
        data[i + 3] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(data, TEX, TEX);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const VERT = /* glsl */ `
  attribute vec3 iPos;
  attribute vec4 iShape;  // size, rotation, stretch, atlas cell
  attribute vec4 iSmoke;  // rgb, alpha
  attribute vec4 iTint;   // rgb, amount
  attribute vec2 iHeat;   // heat, erosion
  varying vec2 vUv;
  varying vec2 vLocal;
  varying vec4 vSmoke;
  varying vec4 vTint;
  varying vec2 vHeat;
  varying float vStreak;
  void main() {
    vec2 p = position.xy;
    vLocal = p * 2.0;
    vUv = (p + 0.5) * 0.5 + vec2(mod(iShape.w, 2.0), floor(iShape.w * 0.5)) * 0.5;
    vSmoke = iSmoke; vTint = iTint; vHeat = iHeat; vStreak = iShape.z;
    p *= iShape.x * vec2(1.0 + iShape.z, 1.0);
    float c = cos(iShape.y), s = sin(iShape.y);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
    mv.xy += p;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 ambient;
  varying vec2 vUv;
  varying vec2 vLocal;
  varying vec4 vSmoke;
  varying vec4 vTint;
  varying vec2 vHeat;
  varying float vStreak;
  vec3 blackbody(float h) {
    // Soot-red embers -> orange -> yellow -> white, bright enough for ACES to roll off
    return vec3(1.0, 0.16 + 0.55 * smoothstep(0.15, 1.5, h), 0.02 + 0.6 * smoothstep(0.9, 2.4, h))
      * (0.12 + h * h * 1.7 + h * 0.75);
  }
  void main() {
    vec4 t = texture2D(map, vUv);
    float d = t.r;
    if (vStreak > 0.0) d = pow(max(0.0, 1.0 - dot(vLocal, vLocal)), 1.5);
    float a = smoothstep(vHeat.y + 0.02, vHeat.y + 0.62, d) * vSmoke.a;
    if (a < 0.004) discard;
    float h = vHeat.x * (0.3 + d * 1.1);
    float hot = smoothstep(0.12, 0.75, h);
    vec3 fire = blackbody(h);
    float lum = dot(fire, vec3(0.45, 0.4, 0.15));
    fire = mix(fire, vTint.rgb * lum * 2.2 + max(0.0, lum - 1.1), vTint.a);
    vec3 smoke = vSmoke.rgb * ambient * (0.42 + t.g * 0.95);
    gl_FragColor = vec4(mix(smoke, fire, hot), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Premultiplied: hot fragments add light, cold ones cover what is behind them.
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - hot * 0.72));
  }
`;

export class ParticleFX {
  public readonly mesh: THREE.Mesh;
  private count = 0;

  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private shape = new Float32Array(MAX * 4);
  private smoke = new Float32Array(MAX * 4);
  private tint = new Float32Array(MAX * 4);
  private heat = new Float32Array(MAX * 2);
  /** age, life, size0, size1, heat0, cooling, alpha, drag, gravity, spin, streak, wind */
  private sim = new Float32Array(MAX * 12);

  private attrs: THREE.InstancedBufferAttribute[];
  private geo = new THREE.InstancedBufferGeometry();
  private mat: THREE.ShaderMaterial;
  private tmp = new THREE.Color();

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.attributes.position);
    const add = (name: string, arr: Float32Array, n: number) => {
      const attr = new THREE.InstancedBufferAttribute(arr, n);
      attr.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, attr);
      return attr;
    };
    this.attrs = [
      add('iPos', this.pos, 3),
      add('iShape', this.shape, 4),
      add('iSmoke', this.smoke, 4),
      add('iTint', this.tint, 4),
      add('iHeat', this.heat, 2),
    ];
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: createPuffAtlas() },
        ambient: { value: new THREE.Color(1, 1, 1) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
  }

  /** Tints smoke so it matches the current weather light. */
  public setAmbient(hex: string): void {
    (this.mat.uniforms.ambient.value as THREE.Color).set(hex);
  }

  public clear(): void {
    this.count = 0;
    this.geo.instanceCount = 0;
  }

  public emit(p: ParticleInit): void {
    if (this.count >= MAX) return;
    if (fxSettings.low && p.life > 0.15 && Math.random() < 0.5) return;
    const i = this.count++;
    this.pos.set([p.x, p.y, p.z ?? 0], i * 3);
    this.vel.set([p.vx ?? 0, p.vy ?? 0, p.vz ?? 0], i * 3);
    this.shape.set([0, (Math.random() - 0.5) * 1.3, p.streak ?? 0, Math.floor(Math.random() * 4)], i * 4);
    this.tmp.set(p.smoke ?? '#2b2724');
    this.smoke.set([this.tmp.r, this.tmp.g, this.tmp.b, 0], i * 4);
    if (p.tint) this.tint.set([p.tint.r, p.tint.g, p.tint.b, 0.86], i * 4);
    else this.tint.set([0, 0, 0, 0], i * 4);
    this.sim.set(
      [
        -(p.delay ?? 0),
        p.life,
        p.size,
        p.sizeEnd ?? p.size,
        p.heat ?? 0,
        p.cooling ?? 3,
        p.alpha ?? 0.9,
        p.drag ?? 1.5,
        p.gravity ?? 0,
        (Math.random() - 0.5) * 0.9,
        p.streak ?? 0,
        p.wind ?? 0,
      ],
      i * 12
    );
  }

  private copy(from: number, to: number): void {
    this.pos.copyWithin(to * 3, from * 3, from * 3 + 3);
    this.vel.copyWithin(to * 3, from * 3, from * 3 + 3);
    this.shape.copyWithin(to * 4, from * 4, from * 4 + 4);
    this.smoke.copyWithin(to * 4, from * 4, from * 4 + 4);
    this.tint.copyWithin(to * 4, from * 4, from * 4 + 4);
    this.sim.copyWithin(to * 12, from * 12, from * 12 + 12);
  }

  public update(dt: number, windX: number): void {
    const { pos, vel, shape, smoke, heat, sim } = this;
    // Compacts in place so draw order stays oldest-to-newest.
    let w = 0;
    for (let r = 0; r < this.count; r++) {
      if (sim[r * 12] + dt >= sim[r * 12 + 1]) continue;
      if (w !== r) this.copy(r, w);
      const s = w * 12;
      const v = w * 3;
      const q = w * 4;
      w++;
      sim[s] += dt;
      const age = sim[s];
      if (age < 0) {
        shape[q] = 0;
        smoke[q + 3] = 0;
        continue;
      }
      const t = age / sim[s + 1];
      const drag = Math.exp(-sim[s + 7] * dt);
      vel[v] = vel[v] * drag + windX * sim[s + 11] * dt;
      vel[v + 1] = vel[v + 1] * drag + sim[s + 8] * dt;
      vel[v + 2] *= drag;
      pos[v] += vel[v] * dt;
      pos[v + 1] += vel[v + 1] * dt;
      pos[v + 2] += vel[v + 2] * dt;

      const grow = 1 - (1 - t) * (1 - t) * (1 - t);
      shape[q] = sim[s + 2] + (sim[s + 3] - sim[s + 2]) * grow;
      const streak = sim[s + 10];
      if (streak > 0) {
        shape[q + 1] = Math.atan2(vel[v + 1], vel[v]);
        shape[q + 2] = Math.min(streak, Math.hypot(vel[v], vel[v + 1]) * 0.35);
      } else {
        shape[q + 1] += sim[s + 9] * dt;
      }
      heat[w * 2 - 2] = sim[s + 4] * Math.exp(-sim[s + 5] * age);
      heat[w * 2 - 1] = t * t * 0.5;
      const fadeIn = Math.min(1, age / 0.04);
      const fadeOut = t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45;
      smoke[q + 3] = sim[s + 6] * fadeIn * fadeOut;
    }
    this.count = w;
    this.geo.instanceCount = w;
    if (w > 0) for (const a of this.attrs) a.needsUpdate = true;
  }
}
