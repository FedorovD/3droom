import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
} from 'firebase/firestore/lite';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  deleteGlbFromFirebase,
  fetchGlbBufferFromUrls,
  getCachedGlbBuffer,
  hasGlbInFirebase,
  uploadGlbToFirebase,
} from './glbCloudStore';
import {
  CustomPartAxis,
  CustomPartKind,
  CustomPartMaterial,
  CustomPartSpec,
  EDITABLE_TYPE_ORDER,
  EditableObjectType,
  GlbStyleOverride,
  GlbYawFixDeg,
  ObjectVariantSpec,
  VariantBayKind,
  VariantGlassFrameStyle,
  VariantGlassZone,
  VariantHandleStyle,
  VariantLegStyle,
  VariantShapeSpec,
  VariantSilhouette,
  VariantTextureKind,
} from '../scene/objectCatalog';

const COLLECTION_NAME = 'customCatalogItems';
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const ALLOWED_TYPES = new Set<string>(EDITABLE_TYPE_ORDER);
const ALLOWED_TEXTURES = new Set<string>([
  'fabric',
  'wood',
  'stone',
  'matte',
  'art_arch',
  'art_botanic',
  'art_mono',
  'art_terracotta',
]);
const ALLOWED_SILHOUETTES = new Set<string>([
  'vitrine_cabinet',
  'sideboard_doors',
  'chest_drawers',
  'open_shelving',
  'wardrobe_tall',
  'floating_console',
  'rect_legs',
  'round_pedestal',
  'oval_glass',
  'nesting_plinth',
  'dining_upholstered',
  'lounge_armchair',
  'round_pouf',
  'straight_legs',
  'l_sectional',
  'low_modular',
  'upholstered_panel',
  'wood_frame_bed',
  'tall_winged_bed',
  'arc_floor_lamp',
  'tripod_shade',
  'linear_pendant',
  'globe_pendant',
  'wall_sconce',
  'framed_art',
  'arch_mirror',
  'round_mirror',
]);
const ALLOWED_LEG_STYLES = new Set<string>(['straight', 'tapered', 'sled', 'plinth', 'floating']);
const ALLOWED_GLASS_ZONES = new Set<string>(['none', 'top', 'left', 'right', 'full', 'center']);
const ALLOWED_HANDLE_STYLES = new Set<string>([
  'none',
  'vertical_bar',
  'horizontal_bar',
  'knob',
  'edge_pull',
]);
const ALLOWED_BAY_KINDS = new Set<string>([
  'door',
  'open_shelves',
  'drawers',
  'glass_door',
  'glass_top_door',
  'open_top_door',
]);
const ALLOWED_GLASS_FRAME_STYLES = new Set<string>(['body', 'metal', 'secondary']);
const ALLOWED_PART_KINDS = new Set<string>(['box', 'cylinder', 'torus', 'sphere', 'capsule']);
const ALLOWED_PART_AXES = new Set<string>(['x', 'y', 'z']);
const ALLOWED_PART_MATERIALS = new Set<string>([
  'primary',
  'secondary',
  'metal',
  'glass',
  'emissive',
  'dark',
]);
const SAFE_DATA_IMAGE_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const HEX_REGEX = /^#[0-9a-fA-F]{6}$/;
const MODEL_ID_REGEX = /^[a-zA-Z0-9._-]{1,120}$/;
const FIREBASE_STORAGE_URL_REGEX =
  /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[a-zA-Z0-9._-]+\/o\/[a-zA-Z0-9._%-]+\.glb\?[a-zA-Z0-9_=&-]+$/;
const SAFE_MODEL_URL_REGEX =
  /^(?:\/models\/[a-zA-Z0-9._-]+\.glb|\/api\/furniture3d\/models\/[a-zA-Z0-9._-]+\.glb|https?:\/\/[a-zA-Z0-9._:/%-]+\.glb|https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[a-zA-Z0-9._-]+\/o\/[a-zA-Z0-9._%-]+\.glb\?[a-zA-Z0-9_=&-]+)$/;
const ALLOWED_YAW_FIX = new Set<number>([-90, 0, 90, 180]);
export const FURNITURE_3D_MAX_JSON_BYTES = 15_000_000;

export type CustomCatalogStatus = 'pending' | 'synced' | 'error';

export interface CustomCatalogSpec {
  primaryHex: string;
  secondaryHex: string;
  metalHex: string;
  roughness: number;
  metalness: number;
  textureKind: VariantTextureKind;
  glassTintHex?: string;
  dimensionsM?: [number, number, number];
  shape?: VariantShapeSpec;
  parts?: CustomPartSpec[];
  modelId?: string;
  modelUrl?: string;
  glbStoredInCloud?: boolean;
  triangleCount?: number;
  fileSizeBytes?: number;
  generationTimeSec?: number;
  yawFixDeg?: GlbYawFixDeg;
  glbStyle?: GlbStyleOverride;
  subtitle: string;
}

export interface Furniture3DHealthStatus {
  configured: boolean;
  ok: boolean;
  gpu?: string;
  vramFreeMb?: number;
  backend?: string;
  busy: boolean;
  hasToken?: boolean;
  publicBaseUrl?: string;
  error?: string;
}

export interface Furniture3DGenerateResult {
  item: CustomCatalogItem;
  ok: boolean;
  error?: string;
  statusCode?: number;
  retryAfterSec?: number;
  appliedSummary?: string;
  geometryNote?: string;
}

function sanitizeCatalogParts(raw: unknown): CustomPartSpec[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const result: CustomPartSpec[] = [];
  for (const entry of raw) {
    if (result.length >= 32) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const p = entry as Record<string, unknown>;
    if (typeof p.kind !== 'string' || !ALLOWED_PART_KINDS.has(p.kind)) continue;
    if (typeof p.mat !== 'string' || !ALLOWED_PART_MATERIALS.has(p.mat)) continue;
    if (
      typeof p.x !== 'number' ||
      typeof p.y !== 'number' ||
      typeof p.z !== 'number' ||
      typeof p.sx !== 'number' ||
      typeof p.sy !== 'number' ||
      typeof p.sz !== 'number' ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !Number.isFinite(p.z) ||
      !Number.isFinite(p.sx) ||
      !Number.isFinite(p.sy) ||
      !Number.isFinite(p.sz)
    ) {
      continue;
    }
    const clean: CustomPartSpec = {
      kind: p.kind as CustomPartKind,
      x: Number(Math.max(-0.75, Math.min(0.75, p.x)).toFixed(3)),
      y: Number(Math.max(-0.1, Math.min(1.25, p.y)).toFixed(3)),
      z: Number(Math.max(-0.75, Math.min(0.75, p.z)).toFixed(3)),
      sx: Number(Math.max(0.005, Math.min(1.35, p.sx)).toFixed(3)),
      sy: Number(Math.max(0.005, Math.min(1.35, p.sy)).toFixed(3)),
      sz: Number(Math.max(0.005, Math.min(1.35, p.sz)).toFixed(3)),
      mat: p.mat as CustomPartMaterial,
    };
    if (typeof p.axis === 'string' && ALLOWED_PART_AXES.has(p.axis)) {
      clean.axis = p.axis as CustomPartAxis;
    }
    if (typeof p.colorHex === 'string' && HEX_REGEX.test(p.colorHex.trim())) {
      clean.colorHex = p.colorHex.trim().toLowerCase();
    }
    if (typeof p.rotX === 'number' && Number.isFinite(p.rotX) && Math.abs(p.rotX) >= 0.5) {
      clean.rotX = Number(Math.max(-180, Math.min(180, p.rotX)).toFixed(1));
    }
    if (typeof p.rotY === 'number' && Number.isFinite(p.rotY) && Math.abs(p.rotY) >= 0.5) {
      clean.rotY = Number(Math.max(-180, Math.min(180, p.rotY)).toFixed(1));
    }
    if (typeof p.rotZ === 'number' && Number.isFinite(p.rotZ) && Math.abs(p.rotZ) >= 0.5) {
      clean.rotZ = Number(Math.max(-180, Math.min(180, p.rotZ)).toFixed(1));
    }
    result.push(clean);
  }
  return result.length > 0 ? result : undefined;
}

export interface CustomCatalogItem {
  id: string;
  type: EditableObjectType;
  title: string;
  specsText: string;
  photos: string[];
  thumbnailUrl: string;
  /** Optional 0-based index of the user-selected frontal reference photo */
  preferredPhotoIndex?: number;
  status: CustomCatalogStatus;
  spec?: CustomCatalogSpec;
  errorMessage?: string;
  refinementNotes?: string;
  createdAt: number;
  updatedAt: number;
}

