import * as THREE from 'three';
import { WeaponElement } from '../entities/WeaponStyle';
import { ParticleFX } from './ParticleFX';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Soil colours thrown up by impacts, per battlefield concept. */
export const SOIL_COLORS: Record<string, [string, string]> = {
  emerald_highlands: ['#5b4a35', '#8a7a62'],
  red_canyon: ['#7c3f26', '#b9744c'],
  volcanic_caldera: ['#231d1c', '#4a3c38'],
  arctic_glacier: ['#a9bccb', '#e6eff6'],
  sky_bridge: ['#55565a', '#94979c'],
};

/** Composes detonations, muzzle blasts and exhaust trails out of particles and one flash light. */
export class ExplosionFX {
  public readonly particles = new ParticleFX();
  /** Always in the scene (intensity 0 when idle) so shaders never recompile mid-battle. */
  private readonly light = new THREE.PointLight('#ffb469', 0, 46, 1.6);
  private soil: [string, string] = SOIL_COLORS.emerald_highlands;

  constructor(parent: THREE.Object3D) {
    this.light.position.set(0, 10, 5);
    parent.add(this.particles.mesh, this.light);
  }

  public setSoil(conceptId: string): void {
    this.soil = SOIL_COLORS[conceptId] ?? SOIL_COLORS.emerald_highlands;
  }

  public clear(): void {
    this.particles.clear();
    this.light.intensity = 0;
  }

  public update(dt: number, windLevel: number): void {
    this.particles.update(dt, windLevel * 1.4);
    this.light.intensity *= Math.exp(-9 * dt);
    if (this.light.intensity < 0.5) this.light.intensity = 0;
  }

  private flash(pos: THREE.Vector3, power: number, tint: THREE.Color | null): void {
    this.light.position.set(pos.x, pos.y + 1.6, 5);
    this.light.color.set(tint ?? '#ffb469');
    this.light.intensity = Math.max(this.light.intensity, power);
  }

  /** Warm weapon colours burn as real fire; blue/green ones (EMP, cryo, plasma) keep their hue. */
  private tintFor(colorHex: string): THREE.Color | null {
    const c = new THREE.Color(colorHex);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    return hsl.h > 0.2 && hsl.h < 0.92 && hsl.s > 0.15 ? c : null;
  }

  public explosion(pos: THREE.Vector3, radius: number, colorHex: string, onGround = true): void {
    const P = this.particles;
    const tint = this.tintFor(colorHex);
    const R = radius;
    const n = Math.min(1.6, 0.55 + R * 0.16);
    this.flash(pos, 260 + R * 260, tint);

    // Particles draw in emission order: earth first, so the fire burns in front of it
    if (onGround) this.dirt(pos, R);

    // 1. Detonation flash and a thin pressure front
    P.emit({ x: pos.x, y: pos.y + 0.3, z: 1.2, life: 0.13, size: R * 1.5, sizeEnd: R * 2.6, heat: 2.4, cooling: 9, tint, drag: 0 });

    // 2. Fireball: hot core puffs that decelerate, roll upward and cool into black smoke
    for (let i = 0; i < 46 * n; i++) {
      const a = rnd(onGround ? 0 : -Math.PI, Math.PI);
      const s = Math.sqrt(Math.random()) * R * 4.6;
      P.emit({
        x: pos.x + Math.cos(a) * R * 0.12,
        y: pos.y + Math.sin(a) * R * 0.12,
        z: rnd(-0.7, 3), // part of the fire rolls over the near side of the tank
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s * 0.85 + R * 0.6,
        vz: rnd(-1, 1) * R,
        life: rnd(0.7, 1.5) * (0.8 + R * 0.07),
        size: R * rnd(0.35, 0.6),
        sizeEnd: R * rnd(0.9, 1.5),
        heat: rnd(1.1, 2.1),
        cooling: rnd(2.2, 4),
        smoke: tint ? '#8fa0ae' : '#1d1a19',
        alpha: 0.92,
        drag: 5.2,
        gravity: 3.2,
        tint,
        wind: 0.8,
      });
    }

    // 3. Smoke column that lingers and drifts with the wind
    for (let i = 0; i < 11 * n; i++) {
      P.emit({
        x: pos.x + rnd(-0.4, 0.4) * R,
        y: pos.y + rnd(0, 0.5) * R,
        z: rnd(-1.2, 0.2),
        vx: rnd(-0.8, 0.8) * R * 0.5,
        vy: rnd(0.8, 2.4) * R * 0.75,
        life: rnd(1.7, 2.9),
        size: R * 0.45,
        sizeEnd: R * rnd(1.2, 1.9),
        heat: 0.35,
        cooling: 5,
        smoke: tint ? '#8b95a1' : i % 2 ? '#3b3632' : '#57504a',
        alpha: 0.6,
        drag: 1.3,
        gravity: 0.7,
        delay: rnd(0.3, 0.7),
        wind: 1.5,
      });
    }

    // 4. White-hot fragments
    for (let i = 0; i < 20 * n; i++) {
      const a = rnd(onGround ? 0.12 : -Math.PI, onGround ? Math.PI - 0.12 : Math.PI);
      const s = rnd(9, 26) * (0.7 + R * 0.08);
      P.emit({
        x: pos.x, y: pos.y + 0.2, z: rnd(-0.4, 1),
        vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rnd(-3, 3),
        life: rnd(0.35, 0.95), size: 0.16, sizeEnd: 0.05, heat: 2.4, cooling: 1.6,
        drag: 1.1, gravity: -20, streak: 7, tint,
      });
    }
  }

