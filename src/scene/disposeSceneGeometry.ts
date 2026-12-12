import * as THREE from 'three';

/** Run after detaching editable models and tools. Mesh materials belong to their libraries. */
export function disposeSceneGeometry(scene: THREE.Scene): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  scene.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      geometries.add(obj.geometry);
    }
    if (obj instanceof THREE.Sprite) {
      if (obj.material.map) textures.add(obj.material.map);
      materials.add(obj.material);
    }
    if (obj instanceof THREE.LineSegments) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => materials.add(m));
      else materials.add(obj.material);
    }
  });

  geometries.forEach((geometry) => geometry.dispose());
  textures.forEach((texture) => texture.dispose());
  materials.forEach((material) => material.dispose());
}
