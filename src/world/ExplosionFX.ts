import * as THREE from 'three';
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
        smoke: tint ? '#59626e' : '#1d1a19',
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
    const k = heavy ? 1.45 : 1;
    this.flash(pos, 420 * k, tint);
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

  /** One frame of trail between two positions. Rockets burn and smoke; shells leave a faint wake. */
  public trail(
    from: THREE.Vector3,
    to: THREE.Vector3,
    rocket: boolean,
    colorHex: string,
    scale: number,
    coloured: boolean
  ): void {
    const P = this.particles;
    const tint = coloured ? new THREE.Color(colorHex) : this.tintFor(colorHex);
    const dist = from.distanceTo(to);
    const steps = Math.max(1, Math.min(6, Math.round(dist / (rocket ? 0.42 : 0.8))));
    for (let i = 0; i < steps; i++) {
      const t = (i + rnd(0.3, 0.7)) / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      if (rocket) {
        P.emit({ x, y, z: 0.1, life: 0.09, size: 0.62 * scale, sizeEnd: 0.25 * scale, heat: 1.5, cooling: 4, tint, drag: 0 });
        P.emit({
          x, y, z: rnd(-0.15, 0.1), vx: rnd(-0.4, 0.4), vy: rnd(-0.3, 0.5),
          life: rnd(0.8, 1.5), size: 0.85 * scale, sizeEnd: rnd(1.5, 2.1) * scale,
          heat: 0.7, cooling: 11, smoke: '#d6d3cd', alpha: 0.5, drag: 1.5, tint, wind: 1,
        });
      } else {
        P.emit({ x, y, z: 0, life: 0.22, size: 0.3 * scale, sizeEnd: 0.08, heat: 1.7, cooling: 5, tint, drag: 0 });
        P.emit({
          x, y, z: -0.1, life: rnd(0.4, 0.7), size: 0.2 * scale, sizeEnd: 0.7 * scale,
          smoke: '#cfd3d8', alpha: 0.24, drag: 1, wind: 0.7,
        });
      }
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