  /** Earth fountain plus the dust skirt that rolls along the ground. */
  public dirt(pos: THREE.Vector3, R: number): void {
    const P = this.particles;
    const [dark, light] = this.soil;
    const n = Math.min(1.5, 0.5 + R * 0.14);
    for (let i = 0; i < 34 * n; i++) {
      const a = Math.PI / 2 + rnd(-0.75, 0.75);
      const s = rnd(6, 17) * (0.55 + R * 0.09);
      P.emit({
        x: pos.x + rnd(-0.3, 0.3) * R, y: pos.y, z: rnd(-0.8, 1),
        vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: rnd(0.7, 1.3), size: R * 0.1, sizeEnd: R * rnd(0.2, 0.45),
        smoke: i % 3 ? dark : light, alpha: 0.88, drag: 1.2, gravity: -17,
      });
    }
    for (let i = 0; i < 12 * n; i++) {
      const dir = i % 2 ? 1 : -1;
      P.emit({
        x: pos.x + dir * R * 0.3, y: pos.y + 0.25, z: rnd(-0.6, 1.2),
        vx: dir * rnd(2, 6.5) * (0.6 + R * 0.14), vy: rnd(0.2, 1.4),
        life: rnd(1.1, 2.1), size: R * 0.28, sizeEnd: R * rnd(0.7, 1.15),
        smoke: light, alpha: 0.5, drag: 2.6, gravity: 0.3, wind: 1,
      });
    }
  }

