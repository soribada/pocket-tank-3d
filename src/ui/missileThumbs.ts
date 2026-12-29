import * as THREE from 'three';
import { disposeGeometries } from '../core/dispose';
import { buildMissileModel } from '../entities/MissileModelBuilder';
import { buildRealisticPMREMEnvironment } from '../entities/TankModelBuilder';
import { TANK_SPECS, WeaponSpec } from '../entities/TankSpecs';

const W = 192;
const H = 96;
let cache: Map<string, string> | null = null;

/** Renders all 24 munitions once, so every weapon button shows the round it really fires. */
function renderAll(): Map<string, string> {
  const out = new Map<string, string>();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.5;
  const scene = new THREE.Scene();
  const env = buildRealisticPMREMEnvironment(renderer, '#c9dcea', '#fff4e0', '#3a4650');
  scene.environment = env;
  const key = new THREE.DirectionalLight('#fff6e6', 3.2);
  key.position.set(2, 5, 6);
  scene.add(key, new THREE.HemisphereLight('#ffffff', '#55626e', 1.4));
  const camera = new THREE.OrthographicCamera(-1, 1, 0.5, -0.5, 0.1, 20);
  camera.position.z = 8;

  for (const w of TANK_SPECS.flatMap((t) => t.weapons)) {
    const holder = new THREE.Group();
    const { group } = buildMissileModel(w.behavior, w.color);
    group.rotation.set(0, -0.3, 0.2);
    holder.add(group);
    const box = new THREE.Box3().setFromObject(holder);
    const size = box.getSize(new THREE.Vector3());
    const k = Math.min(1.9 / size.x, 0.94 / size.y);
    group.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-1);
    holder.scale.setScalar(k);
    scene.add(holder);
    renderer.render(scene, camera);
    out.set(w.id, renderer.domElement.toDataURL('image/png'));
    scene.remove(holder);
    disposeGeometries(holder);
  }
  env.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}

export function weaponIcon(w: WeaponSpec): string {
  cache ??= renderAll();
  return `<img class="missile-img" src="${cache.get(w.id)}" alt="" draggable="false" />`;
}