function generateCustomCatalogId(): string {
  const bytes = new Uint8Array(10);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = '';
  for (let i = 0; i < bytes.length; i++) {
    suffix += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return `cust_${suffix}`;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Файл не является корректным изображением.'));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function renderContainedJpeg(img: HTMLImageElement, maxSide: number, quality: number): string {
  const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен.');
  ctx.fillStyle = '#1c1f1e';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

function renderCoverThumbnailJpeg(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  quality: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен.');
  ctx.fillStyle = '#1b1e1d';
  ctx.fillRect(0, 0, targetW, targetH);

  const srcAspect = img.width / Math.max(1, img.height);
  const dstAspect = targetW / targetH;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (srcAspect > dstAspect) {
    sw = img.height * dstAspect;
    sx = (img.width - sw) * 0.5;
  } else {
    sh = img.width / dstAspect;
    sy = (img.height - sh) * 0.5;
  }

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/jpeg', quality);
}

export interface CompressedPhotoResult {
  photoDataUrl: string;
  thumbnailDataUrl: string;
}

/**
 * Compresses an uploaded photo into both an analysis JPEG (<= 640px, ~30–60KB)
 * and a crisp 240x162 mini-photo thumbnail (~10–16KB) that fits comfortably inside Firestore.
 */
export async function compressCatalogPhoto(file: File): Promise<CompressedPhotoResult> {
  const img = await loadImageFromFile(file);
  let photoDataUrl = renderContainedJpeg(img, 640, 0.72);
  if (photoDataUrl.length > 210_000) {
    photoDataUrl = renderContainedJpeg(img, 512, 0.62);
  }
  const thumbnailDataUrl = renderCoverThumbnailJpeg(img, 240, 162, 0.78);
  return { photoDataUrl, thumbnailDataUrl };
}

export async function generateThumbnailFromDataUrl(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        resolve(renderCoverThumbnailJpeg(img, 240, 162, 0.78));
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error('Не удалось создать миниатюру.'));
    img.src = dataUrl;
  });
}

function sanitizeFirestoreItem(raw: Record<string, unknown>): CustomCatalogItem | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const type = typeof raw.type === 'string' ? raw.type : '';
  const title = typeof raw.title === 'string' ? raw.title : '';
  const specsText = typeof raw.specsText === 'string' ? raw.specsText : '';
  const thumbnailUrl = typeof raw.thumbnailUrl === 'string' ? raw.thumbnailUrl : '';
  const status = raw.status;

  if (!/^cust_[a-zA-Z0-9]{3,27}$/.test(id)) return null;
  if (!ALLOWED_TYPES.has(type)) return null;
  if (!title || title.length > 80) return null;
  if (!SAFE_DATA_IMAGE_REGEX.test(thumbnailUrl)) return null;
  if (status !== 'pending' && status !== 'synced' && status !== 'error') return null;

  const rawPhotos = Array.isArray(raw.photos) ? raw.photos : [];
  const photos = rawPhotos.filter(
    (p): p is string => typeof p === 'string' && SAFE_DATA_IMAGE_REGEX.test(p)
  );
  if (photos.length === 0) return null;

  let spec: CustomCatalogSpec | undefined;
  if (raw.spec && typeof raw.spec === 'object') {
    const s = raw.spec as Record<string, unknown>;
    if (
      typeof s.primaryHex === 'string' &&
      HEX_REGEX.test(s.primaryHex) &&
      typeof s.secondaryHex === 'string' &&
      HEX_REGEX.test(s.secondaryHex) &&
      typeof s.metalHex === 'string' &&
      HEX_REGEX.test(s.metalHex) &&
      typeof s.roughness === 'number' &&
      typeof s.metalness === 'number' &&
      typeof s.textureKind === 'string' &&
      ALLOWED_TEXTURES.has(s.textureKind)
    ) {
      const rawDims = Array.isArray(s.dimensionsM) ? s.dimensionsM : null;
      const dims: [number, number, number] | undefined =
        rawDims &&
        rawDims.length === 3 &&
        rawDims.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0.04)
          ? [rawDims[0] as number, rawDims[1] as number, rawDims[2] as number]
          : undefined;
      const glassTintHex =
        typeof s.glassTintHex === 'string' && HEX_REGEX.test(s.glassTintHex)
          ? s.glassTintHex
          : undefined;

      let shape: VariantShapeSpec | undefined;
      if (s.shape && typeof s.shape === 'object') {
        const sh = s.shape as Record<string, unknown>;
        if (
          typeof sh.silhouette === 'string' &&
          ALLOWED_SILHOUETTES.has(sh.silhouette) &&
          typeof sh.columns === 'number' &&
          typeof sh.rows === 'number' &&
          typeof sh.legStyle === 'string' &&
          ALLOWED_LEG_STYLES.has(sh.legStyle) &&
          typeof sh.legHeightM === 'number' &&
          typeof sh.glassZone === 'string' &&
          ALLOWED_GLASS_ZONES.has(sh.glassZone) &&
          typeof sh.hasFluting === 'boolean' &&
          typeof sh.hasTopContrast === 'boolean' &&
          typeof sh.handleStyle === 'string' &&
          ALLOWED_HANDLE_STYLES.has(sh.handleStyle) &&
          typeof sh.hasBacklight === 'boolean'
        ) {
          const cleanedBays = Array.isArray(sh.bays)
            ? sh.bays
                .filter((b): b is VariantBayKind => typeof b === 'string' && ALLOWED_BAY_KINDS.has(b))
                .slice(0, 4)
            : [];
          const glassFrameStyle =
            typeof sh.glassFrameStyle === 'string' && ALLOWED_GLASS_FRAME_STYLES.has(sh.glassFrameStyle)
              ? (sh.glassFrameStyle as VariantGlassFrameStyle)
              : undefined;
          const upperSectionRatio =
            typeof sh.upperSectionRatio === 'number' &&
            Number.isFinite(sh.upperSectionRatio) &&
            sh.upperSectionRatio >= 0.25 &&
            sh.upperSectionRatio <= 0.75
              ? Number(sh.upperSectionRatio.toFixed(2))
              : undefined;
          shape = {
            silhouette: sh.silhouette as VariantSilhouette,
            columns: Math.max(1, Math.min(4, Math.round(sh.columns))),
            rows: Math.max(1, Math.min(4, Math.round(sh.rows))),
            legStyle: sh.legStyle as VariantLegStyle,
            legHeightM: Math.max(0, Math.min(0.75, sh.legHeightM)),
            glassZone: sh.glassZone as VariantGlassZone,
            hasFluting: sh.hasFluting,
            hasTopContrast: sh.hasTopContrast,
            handleStyle: sh.handleStyle as VariantHandleStyle,
            hasBacklight: sh.hasBacklight,
            ...(cleanedBays.length > 0 ? { bays: cleanedBays } : {}),
            ...(glassFrameStyle ? { glassFrameStyle } : {}),
            ...(upperSectionRatio !== undefined ? { upperSectionRatio } : {}),
          };
        }
      }

      const parts = sanitizeCatalogParts(s.parts);
      const modelId =
        typeof s.modelId === 'string' && MODEL_ID_REGEX.test(s.modelId.trim())
          ? s.modelId.trim()
          : undefined;
      const modelUrl =
        typeof s.modelUrl === 'string' &&
        s.modelUrl.trim().length <= 600 &&
        SAFE_MODEL_URL_REGEX.test(s.modelUrl.trim())
          ? s.modelUrl.trim()
          : undefined;
      const glbStoredInCloud =
        typeof s.glbStoredInCloud === 'boolean' ? s.glbStoredInCloud : undefined;
      const triangleCount =
        typeof s.triangleCount === 'number' &&
        Number.isFinite(s.triangleCount) &&
        s.triangleCount >= 0 &&
        s.triangleCount <= 2_000_000
          ? Math.round(s.triangleCount)
          : undefined;
      const fileSizeBytes =
        typeof s.fileSizeBytes === 'number' &&
        Number.isFinite(s.fileSizeBytes) &&
        s.fileSizeBytes >= 0 &&
        s.fileSizeBytes <= 150_000_000
          ? Math.round(s.fileSizeBytes)
          : undefined;
      const generationTimeSec =
        typeof s.generationTimeSec === 'number' &&
        Number.isFinite(s.generationTimeSec) &&
        s.generationTimeSec >= 0 &&
        s.generationTimeSec <= 3600
          ? Number(s.generationTimeSec.toFixed(2))
          : undefined;
      const yawFixDeg =
        typeof s.yawFixDeg === 'number' && ALLOWED_YAW_FIX.has(s.yawFixDeg)
          ? (s.yawFixDeg as GlbYawFixDeg)
          : undefined;
      let glbStyle: GlbStyleOverride | undefined;
      if (s.glbStyle && typeof s.glbStyle === 'object') {
        const st = s.glbStyle as Record<string, unknown>;
        const mode = st.colorMode;
        if (mode === 'solid' || mode === 'tint' || mode === 'finish') {
          const cHex =
            typeof st.colorHex === 'string' && HEX_REGEX.test(st.colorHex)
              ? st.colorHex.toLowerCase()
              : undefined;
          const rVal =
            typeof st.roughness === 'number' &&
            Number.isFinite(st.roughness) &&
            st.roughness >= 0.05 &&
            st.roughness <= 1.0
              ? Number(st.roughness.toFixed(3))
              : undefined;
          const mVal =
            typeof st.metalness === 'number' &&
            Number.isFinite(st.metalness) &&
            st.metalness >= 0 &&
            st.metalness <= 1.0
              ? Number(st.metalness.toFixed(3))
              : undefined;
          if (mode === 'finish' || cHex) {
            glbStyle = {
              colorMode: mode,
              ...(cHex ? { colorHex: cHex } : {}),
              ...(rVal !== undefined ? { roughness: rVal } : {}),
              ...(mVal !== undefined ? { metalness: mVal } : {}),
            };
          }
        }
      }

      spec = {
        primaryHex: s.primaryHex,
        secondaryHex: s.secondaryHex,
        metalHex: s.metalHex,
        roughness: s.roughness,
        metalness: s.metalness,
        textureKind: s.textureKind as VariantTextureKind,
        ...(glassTintHex ? { glassTintHex } : {}),
        ...(dims ? { dimensionsM: dims } : {}),
        ...(shape ? { shape } : {}),
        ...(parts ? { parts } : {}),
        ...(modelId ? { modelId } : {}),
        ...(modelUrl ? { modelUrl } : {}),
        ...(glbStoredInCloud !== undefined ? { glbStoredInCloud } : {}),
        ...(triangleCount !== undefined ? { triangleCount } : {}),
        ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
        ...(generationTimeSec !== undefined ? { generationTimeSec } : {}),
        ...(yawFixDeg !== undefined ? { yawFixDeg } : {}),
        ...(glbStyle ? { glbStyle } : {}),
        subtitle: typeof s.subtitle === 'string' ? s.subtitle : '',
      };
    }
  }

  const createdAt = typeof raw.createdAt === 'number' ? raw.createdAt : Date.now();
  const updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : createdAt;
  const preferredPhotoIndex =
    typeof raw.preferredPhotoIndex === 'number' &&
    Number.isInteger(raw.preferredPhotoIndex) &&
    raw.preferredPhotoIndex >= 0 &&
    raw.preferredPhotoIndex < photos.length
      ? raw.preferredPhotoIndex
      : undefined;
  const errorMessage =
    typeof raw.errorMessage === 'string' && raw.errorMessage.trim()
      ? raw.errorMessage.trim()
      : undefined;
  const refinementNotes =
    typeof raw.refinementNotes === 'string' && raw.refinementNotes.trim()
      ? raw.refinementNotes.trim().slice(0, 1000)
      : undefined;

  return {
    id,
    type: type as EditableObjectType,
    title,
    specsText,
    photos,
    thumbnailUrl,
    ...(preferredPhotoIndex !== undefined ? { preferredPhotoIndex } : {}),
    status,
    ...(spec ? { spec } : {}),
    ...(errorMessage ? { errorMessage } : {}),
    ...(refinementNotes ? { refinementNotes } : {}),
    createdAt,
    updatedAt,
  };
}