  /** Gun blast: a forward tongue of fire, side jets from the muzzle brake, then drifting smoke. */
  public muzzleBlast(pos: THREE.Vector3, dir: THREE.Vector3, colorHex: string, heavy: boolean): void {
    const P = this.particles;
    const tint = this.tintFor(colorHex);
    const k = heavy ? 1.9 : 1.3;
    this.flash(pos, 420 * k, tint);
    // Sparks thrown ahead of the round
    for (let i = 0; i < (heavy ? 26 : 12); i++) {
      const s = rnd(14, 38) * k;
      const a = Math.atan2(dir.y, dir.x) + rnd(-0.32, 0.32);
      P.emit({
        x: pos.x, y: pos.y, z: rnd(0, 0.6), vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: rnd(0.2, 0.5), size: 0.15, sizeEnd: 0.04, heat: 2.4, cooling: 2, drag: 3, gravity: -14, streak: 7, tint,
      });
    }
    P.emit({ x: pos.x, y: pos.y, z: 0.6, life: 0.1, size: 2.4 * k, sizeEnd: 3.8 * k, heat: 3, cooling: 8, tint, drag: 0 });
    for (let i = 0; i < 12; i++) {
      const s = rnd(6, 30) * k;
      P.emit({
        x: pos.x + dir.x * 0.3, y: pos.y + dir.y * 0.3, z: rnd(-0.1, 0.4),
        vx: dir.x * s + rnd(-1.5, 1.5), vy: dir.y * s + rnd(-1.5, 1.5),
        life: rnd(0.14, 0.32), size: 0.7 * k, sizeEnd: rnd(1.1, 1.9) * k,
        heat: rnd(1.6, 2.6), cooling: 7, smoke: '#8a857d', drag: 9, tint,
      });
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const s = rnd(5, 13) * k;
        P.emit({
          x: pos.x, y: pos.y, z: 0.3,
          vx: -dir.y * side * s - dir.x * 3, vy: dir.x * side * s - dir.y * 3,
          life: rnd(0.25, 0.6), size: 0.4 * k, sizeEnd: 1.4 * k,
          heat: 1.3, cooling: 9, smoke: '#a8a298', alpha: 0.7, drag: 8, tint,
        });
      }
    }
    for (let i = 0; i < 12; i++) {
      const s = rnd(2, 10) * k;
      P.emit({
        x: pos.x + dir.x * 0.6, y: pos.y + dir.y * 0.6, z: rnd(-0.4, 0.3),
        vx: dir.x * s + rnd(-0.8, 0.8), vy: dir.y * s + rnd(-0.4, 1),
        life: rnd(0.9, 1.7), size: 0.6 * k, sizeEnd: rnd(1.8, 3) * k,
        smoke: '#b9b4aa', alpha: 0.42, drag: 3.6, gravity: 0.7, delay: 0.05, wind: 1.6,
      });
    }
  }

  /** Dust kicked up around the tank by its own gun. */
  public groundDust(x: number, y: number, heavy: boolean): void {
    const n = heavy ? 26 : 14;
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 1 : -1;
      this.particles.emit({
        x: x + dir * rnd(0.6, 2.2), y: y + 0.2, z: rnd(-1, 1.6),
        vx: dir * rnd(2, heavy ? 9 : 6), vy: rnd(0.2, 1.6),
        life: rnd(0.7, 1.5), size: 0.6, sizeEnd: rnd(1.6, heavy ? 3.4 : 2.4),
        smoke: this.soil[1], alpha: 0.42, drag: 3, gravity: 0.3, wind: 1,
      });
    }
  }

  /** One frame of an ultimate charging up at the muzzle; t runs 0..1. */
  public charge(pos: THREE.Vector3, colorHex: string, t: number): void {
    const tint = new THREE.Color(colorHex);
    for (let i = 0; i < 3; i++) {
      const a = rnd(0, Math.PI * 2);
      const r = rnd(2.4, 4.6);
      const life = rnd(0.2, 0.34);
      this.particles.emit({
        x: pos.x + Math.cos(a) * r, y: pos.y + Math.sin(a) * r, z: rnd(0, 0.8),
        vx: (-Math.cos(a) * r) / life, vy: (-Math.sin(a) * r) / life,
        life, size: 0.2, sizeEnd: 0.12, heat: 2.2, cooling: 0.6, drag: 0, streak: 6, tint,
      });
    }
    this.particles.emit({
      x: pos.x, y: pos.y, z: 0.8, life: 0.09, size: 0.6 + t * 2.4, sizeEnd: 0.4 + t * 1.8, heat: 1.4 + t, cooling: 2, drag: 0, tint,
    });
    this.flash(pos, 60 + t * 320, tint);
  }

  /** One frame of trail between two positions, styled after the weapon's element. */
  public trail(
    from: THREE.Vector3,
    to: THREE.Vector3,
    element: WeaponElement,
    rocket: boolean,
    colorHex: string,
    scale: number,
    coloured: boolean
  ): void {
    const P = this.particles;
    const tint = coloured ? new THREE.Color(colorHex) : this.tintFor(colorHex);
    const glow = tint ?? new THREE.Color(colorHex);
    const dist = from.distanceTo(to);
    const steps = Math.max(1, Math.min(6, Math.round(dist / (rocket || element === 'fire' ? 0.42 : 0.8))));
    for (let i = 0; i < steps; i++) {
      const t = (i + rnd(0.3, 0.7)) / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      if (rocket) {
        P.emit({ x, y, z: 0.1, life: 0.09, size: 0.7 * scale, sizeEnd: 0.25 * scale, heat: 1.7, cooling: 4, tint, drag: 0 });
        P.emit({
          x, y, z: rnd(-0.15, 0.1), vx: rnd(-0.4, 0.4), vy: rnd(-0.3, 0.5),
          life: rnd(0.7, 1.3), size: 0.75 * scale, sizeEnd: rnd(1.3, 1.9) * scale,
          heat: 0.7, cooling: 11, smoke: '#d6d3cd', alpha: 0.42, drag: 1.5, tint, wind: 1,
        });
      } else {
        P.emit({ x, y, z: 0, life: 0.22, size: 0.34 * scale, sizeEnd: 0.08, heat: 1.7, cooling: 5, tint, drag: 0 });
        P.emit({
          x, y, z: -0.1, life: rnd(0.4, 0.7), size: 0.2 * scale, sizeEnd: 0.7 * scale,
          smoke: '#cfd3d8', alpha: 0.24, drag: 1, wind: 0.7,
        });
      }
      const a = rnd(0, Math.PI * 2);
      const c = Math.cos(a);
      const s = Math.sin(a);
      switch (element) {
        case 'fire': // burning droplets fall away
          P.emit({
            x, y, z: 0.15, vx: c * 0.6, vy: s * 0.6, life: rnd(0.3, 0.6), size: 0.62 * scale, sizeEnd: rnd(0.5, 1) * scale,
            heat: rnd(0.9, 1.3), cooling: 2.6, smoke: '#3a3532', alpha: 0.8, drag: 1, gravity: 1, tint: coloured ? tint : null, wind: 1,
          });
          break;
        case 'ice': // glittering frost and cold vapour that sinks
          P.emit({ x: x + c * 0.3, y: y + s * 0.3, z: 0.3, vx: c, vy: s - 1, life: rnd(0.4, 0.9), size: 0.17, sizeEnd: 0.05, heat: 2, cooling: 1.2, gravity: -5, streak: 1.5, tint: glow });
          P.emit({ x, y, z: -0.2, vy: -0.6, life: rnd(0.8, 1.4), size: 0.5 * scale, sizeEnd: 1.4 * scale, smoke: '#d9f0fb', alpha: 0.32, drag: 1, gravity: -0.8, wind: 1 });
          break;
        case 'electric': // jagged sparks jump sideways
          for (let k = 0; k < 2; k++) {
            const b = rnd(0, Math.PI * 2);
            P.emit({ x, y, z: 0.4, vx: Math.cos(b) * rnd(6, 16), vy: Math.sin(b) * rnd(6, 16), life: rnd(0.08, 0.2), size: 0.15, sizeEnd: 0.05, heat: 2.4, cooling: 2, drag: 4, streak: 8, tint: glow });
          }
          break;
        case 'plasma': // thin beam that hangs in the air
          P.emit({ x, y, z: 0.1, life: 0.5, size: 0.42 * scale, sizeEnd: 0.05, heat: 1.9, cooling: 2.4, drag: 0, tint: glow });
          break;
        case 'gravity': // matter spirals inwards
          for (let k = 0; k < 2; k++) {
            const b = rnd(0, Math.PI * 2);
            const r = rnd(1.6, 2.8);
            P.emit({ x: to.x + Math.cos(b) * r, y: to.y + Math.sin(b) * r, z: 0.3, vx: -Math.cos(b) * r * 3 - Math.sin(b) * 7, vy: -Math.sin(b) * r * 3 + Math.cos(b) * 7, life: 0.3, size: 0.17, sizeEnd: 0.05, heat: 1.9, cooling: 1, drag: 0, streak: 5, tint: glow });
          }
          break;
        case 'earth': // soil and grit shaken off the tool
          P.emit({ x, y, z: 0.2, vx: c * 2, vy: s * 2, life: rnd(0.4, 0.8), size: 0.16 * scale, sizeEnd: 0.3 * scale, smoke: i % 2 ? '#6b5842' : '#9a8564', alpha: 0.8, drag: 0.8, gravity: -9 });
          break;
        case 'kinetic':
          break;
      }
    }
  }

  /** Second layer of a detonation that tells the weapon types apart. R is the blast radius. */
  public signature(element: WeaponElement, pos: THREE.Vector3, R: number, colorHex: string): void {
    const P = this.particles;
    const tint = new THREE.Color(colorHex);
    const sparks = (n: number, speed: number, life: number, streak: number, color: THREE.Color | null) => {
      for (let i = 0; i < n; i++) {
        const a = rnd(0.05, Math.PI - 0.05);
        const s = rnd(0.4, 1) * speed;
        P.emit({
          x: pos.x, y: pos.y + 0.3, z: rnd(0, 1.6), vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rnd(-2, 4),
          life: rnd(0.5, 1) * life, size: 0.2, sizeEnd: 0.05, heat: 2.5, cooling: 1.3, drag: 1.3, gravity: -19, streak, tint: color,
        });
      }
    };
    switch (element) {
      case 'kinetic':
        sparks(44, 40, 0.8, 9, null);
        break;
      case 'fire':
        sparks(22, 28, 1.5, 4, null);
        for (let i = 0; i < 20; i++) this.flame(pos.x + rnd(-0.8, 0.8) * R, pos.y + rnd(0, 0.4) * R, R * 0.32);
        break;
      case 'earth':
        this.dirt(pos, R * 1.3);
        break;
      case 'plasma':
        sparks(30, 36, 0.8, 10, tint);
        for (let i = 0; i < 26; i++) {
          P.emit({ x: pos.x + rnd(-0.25, 0.25) * R, y: pos.y + (i / 26) * R * 2.6, z: 0.8, vy: rnd(3, 9), life: rnd(0.3, 0.7), size: R * 0.34, sizeEnd: 0.1, heat: 2, cooling: 2.6, drag: 1, tint });
        }
        break;
      case 'ice':
        sparks(40, 26, 1.2, 3, tint);
        for (let i = 0; i < 24; i++) {
          const dir = i % 2 ? 1 : -1;
          P.emit({ x: pos.x, y: pos.y + 0.4, z: rnd(-0.6, 1.8), vx: dir * rnd(2, 9), vy: rnd(0, 1.4), life: rnd(1.4, 2.6), size: R * 0.3, sizeEnd: R * rnd(0.7, 1.1), smoke: '#dff3fd', alpha: 0.5, drag: 1.9, gravity: -0.2, wind: 0.7 });
        }
        break;
      case 'electric':
        sparks(56, 34, 0.6, 9, tint);
        for (let i = 0; i < 10; i++) {
          P.emit({ x: pos.x + rnd(-0.7, 0.7) * R, y: pos.y + rnd(0.2, 1) * R, z: 1.6, life: 0.12, size: R * 0.5, sizeEnd: R * 0.8, heat: 2.2, cooling: 6, drag: 0, tint, delay: rnd(0, 0.5) });
        }
        break;
      case 'gravity':
        for (let i = 0; i < 60; i++) {
          const a = (i / 60) * Math.PI * 2;
          const s = R * rnd(4, 5.4);
          P.emit({ x: pos.x + Math.cos(a) * 0.4, y: pos.y + 1.2 + Math.sin(a) * 0.4, z: 1, vx: Math.cos(a) * s - Math.sin(a) * s * 0.6, vy: Math.sin(a) * s + Math.cos(a) * s * 0.6, life: rnd(0.4, 0.75), size: 0.28, sizeEnd: 0.06, heat: 2.2, cooling: 1.4, drag: 2.6, streak: 6, tint });
        }
        break;
    }
  }

  /** Rising stem and rolling cap for the bunker-buster. */
  public mushroomCloud(pos: THREE.Vector3): void {
    const P = this.particles;
    this.explosion(pos, 7.5, '#f97316');
    this.flash(pos, 5200, null);
    for (let i = 0; i < 34; i++) {
      const h = Math.random();
      P.emit({
        x: pos.x + rnd(-0.9, 0.9), y: pos.y + h * 2, z: rnd(-1, 1),
        vx: rnd(-0.4, 0.4), vy: 4 + h * 11,
        life: rnd(1.8, 3), size: 1.5, sizeEnd: rnd(2.4, 3.4),
        heat: rnd(1, 1.9), cooling: 1.6, smoke: '#4a403a', drag: 1.25, delay: h * 0.3, wind: 0.4,
      });
    }
    for (let i = 0; i < 46; i++) {
      const a = rnd(0, Math.PI * 2);
      const r = Math.sqrt(Math.random()); // 0 = crown, 1 = rim: the crown climbs higher, giving a dome
      P.emit({
        x: pos.x + Math.cos(a) * 0.8, y: pos.y + 2.2 + rnd(0, 1), z: Math.sin(a) * 1.5,
        vx: Math.cos(a) * r * 9.5, vy: 11 + 8 * Math.sqrt(1 - r * r) + rnd(-0.7, 0.7), vz: Math.sin(a) * 3,
        life: rnd(2, 3.4), size: 1.7, sizeEnd: rnd(3, 4.8),
        heat: rnd(1.5, 2.3), cooling: 1.45, smoke: '#3f3733', drag: 1.45, delay: 0.12, wind: 0.4,
      });
    }
  }

  /** Called every frame while a fire is burning at (x, y). */
  public flame(x: number, y: number, size: number, tint: THREE.Color | null = null): void {
    this.particles.emit({
      x: x + rnd(-0.3, 0.3) * size, y: y + 0.1, z: rnd(-0.8, 1),
      vx: rnd(-0.4, 0.4), vy: rnd(1.8, 4.2) * size,
      life: rnd(0.45, 0.95), size: size * 0.75, sizeEnd: size * rnd(0.9, 1.7),
      heat: rnd(1.2, 1.9), cooling: 2.7, smoke: '#1b1918', drag: 1, gravity: 1.6, tint, wind: 1.5,
    });
  }

  /** Oily smoke from a knocked-out tank. */
  public wreckSmoke(x: number, y: number): void {
    if (Math.random() < 0.5) this.flame(x + rnd(-0.6, 0.6), y + 0.9, 1);
    this.particles.emit({
      x: x + rnd(-0.4, 0.4), y: y + 1.4, z: rnd(-0.4, 0.4),
      vx: rnd(-0.3, 0.3), vy: rnd(2.4, 4),
      life: rnd(1.6, 2.6), size: 0.9, sizeEnd: rnd(2.4, 3.6),
      heat: 0.5, cooling: 3, smoke: '#161514', alpha: 0.72, drag: 0.6, wind: 1.8,
    });
  }

  public splash(pos: THREE.Vector3, isLava: boolean): void {
    for (let i = 0; i < 44; i++) {
      const a = Math.PI / 2 + rnd(-0.6, 0.6);
      const s = rnd(5, 19);
      this.particles.emit({
        x: pos.x + rnd(-0.8, 0.8), y: pos.y, z: rnd(-1, 1.4),
        vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: rnd(0.7, 1.4), size: 0.5, sizeEnd: rnd(1, 2.1),
        heat: isLava ? 1.7 : 0, cooling: 1.1, smoke: isLava ? '#3a1d14' : '#e3f1fa',
        alpha: 0.7, drag: 0.8, gravity: -20,
      });
    }
  }
}
