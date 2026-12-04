import * as THREE from 'three';
import { APT, ROOM } from './dimensions';
import { WallDimensionSegment, WallOpeningDim } from './wallHoverDimensions';

export type WallPaintTextureId =
  | 'smooth_matte'
  | 'textured_paint'
  | 'decorative_plaster'
  | 'satin_silk'
  | 'microcement'
  | 'travertine';

export interface WallPaintSpec {
  texture: WallPaintTextureId;
  color: string;
}

export type WallPaintsMap = Record<string, WallPaintSpec>;

export interface WallPaintTextureOption {
  id: WallPaintTextureId;
  label: string;
  shortLabel: string;
  subtitle: string;
}

export interface WallPaintColorOption {
  hex: string;
  name: string;
}

export const WALL_PAINT_TEXTURES: WallPaintTextureOption[] = [
  {
    id: 'smooth_matte',
    label: 'Обычная покраска',
    shortLabel: 'Обычная',
    subtitle: 'Ровная матовая краска',
  },
  {
    id: 'textured_paint',
    label: 'Фактурная покраска',
    shortLabel: 'Фактурная',
    subtitle: 'Мелкозернистая шагрень валиком',
  },
  {
    id: 'decorative_plaster',
    label: 'Декоративная штукатурка',
    shortLabel: 'Штукатурка',
    subtitle: 'Минеральный рельеф шпателем',
  },
  {
    id: 'satin_silk',
    label: 'Мокрый шёлк',
    shortLabel: 'Шёлк',
    subtitle: 'Мягкие перламутровые переливы',
  },
  {
    id: 'microcement',
    label: 'Микроцемент',
    shortLabel: 'Микроцемент',
    subtitle: 'Матовый арт-бетон с разводами',
  },
  {
    id: 'travertine',
    label: 'Травертин',
    shortLabel: 'Травертин',
    subtitle: 'Слоистый рельеф с бороздками',
  },
];

export const WALL_PAINT_PALETTE: WallPaintColorOption[] = [
  { hex: '#ede8df', name: 'Тёплое молоко' },
  { hex: '#dfd7ca', name: 'Сливочный лён' },
  { hex: '#cfc7bc', name: 'Грейдж' },
  { hex: '#d4c3ae', name: 'Кашемир' },
  { hex: '#c8b099', name: 'Тёплая глина' },
  { hex: '#c78c73', name: 'Терракота' },
  { hex: '#d4b5ae', name: 'Пыльная роза' },
  { hex: '#d3b683', name: 'Мягкая охра' },
  { hex: '#b7c4b4', name: 'Шалфей' },
  { hex: '#839179', name: 'Олива' },
  { hex: '#55685a', name: 'Глубокий хвойный' },
  { hex: '#9fb0ba', name: 'Пыльный синий' },
  { hex: '#6c7c8a', name: 'Сланцевый синий' },
  { hex: '#aeb3b5', name: 'Сканди серый' },
  { hex: '#8b7768', name: 'Тёплый мокко' },
  { hex: '#494d50', name: 'Графит' },
];

export const DEFAULT_WALL_PAINT_TEXTURE: WallPaintTextureId = 'smooth_matte';
export const DEFAULT_WALL_PAINT_COLOR = '#b7c4b4';

const VALID_TEXTURES = new Set<string>(WALL_PAINT_TEXTURES.map((t) => t.id));
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const WALL_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_WALL_PAINTS = 80;

export function normalizeHexColor(hex: string): string {
  const trimmed = hex.trim();
  if (HEX_COLOR_RE.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return DEFAULT_WALL_PAINT_COLOR;
}

export function sanitizeWallPaints(raw: unknown): WallPaintsMap {
  const result: WallPaintsMap = {};
  if (!raw || typeof raw !== 'object') return result;
  let count = 0;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_WALL_PAINTS) break;
    if (!WALL_ID_RE.test(id)) continue;
    if (!value || typeof value !== 'object') continue;
    const rec = value as Record<string, unknown>;
    const texture =
      typeof rec.texture === 'string' && VALID_TEXTURES.has(rec.texture)
        ? (rec.texture as WallPaintTextureId)
        : null;
    const color =
      typeof rec.color === 'string' && HEX_COLOR_RE.test(rec.color.trim())
        ? rec.color.trim().toLowerCase()
        : null;
    if (texture && color) {
      result[id] = { texture, color };
      count += 1;
    }
  }
  return result;
}

export interface WallPickResult {
  wallId: string;
  roomName: string;
  wallName: string;
  anchorWorld: THREE.Vector3;
  hitPoint: THREE.Vector3;
  blocked?: boolean;
  blockedReason?: string;
}

export interface WallPaintSystemHandle {
  group: THREE.Group;
  setCommittedPaints: (paints: WallPaintsMap) => void;
  setPreview: (
    wallId: string | null,
    paint: WallPaintSpec | null,
    mode?: 'hover' | 'selected'
  ) => void;
  pickWallFromNdc: (
    ndc: THREE.Vector2,
    camera: THREE.Camera,
    sceneRoot?: THREE.Object3D
  ) => WallPickResult | null;
  getWallAnchorWorld: (wallId: string) => THREE.Vector3 | null;
  syncCutawayVisibility: () => boolean;
  dispose: () => void;
}

