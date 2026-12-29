import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TankSpec } from './TankSpecs';

const S = 512;

export interface PBRTextureBundle {
  diffuse: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
}

/** Tileable value-noise fBm, normalised to roughly 0..1. */
function fbmField(baseFreq: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(S * S);
  let amp = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const f = baseFreq << o;
    const lattice = new Float32Array(f * f);
    let h = (seed * 7919 + o * 104729) >>> 0;
    for (let i = 0; i < lattice.length; i++) {
      h = (Math.imul(h ^ (h >>> 15), 2246822519) + 3266489917) >>> 0;
      lattice[i] = (h >>> 8) / 0xffffff;
    }
    for (let y = 0; y < S; y++) {
      const fy = (y / S) * f;
      const y0 = fy | 0;
      const y1 = (y0 + 1) % f;
      let ty = fy - y0;
      ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < S; x++) {
        const fx = (x / S) * f;
        const x0 = fx | 0;
        const x1 = (x0 + 1) % f;
        let tx = fx - x0;
        tx = tx * tx * (3 - 2 * tx);
        const a = lattice[y0 * f + x0] * (1 - tx) + lattice[y0 * f + x1] * tx;
        const b = lattice[y1 * f + x0] * (1 - tx) + lattice[y1 * f + x1] * tx;
        out[y * S + x] += (a * (1 - ty) + b * ty) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

let fields: { a: Float32Array; b: Float32Array; grunge: Float32Array; fine: Float32Array } | null = null;
const cache = new Map<string, PBRTextureBundle>();

const step = (e0: number, e1: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function toTexture(data: ImageData, srgb: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  c.getContext('2d')!.putImageData(data, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Sprayed camouflage with sun-fade, chipped paint, bare steel and dust, as tileable PBR maps. */
export function createArmorTextures(
  pattern: TankSpec['camoPattern'],
  primaryHex: string,
  secondaryHex: string
): PBRTextureBundle {
  const key = `${pattern}_${primaryHex}_${secondaryHex}`;
  const hit = cache.get(key);
  if (hit) return hit;
  fields ??= {
    a: fbmField(3, 4, 11),
    b: fbmField(3, 4, 47),
    grunge: fbmField(7, 5, 83),
    fine: fbmField(64, 2, 131),
  };

  const rgb = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const base = rgb(primaryHex);
  const second = rgb(secondaryHex);
  const third =
    pattern === 'arctic' ? [236, 241, 245] : pattern === 'siege_khaki' ? [52, 44, 32] : [27, 31, 25];
  const digital = pattern === 'digital_olive';
  const solid =
    pattern === 'stealth_carbon' || pattern === 'valkyrie_aero' || pattern === 'tesla_gunmetal';
  const soft = pattern === 'industrial' ? 0.006 : 0.018;

  const diff = new ImageData(S, S);
  const bump = new ImageData(S, S);
  const rough = new ImageData(S, S);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const c = digital ? (y & ~15) * S + (x & ~15) : i;
      const g = fields.grunge[i];
      const fine = fields.fine[i];
      const m1 = step(0.52, 0.52 + (digital ? 0.001 : soft), fields.a[c]) * (solid ? 0.45 : 1);
      const m2 = solid ? 0 : step(0.585, 0.585 + (digital ? 0.001 : soft), fields.b[c]);
      const chip = step(0.665, 0.685, g + (fine - 0.5) * 0.12);
      const rim = step(0.645, 0.665, g + (fine - 0.5) * 0.12) - chip;
      const dust = step(0.42, 0.75, fields.b[(i + 77 * S + 191) % (S * S)]) * (pattern === 'arctic' ? 0.1 : 0.2);
      const shade = 0.84 + g * 0.26 + (fine - 0.5) * 0.1;
      const dustCol = [148, 132, 104];
      for (let k = 0; k < 3; k++) {
        let v = base[k] + (second[k] - base[k]) * m1;
        v += (third[k] - v) * m2;
        v *= shade;
        v += (dustCol[k] - v) * dust;
        v *= 1 - rim * 0.45;
        v += (118 + k * 5 - v) * chip * 0.75;
        diff.data[i * 4 + k] = v;
        bump.data[i * 4 + k] = 128 + (fine - 0.5) * 70 + (g - 0.5) * 26 - chip * 46;
        rough.data[i * 4 + k] = 255 * Math.min(1, 0.8 + (g - 0.5) * 0.5 + dust * 0.6 - chip * 0.38);
      }
      diff.data[i * 4 + 3] = bump.data[i * 4 + 3] = rough.data[i * 4 + 3] = 255;
    }
  }

  const bundle = {
    diffuse: toTexture(diff, true),
    bump: toTexture(bump, false),
    roughness: toTexture(rough, false),
  };
  cache.set(key, bundle);
  return bundle;
}

/** Projects UVs along each face's dominant axis so the camouflage keeps one scale on every part. */
function boxProjectUVs(geo: THREE.BufferGeometry, scale: number): void {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const ax = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2));
    const ay = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2));
    const az = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    for (let j = i; j < i + 3; j++) {
      const x = p.getX(j);
      const y = p.getY(j);
      const z = p.getZ(j);
      const [u, v] = ay >= ax && ay >= az ? [x, z] : az >= ax ? [x, y] : [z, y];
      uv[j * 2] = u * scale;
      uv[j * 2 + 1] = v * scale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Dirt thrown up from the tracks: tints vertices near the ground. */
function bakeGrime(geo: THREE.BufferGeometry, lowY: number, highY: number): void {
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = step(lowY, highY, p.getY(i));
    col[i * 3] = 0.6 + 0.4 * t;
    col[i * 3 + 1] = 0.53 + 0.47 * t;
    col[i * 3 + 2] = 0.44 + 0.56 * t;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/**
 * Collapses the static meshes of each group into one mesh per material. Groups themselves stay,
 * so turret, gun, wheels and rotors keep animating. Cuts a tank from ~200 draw calls to ~60.
 */
export function mergeStaticParts(
  root: THREE.Object3D,
  armorMat: THREE.Material,
  hullGroup: THREE.Object3D,
  mergeable: Set<THREE.Material>
): void {
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Group) groups.push(o);
  });
  for (const group of groups) {
    const buckets = new Map<THREE.Material, THREE.Mesh[]>();
    for (const child of group.children) {
      if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh) continue;
      const mat = child.material as THREE.Material;
      if (!mergeable.has(mat) || child.children.length > 0) continue;
      const list = buckets.get(mat);
      if (list) list.push(child);
      else buckets.set(mat, [child]);
    }
    for (const [mat, meshes] of buckets) {
      const parts = meshes.map((m) => {
        m.updateMatrix();
        const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        src.applyMatrix4(m.matrix);
        for (const name of Object.keys(src.attributes)) {
          if (name !== 'position' && name !== 'normal' && name !== 'uv') src.deleteAttribute(name);
        }
        src.clearGroups();
        return src;
      });
      const geo = mergeGeometries(parts);
      if (!geo) continue;
      if (mat === armorMat) {
        boxProjectUVs(geo, 0.42);
        if (group === hullGroup || group.parent === hullGroup) bakeGrime(geo, 0.1, 0.85);
        else bakeGrime(geo, -9, -8);
      }
      const merged = new THREE.Mesh(geo, mat);
      merged.castShadow = merged.receiveShadow = true;
      group.remove(...meshes);
      group.add(merged);
    }
  }
}

/** Slopes the sides of an extruded armour profile inward toward the roof and the nose. */
export function slopeArmor(
  geo: THREE.BufferGeometry,
  opt: { y0: number; y1: number; top: number; x0?: number; x1?: number; front?: number }
): THREE.BufferGeometry {
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const ty = Math.max(0, Math.min(1, (p.getY(i) - opt.y0) / (opt.y1 - opt.y0)));
    let k = 1 - (1 - opt.top) * ty;
    if (opt.x0 !== undefined && opt.x1 !== undefined && opt.front !== undefined) {
      const tx = Math.max(0, Math.min(1, (p.getX(i) - opt.x0) / (opt.x1 - opt.x0)));
      k *= 1 - (1 - opt.front) * tx;
    }
    p.setZ(i, p.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return toCreasedNormals(geo, 0.6);
}
