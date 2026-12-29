import * as THREE from 'three';
import { WarheadVisualType } from './TankSpecs';

/**
 * Munition models, nose along +X. Each one is based on a real round (APFSDS dart, 155mm shell,
 * GMLRS rocket, Hellfire-class missile ...) and carries the weapon colour as a painted marking band.
 */
export interface MissileModel {
  group: THREE.Group;
  /** Parts that roll around the flight axis. */
  spin?: THREE.Object3D;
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

export function buildMissileModel(
  visual: WarheadVisualType | 'ice_spear',
  markHex: string
): MissileModel {
  const group = new THREE.Group();
  const mark = paint(markHex, 0.4, 0.3);
  const hot = new THREE.MeshStandardMaterial({
    color: markHex,
    emissive: markHex,
    emissiveIntensity: 1.6,
    roughness: 0.3,
  });

  if (visual === 'ice_spear') {
    const ice = new THREE.MeshPhysicalMaterial({
      color: '#d8f1ff',
      roughness: 0.08,
      metalness: 0,
      clearcoat: 1,
      emissive: '#2b8fc4',
      emissiveIntensity: 0.25,
      flatShading: true,
    });
    const main = new THREE.Mesh(new THREE.ConeGeometry(0.4, 2.3, 7), ice);
    main.rotation.z = -Math.PI / 2;
    const shardA = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.2, 6), ice);
    shardA.rotation.z = -Math.PI / 2 + 0.16;
    shardA.position.set(-0.45, 0.3, 0.1);
    const shardB = shardA.clone();
    shardB.rotation.z = -Math.PI / 2 - 0.2;
    shardB.position.set(-0.5, -0.26, -0.12);
    group.add(main, shardA, shardB);
    return { group, tailX: -1.1 };
  }

  if (visual === 'ap_shell') {
    // 120mm armour-piercing round: steel ogive, copper driving band, tracer base
    group.add(
      lathe([[-0.52, 0], [-0.52, 0.13], [-0.44, 0.155], [0.05, 0.155], ...ogive(0.05, 0.74, 0.155)], darkSteel),
      lathe([[-0.36, 0.156], [-0.35, 0.172], [-0.25, 0.172], [-0.24, 0.156]], brass),
      lathe([[-0.02, 0.157], [0.05, 0.158]], mark),
      lathe([[-0.535, 0], [-0.53, 0.08]], hot)
    );
    return { group, tailX: -0.55 };
  }

  if (visual === 'heavy_siege') {
    // 240mm HE shell: olive body, yellow HE band, boat tail, nose fuze
    group.add(
      lathe([[-0.7, 0], [-0.7, 0.19], [-0.46, 0.25], [0.12, 0.25], ...ogive(0.12, 0.8, 0.25, 0.07)], olive),
      lathe([[-0.42, 0.251], [-0.41, 0.272], [-0.28, 0.272], [-0.27, 0.251]], brass),
      lathe([[0.04, 0.253], [0.12, 0.254]], yellow),
      lathe([[-0.1, 0.253], [-0.03, 0.253]], mark),
      lathe([[0.78, 0.075], [0.86, 0.07], [0.98, 0.03], [1.0, 0]], steel)
    );
    return { group, tailX: -0.7 };
  }

  if (visual === 'drill_head') {
    // Hard-target penetrator with a rotating fluted tungsten bit
    group.add(
      lathe([[-0.62, 0], [-0.62, 0.17], [-0.5, 0.2], [0.18, 0.2], [0.24, 0.23], [0.3, 0.23]], olive),
      lathe([[-0.2, 0.202], [-0.12, 0.202]], yellow),
      lathe([[0.02, 0.202], [0.1, 0.202]], mark),
      fins(4, darkSteel, { x: -0.62, r: 0.18, span: 0.2, root: 0.34, tip: 0.16, sweep: 0.1 })
    );
    const spin = new THREE.Group();
    spin.add(lathe([[0.3, 0.22], [0.42, 0.2], [0.95, 0.03], [1.0, 0]], steel));
    for (let f = 0; f < 3; f++) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const a = t * Math.PI * 2.6 + (f / 3) * Math.PI * 2;
        const r = 0.215 * (1 - t) + 0.02;
        pts.push(new THREE.Vector3(0.32 + t * 0.62, Math.cos(a) * r, Math.sin(a) * r));
      }
      spin.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 26, 0.026, 6), darkSteel)
      );
    }
    group.add(spin);
    return { group, spin, tailX: -0.62 };
  }

  if (visual === 'bounce_disc') {
    // Skip bomb: spinning steel drum with end caps and bolted ribs
    const spin = new THREE.Group();
    const drum = lathe(
      [[-0.32, 0], [-0.32, 0.26], [-0.27, 0.32], [0.27, 0.32], [0.32, 0.26], [0.32, 0]],
      darkSteel
    );
    drum.rotation.y = Math.PI / 2;
    spin.add(drum);
    for (const z of [-0.18, 0, 0.18]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.024, 8, 28), z === 0 ? hot : steel);
      rib.position.z = z;
      spin.add(rib);
    }
    group.add(spin);
    return { group, spin, tailX: -0.3 };
  }

  if (visual === 'plasma_bolt') {
    // Railgun long-rod dart, glowing from air friction
    group.add(
      lathe([[-0.85, 0], [-0.85, 0.05], [0.55, 0.058], ...ogive(0.55, 1.0, 0.058, 0.004)], steel),
      lathe([[0.42, 0.061], [0.6, 0.06], [0.98, 0.012], [1.03, 0]], hot),
      fins(6, darkSteel, { x: -0.86, r: 0.05, span: 0.17, root: 0.36, tip: 0.1, sweep: 0.2 })
    );
    return { group, tailX: -0.85 };
  }

  // Everything below is a rocket-powered missile that shares one airframe
  const guided = visual === 'guided_fin';
  const body = guided ? black : visual === 'cryo_crystal' ? white : visual === 'rocket_pod' ? olive : white;
  const L = visual === 'rocket_pod' ? 0.95 : 0.8;
  const R = 0.14;
  group.add(
    lathe([[-L, 0.07], [-L, R * 0.96], [-L + 0.05, R], [0.42, R]], body),
    lathe([[-L - 0.11, 0.105], [-L - 0.02, 0.075], [-L, 0.07]], darkSteel),
    lathe([[-0.02, R + 0.002], [0.07, R + 0.002]], mark),
    lathe([[-L + 0.3, R + 0.002], [-L + 0.33, R + 0.002]], guided ? yellow : darkSteel)
  );

  if (guided) {
    const glass = new THREE.MeshPhysicalMaterial({
      color: '#1c2b33',
      roughness: 0.04,
      metalness: 0.4,
      clearcoat: 1,
      envMapIntensity: 2,
    });
    group.add(
      lathe([[0.42, R], [0.66, R * 0.9], [0.7, R * 0.82]], darkSteel),
      lathe(ogive(0.7, 0.84, R * 0.8, 0.002), glass)
    );
  } else if (visual === 'tesla_orb') {
    group.add(lathe([[0.42, R], [0.5, 0.085], [0.86, 0.075], [0.95, 0.03], [0.97, 0]], hot));
    for (let i = 0; i < 4; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.115 - i * 0.008, 0.02, 8, 20), brass);
      coil.rotation.y = Math.PI / 2;
      coil.position.x = 0.54 + i * 0.085;
      group.add(coil);
    }
  } else if (visual === 'graviton_core') {
    group.add(
      lathe([[0.42, R], [0.5, R * 1.25], [0.56, R * 1.25]], darkSteel),
      lathe(ogive(0.56, 0.82, R * 1.2, 0.002), new THREE.MeshPhysicalMaterial({
        color: '#020407',
        roughness: 0.02,
        metalness: 0.9,
        clearcoat: 1,
        envMapIntensity: 2.4,
      })),
      lathe([[0.5, R * 1.27], [0.55, R * 1.27]], hot)
    );
  } else if (visual === 'cryo_crystal') {
    group.add(
      lathe([[0.42, R], ...ogive(0.44, 0.92, R)], new THREE.MeshPhysicalMaterial({
        color: '#cfeefc',
        roughness: 0.32,
        clearcoat: 0.8,
        emissive: '#3aa5dc',
        emissiveIntensity: 0.22,
      }))
    );
  } else {
    group.add(
      lathe([[0.42, R], ...ogive(0.44, 0.98, R)], olive),
      lathe([[0.38, R + 0.003], [0.45, R + 0.002]], yellow)
    );
  }

  group.add(fins(4, darkSteel, { x: -L, r: R, span: 0.24, root: 0.34, tip: 0.16, sweep: 0.08, roll: Math.PI / 4 }));
  if (guided || visual === 'tesla_orb' || visual === 'graviton_core') {
    group.add(fins(4, darkSteel, { x: 0.14, r: R, span: 0.15, root: 0.24, tip: 0.07, sweep: 0.1, roll: Math.PI / 4 }));
  }
  return { group, nozzleX: -L - 0.11, tailX: -L - 0.11 };
}
