import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GlbStyleOverride, ObjectVariantSpec } from './objectCatalog';
import { getSlotPlacement } from './variantModels';
import { isLikelyStaticHosting, resolveGlbModelUrls } from '../state/customCatalog';

const gltfLoader = new GLTFLoader();

const MATERIAL_TEXTURE_KEYS = [
  'map',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'emissiveMap',
  'envMap',
  'lightMap',
  'metalnessMap',
  'normalMap',
  'roughnessMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularIntensityMap',
  'specularColorMap',
  'transmissionMap',
  'thicknessMap',
] as const;

function disposeGlbMaterial(
  mat: THREE.Material,
  disposedMaterials: Set<THREE.Material>,
  disposedTextures: Set<THREE.Texture>
): void {
  if (disposedMaterials.has(mat)) return;
  disposedMaterials.add(mat);

  const record = mat as unknown as Record<string, unknown>;
  for (const key of MATERIAL_TEXTURE_KEYS) {
    const tex = record[key];
    if (tex instanceof THREE.Texture && !disposedTextures.has(tex)) {
      disposedTextures.add(tex);
      tex.dispose();
    }
  }
  mat.dispose();
}

/**
 * Disposes only the geometries, materials, and textures owned by a loaded GLB model group.
 * Never touches shared apartment or catalog materials.
 */
export function disposeGlbModelGroup(group: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTex = new Set<THREE.Texture>();

  group.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;

    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }

    const mat = mesh.material;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        disposeGlbMaterial(m, disposedMats, disposedTex);
      }
    } else if (mat) {
      disposeGlbMaterial(mat, disposedMats, disposedTex);
    }
  });
}

function calibrateGlbMaterial(mat: THREE.Material, glbStyle?: GlbStyleOverride): void {
  if (
    mat instanceof THREE.MeshStandardMaterial ||
    mat instanceof THREE.MeshPhysicalMaterial
  ) {
    if (glbStyle) {
      if (glbStyle.colorMode === 'solid' && glbStyle.colorHex) {
        if (mat.map) {
          mat.map.dispose();
          mat.map = null;
        }
        if (mat.emissiveMap) {
          mat.emissiveMap.dispose();
          mat.emissiveMap = null;
        }
        mat.vertexColors = false;
        mat.color.set(glbStyle.colorHex);
        mat.roughness =
          typeof glbStyle.roughness === 'number' ? glbStyle.roughness : 0.56;
        mat.metalness =
          typeof glbStyle.metalness === 'number' ? glbStyle.metalness : 0.04;
        if (mat.roughnessMap) {
          mat.roughnessMap.dispose();
          mat.roughnessMap = null;
        }
        if (mat.metalnessMap) {
          mat.metalnessMap.dispose();
          mat.metalnessMap = null;
        }
        mat.needsUpdate = true;
      } else if (glbStyle.colorMode === 'tint' && glbStyle.colorHex) {
        mat.color.set(glbStyle.colorHex);
        if (typeof glbStyle.roughness === 'number') {
          mat.roughness = glbStyle.roughness;
        }
        if (typeof glbStyle.metalness === 'number') {
          mat.metalness = glbStyle.metalness;
        }
        mat.needsUpdate = true;
      } else if (glbStyle.colorMode === 'finish') {
        if (typeof glbStyle.roughness === 'number') {
          mat.roughness = glbStyle.roughness;
          if (mat.roughnessMap) {
            mat.roughnessMap.dispose();
            mat.roughnessMap = null;
          }
        }
        if (typeof glbStyle.metalness === 'number') {
          mat.metalness = glbStyle.metalness;
          if (mat.metalnessMap) {
            mat.metalnessMap.dispose();
            mat.metalnessMap = null;
          }
        }
        mat.needsUpdate = true;
      }
    }

    const isMetallic = mat.metalness >= 0.45;
    mat.envMapIntensity = isMetallic
      ? Math.min(mat.envMapIntensity, 0.85)
      : Math.min(mat.envMapIntensity, 0.36);

    if (!glbStyle && !isMetallic && !mat.roughnessMap && mat.roughness < 0.45) {
      mat.roughness = 0.58;
    }
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.anisotropy = Math.max(mat.map.anisotropy || 1, 4);
    }
  } else if (
    glbStyle &&
    glbStyle.colorHex &&
    (mat instanceof THREE.MeshBasicMaterial ||
      mat instanceof THREE.MeshLambertMaterial ||
      mat instanceof THREE.MeshPhongMaterial)
  ) {
    if (glbStyle.colorMode === 'solid') {
      if (mat.map) {
        mat.map.dispose();
        mat.map = null;
      }
      mat.vertexColors = false;
      mat.color.set(glbStyle.colorHex);
      mat.needsUpdate = true;
    } else if (glbStyle.colorMode === 'tint') {
      mat.color.set(glbStyle.colorHex);
      mat.needsUpdate = true;
    }
  }
}