function buildFirestorePayload(item: CustomCatalogItem): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: item.id,
    type: item.type,
    title: item.title.trim().slice(0, 80),
    specsText: item.specsText.trim().slice(0, 1200),
    photos: item.photos.slice(0, 4),
    thumbnailUrl: item.thumbnailUrl,
    status: item.status,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };

  if (item.spec) {
    const cleanSpec: Record<string, unknown> = {
      primaryHex: item.spec.primaryHex,
      secondaryHex: item.spec.secondaryHex,
      metalHex: item.spec.metalHex,
      roughness: item.spec.roughness,
      metalness: item.spec.metalness,
      textureKind: item.spec.textureKind,
      subtitle: item.spec.subtitle.slice(0, 120),
    };
    if (item.spec.glassTintHex && HEX_REGEX.test(item.spec.glassTintHex)) {
      cleanSpec.glassTintHex = item.spec.glassTintHex;
    }
    if (item.spec.dimensionsM) {
      cleanSpec.dimensionsM = item.spec.dimensionsM;
    }
    if (item.spec.shape) {
      const cleanedBays = Array.isArray(item.spec.shape.bays)
        ? item.spec.shape.bays
            .filter((b) => typeof b === 'string' && ALLOWED_BAY_KINDS.has(b))
            .slice(0, 4)
        : [];
      const glassFrameStyle =
        typeof item.spec.shape.glassFrameStyle === 'string' &&
        ALLOWED_GLASS_FRAME_STYLES.has(item.spec.shape.glassFrameStyle)
          ? item.spec.shape.glassFrameStyle
          : undefined;
      const upperSectionRatio =
        typeof item.spec.shape.upperSectionRatio === 'number' &&
        Number.isFinite(item.spec.shape.upperSectionRatio) &&
        item.spec.shape.upperSectionRatio >= 0.25 &&
        item.spec.shape.upperSectionRatio <= 0.75
          ? Number(item.spec.shape.upperSectionRatio.toFixed(2))
          : undefined;
      cleanSpec.shape = {
        silhouette: item.spec.shape.silhouette,
        columns: Math.max(1, Math.min(4, Math.round(item.spec.shape.columns))),
        rows: Math.max(1, Math.min(4, Math.round(item.spec.shape.rows))),
        legStyle: item.spec.shape.legStyle,
        legHeightM: Number(Math.max(0, Math.min(0.75, item.spec.shape.legHeightM)).toFixed(3)),
        glassZone: item.spec.shape.glassZone,
        hasFluting: Boolean(item.spec.shape.hasFluting),
        hasTopContrast: Boolean(item.spec.shape.hasTopContrast),
        handleStyle: item.spec.shape.handleStyle,
        hasBacklight: Boolean(item.spec.shape.hasBacklight),
        ...(cleanedBays.length > 0 ? { bays: cleanedBays } : {}),
        ...(glassFrameStyle ? { glassFrameStyle } : {}),
        ...(upperSectionRatio !== undefined ? { upperSectionRatio } : {}),
      };
    }
    const cleanParts = sanitizeCatalogParts(item.spec.parts);
    if (cleanParts && cleanParts.length > 0) {
      cleanSpec.parts = cleanParts;
    }
    if (item.spec.modelId && MODEL_ID_REGEX.test(item.spec.modelId)) {
      cleanSpec.modelId = item.spec.modelId;
    }
    if (
      item.spec.modelUrl &&
      item.spec.modelUrl.length <= 600 &&
      SAFE_MODEL_URL_REGEX.test(item.spec.modelUrl)
    ) {
      cleanSpec.modelUrl = item.spec.modelUrl;
    }
    if (typeof item.spec.glbStoredInCloud === 'boolean') {
      cleanSpec.glbStoredInCloud = item.spec.glbStoredInCloud;
    }
    if (
      typeof item.spec.triangleCount === 'number' &&
      Number.isFinite(item.spec.triangleCount) &&
      item.spec.triangleCount >= 0 &&
      item.spec.triangleCount <= 2_000_000
    ) {
      cleanSpec.triangleCount = Math.round(item.spec.triangleCount);
    }
    if (
      typeof item.spec.fileSizeBytes === 'number' &&
      Number.isFinite(item.spec.fileSizeBytes) &&
      item.spec.fileSizeBytes >= 0 &&
      item.spec.fileSizeBytes <= 150_000_000
    ) {
      cleanSpec.fileSizeBytes = Math.round(item.spec.fileSizeBytes);
    }
    if (
      typeof item.spec.generationTimeSec === 'number' &&
      Number.isFinite(item.spec.generationTimeSec) &&
      item.spec.generationTimeSec >= 0 &&
      item.spec.generationTimeSec <= 3600
    ) {
      cleanSpec.generationTimeSec = Number(item.spec.generationTimeSec.toFixed(2));
    }
    if (typeof item.spec.yawFixDeg === 'number' && ALLOWED_YAW_FIX.has(item.spec.yawFixDeg)) {
      cleanSpec.yawFixDeg = item.spec.yawFixDeg;
    }
    if (item.spec.glbStyle) {
      const st = item.spec.glbStyle;
      const cleanStyle: Record<string, unknown> = { colorMode: st.colorMode };
      if (st.colorHex && HEX_REGEX.test(st.colorHex)) {
        cleanStyle.colorHex = st.colorHex.toLowerCase();
      }
      if (
        typeof st.roughness === 'number' &&
        Number.isFinite(st.roughness) &&
        st.roughness >= 0.05 &&
        st.roughness <= 1.0
      ) {
        cleanStyle.roughness = Number(st.roughness.toFixed(3));
      }
      if (
        typeof st.metalness === 'number' &&
        Number.isFinite(st.metalness) &&
        st.metalness >= 0 &&
        st.metalness <= 1.0
      ) {
        cleanStyle.metalness = Number(st.metalness.toFixed(3));
      }
      cleanSpec.glbStyle = cleanStyle;
    }
    payload.spec = cleanSpec;
  }

  if (
    typeof item.preferredPhotoIndex === 'number' &&
    Number.isInteger(item.preferredPhotoIndex) &&
    item.preferredPhotoIndex >= 0 &&
    item.preferredPhotoIndex < item.photos.length
  ) {
    payload.preferredPhotoIndex = item.preferredPhotoIndex;
  }

  if (item.errorMessage) {
    payload.errorMessage = item.errorMessage.slice(0, 300);
  }

  if (item.refinementNotes && item.refinementNotes.trim()) {
    payload.refinementNotes = item.refinementNotes.trim().slice(0, 1000);
  }

  return payload;
}