// --- Deterministic tileable noise utilities ---
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createTileableNoise(gridSize: number, seed: number) {
  const rand = mulberry32(seed);
  const g = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < g.length; i++) g[i] = rand();

  return (u: number, v: number) => {
    const x = (((u % 1) + 1) % 1) * gridSize;
    const y = (((v % 1) + 1) % 1) * gridSize;
    const x0 = Math.floor(x) % gridSize;
    const y0 = Math.floor(y) % gridSize;
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = g[y0 * gridSize + x0];
    const n10 = g[y0 * gridSize + x1];
    const n01 = g[y1 * gridSize + x0];
    const n11 = g[y1 * gridSize + x1];
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = normalizeHexColor(hex).slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

interface TextureMapsBundle {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  shadeField: Float32Array;
  size: number;
  repeat: number;
}

/**
 * Generates high-resolution seamless procedural relief fields (bumpMap, roughnessMap, shadeField).
 * All periodic noise queries strictly use INTEGER linear combinations of (u, v) so there are zero
 * tile discontinuities, and full-wall decorative finishes use 1024x1024 with repeat=1 over the
 * wall's full isotropic [0..1] UV span (one continuous unbroken pattern across the entire wall).
 */
function buildProceduralBaseBundle(
  textureId: WallPaintTextureId,
  anisotropy: number
): TextureMapsBundle {
  const isStipple = textureId === 'textured_paint';
  const size = isStipple ? 512 : 1024;
  const repeat = isStipple ? 3 : 1;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  const shadeField = new Float32Array(size * size);

  if (textureId === 'smooth_matte') {
    // Smooth architectural matte paint ("обычная покраска"):
    // Crisp, uniform interior latex finish with ultra-fine eggshell/velvet micro-grain
    const nBroad = createTileableNoise(6, 6007);
    const nVelvet = createTileableNoise(96, 6029);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const broad = nBroad(u, v) - 0.5;
        const velvet = nVelvet(u, v) - 0.5;

        const h = 0.5 + velvet * 0.08 + broad * 0.03;
        const bumpVal = clampByte(h * 255);
        const roughVal = clampByte((0.92 + broad * 0.025 + velvet * 0.015) * 255);

        const idx = y * size + x;
        shadeField[idx] = broad * 2.5 + velvet * 1.4;

        const p = idx * 4;
        bumpImg.data[p] = bumpVal;
        bumpImg.data[p + 1] = bumpVal;
        bumpImg.data[p + 2] = bumpVal;
        bumpImg.data[p + 3] = 255;

        roughImg.data[p] = roughVal;
        roughImg.data[p + 1] = roughVal;
        roughImg.data[p + 2] = roughVal;
        roughImg.data[p + 3] = 255;
      }
    }
  } else if (textureId === 'textured_paint') {
    // Fine roller stipple ("шагрень") — strictly integer frequencies for 100% seamless tiling
    const nRoll = createTileableNoise(4, 7011);
    const nMed = createTileableNoise(28, 7023);
    const nStipple = createTileableNoise(96, 7039);
    const nMicro = createTileableNoise(192, 7057);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const rollerBand = nRoll(u * 2, v) - 0.5;
        const med = nMed(u, v) - 0.5;
        const stipple = nStipple(u, v) - 0.5;
        const micro = nMicro(u, v) - 0.5;

        const h = 0.5 + stipple * 0.44 + micro * 0.28 + med * 0.14 + rollerBand * 0.05;
        const bumpVal = clampByte(h * 255);
        const roughVal = clampByte((0.88 - stipple * 0.09 + rollerBand * 0.035) * 255);

        const idx = y * size + x;
        shadeField[idx] = rollerBand * 6 + med * 6 + stipple * 10 + micro * 6;

        const p = idx * 4;
        bumpImg.data[p] = bumpVal;
        bumpImg.data[p + 1] = bumpVal;
        bumpImg.data[p + 2] = bumpVal;
        bumpImg.data[p + 3] = 255;

        roughImg.data[p] = roughVal;
        roughImg.data[p + 1] = roughVal;
        roughImg.data[p + 2] = roughVal;
        roughImg.data[p + 3] = 255;
      }
    }
  } else if (textureId === 'satin_silk') {
    // Wet silk decorative coating ("мокрый шёлк"):
    // Single continuous full-wall pearlescent brush waves (strictly integer periodic coordinates)
    const nSwirlU = createTileableNoise(5, 9103);
    const nSwirlV = createTileableNoise(5, 9127);
    const nSilkA = createTileableNoise(10, 9151);
    const nSilkB = createTileableNoise(18, 9173);
    const nFiber = createTileableNoise(72, 9199);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const wu = u + (nSwirlU(u, v) - 0.5) * 0.26;
        const wv = v + (nSwirlV(u, v) - 0.5) * 0.26;

        const sweep1 = nSilkA(wu + wv, wv - wu) - 0.5;
        const sweep2 = nSilkB(wu - wv, wu + wv) - 0.5;
        const fiber = nFiber(wu * 2, wv) - 0.5;

        const h = 0.5 + sweep1 * 0.22 + sweep2 * 0.14 + fiber * 0.1;
        const bumpVal = clampByte(h * 255);

        const sheenWave = sweep1 * 0.65 + sweep2 * 0.35;
        const roughF = 0.64 - sheenWave * 0.34 + fiber * 0.05;
        const roughVal = clampByte(THREE.MathUtils.clamp(roughF, 0.34, 0.86) * 255);

        const idx = y * size + x;
        shadeField[idx] = sweep1 * 24 + sweep2 * 14 + fiber * 4;

        const p = idx * 4;
        bumpImg.data[p] = bumpVal;
        bumpImg.data[p + 1] = bumpVal;
        bumpImg.data[p + 2] = bumpVal;
        bumpImg.data[p + 3] = 255;

        roughImg.data[p] = roughVal;
        roughImg.data[p + 1] = roughVal;
        roughImg.data[p + 2] = roughVal;
        roughImg.data[p + 3] = 255;
      }
    }
  } else if (textureId === 'microcement') {
    // Architectural microcement / art-beton ("микроцемент"):
    // Single continuous full-wall mineral clouds, soft steel-trowel arcs, and tiny air pinholes
    const nCloud = createTileableNoise(7, 10111);
    const nMottle = createTileableNoise(16, 10133);
    const nArc = createTileableNoise(22, 10151);
    const nFine = createTileableNoise(96, 10177);
    const nPore = createTileableNoise(180, 10193);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const cloud = nCloud(u, v) - 0.5;
        const mottle = nMottle(u + cloud * 0.14, v - cloud * 0.12) - 0.5;
        const arc = nArc(u + v, v - u) - 0.5;
        const fine = nFine(u, v) - 0.5;
        const poreSample = nPore(u, v);
        const pinhole = poreSample < 0.065 ? -(0.065 - poreSample) * 6.5 : 0;

        const h = 0.5 + arc * 0.24 + mottle * 0.18 + fine * 0.12 + pinhole * 0.55;
        const bumpVal = clampByte(h * 255);

        const roughF = 0.82 - cloud * 0.16 - arc * 0.14 - pinhole * 0.35;
        const roughVal = clampByte(THREE.MathUtils.clamp(roughF, 0.56, 0.98) * 255);

        const idx = y * size + x;
        shadeField[idx] = cloud * 26 + mottle * 16 + arc * 10 + fine * 4 + pinhole * 40;

        const p = idx * 4;
        bumpImg.data[p] = bumpVal;
        bumpImg.data[p + 1] = bumpVal;
        bumpImg.data[p + 2] = bumpVal;
        bumpImg.data[p + 3] = 255;

        roughImg.data[p] = roughVal;
        roughImg.data[p + 1] = roughVal;
        roughImg.data[p + 2] = roughVal;
        roughImg.data[p + 3] = 255;
      }
    }
  } else if (textureId === 'travertine') {
    // Layered travertine plaster ("травертин"):
    // Single continuous full-wall sedimentary horizontal strata & mineral cavities
    const nWarp = createTileableNoise(8, 11213);
    const nStrata = createTileableNoise(10, 11239);
    const nGroove = createTileableNoise(22, 11257);
    const nCavity = createTileableNoise(44, 11279);
    const nSand = createTileableNoise(160, 11299);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const wv = v + (nWarp(u, v * 2) - 0.5) * 0.05;
        const strata = nStrata(u, wv * 3) - 0.5;
        const grooveNoise = nGroove(u, wv * 4);
        const cavityNoise = nCavity(u, wv * 3);
        const sand = nSand(u, v) - 0.5;

        const fissure =
          grooveNoise < 0.24 && cavityNoise < 0.42
            ? -Math.min(1, (0.24 - grooveNoise) * 4.2) * (0.42 - cavityNoise) * 2.4
            : 0;

        const h = 0.58 + strata * 0.22 + sand * 0.14 + fissure * 0.75;
        const bumpVal = clampByte(h * 255);

        const roughF = 0.86 - strata * 0.1 - fissure * 0.28 + sand * 0.06;
        const roughVal = clampByte(THREE.MathUtils.clamp(roughF, 0.66, 0.99) * 255);

        const idx = y * size + x;
        shadeField[idx] = strata * 18 + sand * 6 + fissure * 42;

        const p = idx * 4;
        bumpImg.data[p] = bumpVal;
        bumpImg.data[p + 1] = bumpVal;
        bumpImg.data[p + 2] = bumpVal;
        bumpImg.data[p + 3] = 255;

        roughImg.data[p] = roughVal;
        roughImg.data[p + 1] = roughVal;
        roughImg.data[p + 2] = roughVal;
        roughImg.data[p + 3] = 255;
      }
    }
  } else {
    // Decorative mineral / Venetian plaster ("декоративная штукатурка"):
    // Single continuous full-wall trowel clouds, spatula ridges, and satin/matte sheen
    const nWarpU = createTileableNoise(6, 8111);
    const nWarpV = createTileableNoise(6, 8123);
    const nCloud = createTileableNoise(9, 8147);
    const nTrowel = createTileableNoise(18, 8161);
    const nVein = createTileableNoise(34, 8179);
    const nPit = createTileableNoise(140, 8191);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const wu = u + (nWarpU(u, v) - 0.5) * 0.2;
        const wv = v + (nWarpV(u, v) - 0.5) * 0.2;

        const cloud = nCloud(wu, wv) - 0.5;
        const trowel = nTrowel(wu + wv, wv - wu) - 0.5;
        const ridgeRaw = Math.abs(nVein(wu, wv) - 0.5);
        const ridge = 0.25 - ridgeRaw;
        const pit = nPit(u, v);
        const travertinePore = pit < 0.12 ? -(0.12 - pit) * 3.2 : 0;

        const h = 0.5 + trowel * 0.42 + cloud * 0.24 + ridge * 0.52 + travertinePore * 0.45;
        const bumpVal = clampByte(h * 255);

        const roughF = 0.82 - trowel * 0.24 - ridge * 0.26 - travertinePore * 0.35;
        const roughVal = clampByte(THREE.MathUtils.clamp(roughF, 0.48, 0.98) * 255);

        const idx = y * size + x;
        shadeField[idx] = cloud * 28 + trowel * 22 + ridge * 20 + travertinePore * 30;

        const p = idx * 4;
        bumpImg.data[p] = bumpVal;
        bumpImg.data[p + 1] = bumpVal;
        bumpImg.data[p + 2] = bumpVal;
        bumpImg.data[p + 3] = 255;

        roughImg.data[p] = roughVal;
        roughImg.data[p + 1] = roughVal;
        roughImg.data[p + 2] = roughVal;
        roughImg.data[p + 3] = 255;
      }
    }
  }

  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeat, repeat);
  bumpMap.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeat, repeat);
  roughnessMap.anisotropy = anisotropy;

  return { bumpMap, roughnessMap, shadeField, size, repeat };
}