function prepareLoadedGlbScene(
  sceneRoot: THREE.Object3D,
  glbStyle?: GlbStyleOverride,
  targetDimensionsM?: [number, number, number]
): THREE.Box3 {
  sceneRoot.updateMatrixWorld(true);
  sceneRoot.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => calibrateGlbMaterial(m, glbStyle));
      } else if (mesh.material) {
        calibrateGlbMaterial(mesh.material, glbStyle);
      }
    }
  });

  let box = new THREE.Box3().setFromObject(sceneRoot);
  if (targetDimensionsM && !box.isEmpty()) {
    const size = new THREE.Vector3();
    box.getSize(size);
    const [tw, th, td] = targetDimensionsM;
    const validRaw = size.x > 0.02 && size.y > 0.02 && size.z > 0.02;
    const diffRatio = validRaw
      ? Math.max(
          Math.abs(size.x - tw) / Math.max(tw, 0.05),
          Math.abs(size.y - th) / Math.max(th, 0.05),
          Math.abs(size.z - td) / Math.max(td, 0.05)
        )
      : 0;
    if (validRaw && diffRatio > 0.03) {
      sceneRoot.scale.set(
        sceneRoot.scale.x * (tw / size.x),
        sceneRoot.scale.y * (th / size.y),
        sceneRoot.scale.z * (td / size.z)
      );
      sceneRoot.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(sceneRoot);
      const center = new THREE.Vector3();
      box.getCenter(center);
      sceneRoot.position.set(
        sceneRoot.position.x - center.x,
        sceneRoot.position.y - box.min.y,
        sceneRoot.position.z - center.z
      );
      sceneRoot.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(sceneRoot);
    }
  }

  return box;
}

export interface BuiltGlbModelResult {
  group: THREE.Group;
  pivotLocal: THREE.Vector3;
}

/**
 * Loads a Furniture 3D GLB model (already scaled in meters, Y-up, X/Z centered, bottom at Y=0)
 * without Draco, without rescaling, and without extra height shifts.
 */