export async function listCustomCatalogItems(): Promise<CustomCatalogItem[]> {
  try {
    const q = query(collection(db, COLLECTION_NAME), limit(100));
    const snap = await getDocs(q);
    const items: CustomCatalogItem[] = [];
    snap.forEach((docSnap) => {
      const parsed = sanitizeFirestoreItem(docSnap.data() as Record<string, unknown>);
      if (parsed) items.push(parsed);
    });
    items.sort((a, b) => b.createdAt - a.createdAt);
    learnPublicBaseUrlFromItems(items);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
  }
}

export async function createCustomCatalogItem(input: {
  type: EditableObjectType;
  title: string;
  specsText: string;
  photos: string[];
  thumbnailUrl: string;
  preferredPhotoIndex?: number;
}): Promise<CustomCatalogItem> {
  const now = Date.now();
  const photos = input.photos.slice(0, 4);
  const preferredPhotoIndex =
    typeof input.preferredPhotoIndex === 'number' &&
    Number.isInteger(input.preferredPhotoIndex) &&
    input.preferredPhotoIndex >= 0 &&
    input.preferredPhotoIndex < photos.length
      ? input.preferredPhotoIndex
      : undefined;

  const item: CustomCatalogItem = {
    id: generateCustomCatalogId(),
    type: input.type,
    title: input.title.trim().slice(0, 80),
    specsText: input.specsText.trim().slice(0, 1200),
    photos,
    thumbnailUrl: input.thumbnailUrl,
    ...(preferredPhotoIndex !== undefined ? { preferredPhotoIndex } : {}),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  const docPath = `${COLLECTION_NAME}/${item.id}`;
  try {
    await setDoc(doc(db, COLLECTION_NAME, item.id), buildFirestorePayload(item));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
  return item;
}

export async function updateCustomCatalogItem(item: CustomCatalogItem): Promise<void> {
  const docPath = `${COLLECTION_NAME}/${item.id}`;
  try {
    await setDoc(doc(db, COLLECTION_NAME, item.id), buildFirestorePayload(item));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteCustomCatalogItem(id: string, modelId?: string): Promise<void> {
  const docPath = `${COLLECTION_NAME}/${id}`;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
  if (modelId) {
    void deleteGlbFromFirebase(modelId);
  }
}

/**
 * Sends a custom item's photos + free-text dimensions/params to the server-side Gemini Free Tier
 * endpoint, saves the resulting 3D PBR + dimension spec to Firestore, and returns the updated item.
 */
export async function syncCustomCatalogItem(
  item: CustomCatalogItem,
  feedbackOverride?: string
): Promise<CustomCatalogItem> {
  const effectiveFeedback =
    feedbackOverride !== undefined
      ? feedbackOverride.trim().slice(0, 1000)
      : (item.refinementNotes?.trim().slice(0, 1000) ?? '');

  const payload = JSON.stringify({
    type: item.type,
    title: item.title,
    specsText: item.specsText,
    ...(effectiveFeedback ? { feedbackText: effectiveFeedback } : {}),
    ...(item.spec && !item.spec.modelId ? { previousSpec: item.spec } : {}),
    photos: item.photos,
  });

  let lastError = 'Не удалось выполнить анализ предмета. Попробуйте ещё раз.';
  for (let attempt = 0; attempt < 2; attempt++) {
    let response: Response;
    try {
      response = await fetch('/api/catalog/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
    } catch {
      lastError = 'Не удалось связаться с сервером анализа. Проверьте соединение и повторите.';
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      break;
    }

    const contentType = response.headers.get('content-type') ?? '';
    let data: { spec?: CustomCatalogSpec; error?: string } = {};
    let parsedJson = false;
    if (contentType.includes('application/json')) {
      try {
        data = (await response.json()) as { spec?: CustomCatalogSpec; error?: string };
        parsedJson = true;
      } catch {
        parsedJson = false;
      }
    }

    if (response.ok && parsedJson && data.spec) {
      const synced: CustomCatalogItem = {
        ...item,
        status: 'synced',
        spec: data.spec,
        errorMessage: undefined,
        refinementNotes: effectiveFeedback || undefined,
        updatedAt: Date.now(),
      };
      await updateCustomCatalogItem(synced);
      return synced;
    }

    // Transient server restart / proxy HTML response -> retry once automatically
    if (!parsedJson && attempt === 0) {
      await new Promise((r) => setTimeout(r, 900));
      continue;
    }

    if (data.error) {
      lastError = data.error;
    } else if (!parsedJson) {
      lastError =
        'Сервер анализа временно перезапускался и вернул некорректный ответ. Нажмите «Повторить».';
    } else {
      lastError = `Сервер вернул ошибку ${response.status}. Попробуйте ещё раз.`;
    }
    break;
  }

  // Keep already-synced 3D model intact in scene if regeneration fails
  if (item.status === 'synced' && item.spec) {
    return {
      ...item,
      errorMessage: lastError.slice(0, 300),
      refinementNotes: effectiveFeedback || item.refinementNotes,
    };
  }

  const failed: CustomCatalogItem = {
    ...item,
    status: 'error',
    errorMessage: lastError.slice(0, 300),
    refinementNotes: effectiveFeedback || undefined,
    updatedAt: Date.now(),
  };
  await updateCustomCatalogItem(failed).catch(() => {});
  return failed;
}

function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось декодировать изображение.'));
    img.src = dataUrl;
  });
}

async function recompressDataUrl(dataUrl: string, maxSide: number, quality: number): Promise<string> {
  const img = await loadImageFromDataUrl(dataUrl);
  return renderContainedJpeg(img, maxSide, quality);
}

let inferredPublicGlbBaseUrl: string | null = null;

function normalizePublicBaseUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const cleanPath = parsed.pathname.endsWith('/') ? parsed.pathname : `${parsed.pathname}/`;
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

function getBuildTimePublicApiBase(): string | null {
  const raw =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_FURNITURE_3D_API_URL === 'string'
      ? import.meta.env.VITE_FURNITURE_3D_API_URL
      : '';
  return normalizePublicBaseUrl(raw);
}

function learnPublicBaseUrlFromItems(items: CustomCatalogItem[]): void {
  for (const item of items) {
    const url = item.spec?.modelUrl;
    if (!url || !/^https?:\/\//i.test(url)) continue;
    if (FIREBASE_STORAGE_URL_REGEX.test(url)) continue;
    try {
      const parsed = new URL(url);
      if (
        parsed.hostname === 'firebasestorage.googleapis.com' ||
        parsed.hostname === 'storage.googleapis.com'
      ) {
        continue;
      }
      const markerIdx = parsed.pathname.lastIndexOf('/models/');
      if (markerIdx >= 0) {
        const prefix = parsed.pathname.slice(0, markerIdx + 1);
        inferredPublicGlbBaseUrl = `${parsed.origin}${prefix}`;
        return;
      }
    } catch {
      // ignore invalid URL
    }
  }
}

export function isLikelyStaticHosting(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.endsWith('.github.io') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.vercel.app')
  );
}

/**
 * Returns an ordered list of candidate GLB URLs to try for a catalog variant.
 * - Stable Firebase Storage URLs always come first (no personal server required).
 * - On static hosts (e.g. GitHub Pages, where /api/* does not exist), prioritizes the direct
 *   tokenless HTTPS model URL (Tailscale Funnel) so GLBs load without 404.
 * - On Express-backed hosts (AI Studio / local dev), prioritizes the server-side cached proxy
 *   and automatically falls back to direct HTTPS if needed.
 */
export function resolveGlbModelUrls(spec: { modelId?: string; modelUrl?: string }): string[] {
  const candidates: string[] = [];
  const pushUnique = (u: string | null | undefined) => {
    if (u && !candidates.includes(u)) {
      candidates.push(u);
    }
  };

  const hasValidId = Boolean(spec.modelId && MODEL_ID_REGEX.test(spec.modelId));
  const proxyUrl = hasValidId
    ? `/api/furniture3d/models/${encodeURIComponent(spec.modelId!)}.glb`
    : null;

  const isFirebaseUrl = Boolean(
    spec.modelUrl &&
      (FIREBASE_STORAGE_URL_REGEX.test(spec.modelUrl) ||
        /^https:\/\/storage\.googleapis\.com\//i.test(spec.modelUrl))
  );
  if (isFirebaseUrl && spec.modelUrl && SAFE_MODEL_URL_REGEX.test(spec.modelUrl)) {
    pushUnique(spec.modelUrl);
  }

  const publicApiBase = getBuildTimePublicApiBase() ?? inferredPublicGlbBaseUrl;
  let directUrl: string | null = null;

  if (
    !isFirebaseUrl &&
    spec.modelUrl &&
    /^https?:\/\//i.test(spec.modelUrl) &&
    SAFE_MODEL_URL_REGEX.test(spec.modelUrl)
  ) {
    directUrl = spec.modelUrl;
  } else if (publicApiBase && hasValidId) {
    try {
      const rel =
        !isFirebaseUrl && spec.modelUrl && spec.modelUrl.startsWith('/')
          ? spec.modelUrl.replace(/^\/+/, '')
          : `models/${encodeURIComponent(spec.modelId!)}.glb`;
      directUrl = new URL(rel, publicApiBase).href;
    } catch {
      directUrl = null;
    }
  }

  if (isLikelyStaticHosting()) {
    pushUnique(directUrl);
    pushUnique(proxyUrl);
  } else {
    pushUnique(proxyUrl);
    pushUnique(directUrl);
  }

  if (candidates.length === 0 && spec.modelUrl && SAFE_MODEL_URL_REGEX.test(spec.modelUrl)) {
    pushUnique(spec.modelUrl);
  }

  return candidates;
}

export function resolveGlbModelUrl(spec: { modelId?: string; modelUrl?: string }): string | null {
  return resolveGlbModelUrls(spec)[0] ?? null;
}

/**
 * Upgrades legacy Firestore GLB items that stored relative `/models/...glb` URLs
 * to their direct public HTTPS URL so static deployments (GitHub Pages / Oculus) can fetch them.
 */
export async function backfillRelativeGlbUrls(
  items: CustomCatalogItem[],
  publicBaseUrl: string
): Promise<CustomCatalogItem[] | null> {
  const normalizedBase = normalizePublicBaseUrl(publicBaseUrl);
  if (!normalizedBase) return null;
  inferredPublicGlbBaseUrl = normalizedBase;

  let changed = false;
  const nextItems = await Promise.all(
    items.map(async (item) => {
      const spec = item.spec;
      if (!spec?.modelId || !MODEL_ID_REGEX.test(spec.modelId)) return item;
      if (spec.modelUrl && /^https?:\/\//i.test(spec.modelUrl)) return item;

      const rel =
        spec.modelUrl && spec.modelUrl.startsWith('/')
          ? spec.modelUrl.replace(/^\/+/, '')
          : `models/${encodeURIComponent(spec.modelId)}.glb`;
      let absUrl: string;
      try {
        absUrl = new URL(rel, normalizedBase).href;
      } catch {
        return item;
      }
      if (!SAFE_MODEL_URL_REGEX.test(absUrl) || absUrl.length > 290) {
        return item;
      }

      const upgraded: CustomCatalogItem = {
        ...item,
        spec: {
          ...spec,
          modelUrl: absUrl,
        },
        updatedAt: Date.now(),
      };
      try {
        await updateCustomCatalogItem(upgraded);
        changed = true;
        return upgraded;
      } catch {
        return item;
      }
    })
  );

  return changed ? nextItems : null;
}

/**
 * Checks Furniture 3D API availability, GPU/VRAM info, and busy queue state via server proxy.
 */
export async function checkFurniture3DHealth(): Promise<Furniture3DHealthStatus> {
  try {
    const response = await fetch('/api/furniture3d/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !data) {
      return {
        configured: false,
        ok: false,
        busy: false,
        error: isLikelyStaticHosting()
          ? 'Статический хостинг (GitHub Pages): генерация GLB доступна из AI Studio, а готовые GLB загружаются напрямую по HTTPS.'
          : 'Не удалось проверить статус сервера Furniture 3D.',
      };
    }
    const publicBaseUrl =
      typeof data.publicBaseUrl === 'string'
        ? normalizePublicBaseUrl(data.publicBaseUrl) ?? undefined
        : undefined;
    if (publicBaseUrl) {
      inferredPublicGlbBaseUrl = publicBaseUrl;
    }
    return {
      configured: Boolean(data.configured),
      ok: Boolean(data.ok),
      gpu: typeof data.gpu === 'string' ? data.gpu : undefined,
      vramFreeMb: typeof data.vramFreeMb === 'number' ? data.vramFreeMb : undefined,
      backend: typeof data.backend === 'string' ? data.backend : undefined,
      busy: Boolean(data.busy),
      hasToken: typeof data.hasToken === 'boolean' ? data.hasToken : undefined,
      publicBaseUrl,
      error: typeof data.error === 'string' ? data.error : undefined,
    };
  } catch {
    return {
      configured: false,
      ok: false,
      busy: false,
      error: 'Нет связи с локальным сервером приложения.',
    };
  }
}

function defaultTextureKindForType(type: EditableObjectType): VariantTextureKind {
  if (type === 'sofa' || type === 'bed' || type === 'chair' || type === 'rug' || type === 'textile') {
    return 'fabric';
  }
  if (type === 'table' || type === 'storage' || type === 'partition') {
    return 'wood';
  }
  if (type === 'decor') {
    return 'stone';
  }
  if (type === 'art') {
    return 'art_arch';
  }
  return 'matte';
}

function parseRetryAfterHeader(response: Response, bodyRetryAfter?: unknown): number | undefined {
  if (typeof bodyRetryAfter === 'number' && Number.isFinite(bodyRetryAfter) && bodyRetryAfter > 0) {
    return Math.ceil(bodyRetryAfter);
  }
  const hdr = response.headers.get('retry-after');
  if (!hdr) return undefined;
  const asNum = Number(hdr.trim());
  if (Number.isFinite(asNum) && asNum > 0) return Math.ceil(asNum);
  const asDate = Date.parse(hdr);
  if (Number.isFinite(asDate)) {
    const delta = Math.ceil((asDate - Date.now()) / 1000);
    return delta > 0 ? delta : undefined;
  }
  return undefined;
}

/**
 * Generates a GLB 3D model via the Furniture 3D API server proxy.
 * - Reuses the item's stable ID (`itemId`) across regenerations.
 * - Omits `preferredPhotoIndex` unless explicitly selected by the user.
 * - Enforces the 15,000,000 byte serialized JSON limit client-side, downscaling photos if needed.
 * - Never auto-retries after connection drops (upstream may still be processing).
 * - Leaves any existing synced spec untouched on failure so the current 3D model stays visible.
 */
export async function generateFurniture3DItem(
  item: CustomCatalogItem,
  options?: {
    preferredPhotoIndex?: number | null;
    overrideItemId?: string;
    feedbackText?: string;
    regenerate?: boolean;
    forceMeshRegen?: boolean;
    seed?: number;
    onProgress?: (elapsedSec: number) => void;
  }
): Promise<Furniture3DGenerateResult> {
  const effectivePreferredIndex =
    options && 'preferredPhotoIndex' in options
      ? options.preferredPhotoIndex === null || options.preferredPhotoIndex === undefined
        ? undefined
        : options.preferredPhotoIndex
      : item.preferredPhotoIndex;

  const validPreferredIndex =
    typeof effectivePreferredIndex === 'number' &&
    Number.isInteger(effectivePreferredIndex) &&
    effectivePreferredIndex >= 0 &&
    effectivePreferredIndex < item.photos.length
      ? effectivePreferredIndex
      : undefined;

  const effectiveFeedback =
    options && 'feedbackText' in options
      ? (options.feedbackText ?? '').trim().slice(0, 1000)
      : (item.refinementNotes?.trim().slice(0, 1000) ?? '');

  // Parse actionable GLB material/color/finish/dimension refinements from feedbackText.
  // Because Hunyuan3D-2mini is strictly Image-to-3D, color/material/size requests are applied
  // directly to the GLB material/scale (instantly if the GLB already exists and shape didn't change).
  interface ParsedGlbRefinement {
    glbStyle?: GlbStyleOverride;
    dimensionsM?: [number, number, number];
    resetStyle: boolean;
    requiresGeometryRegen: boolean;
    summaryRu: string;
  }

  let parsedRefinement: ParsedGlbRefinement | null = null;
  if (effectiveFeedback) {
    try {
      const parseResp = await fetch('/api/furniture3d/parse-refinement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          title: item.title,
          type: item.type,
          specsText: item.specsText,
          feedbackText: effectiveFeedback,
          ...(item.spec?.dimensionsM ? { currentDimensionsM: item.spec.dimensionsM } : {}),
        }),
      });
      if (parseResp.ok) {
        const p = (await parseResp.json().catch(() => null)) as Record<string, unknown> | null;
        if (p) {
          const mode = p.colorMode;
          const colorHex =
            typeof p.colorHex === 'string' && HEX_REGEX.test(p.colorHex)
              ? p.colorHex.toLowerCase()
              : undefined;
          const roughness =
            typeof p.roughness === 'number' &&
            Number.isFinite(p.roughness) &&
            p.roughness >= 0.05 &&
            p.roughness <= 1.0
              ? Number(p.roughness.toFixed(3))
              : undefined;
          const metalness =
            typeof p.metalness === 'number' &&
            Number.isFinite(p.metalness) &&
            p.metalness >= 0 &&
            p.metalness <= 1.0
              ? Number(p.metalness.toFixed(3))
              : undefined;

          let glbStyle: GlbStyleOverride | undefined;
          if ((mode === 'solid' || mode === 'tint') && colorHex) {
            glbStyle = {
              colorMode: mode,
              colorHex,
              ...(roughness !== undefined ? { roughness } : {}),
              ...(metalness !== undefined ? { metalness } : {}),
            };
          } else if (mode === 'finish' && (roughness !== undefined || metalness !== undefined)) {
            glbStyle = {
              colorMode: 'finish',
              ...(roughness !== undefined ? { roughness } : {}),
              ...(metalness !== undefined ? { metalness } : {}),
            };
          }

          const dimensionsM =
            Array.isArray(p.dimensionsM) &&
            p.dimensionsM.length === 3 &&
            p.dimensionsM.every((n) => typeof n === 'number' && Number.isFinite(n))
              ? ([p.dimensionsM[0], p.dimensionsM[1], p.dimensionsM[2]] as [number, number, number])
              : undefined;

          parsedRefinement = {
            glbStyle,
            dimensionsM,
            resetStyle: Boolean(p.resetStyle),
            requiresGeometryRegen: Boolean(p.requiresGeometryRegen),
            summaryRu: typeof p.summaryRu === 'string' ? p.summaryRu.trim() : '',
          };
        }
      }
    } catch {
      // Fall through to standard GLB generation if parser request fails
    }
  }

  // Fast path 1: user explicitly cleared refinement text on an existing styled GLB -> restore original texture immediately
  const photoChoiceChanged = validPreferredIndex !== item.preferredPhotoIndex;
  const forceMeshRegen = options?.forceMeshRegen === true;
  const explicitlyClearedFeedback =
    !forceMeshRegen &&
    Boolean(options && 'feedbackText' in options) &&
    effectiveFeedback.length === 0 &&
    Boolean(item.spec?.modelId && item.spec.glbStyle) &&
    !photoChoiceChanged;

  if (explicitlyClearedFeedback && item.spec) {
    const { glbStyle: _removed, ...restSpec } = item.spec;
    void _removed;
    const synced: CustomCatalogItem = {
      ...item,
      preferredPhotoIndex: validPreferredIndex,
      refinementNotes: undefined,
      status: 'synced',
      spec: restSpec,
      errorMessage: undefined,
      updatedAt: Date.now(),
    };
    await updateCustomCatalogItem(synced);
    return {
      item: synced,
      ok: true,
      appliedSummary: 'Восстановлены исходные текстуры GLB',
    };
  }

  // Fast path 2: if the GLB already exists, the frontal photo didn't change, and the user's
  // refinement only modifies color/finish/dimensions (or restores original photo texture),
  // apply it directly to the existing GLB without waiting ~40s for Hunyuan3D to re-run.
  const canApplyStyleInPlace =
    !forceMeshRegen &&
    Boolean(item.spec?.modelId) &&
    !photoChoiceChanged &&
    parsedRefinement !== null &&
    !parsedRefinement.requiresGeometryRegen &&
    (Boolean(parsedRefinement.glbStyle) ||
      parsedRefinement.resetStyle ||
      Boolean(parsedRefinement.dimensionsM));

  if (canApplyStyleInPlace && item.spec && parsedRefinement) {
    const nextGlbStyle = parsedRefinement.resetStyle
      ? undefined
      : (parsedRefinement.glbStyle ?? item.spec.glbStyle);
    const nextDims = parsedRefinement.dimensionsM ?? item.spec.dimensionsM;
    const nextSpec: CustomCatalogSpec = {
      ...item.spec,
      ...(nextGlbStyle?.roughness !== undefined ? { roughness: nextGlbStyle.roughness } : {}),
      ...(nextGlbStyle?.metalness !== undefined ? { metalness: nextGlbStyle.metalness } : {}),
      ...(nextDims ? { dimensionsM: nextDims } : {}),
      glbStyle: nextGlbStyle,
    };
    const synced: CustomCatalogItem = {
      ...item,
      preferredPhotoIndex: validPreferredIndex,
      refinementNotes: parsedRefinement.resetStyle ? undefined : effectiveFeedback || undefined,
      status: 'synced',
      spec: nextSpec,
      errorMessage: undefined,
      updatedAt: Date.now(),
    };
    await updateCustomCatalogItem(synced);
    return {
      item: synced,
      ok: true,
      appliedSummary: parsedRefinement.summaryRu || 'Стиль GLB-модели обновлён',
    };
  }

  const stableItemId = options?.overrideItemId?.trim() || item.id;
  const shouldRegenerate = options?.regenerate === true || Boolean(item.spec?.modelId);
  const validSeed =
    typeof options?.seed === 'number' && Number.isSafeInteger(options.seed) && options.seed >= 0
      ? options.seed
      : undefined;

  const encoder = new TextEncoder();
  let workingPhotos = item.photos.slice(0, 4);

  const buildPayloadString = (photosArr: string[]): string =>
    JSON.stringify({
      itemId: stableItemId,
      type: item.type,
      title: item.title,
      specsText: item.specsText,
      ...(effectiveFeedback ? { feedbackText: effectiveFeedback } : {}),
      photos: photosArr,
      ...(validPreferredIndex !== undefined ? { preferredPhotoIndex: validPreferredIndex } : {}),
      ...(shouldRegenerate ? { regenerate: true } : {}),
      ...(validSeed !== undefined ? { seed: validSeed } : {}),
    });

  let serialized = buildPayloadString(workingPhotos);
  let byteLength = encoder.encode(serialized).length;

  // Automatically downscale photos client-side if serialized JSON exceeds 15,000,000 bytes
  if (byteLength > FURNITURE_3D_MAX_JSON_BYTES) {
    const steps: Array<[number, number]> = [
      [1024, 0.78],
      [768, 0.7],
      [576, 0.62],
      [448, 0.55],
    ];
    for (const [maxSide, quality] of steps) {
      try {
        workingPhotos = await Promise.all(
          workingPhotos.map((p) => recompressDataUrl(p, maxSide, quality))
        );
        serialized = buildPayloadString(workingPhotos);
        byteLength = encoder.encode(serialized).length;
        if (byteLength <= FURNITURE_3D_MAX_JSON_BYTES) break;
      } catch {
        break;
      }
    }
  }

  if (byteLength > FURNITURE_3D_MAX_JSON_BYTES) {
    return {
      item,
      ok: false,
      statusCode: 413,
      error: 'Размер фотографий в запросе превышает лимит 15 МБ даже после сжатия. Уменьшите число фото.',
    };
  }

  const readJsonSafely = async (
    resp: Response
  ): Promise<{ json: Record<string, unknown> | null; isJson: boolean }> => {
    const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
    const text = await resp.text().catch(() => '');
    if (!text.trim()) return { json: null, isJson: false };
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { json: parsed as Record<string, unknown>, isJson: true };
      }
      return { json: null, isJson: ct.includes('application/json') };
    } catch {
      return { json: null, isJson: false };
    }
  };

  const formatFailureMessage = (
    status: number,
    serverMsg: string,
    retryAfterSec?: number,
    wasNonJson200 = false
  ): string => {
    if (serverMsg) return serverMsg;
    if (status === 401) {
      return 'Ошибка авторизации Furniture 3D API (401). Проверьте серверный токен.';
    }
    if (status === 413) {
      return 'Запрос превышает лимит 15 МБ (413). Уменьшите фотографии.';
    }
    if (status === 422) {
      return 'Некорректные параметры генерации (422). Проверьте фото, тип и размеры.';
    }
    if (status === 429) {
      return retryAfterSec
        ? `Очередь 3D-генерации заполнена (429). Повторите через ${retryAfterSec} сек.`
        : 'Очередь 3D-генерации заполнена (429). Подождите немного и повторите.';
    }
    if (status === 503) {
      return 'Сервис 3D-генерации временно недоступен (503).';
    }
    if (wasNonJson200) {
      return 'Прокси-сервер вернул пустой или HTML-ответ вместо JSON (HTTP 200). Повторите попытку через пару секунд.';
    }
    return `Ошибка генерации 3D-модели (HTTP ${status}).`;
  };

  const failResult = async (
    error: string,
    statusCode?: number,
    retryAfterSec?: number
  ): Promise<Furniture3DGenerateResult> => {
    // Keep any already-synced model intact in the scene on failure
    if (item.status === 'synced' && item.spec) {
      return {
        item,
        ok: false,
        error,
        statusCode,
        retryAfterSec,
      };
    }

    const failed: CustomCatalogItem = {
      ...item,
      preferredPhotoIndex: validPreferredIndex,
      refinementNotes: effectiveFeedback || item.refinementNotes,
      status: 'error',
      errorMessage: error.slice(0, 300),
      updatedAt: Date.now(),
    };
    await updateCustomCatalogItem(failed).catch(() => {});
    return {
      item: failed,
      ok: false,
      error,
      statusCode,
      retryAfterSec,
    };
  };

  // Step 1: Submit to short-lived async job endpoint so reverse proxies never drop long GPU streams.
  // If the preview proxy intercepts the very first request with a non-JSON HTML HTTP 200 page
  // (meaning Express never received it), safely retry submission once after a short pause.
  let data: Record<string, unknown> | null = null;
  let finalStatus = 200;
  let finalRetryAfterSec: number | undefined;
  let finalNonJson200 = false;

  let submitJobId: string | null = null;
  let fallbackToSyncEndpoint = false;

  for (let submitAttempt = 0; submitAttempt < 2; submitAttempt++) {
    let submitResp: Response;
    try {
      submitResp = await fetch('/api/furniture3d/jobs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: serialized,
      });
    } catch {
      return failResult(
        'Соединение прервано при отправке задачи на генерацию. Повторная отправка не выполняется автоматически, так как сервер мог продолжить работу.'
      );
    }

    const parsedSubmit = await readJsonSafely(submitResp);
    finalStatus = submitResp.status;
    finalRetryAfterSec = parseRetryAfterHeader(submitResp, parsedSubmit.json?.retryAfterSec);

    // Non-JSON response (e.g. HTTP 200 HTML interstitial from Cloud Run / preview proxy) -> Express never saw it
    if (!parsedSubmit.isJson) {
      if (submitAttempt === 0) {
        await new Promise((r) => setTimeout(r, 750));
        continue;
      }
      finalNonJson200 = submitResp.status === 200;
      return failResult(
        formatFailureMessage(submitResp.status, '', finalRetryAfterSec, finalNonJson200),
        submitResp.status,
        finalRetryAfterSec
      );
    }

    if (submitResp.status === 404) {
      fallbackToSyncEndpoint = true;
      break;
    }

    if (!submitResp.ok || typeof parsedSubmit.json?.jobId !== 'string') {
      const msg = typeof parsedSubmit.json?.error === 'string' ? parsedSubmit.json.error : '';
      return failResult(
        formatFailureMessage(submitResp.status, msg, finalRetryAfterSec),
        submitResp.status,
        finalRetryAfterSec
      );
    }

    submitJobId = parsedSubmit.json.jobId;
    break;
  }

  if (submitJobId) {
    // Step 2: Poll short-lived GET /api/furniture3d/jobs/:jobId until GPU inference completes.
    const pollStartedAt = Date.now();
    const maxPollMs = 10 * 60 * 1000 + 20_000;
    let consecutivePollGlitches = 0;

    while (Date.now() - pollStartedAt < maxPollMs) {
      await new Promise((r) => setTimeout(r, 1800));
      let pollResp: Response;
      try {
        pollResp = await fetch(`/api/furniture3d/jobs/${encodeURIComponent(submitJobId)}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
      } catch {
        consecutivePollGlitches += 1;
        if (consecutivePollGlitches >= 8) {
          return failResult(
            'Соединение прервано во время ожидания генерации. Повторная отправка не выполняется автоматически, так как сервер мог продолжить работу.'
          );
        }
        continue;
      }

      const parsedPoll = await readJsonSafely(pollResp);
      if (!parsedPoll.isJson || !parsedPoll.json) {
        // Transient HTML/empty response from preview proxy during GET poll — keep polling safely!
        consecutivePollGlitches += 1;
        if (consecutivePollGlitches >= 8) {
          return failResult(
            formatFailureMessage(pollResp.status, '', undefined, pollResp.status === 200),
            pollResp.status
          );
        }
        continue;
      }

      consecutivePollGlitches = 0;

      if (!pollResp.ok) {
        const msg = typeof parsedPoll.json.error === 'string' ? parsedPoll.json.error : '';
        return failResult(
          formatFailureMessage(pollResp.status, msg),
          pollResp.status
        );
      }

      const status = parsedPoll.json.status;
      if (typeof parsedPoll.json.elapsedSec === 'number') {
        options?.onProgress?.(parsedPoll.json.elapsedSec);
      }

      if (status === 'running') {
        continue;
      }

      if (status === 'done' && parsedPoll.json.result && typeof parsedPoll.json.result === 'object') {
        data = parsedPoll.json.result as Record<string, unknown>;
        finalStatus = 200;
        break;
      }

      const errStatus =
        typeof parsedPoll.json.statusCode === 'number' ? parsedPoll.json.statusCode : 503;
      const errMsg = typeof parsedPoll.json.error === 'string' ? parsedPoll.json.error : '';
      const errRetry =
        typeof parsedPoll.json.retryAfterSec === 'number'
          ? parsedPoll.json.retryAfterSec
          : undefined;
      return failResult(formatFailureMessage(errStatus, errMsg, errRetry), errStatus, errRetry);
    }

    if (!data) {
      return failResult(
        'Превышено время ожидания ответа от 3D-сервера. Не отправляйте запрос сразу повторно — генерация может ещё идти.',
        503
      );
    }
  } else if (fallbackToSyncEndpoint) {
    // Legacy synchronous endpoint fallback (never auto-retried after a JSON error or disconnect)
    let response: Response;
    try {
      response = await fetch('/api/furniture3d/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: serialized,
      });
    } catch {
      return failResult(
        'Соединение прервано во время генерации. Повторная отправка не выполняется автоматически, так как сервер мог продолжить работу.'
      );
    }

    const parsedSync = await readJsonSafely(response);
    finalStatus = response.status;
    finalRetryAfterSec = parseRetryAfterHeader(response, parsedSync.json?.retryAfterSec);
    finalNonJson200 = response.status === 200 && !parsedSync.isJson;
    if (response.ok && parsedSync.json) {
      data = parsedSync.json;
    } else {
      const serverMsg = typeof parsedSync.json?.error === 'string' ? parsedSync.json.error : '';
      return failResult(
        formatFailureMessage(response.status, serverMsg, finalRetryAfterSec, finalNonJson200),
        response.status,
        finalRetryAfterSec
      );
    }
  }

  if (!data || typeof data.modelId !== 'string') {
    const serverMsg = typeof data?.error === 'string' ? data.error : '';
    return failResult(
      formatFailureMessage(finalStatus, serverMsg, finalRetryAfterSec, finalNonJson200),
      finalStatus,
      finalRetryAfterSec
    );
  }

  const prevSpec = item.spec;
  const primaryHex =
    typeof data.primaryHex === 'string' && HEX_REGEX.test(data.primaryHex)
      ? data.primaryHex.toLowerCase()
      : (prevSpec?.primaryHex ?? '#cfc7ba');
  const secondaryHex =
    typeof data.secondaryHex === 'string' && HEX_REGEX.test(data.secondaryHex)
      ? data.secondaryHex.toLowerCase()
      : (prevSpec?.secondaryHex ?? '#b5aa99');
  const dims =
    Array.isArray(data.dimensionsM) &&
    data.dimensionsM.length === 3 &&
    data.dimensionsM.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? ([data.dimensionsM[0], data.dimensionsM[1], data.dimensionsM[2]] as [number, number, number])
      : prevSpec?.dimensionsM;
  const subtitle =
    typeof data.subtitle === 'string' && data.subtitle.trim()
      ? data.subtitle.trim().slice(0, 115)
      : dims
        ? `${Math.round(dims[0] * 100)}×${Math.round(dims[2] * 100)}×${Math.round(dims[1] * 100)} см · GLB`
        : (prevSpec?.subtitle ?? '3D-модель GLB');

  const resolvedGlbStyle =
    !effectiveFeedback || parsedRefinement?.resetStyle
      ? undefined
      : (parsedRefinement?.glbStyle ?? prevSpec?.glbStyle);
  const resolvedDims = parsedRefinement?.dimensionsM ?? dims;

  const nextSpec: CustomCatalogSpec = {
    primaryHex,
    secondaryHex,
    metalHex: prevSpec?.metalHex ?? '#333638',
    roughness: resolvedGlbStyle?.roughness ?? prevSpec?.roughness ?? 0.65,
    metalness: resolvedGlbStyle?.metalness ?? prevSpec?.metalness ?? 0.04,
    textureKind: prevSpec?.textureKind ?? defaultTextureKindForType(item.type),
    ...(prevSpec?.glassTintHex ? { glassTintHex: prevSpec.glassTintHex } : {}),
    ...(resolvedDims ? { dimensionsM: resolvedDims } : {}),
    ...(prevSpec?.shape ? { shape: prevSpec.shape } : {}),
    ...(prevSpec?.parts ? { parts: prevSpec.parts } : {}),
    modelId: data.modelId,
    modelUrl:
      typeof data.modelUrl === 'string' && data.modelUrl.trim()
        ? data.modelUrl.trim()
        : `/models/${encodeURIComponent(data.modelId)}.glb`,
    glbStoredInCloud: false,
    ...(typeof data.triangleCount === 'number' ? { triangleCount: Math.round(data.triangleCount) } : {}),
    ...(typeof data.fileSizeBytes === 'number' ? { fileSizeBytes: Math.round(data.fileSizeBytes) } : {}),
    ...(typeof data.generationTimeSec === 'number'
      ? { generationTimeSec: Number(data.generationTimeSec.toFixed(2)) }
      : {}),
    yawFixDeg: 0,
    ...(resolvedGlbStyle ? { glbStyle: resolvedGlbStyle } : {}),
    subtitle,
  };

  // Automatically mirror the newly generated GLB binary into Firebase so it loads even when
  // the user's personal GPU server / Tailscale Funnel is offline.
  try {
    const urls = resolveGlbModelUrls(nextSpec);
    if (urls.length > 0) {
      const glbBuffer = await fetchGlbBufferFromUrls(urls);
      await uploadGlbToFirebase(data.modelId, glbBuffer);
      nextSpec.glbStoredInCloud = true;
    }
  } catch {
    // Non-fatal: the model still loads from server/cache and can be synced via «В Firebase»
  }

  const synced: CustomCatalogItem = {
    ...item,
    preferredPhotoIndex: validPreferredIndex,
    refinementNotes: parsedRefinement?.resetStyle ? undefined : effectiveFeedback || undefined,
    status: 'synced',
    spec: nextSpec,
    errorMessage: undefined,
    updatedAt: Date.now(),
  };

  await updateCustomCatalogItem(synced);
  return {
    item: synced,
    ok: true,
    ...(parsedRefinement?.summaryRu ? { appliedSummary: parsedRefinement.summaryRu } : {}),
    ...(parsedRefinement?.requiresGeometryRegen
      ? {
          geometryNote:
            'Локальный GLB-сервер (Hunyuan3D) строит форму строго по фото — для изменения геометрии текстом загрузите другое фото или используйте режим Gemini.',
        }
      : {}),
  };
}

/**
 * Applies a server-side zero-inference yaw rotation (0 / 90 / 180 / -90 deg) to an existing GLB model.
 * Persists the returned new modelId, modelUrl, dimensionsM, and yawFixDeg into Firestore.
 */
export async function rotateFurniture3DModelYaw(
  item: CustomCatalogItem,
  yawFixDeg: GlbYawFixDeg
): Promise<Furniture3DGenerateResult> {
  const currentModelId = item.spec?.modelId;
  if (!item.spec || !currentModelId) {
    return {
      item,
      ok: false,
      error: 'У этого предмета нет сгенерированной GLB-модели для поворота фасада.',
    };
  }

  let response: Response;
  try {
    response = await fetch(`/api/furniture3d/models/${encodeURIComponent(currentModelId)}/yaw`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ yawFixDeg }),
    });
  } catch {
    return {
      item,
      ok: false,
      error: 'Не удалось связаться с 3D-сервером для поворота фасада.',
    };
  }

  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const retryAfterSec = parseRetryAfterHeader(response, data?.retryAfterSec);

  if (!response.ok || !data || typeof data.modelId !== 'string') {
    const error =
      typeof data?.error === 'string' && data.error
        ? data.error
        : `Не удалось повернуть GLB-модель (HTTP ${response.status}).`;
    return {
      item,
      ok: false,
      error,
      statusCode: response.status,
      retryAfterSec,
    };
  }

  const dims =
    Array.isArray(data.dimensionsM) &&
    data.dimensionsM.length === 3 &&
    data.dimensionsM.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? ([data.dimensionsM[0], data.dimensionsM[1], data.dimensionsM[2]] as [number, number, number])
      : item.spec.dimensionsM;

  const nextSpec: CustomCatalogSpec = {
    ...item.spec,
    modelId: data.modelId,
    modelUrl:
      typeof data.modelUrl === 'string' && data.modelUrl.trim()
        ? data.modelUrl.trim()
        : `/models/${encodeURIComponent(data.modelId)}.glb`,
    glbStoredInCloud: false,
    ...(dims ? { dimensionsM: dims } : {}),
    ...(typeof data.triangleCount === 'number'
      ? { triangleCount: Math.round(data.triangleCount) }
      : {}),
    ...(typeof data.fileSizeBytes === 'number'
      ? { fileSizeBytes: Math.round(data.fileSizeBytes) }
      : {}),
    yawFixDeg,
  };

  // Mirror rotated GLB to Firebase automatically
  try {
    const urls = resolveGlbModelUrls(nextSpec);
    if (urls.length > 0) {
      const glbBuffer = await fetchGlbBufferFromUrls(urls);
      await uploadGlbToFirebase(data.modelId, glbBuffer);
      nextSpec.glbStoredInCloud = true;
    }
  } catch {
    // Non-fatal
  }

  const updated: CustomCatalogItem = {
    ...item,
    status: 'synced',
    spec: nextSpec,
    errorMessage: undefined,
    updatedAt: Date.now(),
  };

  await updateCustomCatalogItem(updated);
  if (currentModelId && currentModelId !== data.modelId) {
    void deleteGlbFromFirebase(currentModelId);
  }
  return { item: updated, ok: true };
}

export interface GlbCloudSyncResult {
  item: CustomCatalogItem;
  ok: boolean;
  alreadySynced?: boolean;
  error?: string;
}

/**
 * Copies an existing GLB model (from local IndexedDB cache or personal Furniture 3D server)
 * into Firebase Firestore binary chunks so it loads permanently without the local server.
 */
export async function syncCatalogItemGlbToFirebase(
  item: CustomCatalogItem
): Promise<GlbCloudSyncResult> {
  const spec = item.spec;
  const modelId = spec?.modelId?.trim();
  if (!spec || !modelId) {
    return {
      item,
      ok: false,
      error: 'У этого предмета нет GLB-модели для переноса в Firebase.',
    };
  }

  try {
    const alreadyInCloud = await hasGlbInFirebase(modelId);
    if (alreadyInCloud) {
      if (spec.glbStoredInCloud) {
        return { item, ok: true, alreadySynced: true };
      }
      const updated: CustomCatalogItem = {
        ...item,
        spec: { ...spec, glbStoredInCloud: true },
        updatedAt: Date.now(),
      };
      await updateCustomCatalogItem(updated);
      return { item: updated, ok: true, alreadySynced: true };
    }

    let glbBuffer = await getCachedGlbBuffer(modelId);
    if (!glbBuffer) {
      const urls = resolveGlbModelUrls(spec);
      if (urls.length === 0) {
        return {
          item,
          ok: false,
          error: 'Не найден адрес GLB-файла на сервере Furniture 3D.',
        };
      }
      glbBuffer = await fetchGlbBufferFromUrls(urls);
    }

    await uploadGlbToFirebase(modelId, glbBuffer);

    const updated: CustomCatalogItem = {
      ...item,
      spec: { ...spec, glbStoredInCloud: true },
      updatedAt: Date.now(),
    };
    await updateCustomCatalogItem(updated);
    return { item: updated, ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/failed to fetch|network|abort|http 5|http 404/i.test(msg)) {
      return {
        item,
        ok: false,
        error: `Не удалось скачать GLB «${item.title}» с локального сервера — включите Furniture 3D / Tailscale Funnel на один раз и повторите.`,
      };
    }
    return {
      item,
      ok: false,
      error: msg || `Не удалось сохранить GLB «${item.title}» в Firebase.`,
    };
  }
}

export function customItemsToVariantSpecs(
  items: CustomCatalogItem[]
): ObjectVariantSpec[] {
  const result: ObjectVariantSpec[] = [];
  for (const item of items) {
    if (item.status !== 'synced' || !item.spec) continue;
    result.push({
      id: item.id,
      type: item.type,
      label: item.title,
      subtitle: item.spec.subtitle || 'Свой предмет',
      primaryHex: item.spec.primaryHex,
      secondaryHex: item.spec.secondaryHex,
      metalHex: item.spec.metalHex,
      roughness: item.spec.roughness,
      metalness: item.spec.metalness,
      textureKind: item.spec.textureKind,
      glassTintHex: item.spec.glassTintHex || undefined,
      shape: item.spec.shape,
      parts: item.spec.parts,
      modelId: item.spec.modelId,
      modelUrl: item.spec.modelUrl,
      glbStoredInCloud: item.spec.glbStoredInCloud,
      triangleCount: item.spec.triangleCount,
      fileSizeBytes: item.spec.fileSizeBytes,
      generationTimeSec: item.spec.generationTimeSec,
      yawFixDeg: item.spec.yawFixDeg,
      glbStyle: item.spec.glbStyle,
      isCustom: true,
      thumbnailUrl: item.thumbnailUrl,
      photoUrl: item.photos[item.preferredPhotoIndex ?? 0] ?? item.photos[0],
      dimensionsM: item.spec.dimensionsM,
      specsText: item.specsText,
      photosCount: item.photos.length,
      updatedAt: item.updatedAt,
    });
  }
  return result;
}
