import * as THREE from 'three';
import { WeaponBehavior } from './TankSpecs';

/**
 * Munition models, nose along +X: one distinct silhouette for each of the 24 weapons, themed after the
 * tank that fires it, with the weapon colour as marking or glow.
 */
export interface MissileModel {
  group: THREE.Group;
  /** Part that turns in flight, around the flight axis unless spinAxis says otherwise. */
  spin?: THREE.Object3D;
  spinAxis?: 'x' | 'z';
  /** Exhaust position on the X axis; undefined for rounds without a motor. */
  nozzleX?: number;
  /** Rear end, where the smoke trail starts. */
  tailX: number;
}

const SEG = 20;

/** Solid of revolution from [x, radius] pairs, running tail to nose. */
function lathe(profile: [number, number][], mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.LatheGeometry(
    profile.map(([x, r]) => new THREE.Vector2(Math.max(0.0001, r), x)),
    SEG
  );
  geo.rotateZ(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

/** Tangent-ogive nose from x0 (radius r) to x1 (radius tip). */
function ogive(x0: number, x1: number, r: number, tip = 0.012): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    out.push([x0 + (x1 - x0) * t, tip + (r - tip) * Math.sqrt(Math.max(0, 1 - t * t))]);
  }
  return out;
}

function fins(
  count: number,
  mat: THREE.Material,
  opt: { x: number; r: number; span: number; root: number; tip: number; sweep: number; roll?: number }
): THREE.Group {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(opt.root, 0);
  s.lineTo(opt.root - opt.sweep, opt.span);
  s.lineTo(opt.root - opt.sweep - opt.tip, opt.span);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: false });
  geo.translate(opt.x, opt.r * 0.9, -0.011);
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = (i / count) * Math.PI * 2 + (opt.roll ?? 0);
    g.add(m);
  }
  return g;
}

const paint = (color: string, roughness = 0.45, metalness = 0.35) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 1.3 });

const steel = paint('#8f98a3', 0.24, 0.95);
const darkSteel = paint('#2a2f36', 0.38, 0.85);
const brass = paint('#c08a3e', 0.26, 0.95);
const olive = paint('#4d5638', 0.52, 0.3);
const white = paint('#d9dcd8', 0.4, 0.2);
const black = paint('#17191c', 0.42, 0.4);
const yellow = paint('#d9a520', 0.45, 0.2);

const glassMat = new THREE.MeshPhysicalMaterial({
  color: '#1c2b33', roughness: 0.04, metalness: 0.4, clearcoat: 1, envMapIntensity: 2,
});
const iceMat = new THREE.MeshPhysicalMaterial({
  color: '#d8f1ff', roughness: 0.1, clearcoat: 1, emissive: '#2b8fc4', emissiveIntensity: 0.35, flatShading: true,
});
const voidMat = new THREE.MeshPhysicalMaterial({
  color: '#020407', roughness: 0.02, metalness: 0.9, clearcoat: 1, envMapIntensity: 2.4,
});

type Vec3 = [number, number, number];

function part(geo: THREE.BufferGeometry, mat: THREE.Material, pos: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 0]): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.castShadow = true;
  return m;
}

/** Painted ring around the body at x. */
const band = (x: number, w: number, r: number, mat: THREE.Material) => lathe([[x, r + 0.004], [x + w, r + 0.004]], mat);
/** Torus whose hole faces along the flight axis. */
const hoop = (x: number, r: number, tube: number, mat: THREE.Material) =>
  part(new THREE.TorusGeometry(r, tube, 8, 28), mat, [x, 0, 0], [0, Math.PI / 2, 0]);
/** Cone pointing forward. */
const spike = (x: number, r: number, len: number, mat: THREE.Material, y = 0, z = 0, tiltZ = 0, tiltY = 0, sides = 6) =>
  part(new THREE.ConeGeometry(r, len, sides), mat, [x, y, z], [0, tiltY, -Math.PI / 2 + tiltZ]);
const nozzle = (x: number, r: number) => lathe([[x - 0.12, r], [x - 0.02, r * 0.68], [x, r * 0.66]], darkSteel);

/** Places n copies around the flight axis. */
function around(n: number, make: (angle: number) => THREE.Object3D): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) g.add(make((i / n) * Math.PI * 2));
  return g;
}