function buildTintedAlbedoTexture(
  bundle: TextureMapsBundle,
  hexColor: string,
  anisotropy: number
): THREE.CanvasTexture {
  const { size, shadeField, repeat } = bundle;
  const [br, bg, bb] = hexToRgbTuple(hexColor);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  // Scale modulation softly for very dark or very bright colors so texture remains tasteful
  const lum = (0.299 * br + 0.587 * bg + 0.114 * bb) / 255;
  const contrastScale = 0.72 + 0.36 * Math.sin(Math.min(1, Math.max(0, lum)) * Math.PI);

  for (let i = 0; i < shadeField.length; i++) {
    const delta = shadeField[i] * contrastScale;
    const p = i * 4;
    d[p] = clampByte(br + delta);
    d[p + 1] = clampByte(bg + delta * 0.98);
    d[p + 2] = clampByte(bb + delta * 0.94);
    d[p + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = anisotropy;
  return tex;
}

function isObjectChainVisible(obj: THREE.Object3D | undefined): boolean {
  let cur: THREE.Object3D | null | undefined = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function hasIgnoredAncestor(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.userData?.ignoreRaycast) return true;
    cur = cur.parent;
  }
  return false;
}

function isMeshTransparent(obj: THREE.Object3D): boolean {
  const mat = (obj as THREE.Mesh).material;
  if (!mat) return false;
  const list = Array.isArray(mat) ? mat : [mat];
  return list.every((m) => Boolean((m as THREE.Material).transparent) && (m as THREE.Material).opacity < 0.85);
}

interface NormalizedOpening {
  u0: number;
  u1: number;
  bottomY: number;
  topY: number;
  cornerRadius: number;
}

function resolveOpeningBounds(
  op: WallOpeningDim,
  wallLength: number,
  wallHeight: number,
  flipU: boolean
): NormalizedOpening | null {
  const rawA = THREE.MathUtils.clamp(Math.min(op.startM, op.endM), 0, wallLength);
  const rawB = THREE.MathUtils.clamp(Math.max(op.startM, op.endM), 0, wallLength);
  const u0 = flipU ? wallLength - rawB : rawA;
  const u1 = flipU ? wallLength - rawA : rawB;
  if (u1 - u0 < 0.05) return null;

  let bottomY = op.bottomY;
  let topY = op.topY;
  if (bottomY === undefined) {
    bottomY = op.kind === 'window' ? APT.WIN_SILL_Y : 0;
  }
  if (topY === undefined) {
    topY =
      op.kind === 'window'
        ? APT.WIN_TOP_Y
        : op.kind === 'arch'
          ? APT.ARCH_H
          : ROOM.DOOR_H;
  }

  bottomY = THREE.MathUtils.clamp(bottomY, 0, Math.max(0, wallHeight - 0.05));
  topY = THREE.MathUtils.clamp(topY, bottomY + 0.05, wallHeight);
  const maxR = Math.min((u1 - u0) * 0.48, (topY - bottomY) * 0.48);
  const cornerRadius = THREE.MathUtils.clamp(op.cornerRadius ?? 0, 0, maxR);

  return { u0, u1, bottomY, topY, cornerRadius };
}

/**
 * Builds a right-handed planar ShapeGeometry in local (u in [0..L], v in [0..H], w = 0)
 * with exact notches for doors/archways (including rounded shoulders) and holes for windows,
 * plus uniform real-world UVs (1 repeat = 1.35 m x 1.35 m).
 */
function buildWallCutoutGeometry(
  length: number,
  height: number,
  openings: NormalizedOpening[]
): THREE.ShapeGeometry {
  const floorOpenings = openings
    .filter((o) => o.bottomY <= 0.025)
    .sort((a, b) => a.u0 - b.u0);
  const holeOpenings = openings.filter((o) => o.bottomY > 0.025);

  const shape = new THREE.Shape();
  let started = false;
  let cursorU = 0;

  for (const op of floorOpenings) {
    const a = Math.max(cursorU, op.u0);
    const b = Math.min(length, op.u1);
    if (b - a < 0.04) continue;
    const topY = Math.min(height - 0.005, op.topY);
    const touchesStart = !started && a <= 0.002;
    const touchesEnd = b >= length - 0.002;

    if (!started) {
      if (touchesStart) {
        shape.moveTo(0, topY);
      } else {
        shape.moveTo(0, 0);
        shape.lineTo(a, 0);
      }
      started = true;
    } else if (a > cursorU + 0.002) {
      shape.lineTo(a, 0);
    }

    if (op.cornerRadius > 0.02 && topY > op.cornerRadius + 0.05) {
      const r = Math.min(op.cornerRadius, (b - a) * 0.48, topY - 0.02);
      const springY = topY - r;
      if (!touchesStart) {
        shape.lineTo(a, springY);
        shape.absarc(a + r, springY, r, Math.PI, Math.PI * 0.5, true);
      }
      shape.lineTo(touchesEnd ? b : b - r, topY);
      if (!touchesEnd) {
        shape.absarc(b - r, springY, r, Math.PI * 0.5, 0, true);
        shape.lineTo(b, 0);
      }
    } else {
      if (!touchesStart) {
        shape.lineTo(a, topY);
      }
      shape.lineTo(b, topY);
      if (!touchesEnd) {
        shape.lineTo(b, 0);
      }
    }
    cursorU = b;
  }

  if (!started) {
    shape.moveTo(0, 0);
    shape.lineTo(length, 0);
  } else if (cursorU < length - 0.002) {
    shape.lineTo(length, 0);
  }
  shape.lineTo(length, height);
  shape.lineTo(0, height);
  shape.closePath();

  for (const op of holeOpenings) {
    const hole = new THREE.Path();
    hole.moveTo(op.u0, op.bottomY);
    hole.lineTo(op.u1, op.bottomY);
    hole.lineTo(op.u1, op.topY);
    hole.lineTo(op.u0, op.topY);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ShapeGeometry(shape, 24);
  // Map ONE continuous isotropic pattern across the entire wall (u, v strictly inside [0..1], zero tiling seams!)
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const uvArr = new Float32Array(posAttr.count * 2);
  const maxSpan = Math.max(length, height, 0.5);
  for (let i = 0; i < posAttr.count; i++) {
    uvArr[i * 2] = posAttr.getX(i) / maxSpan;
    uvArr[i * 2 + 1] = posAttr.getY(i) / maxSpan;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  geo.computeVertexNormals();
  return geo;
}

interface CompiledPaintWall {
  id: string;
  seg: WallDimensionSegment;
  origin: THREE.Vector3;
  basisX: THREE.Vector3;
  normal: THREE.Vector3;
  mid: THREE.Vector3;
  length: number;
  height: number;
  geometry: THREE.ShapeGeometry;
  paintMesh: THREE.Mesh | null;
  hitMesh: THREE.Mesh;
  blocked: boolean;
  blockedReason?: string;
}

const _raycaster = new THREE.Raycaster();
const _toCam = new THREE.Vector3();
const _worldPt = new THREE.Vector3();
const _basisY = new THREE.Vector3(0, 1, 0);
const _rotMat = new THREE.Matrix4();

export function createWallPaintSystem(
  segments: WallDimensionSegment[],
  anisotropy: number
): WallPaintSystemHandle {
  const group = new THREE.Group();
  group.name = 'WallPaintSystem';

  const paintMeshesGroup = new THREE.Group();
  paintMeshesGroup.name = 'WallPaintOverlays';
  paintMeshesGroup.userData.ignoreRaycast = true;
  group.add(paintMeshesGroup);

  const hitMeshesGroup = new THREE.Group();
  hitMeshesGroup.name = 'WallPaintHitProxies';
  hitMeshesGroup.userData.ignoreRaycast = true;
  group.add(hitMeshesGroup);

  const hitMat = new THREE.MeshBasicMaterial({
    visible: false,
    side: THREE.FrontSide,
  });

  const placeholderMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const compiled: CompiledPaintWall[] = [];
  const byId = new Map<string, CompiledPaintWall>();
  const hitMeshes: THREE.Mesh[] = [];

  for (const seg of segments) {
    const isBlockedWithReason = seg.paintable === false && Boolean(seg.nonPaintableReason);
    if (seg.paintable === false && !isBlockedWithReason) continue;

    const start = new THREE.Vector3(...seg.start);
    const end = new THREE.Vector3(...seg.end);
    const tangent = new THREE.Vector3().subVectors(end, start);
    const length = tangent.length();
    if (length < 0.05 || seg.height < 0.08) continue;
    tangent.divideScalar(length);

    const normal = new THREE.Vector3(...seg.normal).normalize();
    // Right-handed horizontal tangent: basisX x (0,1,0) = normal
    const basisX = new THREE.Vector3(normal.z, 0, -normal.x);
    if (basisX.lengthSq() < 1e-4) {
      basisX.copy(tangent);
    } else {
      basisX.normalize();
    }

    const flipU = basisX.dot(tangent) < 0;
    const origin = flipU ? end.clone() : start.clone();

    const openings: NormalizedOpening[] = [];
    if (seg.openings) {
      for (const op of seg.openings) {
        const normOp = resolveOpeningBounds(op, length, seg.height, flipU);
        if (normOp) openings.push(normOp);
      }
    }

    const geometry = buildWallCutoutGeometry(length, seg.height, openings);

    // Build world orientation matrix from (basisX, +Y, normal)
    _rotMat.makeBasis(basisX, _basisY, normal);
    const quat = new THREE.Quaternion().setFromRotationMatrix(_rotMat);

    // Painted surface overlay positioned 4.5 mm proud of the plaster wall face (omitted for tiled/blocked walls)
    let paintMesh: THREE.Mesh | null = null;
    if (!isBlockedWithReason) {
      paintMesh = new THREE.Mesh(geometry, placeholderMat);
      paintMesh.position.copy(origin).addScaledVector(normal, 0.0045);
      paintMesh.quaternion.copy(quat);
      paintMesh.castShadow = false;
      paintMesh.receiveShadow = true;
      paintMesh.visible = false;
      paintMesh.matrixAutoUpdate = false;
      paintMesh.updateMatrix();
      paintMesh.userData.ignoreRaycast = true;
      paintMeshesGroup.add(paintMesh);
    }

    // Raycast hit proxy flush with wall face (offset 5 mm)
    const hitMesh = new THREE.Mesh(geometry, hitMat);
    hitMesh.position.copy(origin).addScaledVector(normal, 0.005);
    hitMesh.quaternion.copy(quat);
    hitMesh.matrixAutoUpdate = false;
    hitMesh.updateMatrix();
    hitMesh.userData.paintWallId = seg.id;
    hitMeshesGroup.add(hitMesh);
    hitMeshes.push(hitMesh);

    const mid = new THREE.Vector3()
      .addVectors(start, end)
      .multiplyScalar(0.5);
    mid.y = start.y + seg.height * 0.5;

    const item: CompiledPaintWall = {
      id: seg.id,
      seg,
      origin,
      basisX,
      normal,
      mid,
      length,
      height: seg.height,
      geometry,
      paintMesh,
      hitMesh,
      blocked: isBlockedWithReason,
      blockedReason: seg.nonPaintableReason,
    };
    compiled.push(item);
    byId.set(seg.id, item);
  }

  // Highlight outline (crisp glowing perimeter around hovered/selected wall)
  const outlinePositions = new Float32Array(15);
  const outlineGeo = new THREE.BufferGeometry();
  outlineGeo.setAttribute('position', new THREE.BufferAttribute(outlinePositions, 3));
  const outlineMat = new THREE.LineBasicMaterial({
    color: 0xa4dfb8,
    transparent: true,
    opacity: 0.92,
    depthTest: true,
    depthWrite: false,
  });
  const outlineLoop = new THREE.Line(outlineGeo, outlineMat);
  outlineLoop.visible = false;
  outlineLoop.renderOrder = 14;
  outlineLoop.userData.ignoreRaycast = true;
  group.add(outlineLoop);

  // Lazy procedural base bundles (created only on first paint/hover!)
  const baseBundles = new Map<WallPaintTextureId, TextureMapsBundle>();
  const materialCache = new Map<string, THREE.MeshStandardMaterial>();
  const albedoCache = new Map<string, THREE.CanvasTexture>();

  const getBaseBundle = (textureId: WallPaintTextureId): TextureMapsBundle => {
    let b = baseBundles.get(textureId);
    if (!b) {
      b = buildProceduralBaseBundle(textureId, anisotropy);
      baseBundles.set(textureId, b);
    }
    return b;
  };

  const MATERIAL_PRESETS: Record<
    WallPaintTextureId,
    { bumpScale: number; roughness: number; metalness: number; envMapIntensity: number }
  > = {
    smooth_matte: { bumpScale: 0.0025, roughness: 0.93, metalness: 0.01, envMapIntensity: 0.24 },
    textured_paint: { bumpScale: 0.011, roughness: 0.94, metalness: 0.02, envMapIntensity: 0.3 },
    decorative_plaster: { bumpScale: 0.022, roughness: 0.86, metalness: 0.03, envMapIntensity: 0.44 },
    satin_silk: { bumpScale: 0.006, roughness: 0.72, metalness: 0.14, envMapIntensity: 0.65 },
    microcement: { bumpScale: 0.016, roughness: 0.85, metalness: 0.04, envMapIntensity: 0.4 },
    travertine: { bumpScale: 0.024, roughness: 0.91, metalness: 0.02, envMapIntensity: 0.34 },
  };

  const getPaintMaterial = (spec: WallPaintSpec): THREE.MeshStandardMaterial => {
    const color = normalizeHexColor(spec.color);
    const key = `${spec.texture}:${color}`;
    let mat = materialCache.get(key);
    if (!mat) {
      const bundle = getBaseBundle(spec.texture);
      const albedo = buildTintedAlbedoTexture(bundle, color, anisotropy);
      albedoCache.set(key, albedo);
      const preset = MATERIAL_PRESETS[spec.texture] ?? MATERIAL_PRESETS.smooth_matte;
      mat = new THREE.MeshStandardMaterial({
        map: albedo,
        bumpMap: bundle.bumpMap,
        bumpScale: preset.bumpScale,
        roughnessMap: bundle.roughnessMap,
        roughness: preset.roughness,
        metalness: preset.metalness,
        envMapIntensity: preset.envMapIntensity,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      materialCache.set(key, mat);
    }
    return mat;
  };

  let committedPaints: WallPaintsMap = {};
  let previewWallId: string | null = null;
  let previewSpec: WallPaintSpec | null = null;
  let previewMode: 'hover' | 'selected' = 'hover';

  const updateOutlineForWall = (wall: CompiledPaintWall | null) => {
    if (!wall || (wall.seg.cutawayGroup && !isObjectChainVisible(wall.seg.cutawayGroup))) {
      outlineLoop.visible = false;
      return;
    }
    const inset = 0.008;
    const out = 0.011;
    const ox = wall.origin.x + wall.normal.x * out;
    const oy = wall.origin.y;
    const oz = wall.origin.z + wall.normal.z * out;
    const bx = wall.basisX.x;
    const bz = wall.basisX.z;
    const u0 = inset;
    const u1 = Math.max(u0 + 0.02, wall.length - inset);
    const v0 = inset;
    const v1 = Math.max(v0 + 0.02, wall.height - inset);

    const pts: Array<[number, number, number]> = [
      [ox + bx * u0, oy + v0, oz + bz * u0],
      [ox + bx * u1, oy + v0, oz + bz * u1],
      [ox + bx * u1, oy + v1, oz + bz * u1],
      [ox + bx * u0, oy + v1, oz + bz * u0],
      [ox + bx * u0, oy + v0, oz + bz * u0],
    ];
    for (let i = 0; i < 5; i++) {
      outlinePositions[i * 3] = pts[i][0];
      outlinePositions[i * 3 + 1] = pts[i][1];
      outlinePositions[i * 3 + 2] = pts[i][2];
    }
    (outlineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    outlineGeo.computeBoundingSphere();
    outlineMat.color.setHex(previewMode === 'selected' ? 0xf0c46c : 0x9ce2b4);
    outlineLoop.visible = true;
  };

  const applyAllWallStates = (): boolean => {
    let changed = false;
    for (let i = 0; i < compiled.length; i++) {
      const w = compiled[i];
      if (!w.paintMesh || w.blocked) continue;
      const cutawayVisible = !w.seg.cutawayGroup || isObjectChainVisible(w.seg.cutawayGroup);
      const spec =
        previewWallId === w.id && previewSpec
          ? previewSpec
          : committedPaints[w.id] ?? null;
      const shouldShow = Boolean(spec) && cutawayVisible;
      if (w.paintMesh.visible !== shouldShow) {
        w.paintMesh.visible = shouldShow;
        changed = true;
      }
      if (spec && shouldShow) {
        const nextMat = getPaintMaterial(spec);
        if (w.paintMesh.material !== nextMat) {
          w.paintMesh.material = nextMat;
          changed = true;
        }
      }
    }

    const activeWall = previewWallId ? byId.get(previewWallId) ?? null : null;
    const prevOutlineVis = outlineLoop.visible;
    updateOutlineForWall(activeWall && !activeWall.blocked ? activeWall : null);
    if (outlineLoop.visible !== prevOutlineVis) {
      changed = true;
    }
    return changed;
  };

  const setCommittedPaints = (paints: WallPaintsMap) => {
    committedPaints = { ...paints };
    applyAllWallStates();
  };

  const setPreview = (
    wallId: string | null,
    paint: WallPaintSpec | null,
    mode: 'hover' | 'selected' = 'hover'
  ) => {
    const sameWall = previewWallId === wallId;
    const sameMode = previewMode === mode;
    const sameSpec =
      previewSpec === paint ||
      (previewSpec !== null &&
        paint !== null &&
        previewSpec.texture === paint.texture &&
        previewSpec.color === paint.color);
    if (sameWall && sameMode && sameSpec) return;

    previewWallId = wallId;
    previewSpec = paint ? { ...paint } : null;
    previewMode = mode;
    applyAllWallStates();
  };

  const pickWallFromNdc = (
    ndc: THREE.Vector2,
    camera: THREE.Camera,
    sceneRoot?: THREE.Object3D
  ): WallPickResult | null => {
    if (hitMeshes.length === 0) return null;

    _raycaster.setFromCamera(ndc, camera);
    const hits = _raycaster.intersectObjects(hitMeshes, false);
    if (hits.length === 0) return null;

    let bestHit: THREE.Intersection | null = null;
    let bestWall: CompiledPaintWall | null = null;

    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      const wallId = hit.object.userData.paintWallId as string | undefined;
      if (!wallId) continue;
      const wall = byId.get(wallId);
      if (!wall) continue;
      if (wall.seg.cutawayGroup && !isObjectChainVisible(wall.seg.cutawayGroup)) {
        continue;
      }
      _toCam.subVectors(camera.position, hit.point).normalize();
      if (_toCam.dot(wall.normal) <= 0.04) {
        continue;
      }
      bestHit = hit;
      bestWall = wall;
      break;
    }

    if (!bestHit || !bestWall) return null;

    // Verify no closer opaque architectural wall is occluding the picked wall face
    if (sceneRoot) {
      const sceneHits = _raycaster.intersectObject(sceneRoot, true);
      for (let i = 0; i < sceneHits.length; i++) {
        const sh = sceneHits[i];
        if (sh.distance >= bestHit.distance - 0.05) break;
        const obj = sh.object;
        if (
          obj instanceof THREE.Sprite ||
          obj instanceof THREE.Line ||
          obj instanceof THREE.LineSegments ||
          hasIgnoredAncestor(obj) ||
          !isObjectChainVisible(obj) ||
          isMeshTransparent(obj)
        ) {
          continue;
        }
        // Only treat structural non-editable walls/floors as solid occluders so a small sofa/table doesn't block painting the wall behind it
        if (!obj.userData?.editableId) {
          // Check if it's a real occluder significantly closer (> 0.14 m) than the wall
          if (bestHit.distance - sh.distance > 0.14) {
            // Check parent chain for editable furniture (allow painting walls behind furniture!)
            let isEditable = false;
            let cur: THREE.Object3D | null = obj;
            while (cur) {
              if (cur.userData?.editableId) {
                isEditable = true;
                break;
              }
              cur = cur.parent;
            }
            if (!isEditable) {
              return null;
            }
          }
        }
      }
    }

    // Place anchor slightly proud of the clicked point on the wall so the on-wall buttons sit right there
    const anchorY = THREE.MathUtils.clamp(
      bestHit.point.y,
      bestWall.origin.y + Math.min(0.65, bestWall.height * 0.35),
      bestWall.origin.y + Math.max(bestWall.height * 0.65, bestWall.height - 0.45)
    );
    _worldPt.set(bestHit.point.x, anchorY, bestHit.point.z).addScaledVector(bestWall.normal, 0.04);

    return {
      wallId: bestWall.id,
      roomName: bestWall.seg.roomName,
      wallName: bestWall.seg.wallName,
      anchorWorld: _worldPt.clone(),
      hitPoint: bestHit.point.clone(),
      ...(bestWall.blocked
        ? { blocked: true, blockedReason: bestWall.blockedReason ?? 'Плитку красить нельзя' }
        : {}),
    };
  };

  const getWallAnchorWorld = (wallId: string): THREE.Vector3 | null => {
    const wall = byId.get(wallId);
    if (!wall) return null;
    return wall.mid.clone().addScaledVector(wall.normal, 0.05);
  };

  const syncCutawayVisibility = (): boolean => {
    return applyAllWallStates();
  };

  const dispose = () => {
    group.parent?.remove(group);
    compiled.forEach((w) => {
      w.geometry.dispose();
    });
    hitMat.dispose();
    placeholderMat.dispose();
    outlineGeo.dispose();
    outlineMat.dispose();
    materialCache.forEach((m) => m.dispose());
    materialCache.clear();
    albedoCache.forEach((t) => t.dispose());
    albedoCache.clear();
    baseBundles.forEach((b) => {
      b.bumpMap.dispose();
      b.roughnessMap.dispose();
    });
    baseBundles.clear();
  };

  return {
    group,
    setCommittedPaints,
    setPreview,
    pickWallFromNdc,
    getWallAnchorWorld,
    syncCutawayVisibility,
    dispose,
  };
}