async function loadRawGlbScene(spec: ObjectVariantSpec): Promise<{
  sceneRoot: THREE.Group;
  localBox: THREE.Box3;
}> {
  const candidateUrls = resolveGlbModelUrls(spec);
  if (candidateUrls.length === 0) {
    throw new Error('У модели отсутствует корректный URL GLB-файла.');
  }

  let lastErr: unknown = null;
  for (const url of candidateUrls) {
    try {
      const gltf = await gltfLoader.loadAsync(url);
      const sceneRoot = gltf.scene || new THREE.Group();
      const localBox = prepareLoadedGlbScene(sceneRoot, spec.glbStyle, spec.dimensionsM);
      return { sceneRoot, localBox };
    } catch (err) {
      lastErr = err;
    }
  }

  const rawMsg = lastErr instanceof Error ? lastErr.message : String(lastErr ?? '');
  if (isLikelyStaticHosting() && !candidateUrls.some((u) => /^https?:\/\//i.test(u))) {
    throw new Error(
      'У этой старой GLB-модели сохранён относительный адрес без домена. Откройте приложение один раз в AI Studio (чтобы адрес обновился в Firebase) или задайте VITE_FURNITURE_3D_API_URL при сборке.'
    );
  }
  if (candidateUrls.some((u) => /^https?:\/\//i.test(u)) && /failed to fetch|cors|network/i.test(rawMsg)) {
    throw new Error(
      'Не удалось загрузить GLB напрямую по HTTPS (проверьте, что Tailscale Funnel работает и сервер Furniture 3D отдаёт CORS-заголовок Access-Control-Allow-Origin).'
    );
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error('Не удалось загрузить GLB-файл модели.');
}

/**
 * Loads a GLB model and positions it cleanly inside a built-in apartment editable slot,
 * preserving exact meter scale (1,1,1), Y=0 grounding, and room-facing orientation.
 */
export async function loadGlbReplacementForSlot(
  objectId: string,
  spec: ObjectVariantSpec,
  origLocalBox?: THREE.Box3
): Promise<BuiltGlbModelResult> {
  const { sceneRoot, localBox } = await loadRawGlbScene(spec);
  const placement = getSlotPlacement(objectId);

  const modelSize = new THREE.Vector3();
  if (!localBox.isEmpty()) {
    localBox.getSize(modelSize);
  }
  const targetH = spec.dimensionsM?.[1] ?? (modelSize.y > 0.01 ? modelSize.y : 0.8);
  const targetD = spec.dimensionsM?.[2] ?? (modelSize.z > 0.01 ? modelSize.z : 0.5);

  const wrapper = new THREE.Group();
  wrapper.name = `GlbVariantModel_${spec.modelId ?? spec.id}`;
  wrapper.userData.isVariantModel = true;
  wrapper.userData.isGlbModel = true;
  wrapper.add(sceneRoot);

  let posX = 0;
  let posY = 0;
  let posZ = 0;

  if (origLocalBox && !origLocalBox.isEmpty()) {
    const origCenter = new THREE.Vector3();
    origLocalBox.getCenter(origCenter);
    posX = origCenter.x;
    posZ = origCenter.z;

    if (placement.ceilingAnchored) {
      posY = origLocalBox.max.y - targetH;
    } else if (
      placement.elevatedByDefault &&
      (spec.type === 'art' ||
        spec.type === 'mirror' ||
        spec.type === 'lighting' ||
        origLocalBox.min.y > 0.15)
    ) {
      posY = origLocalBox.min.y;
    } else {
      // GLB bottom is already at Y = 0; place flush on the floor without legacy offsets
      posY = 0;
    }

    if (placement.backAnchor) {
      const frontX = Math.sin(placement.facingYaw);
      const frontZ = Math.cos(placement.facingYaw);
      if (frontZ > 0.7) {
        posZ = origLocalBox.min.z + targetD * 0.5;
      } else if (frontZ < -0.7) {
        posZ = origLocalBox.max.z - targetD * 0.5;
      } else if (frontX > 0.7) {
        posX = origLocalBox.min.x + targetD * 0.5;
      } else if (frontX < -0.7) {
        posX = origLocalBox.max.x - targetD * 0.5;
      }
    }
  }

  wrapper.position.set(posX, posY, posZ);
  // Apply only the apartment slot's canonical facing yaw; baked yawFixDeg is already inside the GLB
  wrapper.rotation.y = placement.facingYaw;
  wrapper.scale.set(1, 1, 1);

  wrapper.updateMatrix();
  wrapper.traverse((ch) => {
    ch.updateMatrix();
    ch.matrixAutoUpdate = false;
  });

  return {
    group: wrapper,
    pivotLocal: new THREE.Vector3(posX, 0, posZ),
  };
}

/**
 * Loads a standalone GLB model placed directly at local (0, 0, 0) with identity scale/rotation.
 * World position and user rotation are managed exclusively by the outer editable container.
 */
export async function loadGlbStandaloneModel(
  spec: ObjectVariantSpec
): Promise<BuiltGlbModelResult> {
  const { sceneRoot } = await loadRawGlbScene(spec);

  const wrapper = new THREE.Group();
  wrapper.name = `GlbPlacedModel_${spec.modelId ?? spec.id}`;
  wrapper.userData.isVariantModel = true;
  wrapper.userData.isGlbModel = true;
  wrapper.add(sceneRoot);

  wrapper.position.set(0, 0, 0);
  wrapper.rotation.set(0, 0, 0);
  wrapper.scale.set(1, 1, 1);

  wrapper.updateMatrix();
  wrapper.traverse((ch) => {
    ch.updateMatrix();
    ch.matrixAutoUpdate = false;
  });

  return {
    group: wrapper,
    pivotLocal: new THREE.Vector3(0, 0, 0),
  };
}
