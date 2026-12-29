import * as THREE from 'three';

/** Frees the GPU buffers of a discarded object tree. Materials stay, so shaders need no recompile. */
export function disposeGeometries(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) o.geometry.dispose();
  });
}
