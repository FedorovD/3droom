import type { Material, Mesh, Object3D } from 'three';

export function isObjectChainVisible(obj?: Object3D | null): boolean {
  for (let current = obj; current; current = current.parent) {
    if (!current.visible) return false;
  }
  return true;
}

export function hasIgnoredAncestor(obj: Object3D | null): boolean {
  for (let current = obj; current; current = current.parent) {
    if (current.userData?.ignoreRaycast) return true;
  }
  return false;
}

function isTransparent(material: Material): boolean {
  return Boolean(material.transparent) && material.opacity < 0.85;
}

// Painting and electrical placement share this threshold. Selection and rulers
// have different glass and helper rules.
export function isTransparentWallOccluder(obj: Object3D): boolean {
  const material = (obj as Mesh).material;
  if (!material) return false;
  return Array.isArray(material) ? material.every(isTransparent) : isTransparent(material);
}