function helix(x0: number, x1: number, r0: number, r1: number, turns: number, tube: number, mat: THREE.Material, phase = 0) {
  const pts: THREE.Vector3[] = [];
  const n = Math.ceil(turns * 9);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = t * Math.PI * 2 * turns + phase;
    const r = r0 + (r1 - r0) * t;
    pts.push(new THREE.Vector3(x0 + (x1 - x0) * t, Math.cos(a) * r, Math.sin(a) * r));
  }
  return part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, tube, 6), mat);
}

/** Rotating drill bit with spiral flutes. */
function drillBit(x0: number, x1: number, r: number): THREE.Group {
  const g = new THREE.Group();
  g.add(lathe([[x0, r], [x0 + 0.08, r * 0.95], [x1, 0.02], [x1 + 0.04, 0]], steel));
  for (let f = 0; f < 3; f++) g.add(helix(x0 + 0.02, x1, r, 0.02, 1.4, r * 0.13, darkSteel, (f / 3) * Math.PI * 2));
  return g;
}

/** `sub` builds what the weapon releases: bomblets, ice spears, glide bombs. */
export function buildMissileModel(behavior: WeaponBehavior, markHex: string, sub = false): MissileModel {
  const group = new THREE.Group();
  const mark = paint(markHex, 0.4, 0.3);
  const hot = new THREE.MeshStandardMaterial({
    color: markHex, emissive: markHex, emissiveIntensity: 0.75, roughness: 0.3,
  });
  const done = (tailX: number, extra: Partial<MissileModel> = {}): MissileModel => ({ group, tailX, ...extra });
  const rocket = (tailX: number, extra: Partial<MissileModel> = {}) => done(tailX, { nozzleX: tailX, ...extra });

  switch (behavior) {
    // ---- Titan: conventional tank rounds ----
    case 'standard_ap':
      // Long-rod penetrator with stabilising fins
      group.add(
        lathe([[-0.7, 0], [-0.7, 0.06], [0.35, 0.075], ...ogive(0.35, 0.85, 0.075, 0.004)], steel),
        lathe([[-0.2, 0.075], [-0.12, 0.15], [0.12, 0.15], [0.24, 0.076]], darkSteel),
        band(-0.05, 0.09, 0.15, mark),
        fins(5, mark, { x: -0.72, r: 0.06, span: 0.2, root: 0.34, tip: 0.12, sweep: 0.16 })
      );
      return done(-0.72);
    case 'spread_3':
      // Stubby brass-cased round
      group.add(
        lathe([[-0.5, 0], [-0.5, 0.19], [-0.45, 0.17], [0.02, 0.17], [0.06, 0.155]], brass),
        lathe([[0.04, 0.155], [0.12, 0.155], ...ogive(0.12, 0.6, 0.155, 0.02)], darkSteel),
        band(0.13, 0.08, 0.152, mark)
      );
      return done(-0.5);
    case 'mega_he':
      // Oversized high-explosive shell
      group.add(
        lathe([[-0.75, 0], [-0.75, 0.24], [-0.5, 0.35], [0.12, 0.35], ...ogive(0.12, 0.78, 0.35, 0.09)], olive),
        lathe([[-0.46, 0.352], [-0.44, 0.385], [-0.3, 0.385], [-0.28, 0.352]], brass),
        band(-0.14, 0.06, 0.35, yellow),
        band(-0.04, 0.12, 0.35, mark),
        lathe([[0.76, 0.1], [0.86, 0.09], [0.98, 0.035], [1, 0]], hot),
        fins(6, darkSteel, { x: -0.8, r: 0.27, span: 0.2, root: 0.32, tip: 0.18, sweep: 0.08 })
      );
      return done(-0.78);

    // ---- Mole Breaker: digging tools ----
    case 'drill_dig': {
      group.add(
        lathe([[-0.55, 0], [-0.55, 0.16], [-0.45, 0.2], [0.1, 0.2], [0.14, 0.25], [0.2, 0.25]], olive),
        band(-0.3, 0.08, 0.2, yellow),
        fins(4, darkSteel, { x: -0.56, r: 0.18, span: 0.16, root: 0.28, tip: 0.14, sweep: 0.08 })
      );
      const spin = drillBit(0.2, 0.85, 0.25);
      group.add(spin);
      return done(-0.55, { spin });
    }
    case 'quake_cascade': {
      // Three stacked boring stages, each with its own cutting teeth
      group.add(lathe([[-0.8, 0], [-0.8, 0.22], [-0.68, 0.3], [-0.42, 0.3]], darkSteel), band(-0.62, 0.12, 0.3, mark));
      const spin = new THREE.Group();
      for (const [x, r] of [[-0.42, 0.42], [-0.02, 0.32], [0.36, 0.22]]) {
        spin.add(
          lathe([[x, r], [x + 0.1, r], [x + 0.38, r * 0.62], [x + 0.4, 0]], steel),
          band(x + 0.02, 0.06, r, hot),
          around(9, (a) => {
            const y = Math.cos(a) * r;
            const z = Math.sin(a) * r;
            return spike(x + 0.13, 0.055, 0.2, yellow, y, z, 0, 0, 4);
          })
        );
      }
      spin.add(drillBit(0.72, 1.0, 0.15));
      group.add(spin);
      return done(-0.8, { spin });
    }
    case 'shockwave_push':
      // Pneumatic ram with a flat striking face
      group.add(
        lathe([[-0.7, 0], [-0.7, 0.2], [-0.6, 0.26], [0.05, 0.26], [0.1, 0.2]], olive),
        band(-0.45, 0.14, 0.26, yellow),
        lathe([[0.05, 0.13], [0.45, 0.13]], steel),
        lathe([[0.42, 0], [0.42, 0.4], [0.48, 0.46], [0.7, 0.46], [0.74, 0.42], [0.74, 0]], darkSteel),
        band(0.54, 0.09, 0.46, hot),
        around(4, (a) =>
          part(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 8), steel, [0.2, Math.cos(a) * 0.3, Math.sin(a) * 0.3], [0, 0, Math.PI / 2])
        )
      );
      return done(-0.7);

    // ---- Hydra: rocket artillery ----
    case 'twin_rocket':
      group.add(
        lathe([[-0.75, 0.05], [-0.74, 0.1], [0.3, 0.1], ...ogive(0.3, 0.8, 0.1, 0.004)], olive),
        band(0.18, 0.12, 0.1, mark),
        band(-0.35, 0.03, 0.1, yellow),
        nozzle(-0.75, 0.09),
        fins(4, mark, { x: -0.76, r: 0.1, span: 0.2, root: 0.26, tip: 0.18, sweep: 0.02, roll: Math.PI / 4 })
      );
      return rocket(-0.86);
    case 'meteor_split_5':
      if (sub) {
        group.add(
          lathe([[-0.35, 0], [-0.33, 0.12], [-0.05, 0.19], ...ogive(0, 0.42, 0.19, 0.02)], darkSteel),
          band(-0.03, 0.09, 0.19, hot),
          fins(4, mark, { x: -0.4, r: 0.12, span: 0.13, root: 0.2, tip: 0.12, sweep: 0.03 })
        );
        return rocket(-0.4);
      }
      // Bus carrying its warheads in the open around the nose
      group.add(
        lathe([[-0.85, 0.1], [-0.84, 0.18], [0.1, 0.18], [0.16, 0.12], [0.62, 0.1], [0.7, 0]], olive),
        band(-0.3, 0.1, 0.18, mark),
        nozzle(-0.85, 0.16),
        hoop(0.12, 0.3, 0.03, darkSteel),
        around(5, (a) => {
          const g = new THREE.Group();
          g.add(
            lathe([[0.02, 0], [0.04, 0.1], [0.4, 0.1], ...ogive(0.4, 0.72, 0.1, 0.01)], darkSteel),
            band(0.36, 0.06, 0.1, hot)
          );
          g.position.set(0, Math.cos(a) * 0.22, Math.sin(a) * 0.22);
          return g;
        }),
        fins(4, darkSteel, { x: -0.86, r: 0.18, span: 0.26, root: 0.36, tip: 0.18, sweep: 0.08, roll: Math.PI / 4 })
      );
      return rocket(-0.97);
    case 'napalm_burn':
      // Fuel drum strapped to a rocket motor
      group.add(
        lathe([[-0.55, 0], [-0.52, 0.2], [-0.42, 0.33], [0.42, 0.33], [0.56, 0.22], [0.62, 0]], paint('#a8adb0', 0.28, 0.8)),
        band(-0.28, 0.09, 0.34, mark),
        band(0.2, 0.09, 0.34, mark),
        band(-0.06, 0.13, 0.334, hot),
        lathe([[0.58, 0.1], [0.74, 0.08], [0.76, 0]], brass),
        lathe([[-0.85, 0.12], [-0.84, 0.15], [-0.5, 0.15]], darkSteel),
        nozzle(-0.85, 0.15),
        fins(4, darkSteel, { x: -0.86, r: 0.14, span: 0.32, root: 0.32, tip: 0.2, sweep: 0.02, roll: Math.PI / 4 })
      );
      return rocket(-0.97);

    // ---- Phantom: electromagnetic and satellite tech ----
    case 'plasma_low_wind':
      // Railgun dart between two glowing guide rails
      group.add(
        lathe([[-0.7, 0], [-0.7, 0.05], [0.35, 0.07], ...ogive(0.35, 0.95, 0.07, 0.003)], hot),
        ...[1, -1].map((s) => part(new THREE.BoxGeometry(1.0, 0.05, 0.1), black, [-0.15, s * 0.15, 0])),
        ...[-0.5, -0.15, 0.2].map((x) => hoop(x, 0.15, 0.022, steel)),
        fins(2, darkSteel, { x: -0.7, r: 0.16, span: 0.18, root: 0.36, tip: 0.06, sweep: 0.26, roll: Math.PI / 2 })
      );
      return done(-0.72);
    case 'ricochet_2': {
      // Bladed disc, seen face-on
      const spin = new THREE.Group();
      spin.add(
        part(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 32), darkSteel, [0, 0, 0], [Math.PI / 2, 0, 0]),
        part(new THREE.CylinderGeometry(0.17, 0.17, 0.17, 20), hot, [0, 0, 0], [Math.PI / 2, 0, 0]),
        part(new THREE.TorusGeometry(0.3, 0.028, 8, 32), hot, [0, 0, 0.05]),
        part(new THREE.TorusGeometry(0.42, 0.045, 8, 32), steel)
      );
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        spin.add(part(new THREE.ConeGeometry(0.09, 0.24, 4), steel, [Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0], [0, 0, a - 0.9]));
      }
      group.add(spin);
      return done(-0.45, { spin, spinAxis: 'z' });
    }
    case 'orbital_laser':
      // Targeting satellite: gold body, solar wings, dish and laser eye
      group.add(
        part(new THREE.BoxGeometry(0.6, 0.38, 0.38), paint('#b58a35', 0.3, 0.9)),
        lathe([[-0.34, 0.1], [-0.3, 0.17]], darkSteel),
        lathe([[0.3, 0.1], [0.42, 0.12], [0.56, 0.3], [0.58, 0.3]], white),
        lathe([[0.42, 0.05], [0.72, 0.035], [0.76, 0.06], [0.82, 0]], hot),
        ...[1, -1].flatMap((s) => [
          part(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6), steel, [0, s * 0.3, 0]),
          part(new THREE.BoxGeometry(0.46, 0.5, 0.03), paint('#163a66', 0.18, 0.7), [0, s * 0.64, 0]),
          ...[-0.12, 0.12].map((x) => part(new THREE.BoxGeometry(0.02, 0.5, 0.045), steel, [x, s * 0.64, 0])),
          part(new THREE.BoxGeometry(0.46, 0.02, 0.045), steel, [0, s * 0.64, 0]),
        ])
      );
      return rocket(-0.4);

    // ---- Frost Warden: cryogenics ----
    case 'cryo_slow':
      group.add(
        lathe([[-0.6, 0.06], [-0.59, 0.15], [0.18, 0.15], [0.24, 0.2], [0.28, 0.2]], white),
        band(-0.15, 0.1, 0.15, mark),
        nozzle(-0.6, 0.12),
        spike(0.6, 0.17, 0.75, iceMat),
        around(5, (a) => spike(0.42, 0.09, 0.42, iceMat, Math.cos(a) * 0.17, Math.sin(a) * 0.17, Math.cos(a) * 0.35, -Math.sin(a) * 0.35)),
        fins(4, darkSteel, { x: -0.62, r: 0.15, span: 0.18, root: 0.28, tip: 0.14, sweep: 0.06, roll: Math.PI / 4 })
      );
      return rocket(-0.72);
    case 'freeze_jitter':
      // Liquid-nitrogen vessel in a carrying cage
      group.add(
        lathe([[-0.6, 0], [-0.56, 0.16], [-0.44, 0.29], [0.34, 0.29], [0.48, 0.18], [0.52, 0.08]], white),
        band(-0.14, 0.18, 0.292, hot),
        ...[-0.42, 0.3].map((x) => hoop(x, 0.33, 0.03, darkSteel)),
        around(6, (a) =>
          part(new THREE.CylinderGeometry(0.018, 0.018, 0.74, 6), steel, [-0.06, Math.cos(a) * 0.33, Math.sin(a) * 0.33], [0, 0, Math.PI / 2])
        ),
        lathe([[0.5, 0.07], [0.68, 0.07], [0.7, 0]], brass),
        hoop(0.62, 0.13, 0.022, mark),
        around(5, (a) => spike(0.42, 0.05, 0.3, iceMat, Math.cos(a) * 0.24, Math.sin(a) * 0.24)),
        fins(4, darkSteel, { x: -0.74, r: 0.2, span: 0.24, root: 0.32, tip: 0.2, sweep: 0.04, roll: Math.PI / 4 })
      );
      return done(-0.7);
    case 'icicle_rain_3':
      if (sub) {
        group.add(
          spike(0, 0.3, 2.0, iceMat, 0, 0, 0, 0, 7),
          spike(-0.4, 0.16, 1.0, iceMat, 0.24, 0.1, 0.14),
          spike(-0.45, 0.16, 1.0, iceMat, -0.22, -0.1, -0.18)
        );
        return done(-0.95);
      }
      // Bundle of icicles held by a steel collar
      group.add(
        spike(0.3, 0.17, 1.5, iceMat, 0, 0, 0, 0, 7),
        around(6, (a) => spike(0.12, 0.12, 1.15, iceMat, Math.cos(a) * 0.24, Math.sin(a) * 0.24, Math.cos(a) * 0.1, -Math.sin(a) * 0.1)),
        lathe([[-0.72, 0.1], [-0.7, 0.2], [-0.45, 0.35], [-0.2, 0.38], [-0.18, 0.34]], darkSteel),
        band(-0.36, 0.1, 0.375, hot),
        nozzle(-0.72, 0.17)
      );
      return rocket(-0.84);

    // ---- Volt Tesla: high voltage ----
    case 'arc_homing': {
      // Plasma ball inside a copper gyroscope
      group.add(part(new THREE.SphereGeometry(0.34, 20, 16), hot));
      const spin = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        spin.add(part(new THREE.TorusGeometry(0.52, 0.05, 8, 32), brass, [0, 0, 0], [(i * Math.PI) / 3, i * 0.5, 0]));
      }
      for (const a of [0, 2.1, 4.2]) spin.add(part(new THREE.SphereGeometry(0.1, 10, 8), steel, [0, Math.cos(a) * 0.54, Math.sin(a) * 0.54]));
      group.add(spin);
      return done(-0.4, { spin });
    }
    case 'emp_seal':
      // Jammer pod bristling with antennas
      group.add(
        lathe([[-0.6, 0.05], [-0.58, 0.18], [0.2, 0.18], [0.24, 0.14], [0.34, 0.14]], black),
        lathe([[0.3, 0.06], [0.4, 0.12], [0.52, 0.38], [0.55, 0.38], [0.46, 0.1]], steel),
        lathe([[0.44, 0.04], [0.74, 0.03]], brass),
        part(new THREE.SphereGeometry(0.08, 12, 10), hot, [0.78, 0, 0]),
        ...[-0.42, -0.22, -0.02].map((x) => hoop(x, 0.2, 0.03, hot)),
        around(6, (a) => {
          const g = new THREE.Group();
          g.add(
            part(new THREE.CylinderGeometry(0.014, 0.02, 0.42, 6), steel, [-0.32, 0.36, 0], [0, 0, 0.5]),
            part(new THREE.SphereGeometry(0.038, 8, 6), hot, [-0.42, 0.55, 0])
          );
          g.rotation.x = a;
          return g;
        }),
        nozzle(-0.6, 0.14)
      );
      return rocket(-0.72);
    case 'thunder_synergy':
      // Flying lightning rod: insulator stack and trident tip
      group.add(
        lathe([[-0.8, 0.05], [-0.78, 0.13], [-0.35, 0.13], [-0.3, 0.07], [0.6, 0.05]], brass),
        ...[-0.24, -0.08, 0.08, 0.24].map((x, i) =>
          lathe([[x - 0.05, 0.07], [x - 0.02, 0.25 - i * 0.025], [x + 0.02, 0.25 - i * 0.025], [x + 0.05, 0.07]], white)
        ),
        ...[-0.16, 0, 0.16].map((x) => hoop(x, 0.13, 0.025, hot)),
        spike(0.82, 0.07, 0.5, hot),
        ...[1, -1].flatMap((s) => [
          part(new THREE.BoxGeometry(0.05, 0.24, 0.05), brass, [0.48, s * 0.12, 0]),
          spike(0.7, 0.055, 0.46, hot, s * 0.24),
        ]),
        nozzle(-0.8, 0.12),
        fins(3, hot, { x: -0.86, r: 0.12, span: 0.3, root: 0.3, tip: 0.06, sweep: 0.3 })
      );
      return rocket(-0.92);

    // ---- Goliath: heavy siege ordnance ----
    case 'siege_hop':
      // Shell on a compression spring
      group.add(
        lathe([[-0.2, 0], [-0.2, 0.26], [0.16, 0.26], ...ogive(0.16, 0.66, 0.26, 0.05)], olive),
        band(-0.02, 0.1, 0.26, mark),
        lathe([[-0.7, 0], [-0.7, 0.28], [-0.62, 0.28], [-0.62, 0]], darkSteel),
        lathe([[-0.62, 0.07], [-0.2, 0.07]], steel),
        helix(-0.62, -0.2, 0.2, 0.2, 4, 0.032, hot)
      );
      return done(-0.7);
    case 'carpet_cluster_6':
      if (sub) {
        group.add(
          part(new THREE.SphereGeometry(0.2, 16, 12), darkSteel, [0.1, 0, 0]),
          lathe([[-0.3, 0.06], [0.05, 0.17]], olive),
          band(0.05, 0.09, 0.2, mark),
          hoop(-0.34, 0.17, 0.025, darkSteel),
          fins(4, darkSteel, { x: -0.42, r: 0.05, span: 0.13, root: 0.2, tip: 0.16, sweep: 0.02 })
        );
        return done(-0.4);
      }
      // Dispenser with its bomb bay open
      group.add(
        lathe([[-0.8, 0], [-0.76, 0.14], [-0.5, 0.26], [0.45, 0.26], ...ogive(0.45, 0.9, 0.26, 0.04)], olive),
        band(0.42, 0.08, 0.26, mark),
        band(-0.52, 0.06, 0.26, yellow),
        around(4, (a) => {
          const g = new THREE.Group();
          for (const x of [-0.33, -0.03, 0.27]) {
            g.add(part(new THREE.SphereGeometry(0.12, 12, 10), darkSteel, [x, 0.29, 0]), hoopAt(x, 0.29, mark));
          }
          g.rotation.x = a + Math.PI / 4;
          return g;
        }),
        fins(4, darkSteel, { x: -0.86, r: 0.16, span: 0.32, root: 0.36, tip: 0.24, sweep: 0.06 })
      );
      return done(-0.82);
    case 'bunker_buster':
      // Giant penetrator with hazard bands and four boosters
      group.add(
        lathe([[-0.85, 0], [-0.84, 0.3], [0.2, 0.3], ...ogive(0.2, 1.0, 0.3, 0.01)], darkSteel),
        lathe([[0.62, 0.262], [0.8, 0.19], [1.02, 0]], steel),
        band(0.08, 0.1, 0.3, yellow),
        band(-0.02, 0.1, 0.3, black),
        band(-0.12, 0.1, 0.3, yellow),
        band(-0.55, 0.14, 0.3, hot),
        around(4, (a) => {
          const g = new THREE.Group();
          g.add(lathe([[-0.95, 0.07], [-0.9, 0.1], [-0.3, 0.1], ...ogive(-0.3, -0.08, 0.1, 0.01)], olive), nozzle(-0.95, 0.1));
          g.position.set(0, Math.cos(a) * 0.38, Math.sin(a) * 0.38);
          return g;
        }),
        fins(4, darkSteel, { x: -0.9, r: 0.3, span: 0.34, root: 0.4, tip: 0.2, sweep: 0.14, roll: Math.PI / 4 })
      );
      return rocket(-1.05);

    // ---- Valkyrie: smart air weapons ----
    case 'laser_dive':
      group.add(
        lathe([[-0.75, 0.05], [-0.74, 0.105], [0.42, 0.105], [0.6, 0.085]], black),
        lathe(ogive(0.6, 0.76, 0.085, 0.002), glassMat),
        band(0.5, 0.04, 0.1, hot),
        band(-0.1, 0.07, 0.105, mark),
        nozzle(-0.75, 0.09),
        fins(4, darkSteel, { x: -0.76, r: 0.105, span: 0.24, root: 0.32, tip: 0.08, sweep: 0.2, roll: Math.PI / 4 }),
        fins(4, mark, { x: 0.12, r: 0.105, span: 0.17, root: 0.24, tip: 0.04, sweep: 0.17, roll: Math.PI / 4 })
      );
      return rocket(-0.87);
    case 'blackhole_pull': {
      // Singularity core held by counter-tilted rings
      group.add(part(new THREE.SphereGeometry(0.33, 24, 18), voidMat), part(new THREE.TorusGeometry(0.37, 0.035, 8, 36), hot));
      const spin = new THREE.Group();
      spin.add(
        part(new THREE.TorusGeometry(0.52, 0.055, 8, 40), hot, [0, 0, 0], [0.9, 0.35, 0]),
        part(new THREE.TorusGeometry(0.64, 0.045, 8, 40), steel, [0, 0, 0], [-0.7, 0.8, 0])
      );
      for (const a of [0, Math.PI]) spin.add(part(new THREE.OctahedronGeometry(0.09), hot, [0, Math.cos(a) * 0.64, Math.sin(a) * 0.64]));
      group.add(spin);
      return done(-0.5, { spin });
    }
    case 'valkyrie_airstrike': {
      if (sub) {
        group.add(
          lathe([[-0.6, 0], [-0.58, 0.12], [0.3, 0.13], ...ogive(0.3, 0.72, 0.13, 0.01)], paint('#59636b', 0.4, 0.5)),
          band(0.24, 0.06, 0.13, hot),
          fins(4, darkSteel, { x: -0.66, r: 0.12, span: 0.22, root: 0.26, tip: 0.12, sweep: 0.1, roll: Math.PI / 4 }),
          fins(2, darkSteel, { x: -0.18, r: 0.13, span: 0.4, root: 0.24, tip: 0.1, sweep: 0.26 })
        );
        return done(-0.62);
      }
      // Stealth drone, banked so its delta planform shows
      const drone = new THREE.Group();
      const wing = new THREE.Shape();
      wing.moveTo(0.9, 0);
      for (const [x, y] of [[-0.45, 0.8], [-0.62, 0.74], [-0.42, 0.36], [-0.68, 0.14], [-0.5, 0], [-0.68, -0.14], [-0.42, -0.36], [-0.62, -0.74], [-0.45, -0.8]]) wing.lineTo(x, y);
      wing.closePath();
      const hull = new THREE.ExtrudeGeometry(wing, {
        depth: 0.05, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2,
      });
      drone.add(
        part(hull, paint('#2f3a42', 0.35, 0.65), [0, 0, -0.025]),
        part(new THREE.SphereGeometry(0.17, 16, 12), glassMat, [0.28, 0, 0.09]),
        ...[1, -1].flatMap((s) => [
          part(new THREE.BoxGeometry(0.62, 0.03, 0.03), hot, [0.12, s * 0.4, 0.085], [0, 0, -s * 0.535]),
          part(new THREE.CylinderGeometry(0.07, 0.09, 0.26, 10), darkSteel, [-0.52, s * 0.14, 0.08], [0, 0, Math.PI / 2]),
        ])
      );
      (drone.children[1] as THREE.Mesh).scale.set(1.7, 0.8, 0.6);
      drone.rotation.x = -0.55;
      group.add(drone);
      return rocket(-0.68);
    }
  }
}

function hoopAt(x: number, y: number, mat: THREE.Material): THREE.Mesh {
  return part(new THREE.TorusGeometry(0.122, 0.018, 6, 18), mat, [x, y, 0], [0, Math.PI / 2, 0]);
}
