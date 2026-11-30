import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Free-Tier multimodal Gemini model (requires @google/genai >= 2.29.1)
const GEMINI_CATALOG_MODEL = 'gemini-4-hydrogen';

const ALLOWED_TYPES = new Set([
  'sofa',
  'bed',
  'chair',
  'table',
  'storage',
  'kitchen',
  'lighting',
  'art',
  'mirror',
  'rug',
  'textile',
  'partition',
  'media_decor',
  'decor',
  'bath_fixtures',
]);

const ALLOWED_TEXTURE_KINDS = new Set([
  'fabric',
  'wood',
  'stone',
  'matte',
  'art_arch',
  'art_botanic',
  'art_mono',
  'art_terracotta',
]);

const ALLOWED_SILHOUETTES = new Set([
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

const ALLOWED_LEG_STYLES = new Set(['straight', 'tapered', 'sled', 'plinth', 'floating']);
const ALLOWED_GLASS_ZONES = new Set(['none', 'top', 'left', 'right', 'full', 'center']);
const ALLOWED_HANDLE_STYLES = new Set([
  'none',
  'vertical_bar',
  'horizontal_bar',
  'knob',
  'edge_pull',
]);
const ALLOWED_BAY_KINDS = new Set([
  'door',
  'open_shelves',
  'drawers',
  'glass_door',
  'glass_top_door',
  'open_top_door',
]);
const ALLOWED_GLASS_FRAME_STYLES = new Set(['body', 'metal', 'secondary']);
const ALLOWED_PART_KINDS = new Set(['box', 'cylinder', 'torus', 'sphere', 'capsule']);
const ALLOWED_PART_AXES = new Set(['x', 'y', 'z']);
const ALLOWED_PART_MATERIALS = new Set(['primary', 'secondary', 'metal', 'glass', 'emissive', 'dark']);
const PARTS_REQUIRED_TYPES = new Set(['bath_fixtures', 'kitchen', 'media_decor', 'decor']);

const ALLOWED_SILHOUETTES_BY_TYPE: Record<string, Set<string>> = {
  storage: new Set([
    'vitrine_cabinet',
    'sideboard_doors',
    'chest_drawers',
    'open_shelving',
    'wardrobe_tall',
    'floating_console',
  ]),
  table: new Set(['rect_legs', 'round_pedestal', 'oval_glass', 'nesting_plinth']),
  chair: new Set(['dining_upholstered', 'lounge_armchair', 'round_pouf']),
  sofa: new Set(['straight_legs', 'l_sectional', 'low_modular']),
  bed: new Set(['upholstered_panel', 'wood_frame_bed', 'tall_winged_bed']),
  lighting: new Set(['arc_floor_lamp', 'tripod_shade', 'linear_pendant', 'globe_pendant', 'wall_sconce']),
  art: new Set(['framed_art']),
  mirror: new Set(['arch_mirror', 'round_mirror', 'framed_art']),
};

const DEFAULT_SILHOUETTE_BY_TYPE: Record<string, string> = {
  storage: 'sideboard_doors',
  table: 'rect_legs',
  chair: 'dining_upholstered',
  sofa: 'straight_legs',
  bed: 'upholstered_panel',
  lighting: 'tripod_shade',
  art: 'framed_art',
  mirror: 'arch_mirror',
};

const TYPE_DESCRIPTIONS: Record<string, string> = {
  sofa: 'Диван / мягкая зона (sofa)',
  bed: 'Кровать (bed)',
  chair: 'Стул, кресло или пуф (chair)',
  table: 'Стол или столик (table)',
  storage: 'Шкаф, витрина, тумба, комод, стеллаж или консоль (storage)',
  kitchen: 'Кухонный гарнитур, фасад или бытовая техника (холодильник, духовка, посудомойка, микроволновка, кофемашина) (kitchen)',
  lighting: 'Светильник, торшер, подвес или бра (lighting)',
  art: 'Картина или постер в раме (art)',
  mirror: 'Зеркало с подсветкой или в раме (mirror)',
  rug: 'Ковёр (rug)',
  textile: 'Шторы / портьеры (textile)',
  partition: 'Перегородка в арке / стеклянная перегородка (partition)',
  media_decor: 'ТВ-зона, телевизор, акустика или стеновая панель за ТВ (media_decor)',
  decor: 'Декор, растение в кашпо, ваза, книги, скульптура или мелкая техника (decor)',
  bath_fixtures: 'Сантехника и техника для санузла: стиральная/сушильная машина, тумба с раковиной, ванна, унитаз, полотенцесушитель, смеситель, душ (bath_fixtures)',
};

const DATA_URL_IMAGE_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const FURNITURE_3D_ITEM_ID_REGEX = /^[a-zA-Z0-9._-]{1,120}$/;
const FURNITURE_3D_MODEL_ID_REGEX = /^[a-zA-Z0-9._-]{1,120}$/;
const FURNITURE_3D_ALLOWED_YAW = new Set([0, 90, 180, -90]);
const FURNITURE_3D_MAX_JSON_BYTES = 15_000_000;

interface Furniture3DConfig {
  baseUrl: string;
  publicBaseUrl?: string;
  token: string;
  hostname: string;
  protocol: string;
  isPrivateOrLoopback: boolean;
}

function isPrivateOrTailscaleHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local')) {
    return true;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  // Tailscale CGNAT range 100.64.0.0/10 (100.64.0.0 – 100.127.255.255)
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function getFurniture3DConfig(): Furniture3DConfig | null {
  const rawUrl = process.env.FURNITURE_3D_API_URL?.trim();
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const baseUrl = parsed.href.endsWith('/') ? parsed.href : `${parsed.href}/`;
    const token = process.env.FURNITURE_3D_API_TOKEN?.trim() ?? '';
    const isPrivateOrLoopback = isPrivateOrTailscaleHost(parsed.hostname);
    // Only expose a clean credential-free public HTTPS base URL (e.g. Tailscale Funnel)
    // so static deployments like GitHub Pages can fetch tokenless /models/{modelId}.glb directly.
    const cleanPath = parsed.pathname.endsWith('/') ? parsed.pathname : `${parsed.pathname}/`;
    const publicBaseUrl =
      !isPrivateOrLoopback && parsed.protocol === 'https:'
        ? `${parsed.origin}${cleanPath}`
        : undefined;
    return {
      baseUrl,
      publicBaseUrl,
      token,
      hostname: parsed.hostname,
      protocol: parsed.protocol,
      isPrivateOrLoopback,
    };
  } catch {
    return null;
  }
}

function resolveFurniture3DUrl(baseUrl: string, pathWithoutLeadingSlash: string): string {
  const clean = pathWithoutLeadingSlash.replace(/^\/+/, '');
  return new URL(clean, baseUrl).href;
}

function describeFurniture3DNetworkError(err: unknown, cfg: Furniture3DConfig): string {
  if (cfg.isPrivateOrLoopback) {
    return 'Указан локальный или внутренний IP-адрес Tailscale (127.0.0.1 / 100.x.x.x / LAN), который недоступен из облачного сервера. Включите Tailscale Funnel и укажите публичный HTTPS-адрес вида https://<имя>.<tailnet>.ts.net в FURNITURE_3D_API_URL.';
  }
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e?.cause?.code || '';
  if (e?.name === 'AbortError' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ETIMEDOUT') {
    return 'Таймаут подключения к серверу Furniture 3D (сервер не ответил за 10 с). Проверьте, что контейнер запущен и Tailscale Funnel открыт наружу (tailscale funnel status).';
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return `Не удалось разрешить домен Furniture 3D (${code}). Проверьте адрес в FURNITURE_3D_API_URL (должен быть публичный адрес Tailscale Funnel).`;
  }
  if (code === 'ECONNREFUSED') {
    return 'Соединение отклонено (ECONNREFUSED). Убедитесь, что контейнер Furniture 3D запущен и Funnel пробрасывает нужный порт.';
  }
  if (
    code.includes('CERT') ||
    code.includes('TLS') ||
    code.includes('SSL') ||
    (e?.cause?.message ?? '').toLowerCase().includes('certificate')
  ) {
    return `Ошибка HTTPS/TLS-сертификата (${code || 'TLS'}). Убедитесь, что используется HTTPS-адрес Tailscale Funnel с валидным сертификатом.`;
  }
  return `Нет связи с сервером Furniture 3D (${code || e?.name || 'network error'}). Проверьте Tailscale Funnel и состояние контейнера.`;
}

function parseRetryAfterSec(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const trimmed = headerVal.trim();
  const asNum = Number(trimmed);
  if (Number.isFinite(asNum) && asNum > 0) {
    return Math.ceil(asNum);
  }
  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    const delta = Math.ceil((asDate - Date.now()) / 1000);
    return delta > 0 ? delta : undefined;
  }
  return undefined;
}

function extractUpstreamErrorMessage(parsed: unknown): string {
  if (!parsed || typeof parsed !== 'object') return '';
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
  if (typeof obj.detail === 'string' && obj.detail.trim()) return obj.detail.trim();
  if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
  return '';
}

function formatFurniture3DUpstreamError(
  status: number,
  upstreamMsg: string,
  retryAfterSec?: number
): string {
  if (status === 401) {
    return 'Ошибка авторизации Furniture 3D API (401). Проверьте токен FURNITURE_3D_API_TOKEN в настройках сервера.';
  }
  if (status === 413) {
    return 'Запрос превышает лимит 15 МБ (413). Уменьшите размер или число фотографий.';
  }
  if (status === 422) {
    return upstreamMsg
      ? `Сервер отклонил параметры генерации (422): ${upstreamMsg.slice(0, 180)}`
      : 'Сервер отклонил параметры генерации (422). Проверьте фото, тип и описание предмета.';
  }
  if (status === 429) {
    return retryAfterSec
      ? `Очередь 3D-генерации заполнена (429). Повторите попытку примерно через ${retryAfterSec} сек.`
      : 'Очередь 3D-генерации заполнена (429). Подождите завершения текущей задачи и повторите.';
  }
  if (status === 503) {
    return upstreamMsg
      ? `Сервис 3D-генерации временно недоступен (503): ${upstreamMsg.slice(0, 180)}`
      : 'Сервис 3D-генерации временно недоступен (503). Проверьте, запущен ли контейнер и GPU.';
  }
  return upstreamMsg
    ? `Ошибка Furniture 3D API (${status}): ${upstreamMsg.slice(0, 180)}`
    : `Ошибка Furniture 3D API (HTTP ${status}).`;
}

function sanitizeFurniture3DResponse(
  raw: Record<string, unknown>,
  fallbackModelId?: string,
  publicBaseUrl?: string
): {
  modelId: string;
  modelUrl: string;
  dimensionsM?: [number, number, number];
  primaryHex?: string;
  secondaryHex?: string;
  subtitle?: string;
  triangleCount?: number;
  fileSizeBytes?: number;
  generationTimeSec?: number;
} | null {
  const modelId =
    typeof raw.modelId === 'string' && FURNITURE_3D_MODEL_ID_REGEX.test(raw.modelId.trim())
      ? raw.modelId.trim()
      : fallbackModelId && FURNITURE_3D_MODEL_ID_REGEX.test(fallbackModelId)
        ? fallbackModelId
        : '';
  const rawModelUrl = typeof raw.modelUrl === 'string' ? raw.modelUrl.trim() : '';
  if (!modelId) return null;

  const relativePath = rawModelUrl.startsWith('/')
    ? rawModelUrl.slice(0, 200)
    : `/models/${encodeURIComponent(modelId)}.glb`;

  let modelUrl = relativePath;
  if (publicBaseUrl) {
    try {
      const absUrl = resolveFurniture3DUrl(publicBaseUrl, relativePath);
      if (absUrl.length <= 290 && absUrl.endsWith('.glb')) {
        modelUrl = absUrl;
      }
    } catch {
      // Keep relative path fallback
    }
  }

  let dimensionsM: [number, number, number] | undefined;
  if (Array.isArray(raw.dimensionsM) && raw.dimensionsM.length === 3) {
    const [w, h, d] = raw.dimensionsM;
    if (
      typeof w === 'number' &&
      typeof h === 'number' &&
      typeof d === 'number' &&
      Number.isFinite(w) &&
      Number.isFinite(h) &&
      Number.isFinite(d) &&
      w >= 0.05 &&
      w <= 6.0 &&
      h >= 0.04 &&
      h <= 3.5 &&
      d >= 0.04 &&
      d <= 5.0
    ) {
      dimensionsM = [
        Number(w.toFixed(3)),
        Number(h.toFixed(3)),
        Number(d.toFixed(3)),
      ];
    }
  }

  const primaryHex =
    typeof raw.primaryHex === 'string' && HEX_COLOR_REGEX.test(raw.primaryHex.trim())
      ? raw.primaryHex.trim().toLowerCase()
      : undefined;
  const secondaryHex =
    typeof raw.secondaryHex === 'string' && HEX_COLOR_REGEX.test(raw.secondaryHex.trim())
      ? raw.secondaryHex.trim().toLowerCase()
      : undefined;
  const subtitle =
    typeof raw.subtitle === 'string' && raw.subtitle.trim()
      ? raw.subtitle.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 115)
      : undefined;
  const triangleCount =
    typeof raw.triangleCount === 'number' &&
    Number.isFinite(raw.triangleCount) &&
    raw.triangleCount >= 0 &&
    raw.triangleCount <= 2_000_000
      ? Math.round(raw.triangleCount)
      : undefined;
  const fileSizeBytes =
    typeof raw.fileSizeBytes === 'number' &&
    Number.isFinite(raw.fileSizeBytes) &&
    raw.fileSizeBytes >= 0 &&
    raw.fileSizeBytes <= 150_000_000
      ? Math.round(raw.fileSizeBytes)
      : undefined;
  const generationTimeSec =
    typeof raw.generationTimeSec === 'number' &&
    Number.isFinite(raw.generationTimeSec) &&
    raw.generationTimeSec >= 0 &&
    raw.generationTimeSec <= 3600
      ? Number(raw.generationTimeSec.toFixed(2))
      : undefined;

  return {
    modelId,
    modelUrl,
    ...(dimensionsM ? { dimensionsM } : {}),
    ...(primaryHex ? { primaryHex } : {}),
    ...(secondaryHex ? { secondaryHex } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(triangleCount !== undefined ? { triangleCount } : {}),
    ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
    ...(generationTimeSec !== undefined ? { generationTimeSec } : {}),
  };
}

interface AnalyzeRequestBody {
  type?: unknown;
  title?: unknown;
  specsText?: unknown;
  feedbackText?: unknown;
  previousSpec?: unknown;
  photos?: unknown;
}

interface ParsedShapeSpec {
  silhouette: string;
  columns: number;
  rows: number;
  legStyle: string;
  legHeightM: number;
  glassZone: string;
  hasFluting: boolean;
  hasTopContrast: boolean;
  handleStyle: string;
  hasBacklight: boolean;
  bays?: string[];
  glassFrameStyle?: string;
  upperSectionRatio?: number;
}

interface ParsedPartSpec {
  kind: string;
  axis?: string;
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  mat: string;
  colorHex?: string;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
}

interface ParsedCatalogSpec {
  primaryHex: string;
  secondaryHex: string;
  metalHex: string;
  roughness: number;
  metalness: number;
  textureKind: string;
  glassTintHex: string;
  dimensionsM?: [number, number, number];
  shape?: ParsedShapeSpec;
  parts?: ParsedPartSpec[];
  subtitle: string;
}

function normalizeHex(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (HEX_COLOR_REGEX.test(trimmed)) {
      return trimmed.toLowerCase();
    }
  }
  return fallback;
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number(Math.max(min, Math.min(max, value)).toFixed(3));
  }
  return fallback;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(min, Math.min(max, Math.round(value)));
  }
  return fallback;
}

function sanitizeParsedSpec(raw: Record<string, unknown>, itemType: string): ParsedCatalogSpec {
  const defaultTex =
    itemType === 'sofa' ||
    itemType === 'bed' ||
    itemType === 'chair' ||
    itemType === 'textile' ||
    itemType === 'rug'
      ? 'fabric'
      : itemType === 'table' || itemType === 'storage' || itemType === 'partition'
        ? 'wood'
        : itemType === 'decor'
          ? 'stone'
          : itemType === 'art'
            ? 'art_arch'
            : 'matte';

  const textureKind =
    typeof raw.textureKind === 'string' && ALLOWED_TEXTURE_KINDS.has(raw.textureKind)
      ? raw.textureKind
      : defaultTex;

  const primaryHex = normalizeHex(raw.primaryHex, '#cfc7ba');
  const secondaryHex = normalizeHex(raw.secondaryHex, '#b5aa99');
  const metalHex = normalizeHex(raw.metalHex, '#333638');
  const glassTintRaw = typeof raw.glassTintHex === 'string' ? raw.glassTintHex.trim() : '';
  const glassTintHex = HEX_COLOR_REGEX.test(glassTintRaw) ? glassTintRaw.toLowerCase() : '';

  const roughness = clampNum(raw.roughness, 0.08, 0.98, textureKind === 'fabric' ? 0.9 : 0.56);
  const metalness = clampNum(raw.metalness, 0.0, 0.95, 0.04);

  const w = typeof raw.widthM === 'number' && Number.isFinite(raw.widthM) ? raw.widthM : 0;
  const h = typeof raw.heightM === 'number' && Number.isFinite(raw.heightM) ? raw.heightM : 0;
  const d = typeof raw.depthM === 'number' && Number.isFinite(raw.depthM) ? raw.depthM : 0;

  let dimensionsM: [number, number, number] | undefined;
  if (w >= 0.08 && w <= 5.5 && h >= 0.05 && h <= 3.2 && d >= 0.04 && d <= 4.5) {
    dimensionsM = [
      Number(w.toFixed(3)),
      Number(h.toFixed(3)),
      Number(d.toFixed(3)),
    ];
  }

  let shape: ParsedShapeSpec | undefined;
  if (itemType in DEFAULT_SILHOUETTE_BY_TYPE) {
    const allowedForType = ALLOWED_SILHOUETTES_BY_TYPE[itemType] ?? ALLOWED_SILHOUETTES;
    const rawSilhouette = typeof raw.silhouette === 'string' ? raw.silhouette.trim() : '';
    const silhouette = allowedForType.has(rawSilhouette)
      ? rawSilhouette
      : DEFAULT_SILHOUETTE_BY_TYPE[itemType];
    const legStyle =
      typeof raw.legStyle === 'string' && ALLOWED_LEG_STYLES.has(raw.legStyle)
        ? raw.legStyle
        : silhouette === 'floating_console' ||
            itemType === 'art' ||
            itemType === 'mirror' ||
            itemType === 'lighting'
          ? 'floating'
          : 'straight';
    const glassZone =
      typeof raw.glassZone === 'string' && ALLOWED_GLASS_ZONES.has(raw.glassZone)
        ? raw.glassZone
        : silhouette === 'vitrine_cabinet'
          ? 'top'
          : 'none';
    const handleStyle =
      typeof raw.handleStyle === 'string' && ALLOWED_HANDLE_STYLES.has(raw.handleStyle)
        ? raw.handleStyle
        : itemType === 'storage'
          ? 'vertical_bar'
          : 'none';

    const parsedCols = clampInt(raw.columns, 1, 4, 2);
    let bays: string[] | undefined;
    if (itemType === 'storage' && Array.isArray(raw.bays)) {
      const cleanedBays = raw.bays
        .filter((b): b is string => typeof b === 'string' && ALLOWED_BAY_KINDS.has(b.trim()))
        .map((b) => b.trim())
        .slice(0, 4);
      if (cleanedBays.length >= 1) {
        bays = cleanedBays;
      }
    }

    const glassFrameStyle =
      itemType === 'storage' &&
      typeof raw.glassFrameStyle === 'string' &&
      ALLOWED_GLASS_FRAME_STYLES.has(raw.glassFrameStyle.trim())
        ? raw.glassFrameStyle.trim()
        : undefined;

    const upperSectionRatio =
      itemType === 'storage' &&
      typeof raw.upperSectionRatio === 'number' &&
      Number.isFinite(raw.upperSectionRatio) &&
      raw.upperSectionRatio >= 0.25 &&
      raw.upperSectionRatio <= 0.75
        ? Number(raw.upperSectionRatio.toFixed(2))
        : undefined;

    shape = {
      silhouette,
      columns: bays ? bays.length : parsedCols,
      rows: clampInt(raw.rows, 1, 4, 2),
      legStyle,
      legHeightM: clampNum(raw.legHeightM, 0, 0.75, legStyle === 'floating' ? 0 : 0.14),
      glassZone,
      hasFluting: Boolean(raw.hasFluting),
      hasTopContrast: Boolean(raw.hasTopContrast),
      handleStyle,
      hasBacklight: Boolean(raw.hasBacklight),
      ...(bays ? { bays } : {}),
      ...(glassFrameStyle ? { glassFrameStyle } : {}),
      ...(upperSectionRatio !== undefined ? { upperSectionRatio } : {}),
    };
  }

  let parts: ParsedPartSpec[] | undefined;
  if (Array.isArray(raw.parts) && raw.parts.length > 0) {
    const cleanedParts: ParsedPartSpec[] = [];
    for (const entry of raw.parts) {
      if (cleanedParts.length >= 32) break;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const p = entry as Record<string, unknown>;
      const kind = typeof p.kind === 'string' ? p.kind.trim() : '';
      const mat = typeof p.mat === 'string' ? p.mat.trim() : '';
      if (!ALLOWED_PART_KINDS.has(kind) || !ALLOWED_PART_MATERIALS.has(mat)) continue;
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
      const cleanPart: ParsedPartSpec = {
        kind,
        x: clampNum(p.x, -0.75, 0.75, 0),
        y: clampNum(p.y, -0.1, 1.25, 0.5),
        z: clampNum(p.z, -0.75, 0.75, 0),
        sx: clampNum(p.sx, 0.005, 1.35, 0.2),
        sy: clampNum(p.sy, 0.005, 1.35, 0.2),
        sz: clampNum(p.sz, 0.005, 1.35, 0.2),
        mat,
      };
      if (typeof p.axis === 'string' && ALLOWED_PART_AXES.has(p.axis.trim())) {
        cleanPart.axis = p.axis.trim();
      }
      if (typeof p.colorHex === 'string' && HEX_COLOR_REGEX.test(p.colorHex.trim())) {
        cleanPart.colorHex = p.colorHex.trim().toLowerCase();
      }
      if (typeof p.rotX === 'number' && Number.isFinite(p.rotX) && Math.abs(p.rotX) >= 0.5) {
        cleanPart.rotX = Number(Math.max(-180, Math.min(180, p.rotX)).toFixed(1));
      }
      if (typeof p.rotY === 'number' && Number.isFinite(p.rotY) && Math.abs(p.rotY) >= 0.5) {
        cleanPart.rotY = Number(Math.max(-180, Math.min(180, p.rotY)).toFixed(1));
      }
      if (typeof p.rotZ === 'number' && Number.isFinite(p.rotZ) && Math.abs(p.rotZ) >= 0.5) {
        cleanPart.rotZ = Number(Math.max(-180, Math.min(180, p.rotZ)).toFixed(1));
      }
      cleanedParts.push(cleanPart);
    }
    if (cleanedParts.length >= 2) {
      parts = cleanedParts;
    }
  }

  let subtitle =
    typeof raw.subtitle === 'string'
      ? raw.subtitle.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 110)
      : '';
  if (!subtitle) {
    subtitle = dimensionsM
      ? `${Math.round(dimensionsM[0] * 100)}×${Math.round(dimensionsM[2] * 100)}×${Math.round(dimensionsM[1] * 100)} см`
      : 'Свой предмет интерьера';
  }

  return {
    primaryHex,
    secondaryHex,
    metalHex,
    roughness,
    metalness,
    textureKind,
    glassTintHex,
    ...(dimensionsM ? { dimensionsM } : {}),
    ...(shape ? { shape } : {}),
    ...(parts ? { parts } : {}),
    subtitle,
  };
}

function classifyGeminiError(err: unknown): { status: number; message: string; retryable: boolean } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      status: 429,
      message:
        'Исчерпан лимит запросов Gemini Free Tier. Подождите минуту и повторите синхронизацию.',
      retryable: false,
    };
  }

  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('api_key') ||
    lower.includes('api key') ||
    lower.includes('permission') ||
    lower.includes('unauthenticated')
  ) {
    return {
      status: 403,
      message:
        'Ключ GEMINI_API_KEY недействителен или не имеет доступа к модели. Проверьте Settings → Secrets.',
      retryable: false,
    };
  }

  const retryable =
    lower.includes('503') ||
    lower.includes('500') ||
    lower.includes('timeout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('unavailable');

  return {
    status: 502,
    message: `Ошибка анализа в Gemini API: ${raw.slice(0, 180)}`,
    retryable,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16mb' }));

  // Return clean JSON errors for malformed or oversized request bodies (never HTML)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err && req.path.startsWith('/api/')) {
      const e = err as { type?: string; status?: number };
      if (e.type === 'entity.too.large') {
        res.status(413).json({
          error: 'Фотографии слишком большие для отправки (лимит 15 МБ). Уменьшите размер или количество фото.',
        });
        return;
      }
      res.status(e.status || 400).json({
        error: 'Некорректный формат запроса к серверу.',
      });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
  });

  app.post('/api/catalog/analyze', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Серверный ключ GEMINI_API_KEY не настроен. Добавьте ключ в Settings → Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as AnalyzeRequestBody;
    const itemType = typeof body.type === 'string' ? body.type.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const specsText = typeof body.specsText === 'string' ? body.specsText.trim() : '';
    const feedbackText = typeof body.feedbackText === 'string' ? body.feedbackText.trim() : '';
    const photos = Array.isArray(body.photos) ? body.photos : [];

    if (!ALLOWED_TYPES.has(itemType)) {
      res.status(400).json({ error: 'Недопустимый тип предмета.' });
      return;
    }
    if (title.length < 1 || title.length > 80) {
      res.status(400).json({ error: 'Название должно быть от 1 до 80 символов.' });
      return;
    }
    if (specsText.length > 1200) {
      res.status(400).json({ error: 'Текст с размерами и параметрами слишком длинный (макс. 1200 символов).' });
      return;
    }
    if (feedbackText.length > 1000) {
      res.status(400).json({ error: 'Текст с правками слишком длинный (макс. 1000 символов).' });
      return;
    }
    if (photos.length < 1 || photos.length > 4) {
      res.status(400).json({ error: 'Загрузите от 1 до 4 фотографий предмета.' });
      return;
    }

    const imageParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
    for (const entry of photos) {
      if (typeof entry !== 'string' || entry.length > 1_600_000) {
        res.status(400).json({ error: 'Одно из фото повреждено или превышает допустимый размер.' });
        return;
      }
      const match = DATA_URL_IMAGE_REGEX.exec(entry);
      if (!match) {
        res.status(400).json({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' });
        return;
      }
      const fmt = match[1] === 'jpg' ? 'jpeg' : match[1];
      imageParts.push({
        inlineData: {
          mimeType: `image/${fmt}`,
          data: match[2],
        },
      });
    }

    let previousSpecJson = '';
    if (body.previousSpec && typeof body.previousSpec === 'object' && !Array.isArray(body.previousSpec)) {
      const prevRaw = body.previousSpec as Record<string, unknown>;
      const prevShape =
        prevRaw.shape && typeof prevRaw.shape === 'object' && !Array.isArray(prevRaw.shape)
          ? (prevRaw.shape as Record<string, unknown>)
          : undefined;
      const sanitizedPrev = sanitizeParsedSpec(
        {
          ...prevRaw,
          ...(prevShape ?? {}),
          widthM: Array.isArray(prevRaw.dimensionsM) ? prevRaw.dimensionsM[0] : 0,
          heightM: Array.isArray(prevRaw.dimensionsM) ? prevRaw.dimensionsM[1] : 0,
          depthM: Array.isArray(prevRaw.dimensionsM) ? prevRaw.dimensionsM[2] : 0,
        },
        itemType
      );
      previousSpecJson = JSON.stringify(sanitizedPrev);
    }

    const typeDesc = TYPE_DESCRIPTIONS[itemType] ?? itemType;
    const promptLines = [
      'Ты 3D-архитектор и специалист по PBR-материалам и 3D-моделированию мебели (Three.js).',
      'Внимательно рассмотри прикреплённые фотографии предмета интерьера и свободный текст с размерами/параметрами.',
      `Категория предмета: ${typeDesc}`,
      `Название: ${title}`,
      `Свободное описание (размеры, материалы, доп. параметры): ${specsText || '(не указано — определи по фото)'}`,
    ];

    if (feedbackText) {
      promptLines.push(
        '',
        'ВАЖНО — РУЧНЫЕ ПРАВКИ ОТ ПОЛЬЗОВАТЕЛЯ (НАИВЫСШИЙ ПРИОРИТЕТ, ОБЯЗАТЕЛЬНО ИСПРАВЬ):',
        feedbackText
      );
      if (previousSpecJson) {
        promptLines.push(
          '',
          `Предыдущая сгенерированная 3D-спецификация (которую нужно поправить с учётом замечаний выше): ${previousSpecJson}`
        );
      }
    } else if (previousSpecJson) {
      promptLines.push(
        '',
        `Предыдущая попытка генерации: ${previousSpecJson}. Перепроверь фото внимательнее и улучши точность конструкции, материалов и пропорций.`
      );
    }

    promptLines.push(
      '',
      'Верни строго JSON со следующими полями для точного воспроизведения ВНЕШНЕГО ВИДА и КОНСТРУКЦИИ предмета в 3D:',
      '- primaryHex: ТОЧНЫЙ основной цвет корпуса/фасадов/обивки (#RRGGBB). Бери насыщенный реальный чуть приглушённый средний тон с плоской поверхности фасада, НЕ высветляй (например матовый тёмно-оливковый/шалфейный фасад это #485747..#566654, а не светло-мятный #8aa590!).',
      '- secondaryHex: вторичный цвет (верхняя крышка при hasTopContrast=true, внутренняя стенка витрины/полок, подушки) (#RRGGBB). Если верхняя столешница того же цвета что корпус, поставь hasTopContrast=false.',
      '- metalHex: цвет ножек, ручек, рамы стеклянных дверок, профиля или фурнитуры (#RRGGBB). Для чёрного матового металла/алюминиевой рамы используй #1d1f1e..#252726.',
      '- roughness: шероховатость основного материала от 0.08 до 0.98 (ткань 0.86–0.95, матовый фасад 0.68–0.78, дерево 0.48–0.62, камень 0.45–0.65).',
      '- metalness: металличность основного материала от 0.0 до 0.95 (ткань/дерево/матовый МДФ 0.01–0.04, металл 0.70–0.92).',
      '- textureKind: выбери из fabric, wood, stone, matte, art_arch, art_botanic, art_mono, art_terracotta.',
      '- glassTintHex: если на фото есть стеклянные дверцы, витрина или стеклянная столешница — цвет тонировки стекла (#RRGGBB, для тёмного дымчатого стекла #1e2320..#2b302d), иначе пустую строку "".',
      '- widthM, heightM, depthM: переведи габариты из текста в МЕТРЫ (widthM=ширина/длина, heightM=высота, depthM=глубина). Если габариты не указаны — верни 0.',
      '- silhouette: точная 3D-форма предмета по фото:',
      '  * для storage: vitrine_cabinet (шкаф-витрина со стеклом), sideboard_doors (тумба/ТВ-тумба/буфет с дверцами и/или открытыми полками), chest_drawers (комод с ящиками), open_shelving (стеллаж полностью с открытыми полками), wardrobe_tall (высокий шкаф), floating_console (подвесная консоль)',
      '  * для table: rect_legs (прямоугольный стол на ножках), round_pedestal (круглый или овальный стол на центральной опоре/колонне), oval_glass (стеклянный стол на каркасе — ставь rows: 2 только если есть нижняя полка, иначе rows: 1), nesting_plinth (двухуровневый подиум/стол-двойка)',
      '  * для chair: dining_upholstered (обеденный стул), lounge_armchair (кресло с подлокотниками), round_pouf (круглый пуф)',
      '  * для sofa: low_modular (низкий пухлый/округлый модульный диван в пол на скрытых или очень низких ножках <= 5 см, объёмные скруглённые подлокотники и подушки), straight_legs (прямой диван на видимых ножках 10–20 см), l_sectional (угловой диван с оттоманкой). Для дивана в columns укажи точное число секций/подушек сиденья (обычно 2 или 3). Если диван однотонный без контрастных декоративных подушек — ставь secondaryHex равным primaryHex и hasTopContrast: false.',
      '  * для bed: upholstered_panel (мягкое изголовье; hasFluting: true если вертикальная простёжка/каналы), wood_frame_bed (деревянный каркас и деревянное/реечное изголовье), tall_winged_bed (высокое мягкое изголовье с боковыми «ушками»)',
      '  * для lighting: arc_floor_lamp (дуговой торшер с изогнутой штангой), tripod_shade (торшер-тренога при legStyle:"tapered" или прямой торшер с абажуром при legStyle:"straight"), linear_pendant (линейный подвес), globe_pendant (подвесной светильник с плафоном-шаром; если несколько шаров/плафонов — укажи их число в columns 1..4), wall_sconce (настенное бра)',
      '  * для art: framed_art',
      '  * для mirror: arch_mirror (арочное зеркало), round_mirror (круглое зеркало), framed_art (прямоугольное зеркало в раме)',
      '- bays: ОБЯЗАТЕЛЬНО для storage! Внимательно осмотри фасад СТРОГО СЛЕВА НАПРАВО и перечисли тип КАЖДОЙ вертикальной секции (массив из 1..4 элементов, длина совпадает с columns):',
      '  * "door" — глухая дверца',
      '  * "open_shelves" — открытая секция с полками без дверцы (число открытых отсеков по вертикали укажи в rows)',
      '  * "drawers" — секция с выдвижными ящиками (число ящиков по вертикали укажи в rows)',
      '  * "glass_door" — дверца со стеклом во всю высоту',
      '  * "glass_top_door" — комбинированная секция (сверху дверца со стеклом, снизу глухая дверца)',
      '  * "open_top_door" — сверху открытая ниша, снизу глухая дверца',
      '  Примеры: тумба с 1 дверцей, открытой секцией на 3 отсека и 2 дверцами -> columns: 4, rows: 3, bays: ["door", "open_shelves", "door", "door"]. Шкаф-витрина с 2 верхними стеклянными дверцами и 2 нижними глухими дверцами -> columns: 2, rows: 2, bays: ["glass_top_door", "glass_top_door"]. Для не-storage верни пустой массив [].',
      '- glassFrameStyle: ОБЯЗАТЕЛЬНО для storage со стеклом! Какого цвета РАМА вокруг стеклянных дверок на фото:',
      '  * "metal" — если рамка стеклянных дверок контрастная чёрная/тёмная/металлическая (цвета metalHex, например чёрные рамы витрины на зелёном или деревянном корпусе!)',
      '  * "secondary" — если рамка вторичного контрастного цвета (secondaryHex)',
      '  * "body" — если рамка стеклянных дверок того же цвета, что и основной корпус (primaryHex)',
      '- upperSectionRatio: для комбинированных секций glass_top_door / open_top_door — доля высоты ВЕРХНЕЙ стеклянной/открытой части от высоты корпуса без ножек (число от 0.25 до 0.75). Например, если сверху стекло занимает ~40% корпуса, а снизу глухие дверцы ~60% — верни 0.40. Если стекло 55%, снизу 45% — верни 0.55. Для остальных предметов верни 0.42.',
      '- columns: число вертикальных секций/дверок/подушек по ширине (целое 1..4).',
      '- rows: число ярусов/отсеков внутри открытой или стеклянной секции по вертикали (целое 1..4; например 1 полка внутри витрины = 2 отсека -> rows: 2; 2 полки = 3 отсека -> rows: 3).',
      '- legStyle: тип опор по фото — straight (прямые ножки или металлическая рама на ножках), tapered (конусные), sled (металлические полозья), plinth (сплошной цоколь или скрытые низкие опоры в пол), floating (подвесной без ножек).',
      '- legHeightM: примерная высота ножек/цоколя в метрах (0 для подвесных, 0.02–0.05 для диванов в пол / цоколя, 0.10–0.20 для ножек тумб/шкафов/диванов, 0.36–0.72 для стульев/столов).',
      '- glassZone: расположение стекла на фасаде — top, left, right, full, center, none.',
      '- hasFluting: true если на фасаде/опоре есть вертикальное рифление или рейки.',
      '- hasTopContrast: true ТОЛЬКО если верхняя столешница явно другого цвета/материала (например дубовая столешница на белом/зелёном корпусе) или на диване есть явно контрастные декоративные подушки другого цвета.',
      '- handleStyle: стиль ручек по фото — edge_pull (торцевая/накладная плоская ручка-планка на самом верхнем краю дверцы по центру), horizontal_bar (горизонтальная ручка-скоба по центру ящика), vertical_bar (вертикальная ручка сбоку дверцы), knob (кнопка), none (без ручек).',
      '- hasBacklight: true если на фото есть внутренняя или контурная подсветка.',
      '- parts: УНИВЕРСАЛЬНЫЙ 3D-КОНСТРУКТОР ДЕТАЛЕЙ (массив из 0..28 3D-примитивов в нормализованных координатах объекта W×H×D)!',
      '  КОГДА ЗАПОЛНЯТЬ parts (КРИТИЧЕСКИ ВАЖНО):',
      '  * Для категорий bath_fixtures, kitchen, media_decor, decor — ВСЕГДА строй подробную 3D-сборку из 8..24 деталей, точно передающую ВСЕ узнаваемые элементы с фото (люк/барабан стиральной машины, панель управления, лоток, переключатель, дисплей, ножки, ручки, раковину, смеситель, дверцы холодильника/духовки, экран ТВ, кашпо с листьями и т.д.). НЕЛЬЗЯ возвращать пустой parts для бытовой техники, сантехники, ТВ и декора!',
      '  * Для мебельных категорий (storage, table, chair, sofa, bed, lighting, art, mirror, rug, textile, partition): если предмет ТОЧНО описывается стандартным silhouette/bays и в правках пользователя нет нестандартных деталей — верни пустой массив parts: []. Но если предмет НЕ вписывается в стандартные шаблоны (например стиральная машина, колонка, камин, нестандартный светильник, кресло-кокон, тренажёр, техника) ИЛИ пользователь в правках просит добавить конкретную деталь, которой нет в шаблоне (например «окно барабана», «раковина», «кнопки», «экран») — ОБЯЗАТЕЛЬНО собери весь предмет целиком в parts (8..24 деталей)!',
      '  СИСТЕМА КООРДИНАТ ДЛЯ parts (нормализована к габаритам [W, H, D]):',
      '  * x ∈ [-0.5, +0.5] (слева направо, 0 = центр).',
      '  * y ∈ [0.0, 1.0] (0.0 = пол, 1.0 = самый верх предмета).',
      '  * z ∈ [-0.5, +0.5] (-0.5 = задняя стенка, +0.5 = ПЕРЕДНИЙ ФАСАД лицом к зрителю!).',
      '  * sx, sy, sz — размеры детали в долях от W, H, D (например корпус: x:0, y:0.50, z:-0.02, sx:1.0, sy:0.95, sz:0.88).',
      '  * КРИТИЧНО ПРО ПЕРЕДНИЕ ДЕТАЛИ: оставляй переднюю грань основного корпуса на z ≈ +0.40..+0.43 (т.е. корпус с z:-0.03, sz:0.88), а все фасадные элементы (люк барабана, дверцы, ручки, лоток, панель управления, ручку-крутилку, дисплей, кнопки) размещай спереди на z ≈ +0.43..+0.50, чтобы они были отлично видны и НЕ утопали внутри корпуса!',
      '  * kind: "box" (корпус, крышка, панель, ящик, экран, полка, ножка), "cylinder" (диск/стекло люка, крутилка, кнопка, труба, чаша, горшок), "torus" (ОБЪЁМНОЕ КОЛЬЦО/ОБОД — идеально для обода люка стиральной машины, круглого зеркала, ободка сиденья!), "sphere" (купол, плафон, крона растения), "capsule" (скруглённая ручка, излив смесителя, валик).',
      '  * axis (для cylinder/torus/capsule): "z" — круглая плоскость/кольцо СМОТРИТ ВПЕРЁД НА ЗРИТЕЛЯ (+Z, обязательно для люка барабана, крутилки программ, кнопок, динамиков!); "y" — вертикально (ножки, ваза, плафон, горшок); "x" — горизонтально слева направо (рейлинг, перекладина). Для круглых деталей на фасаде (axis:"z") задавай sx и sy так, чтобы диаметр был пропорционален (или просто равны ~0.58–0.72 для крупного люка барабана).',
      '  * mat: "primary" (основной цвет корпуса), "secondary" (контрастная панель/верх), "metal" (хром/сталь/чёрный металл), "glass" (стекло люка/дверцы/экрана), "emissive" (подсветка/индикатор LED-дисплея), "dark" (тёмная резина/уплотнитель/глубокая ниша/чёрный пластик).',
      '  * colorHex: точный цвет детали #RRGGBB если отличается от основной палитры (например "#16181a" для чёрного люка, "#d0d5da" для хромового барабана, "#ffffff" для белой крышки), иначе пустая строка "".',
      '  * rotX, rotY, rotZ: поворот детали в градусах (0 если без наклона).',
      '  ПРИМЕР СТИРАЛЬНОЙ МАШИНЫ (белый корпус 60×84×44 см с чёрным круглым люком барабана):',
      '  - 4 ножки снизу (cylinder axis:"y", y:0.015, sy:0.03, mat:"dark")',
      '  - основной белый корпус (box x:0, y:0.49, z:-0.04, sx:0.99, sy:0.92, sz:0.86, mat:"primary")',
      '  - белая верхняя крышка (box x:0, y:0.975, z:-0.02, sx:1.0, sy:0.05, sz:0.90, mat:"primary")',
      '  - лоток для порошка слева сверху (box x:-0.31, y:0.88, z:0.405, sx:0.30, sy:0.12, sz:0.04, mat:"primary") + выемка ручки (box mat:"dark")',
      '  - поворотная ручка-крутилка программ по центру сверху (cylinder axis:"z", x:0, y:0.88, z:0.43, sx:0.11, sy:0.08, sz:0.08, mat:"metal")',
      '  - чёрный LED-дисплей справа сверху (box x:0.28, y:0.88, z:0.41, sx:0.32, sy:0.09, sz:0.03, mat:"dark") + полоска индикатора (box mat:"emissive")',
      '  - тёмный уплотнитель/ниша внутри барабана (cylinder axis:"z", x:0, y:0.46, z:0.40, sx:0.56, sy:0.40, sz:0.05, mat:"dark")',
      '  - стальной внутренний барабан (cylinder axis:"z", x:0, y:0.46, z:0.415, sx:0.44, sy:0.31, sz:0.03, mat:"metal", colorHex:"#8f979e")',
      '  - тонированное стекло люка (cylinder axis:"z", x:0, y:0.46, z:0.44, sx:0.54, sy:0.39, sz:0.05, mat:"glass", colorHex:"#181c20")',
      '  - крупный чёрный обод люка (torus axis:"z", x:0, y:0.46, z:0.455, sx:0.68, sy:0.49, sz:0.13, mat:"dark", colorHex:"#181a1c")',
      '  - боковая ручка-ухват на ободе люка (box x:0.31, y:0.52, z:0.46, sx:0.06, sy:0.11, sz:0.07, mat:"dark")',
      '- subtitle: краткая подпись на русском (до 60 символов) с материалом, дизайном и размерами.'
    );

    const prompt = promptLines.join('\n');

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const useMediumThinking = PARTS_REQUIRED_TYPES.has(itemType) || feedbackText.length > 0;

    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: GEMINI_CATALOG_MODEL,
          contents: [...imageParts, prompt],
          config: {
            responseMimeType: 'application/json',
            thinkingConfig: {
              thinkingLevel: useMediumThinking ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
            },
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                primaryHex: { type: Type.STRING },
                secondaryHex: { type: Type.STRING },
                metalHex: { type: Type.STRING },
                roughness: { type: Type.NUMBER },
                metalness: { type: Type.NUMBER },
                textureKind: {
                  type: Type.STRING,
                  enum: [
                    'fabric',
                    'wood',
                    'stone',
                    'matte',
                    'art_arch',
                    'art_botanic',
                    'art_mono',
                    'art_terracotta',
                  ],
                },
                glassTintHex: { type: Type.STRING },
                widthM: { type: Type.NUMBER },
                heightM: { type: Type.NUMBER },
                depthM: { type: Type.NUMBER },
                silhouette: {
                  type: Type.STRING,
                  enum: Array.from(ALLOWED_SILHOUETTES_BY_TYPE[itemType] ?? ALLOWED_SILHOUETTES),
                },
                bays: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.STRING,
                    enum: Array.from(ALLOWED_BAY_KINDS),
                  },
                },
                glassFrameStyle: {
                  type: Type.STRING,
                  enum: Array.from(ALLOWED_GLASS_FRAME_STYLES),
                },
                upperSectionRatio: { type: Type.NUMBER },
                columns: { type: Type.INTEGER },
                rows: { type: Type.INTEGER },
                legStyle: {
                  type: Type.STRING,
                  enum: Array.from(ALLOWED_LEG_STYLES),
                },
                legHeightM: { type: Type.NUMBER },
                glassZone: {
                  type: Type.STRING,
                  enum: Array.from(ALLOWED_GLASS_ZONES),
                },
                hasFluting: { type: Type.BOOLEAN },
                hasTopContrast: { type: Type.BOOLEAN },
                handleStyle: {
                  type: Type.STRING,
                  enum: Array.from(ALLOWED_HANDLE_STYLES),
                },
                hasBacklight: { type: Type.BOOLEAN },
                parts: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      kind: {
                        type: Type.STRING,
                        enum: Array.from(ALLOWED_PART_KINDS),
                      },
                      axis: {
                        type: Type.STRING,
                        enum: Array.from(ALLOWED_PART_AXES),
                      },
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      z: { type: Type.NUMBER },
                      sx: { type: Type.NUMBER },
                      sy: { type: Type.NUMBER },
                      sz: { type: Type.NUMBER },
                      mat: {
                        type: Type.STRING,
                        enum: Array.from(ALLOWED_PART_MATERIALS),
                      },
                      colorHex: { type: Type.STRING },
                      rotX: { type: Type.NUMBER },
                      rotY: { type: Type.NUMBER },
                      rotZ: { type: Type.NUMBER },
                    },
                    required: ['kind', 'axis', 'x', 'y', 'z', 'sx', 'sy', 'sz', 'mat', 'colorHex', 'rotX', 'rotY', 'rotZ'],
                  },
                },
                subtitle: { type: Type.STRING },
              },
              required: [
                'primaryHex',
                'secondaryHex',
                'metalHex',
                'roughness',
                'metalness',
                'textureKind',
                'glassTintHex',
                'widthM',
                'heightM',
                'depthM',
                'silhouette',
                'bays',
                'glassFrameStyle',
                'upperSectionRatio',
                'columns',
                'rows',
                'legStyle',
                'legHeightM',
                'glassZone',
                'hasFluting',
                'hasTopContrast',
                'handleStyle',
                'hasBacklight',
                'parts',
                'subtitle',
              ],
            },
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new Error('Empty response from Gemini API');
        }

        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        const spec = sanitizeParsedSpec(parsed, itemType);
        res.status(200).json({ spec, model: GEMINI_CATALOG_MODEL });
        return;
      } catch (err) {
        lastErr = err;
        const classified = classifyGeminiError(err);
        if (!classified.retryable || attempt === 1) {
          res.status(classified.status).json({ error: classified.message });
          return;
        }
        await new Promise((r) => setTimeout(r, 700));
      }
    }

    const fallbackClassified = classifyGeminiError(lastErr);
    res.status(fallbackClassified.status).json({ error: fallbackClassified.message });
  });

  // --- Furniture 3D GLB API server-side proxy routes ---
  // Keeps FURNITURE_3D_API_TOKEN strictly on the server and avoids mixed-content / CORS issues for WebXR & browsers.

  app.get('/api/furniture3d/health', async (_req: Request, res: Response) => {
    const cfg = getFurniture3DConfig();
    if (!cfg) {
      res.status(200).json({
        configured: false,
        ok: false,
        busy: false,
        error: 'Адрес Furniture 3D API (FURNITURE_3D_API_URL) не настроен на сервере.',
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.isPrivateOrLoopback ? 3500 : 10000);
    try {
      const healthUrl = resolveFurniture3DUrl(cfg.baseUrl, 'health');
      const upstream = await fetch(healthUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      const data = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
      if (!upstream.ok || !data) {
        res.status(200).json({
          configured: true,
          ok: false,
          busy: false,
          hasToken: Boolean(cfg.token),
          error: `Сервис Furniture 3D ответил HTTP ${upstream.status}.`,
        });
        return;
      }
      res.status(200).json({
        configured: true,
        ok: Boolean(data.ok),
        gpu: typeof data.gpu === 'string' ? data.gpu : undefined,
        vramFreeMb:
          typeof data.vramFreeMb === 'number' && Number.isFinite(data.vramFreeMb)
            ? Math.round(data.vramFreeMb)
            : undefined,
        backend: typeof data.backend === 'string' ? data.backend : undefined,
        busy: Boolean(data.busy),
        hasToken: Boolean(cfg.token),
        ...(cfg.publicBaseUrl ? { publicBaseUrl: cfg.publicBaseUrl } : {}),
      });
    } catch (err) {
      res.status(200).json({
        configured: true,
        ok: false,
        busy: false,
        hasToken: Boolean(cfg.token),
        error: describeFurniture3DNetworkError(err, cfg),
      });
    } finally {
      clearTimeout(timer);
    }
  });

  interface Furniture3DJob {
    jobId: string;
    itemId: string;
    status: 'running' | 'done' | 'error';
    createdAt: number;
    finishedAt?: number;
    result?: ReturnType<typeof sanitizeFurniture3DResponse>;
    statusCode?: number;
    error?: string;
    retryAfterSec?: number;
  }

  const furniture3DJobs = new Map<string, Furniture3DJob>();
  const FURNITURE_3D_JOB_TTL_MS = 30 * 60 * 1000;

  const pruneFurniture3DJobs = () => {
    const now = Date.now();
    for (const [id, job] of furniture3DJobs.entries()) {
      const refTime = job.finishedAt ?? job.createdAt;
      if (now - refTime > FURNITURE_3D_JOB_TTL_MS) {
        furniture3DJobs.delete(id);
      }
    }
    if (furniture3DJobs.size > 60) {
      const oldest = Array.from(furniture3DJobs.values())
        .filter((j) => j.status !== 'running')
        .sort((a, b) => a.createdAt - b.createdAt);
      for (const j of oldest.slice(0, furniture3DJobs.size - 50)) {
        furniture3DJobs.delete(j.jobId);
      }
    }
  };

  const validateFurniture3DGenerateRequest = (
    rawBody: unknown
  ):
    | { ok: true; itemId: string; serialized: string }
    | { ok: false; status: number; error: string } => {
    const body = (rawBody ?? {}) as Record<string, unknown>;
    const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
    const itemType = typeof body.type === 'string' ? body.type.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const specsText = typeof body.specsText === 'string' ? body.specsText.trim() : '';
    const feedbackText = typeof body.feedbackText === 'string' ? body.feedbackText.trim() : '';
    const photos = Array.isArray(body.photos) ? body.photos : [];
    const hasPreferredPhoto = body.preferredPhotoIndex !== undefined && body.preferredPhotoIndex !== null;
    const regenerate = body.regenerate === true;
    const hasSeed = body.seed !== undefined && body.seed !== null;

    if (!FURNITURE_3D_ITEM_ID_REGEX.test(itemId)) {
      return { ok: false, status: 422, error: 'Некорректный идентификатор предмета (itemId).' };
    }
    if (!ALLOWED_TYPES.has(itemType)) {
      return { ok: false, status: 422, error: 'Недопустимый тип предмета.' };
    }
    if (title.length < 1 || title.length > 120) {
      return { ok: false, status: 422, error: 'Название должно быть от 1 до 120 символов.' };
    }
    if (specsText.length > 2000) {
      return { ok: false, status: 422, error: 'Описание с размерами слишком длинное.' };
    }
    if (feedbackText.length > 2000) {
      return { ok: false, status: 422, error: 'Текст правок слишком длинный (максимум 2000 символов).' };
    }
    if (photos.length < 1 || photos.length > 4) {
      return { ok: false, status: 422, error: 'Загрузите от 1 до 4 фотографий предмета.' };
    }

    const cleanPhotos: string[] = [];
    for (const entry of photos) {
      if (typeof entry !== 'string' || !DATA_URL_IMAGE_REGEX.test(entry)) {
        return { ok: false, status: 422, error: 'Поддерживаются только изображения JPEG, PNG или WebP.' };
      }
      cleanPhotos.push(entry);
    }

    let preferredPhotoIndex: number | undefined;
    if (hasPreferredPhoto) {
      if (
        typeof body.preferredPhotoIndex !== 'number' ||
        !Number.isInteger(body.preferredPhotoIndex) ||
        body.preferredPhotoIndex < 0 ||
        body.preferredPhotoIndex >= cleanPhotos.length
      ) {
        return { ok: false, status: 422, error: 'Некорректный индекс фронтального фото.' };
      }
      preferredPhotoIndex = body.preferredPhotoIndex;
    }

    let seed: number | undefined;
    if (hasSeed) {
      if (
        typeof body.seed !== 'number' ||
        !Number.isSafeInteger(body.seed) ||
        body.seed < 0
      ) {
        return { ok: false, status: 422, error: 'Некорректное значение seed (нужно целое число ≥ 0).' };
      }
      seed = body.seed;
    }

    const outboundPayload: Record<string, unknown> = {
      itemId,
      type: itemType,
      title,
      specsText,
      ...(feedbackText ? { feedbackText } : {}),
      photos: cleanPhotos,
      ...(preferredPhotoIndex !== undefined ? { preferredPhotoIndex } : {}),
      ...(regenerate ? { regenerate: true } : {}),
      ...(seed !== undefined ? { seed } : {}),
    };

    const serialized = JSON.stringify(outboundPayload);
    if (Buffer.byteLength(serialized, 'utf8') > FURNITURE_3D_MAX_JSON_BYTES) {
      return {
        ok: false,
        status: 413,
        error: 'Размер JSON-запроса превышает лимит 15 000 000 байт. Уменьшите фотографии и повторите.',
      };
    }

    return { ok: true, itemId, serialized };
  };

  const executeUpstreamFurniture3DGenerate = async (
    cfg: Furniture3DConfig,
    serialized: string
  ): Promise<
    | { ok: true; result: NonNullable<ReturnType<typeof sanitizeFurniture3DResponse>> }
    | { ok: false; status: number; error: string; retryAfterHeader?: string | null; retryAfterSec?: number }
  > => {
    // Generous timeout (10 min) because the first inference may download model weights.
    // Never auto-retry on disconnect: upstream may still be running the job.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
    try {
      const targetUrl = resolveFurniture3DUrl(cfg.baseUrl, 'api/generate-3d');
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${cfg.token}`,
        },
        body: serialized,
      });

      const retryAfterHeader = upstream.headers.get('retry-after');
      const retryAfterSec = parseRetryAfterSec(retryAfterHeader);
      const parsed = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;

      if (!upstream.ok) {
        const msg = formatFurniture3DUpstreamError(
          upstream.status,
          extractUpstreamErrorMessage(parsed),
          retryAfterSec
        );
        return {
          ok: false,
          status: upstream.status,
          error: msg,
          retryAfterHeader,
          retryAfterSec,
        };
      }

      const clean = parsed ? sanitizeFurniture3DResponse(parsed, undefined, cfg.publicBaseUrl) : null;
      if (!clean) {
        return {
          ok: false,
          status: 502,
          error: 'Сервер Furniture 3D вернул некорректный ответ без modelId.',
        };
      }

      return { ok: true, result: clean };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        status: 503,
        error: cfg.isPrivateOrLoopback
          ? describeFurniture3DNetworkError(err, cfg)
          : isAbort
            ? 'Превышено время ожидания ответа от 3D-сервера. Не отправляйте запрос сразу повторно — генерация может ещё идти.'
            : 'Соединение с 3D-сервером прервано. Сервер мог продолжить генерацию — проверьте статус перед повторной отправкой.',
      };
    } finally {
      clearTimeout(timer);
    }
  };

  // Async job submission: returns immediately (<50ms) so Cloud Run / preview proxies
  // never time out or drop long-running GPU inference streams with an empty/HTML HTTP 200.
  app.post('/api/furniture3d/jobs', (req: Request, res: Response) => {
    const cfg = getFurniture3DConfig();
    if (!cfg) {
      res.status(503).json({
        error:
          'Furniture 3D API не настроен. Укажите FURNITURE_3D_API_URL и FURNITURE_3D_API_TOKEN в Settings → Secrets.',
      });
      return;
    }
    if (!cfg.token) {
      res.status(401).json({
        error: 'Серверный токен FURNITURE_3D_API_TOKEN не задан. Добавьте его в Settings → Secrets.',
      });
      return;
    }

    const validated = validateFurniture3DGenerateRequest(req.body);
    if (!validated.ok) {
      res.status(validated.status).json({ error: validated.error });
      return;
    }

    pruneFurniture3DJobs();

    // Reuse an already-running server job for the exact same itemId to avoid duplicate GPU inference
    for (const existing of furniture3DJobs.values()) {
      if (existing.itemId === validated.itemId && existing.status === 'running') {
        res.setHeader('Cache-Control', 'no-store');
        res.status(202).json({ jobId: existing.jobId, status: 'running' });
        return;
      }
    }

    const jobId = `f3d_${crypto.randomBytes(8).toString('hex')}`;
    const job: Furniture3DJob = {
      jobId,
      itemId: validated.itemId,
      status: 'running',
      createdAt: Date.now(),
    };
    furniture3DJobs.set(jobId, job);

    void executeUpstreamFurniture3DGenerate(cfg, validated.serialized).then((outcome) => {
      job.finishedAt = Date.now();
      if (outcome.ok) {
        job.status = 'done';
        job.result = outcome.result;
      } else {
        job.status = 'error';
        job.statusCode = outcome.status;
        job.error = outcome.error;
        job.retryAfterSec = outcome.retryAfterSec;
      }
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(202).json({ jobId, status: 'running' });
  });

  app.get('/api/furniture3d/jobs/:jobId', (req: Request, res: Response) => {
    const jobId = typeof req.params.jobId === 'string' ? req.params.jobId.trim() : '';
    const job = furniture3DJobs.get(jobId);
    res.setHeader('Cache-Control', 'no-store');
    if (!job) {
      res.status(404).json({ error: 'Задача генерации 3D не найдена или истекла.' });
      return;
    }
    const elapsedSec = Math.max(0, Math.round((Date.now() - job.createdAt) / 1000));
    if (job.status === 'running') {
      res.status(200).json({ jobId: job.jobId, status: 'running', elapsedSec });
      return;
    }
    if (job.status === 'done' && job.result) {
      res.status(200).json({
        jobId: job.jobId,
        status: 'done',
        elapsedSec,
        result: job.result,
      });
      return;
    }
    res.status(200).json({
      jobId: job.jobId,
      status: 'error',
      elapsedSec,
      statusCode: job.statusCode ?? 503,
      error: job.error ?? 'Ошибка генерации 3D-модели.',
      ...(job.retryAfterSec !== undefined ? { retryAfterSec: job.retryAfterSec } : {}),
    });
  });

  // Fast Free-Tier Gemini parser for GLB text refinements (solid recolor, tint, finish, dimensions).
  // Hunyuan3D-2mini is strictly Image-to-3D and ignores text-only style requests, so we parse
  // actionable material/color/size overrides server-side and apply them cleanly in Three.js.
  const heuristicParseGlbRefinement = (feedbackText: string) => {
    const low = feedbackText.toLowerCase();
    const isRestore =
      /исходн|оригинал|как на фото|верни цвет|сброс.*цвет|убери.*окрас/i.test(low);
    if (isRestore) {
      return {
        colorMode: 'none' as const,
        resetStyle: true,
        requiresGeometryRegen: false,
        summaryRu: 'Восстановлены исходные текстуры и цвет с фото',
      };
    }

    const COLOR_MAP: Array<[RegExp, string, string]> = [
      [/красн|алый|бордов|бургунд|вишнев|red|crimson|burgundy/i, '#b91c1c', 'красный'],
      [/бел|молоч|слонов|айвори|white|ivory/i, '#f1efe9', 'белый'],
      [/ч[её]рн|антрацит|графит|black|charcoal/i, '#1f2023', 'чёрный'],
      [/сер[ыоа]|стальн|пепельн|grey|gray/i, '#8c9094', 'серый'],
      [/бежев|песочн|кремов|тауп|beige|sand|cream|taupe/i, '#d6c7b2', 'бежевый'],
      [/син|голуб|индиго|лазур|blue|navy/i, '#2b547e', 'синий'],
      [/зел[её]н|оливк|шалфе|хвойн|изумруд|green|olive|sage/i, '#4e6b54', 'зелёный'],
      [/ж[её]лт|горчич|охр|yellow|mustard/i, '#d4a62a', 'жёлтый'],
      [/оранжев|терракот|рыж|orange|terracotta/i, '#c96234', 'терракотовый'],
      [/коричнев|орех|дуб|венге|шоколад|каштан|brown|walnut|oak/i, '#6e4c36', 'коричневый'],
      [/розов|пудров|pink|blush/i, '#d699a5', 'розовый'],
      [/фиолетов|сиренев|лаванд|purple|violet/i, '#6d4c7d', 'фиолетовый'],
      [/золот|латун|gold|brass/i, '#c5a059', 'золотой'],
    ];

    let colorHex: string | undefined;
    let colorName = '';
    for (const [re, hex, name] of COLOR_MAP) {
      if (re.test(low)) {
        colorHex = hex;
        colorName = name;
        break;
      }
    }
    const hexMatch = feedbackText.match(/#[0-9a-fA-F]{6}\b/);
    if (hexMatch) {
      colorHex = hexMatch[0].toLowerCase();
      colorName = colorHex;
    }

    const isTint = /оттенок|тонир|подтон|чуть темн|чуть светл|tint|wash/i.test(low);
    const isMatte = /матов|matte/i.test(low);
    const isGlossy = /глянц|лак|блестящ|gloss/i.test(low);
    const isMetal = /металл|хром|латун|золот|сталь|metal|chrome|brass/i.test(low);

    const roughness = isGlossy ? 0.18 : isMatte ? 0.85 : isMetal ? 0.28 : undefined;
    const metalness = isMetal ? 0.78 : colorHex ? 0.04 : undefined;

    if (colorHex) {
      const colorMode = isTint ? ('tint' as const) : ('solid' as const);
      return {
        colorMode,
        colorHex,
        ...(roughness !== undefined ? { roughness } : {}),
        ...(metalness !== undefined ? { metalness } : {}),
        resetStyle: false,
        requiresGeometryRegen: false,
        summaryRu:
          colorMode === 'solid'
            ? `Сплошная окраска в ${colorName} (${colorHex})`
            : `Тонировка в ${colorName} (${colorHex})`,
      };
    }

    if (roughness !== undefined || metalness !== undefined) {
      return {
        colorMode: 'finish' as const,
        ...(roughness !== undefined ? { roughness } : {}),
        ...(metalness !== undefined ? { metalness } : {}),
        resetStyle: false,
        requiresGeometryRegen: false,
        summaryRu: isGlossy
          ? 'Глянцевая поверхность'
          : isMatte
            ? 'Матовая поверхность'
            : 'Металлическая фактура',
      };
    }

    return {
      colorMode: 'none' as const,
      resetStyle: false,
      requiresGeometryRegen: true,
      summaryRu: '',
    };
  };

  app.post('/api/furniture3d/parse-refinement', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
    const itemType = typeof body.type === 'string' ? body.type.trim() : '';
    const specsText = typeof body.specsText === 'string' ? body.specsText.trim().slice(0, 1200) : '';
    const feedbackText =
      typeof body.feedbackText === 'string' ? body.feedbackText.trim().slice(0, 1000) : '';
    const currentDims =
      Array.isArray(body.currentDimensionsM) &&
      body.currentDimensionsM.length === 3 &&
      body.currentDimensionsM.every((n) => typeof n === 'number' && Number.isFinite(n))
        ? (body.currentDimensionsM as [number, number, number])
        : undefined;

    if (!feedbackText) {
      res.status(200).json({
        colorMode: 'none',
        resetStyle: true,
        requiresGeometryRegen: false,
        summaryRu: '',
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(200).json(heuristicParseGlbRefinement(feedbackText));
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const prompt = [
        'Ты — парсер текстовых правок для уже готовой 3D GLB-модели мебели в интерьере.',
        `Предмет: ${title || 'мебель'} (категория: ${itemType || 'не указана'}).`,
        specsText ? `Исходное описание: ${specsText}` : '',
        currentDims
          ? `Текущие габариты (Ш×В×Г, м): ${currentDims[0]} × ${currentDims[1]} × ${currentDims[2]}`
          : '',
        `Текст правки пользователя: "${feedbackText}"`,
        '',
        'Правила разбора:',
        '1. colorMode:',
        '   - "solid" — пользователь просит перекрасить/окрасить модель сплошным цветом, поменять цвет корпуса/предмета ("окрась сплошным цветом - красным", "сделай белым", "покрась в чёрный матовый", "цвет синий"). Всегда задавай точный HEX colorHex.',
        '   - "tint" — пользователь просит слегка тонировать, затемнить/осветлить или добавить оттенок с сохранением исходной фактуры дерева/ткани.',
        '   - "finish" — пользователь меняет только матовость/глянец/металличность без смены цвета.',
        '   - "none" — цвет и фактура не меняются, либо пользователь просит вернуть исходный цвет с фото (тогда resetStyle = true).',
        '2. roughness (0.08..0.98) и metalness (0.0..0.95): указывай только если уместно (матовый ≈ 0.84, полуматовый/обычный ≈ 0.56, глянец ≈ 0.18, металл metalness ≈ 0.78). Если не указаны — передавай -1.',
        '3. widthM, heightM, depthM: указывай > 0 ТОЛЬКО если пользователь в тексте правки явно просит изменить габариты (например "ширина 140 см", "высота 80", "сделай в 1.5 раза шире"). Если габариты не меняются — передавай 0.',
        '4. requiresGeometryRegen: true ТОЛЬКО если пользователь просит изменить физическую форму, конструкцию или добавить/убрать детали (ножки, ящики, полки, форму столешницы). Если просит ТОЛЬКО цвет, оттенок, фактуру (матовый/глянец/металл) или общие размеры — обязательно false!',
        '5. summaryRu: короткое описание применённой правки на русском (до 100 символов), например "Сплошная окраска в красный (#c62828)".',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: GEMINI_CATALOG_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              colorMode: {
                type: Type.STRING,
                enum: ['none', 'solid', 'tint', 'finish'],
              },
              colorHex: { type: Type.STRING },
              roughness: { type: Type.NUMBER },
              metalness: { type: Type.NUMBER },
              widthM: { type: Type.NUMBER },
              heightM: { type: Type.NUMBER },
              depthM: { type: Type.NUMBER },
              resetStyle: { type: Type.BOOLEAN },
              requiresGeometryRegen: { type: Type.BOOLEAN },
              summaryRu: { type: Type.STRING },
            },
            required: ['colorMode', 'resetStyle', 'requiresGeometryRegen', 'summaryRu'],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText) as Record<string, unknown>;

      const rawMode = typeof parsed.colorMode === 'string' ? parsed.colorMode : 'none';
      const colorMode =
        rawMode === 'solid' || rawMode === 'tint' || rawMode === 'finish' ? rawMode : 'none';
      const rawHex = typeof parsed.colorHex === 'string' ? parsed.colorHex.trim() : '';
      const colorHex = HEX_COLOR_REGEX.test(rawHex) ? rawHex.toLowerCase() : undefined;
      const roughness =
        typeof parsed.roughness === 'number' &&
        Number.isFinite(parsed.roughness) &&
        parsed.roughness >= 0.05 &&
        parsed.roughness <= 1.0
          ? Number(parsed.roughness.toFixed(3))
          : undefined;
      const metalness =
        typeof parsed.metalness === 'number' &&
        Number.isFinite(parsed.metalness) &&
        parsed.metalness >= 0 &&
        parsed.metalness <= 1.0
          ? Number(parsed.metalness.toFixed(3))
          : undefined;

      const w =
        typeof parsed.widthM === 'number' && Number.isFinite(parsed.widthM) && parsed.widthM >= 0.05 && parsed.widthM <= 6.0
          ? Number(parsed.widthM.toFixed(3))
          : 0;
      const h =
        typeof parsed.heightM === 'number' && Number.isFinite(parsed.heightM) && parsed.heightM >= 0.04 && parsed.heightM <= 3.5
          ? Number(parsed.heightM.toFixed(3))
          : 0;
      const d =
        typeof parsed.depthM === 'number' && Number.isFinite(parsed.depthM) && parsed.depthM >= 0.04 && parsed.depthM <= 5.0
          ? Number(parsed.depthM.toFixed(3))
          : 0;

      let dimensionsM: [number, number, number] | undefined;
      if (w > 0 || h > 0 || d > 0) {
        dimensionsM = [
          w > 0 ? w : (currentDims?.[0] ?? 1.0),
          h > 0 ? h : (currentDims?.[1] ?? 0.75),
          d > 0 ? d : (currentDims?.[2] ?? 0.6),
        ];
      }

      const validMode =
        (colorMode === 'solid' || colorMode === 'tint') && !colorHex ? 'none' : colorMode;

      res.status(200).json({
        colorMode: validMode,
        ...(colorHex && (validMode === 'solid' || validMode === 'tint') ? { colorHex } : {}),
        ...(roughness !== undefined ? { roughness } : {}),
        ...(metalness !== undefined ? { metalness } : {}),
        ...(dimensionsM ? { dimensionsM } : {}),
        resetStyle: Boolean(parsed.resetStyle),
        requiresGeometryRegen: Boolean(parsed.requiresGeometryRegen),
        summaryRu:
          typeof parsed.summaryRu === 'string'
            ? parsed.summaryRu.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 110)
            : '',
      });
    } catch (err) {
      console.warn('[furniture3d/parse-refinement] Gemini fallback:', err);
      res.status(200).json(heuristicParseGlbRefinement(feedbackText));
    }
  });

  app.post('/api/furniture3d/generate', async (req: Request, res: Response) => {
    const cfg = getFurniture3DConfig();
    if (!cfg) {
      res.status(503).json({
        error:
          'Furniture 3D API не настроен. Укажите FURNITURE_3D_API_URL и FURNITURE_3D_API_TOKEN в Settings → Secrets.',
      });
      return;
    }
    if (!cfg.token) {
      res.status(401).json({
        error: 'Серверный токен FURNITURE_3D_API_TOKEN не задан. Добавьте его в Settings → Secrets.',
      });
      return;
    }

    const validated = validateFurniture3DGenerateRequest(req.body);
    if (!validated.ok) {
      res.status(validated.status).json({ error: validated.error });
      return;
    }

    const outcome = await executeUpstreamFurniture3DGenerate(cfg, validated.serialized);
    if (!outcome.ok) {
      if (outcome.retryAfterHeader) {
        res.setHeader('Retry-After', outcome.retryAfterHeader);
      }
      res.status(outcome.status).json({
        error: outcome.error,
        ...(outcome.retryAfterSec !== undefined ? { retryAfterSec: outcome.retryAfterSec } : {}),
      });
      return;
    }

    res.status(200).json(outcome.result);
  });

  app.post('/api/furniture3d/models/:modelId/yaw', async (req: Request, res: Response) => {
    const cfg = getFurniture3DConfig();
    if (!cfg) {
      res.status(503).json({
        error: 'Furniture 3D API не настроен на сервере.',
      });
      return;
    }
    if (!cfg.token) {
      res.status(401).json({
        error: 'Серверный токен FURNITURE_3D_API_TOKEN не задан.',
      });
      return;
    }

    const modelId = typeof req.params.modelId === 'string' ? req.params.modelId.trim() : '';
    if (!FURNITURE_3D_MODEL_ID_REGEX.test(modelId)) {
      res.status(422).json({ error: 'Некорректный идентификатор модели.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const yawFixDeg = body.yawFixDeg;
    if (typeof yawFixDeg !== 'number' || !FURNITURE_3D_ALLOWED_YAW.has(yawFixDeg)) {
      res.status(422).json({ error: 'Допустимые значения поворота: 0, 90, 180 или -90.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const targetUrl = resolveFurniture3DUrl(
        cfg.baseUrl,
        `api/models/${encodeURIComponent(modelId)}/yaw`
      );
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${cfg.token}`,
        },
        body: JSON.stringify({ yawFixDeg }),
      });

      const retryAfterHeader = upstream.headers.get('retry-after');
      const retryAfterSec = parseRetryAfterSec(retryAfterHeader);
      if (retryAfterHeader) {
        res.setHeader('Retry-After', retryAfterHeader);
      }

      const parsed = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
      if (!upstream.ok) {
        const msg = formatFurniture3DUpstreamError(
          upstream.status,
          extractUpstreamErrorMessage(parsed),
          retryAfterSec
        );
        res.status(upstream.status).json({
          error: msg,
          ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
        });
        return;
      }

      const clean = parsed ? sanitizeFurniture3DResponse(parsed, undefined, cfg.publicBaseUrl) : null;
      if (!clean) {
        res.status(502).json({
          error: 'Сервер Furniture 3D вернул некорректный ответ при повороте модели.',
        });
        return;
      }

      res.status(200).json({ ...clean, yawFixDeg });
    } catch {
      res.status(503).json({
        error: 'Не удалось связаться с 3D-сервером для поворота модели.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.get('/api/furniture3d/models/:filename', async (req: Request, res: Response) => {
    const cfg = getFurniture3DConfig();
    if (!cfg) {
      res.status(503).json({ error: 'Furniture 3D API не настроен на сервере.' });
      return;
    }

    const filename = typeof req.params.filename === 'string' ? req.params.filename.trim() : '';
    if (!filename.endsWith('.glb')) {
      res.status(400).json({ error: 'Ожидается файл формата .glb.' });
      return;
    }
    const modelId = filename.slice(0, -4);
    if (!FURNITURE_3D_MODEL_ID_REGEX.test(modelId)) {
      res.status(400).json({ error: 'Некорректное имя файла модели.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const targetUrl = resolveFurniture3DUrl(
        cfg.baseUrl,
        `models/${encodeURIComponent(modelId)}.glb`
      );
      const upstream = await fetch(targetUrl, {
        method: 'GET',
        signal: controller.signal,
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({
          error: `Не удалось загрузить 3D-модель (HTTP ${upstream.status}).`,
        });
        return;
      }

      const arrBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      res.status(200);
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Content-Length', String(buf.byteLength));
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(buf);
    } catch {
      res.status(503).json({ error: 'Не удалось загрузить GLB-файл с 3D-сервера.' });
    } finally {
      clearTimeout(timer);
    }
  });

  // --- Floor Plan Image Recognition (Gemini Vision) ---
  const ALLOWED_PLAN_ROOM_KINDS = new Set([
    'living',
    'bedroom',
    'kitchen',
    'bathroom',
    'hallway',
    'balcony',
    'office',
    'closet',
  ]);
  const ALLOWED_PLAN_WALLS = new Set(['north', 'south', 'east', 'west']);
  const ALLOWED_PLAN_OPENING_KINDS = new Set([
    'door',
    'arch',
    'window',
    'balcony_door',
    'entry_door',
  ]);

  app.post('/api/apartments/analyze-plan', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Серверный ключ GEMINI_API_KEY не настроен. Добавьте ключ в Settings → Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const image = typeof body.image === 'string' ? body.image : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

    if (!image || image.length > 6_000_000) {
      res.status(400).json({ error: 'Загрузите изображение планировки размером до 4 МБ.' });
      return;
    }
    if (notes.length > 600) {
      res.status(400).json({ error: 'Комментарий к плану слишком длинный (макс. 600 символов).' });
      return;
    }

    const imgMatch = DATA_URL_IMAGE_REGEX.exec(image);
    if (!imgMatch) {
      res.status(400).json({ error: 'Поддерживаются только изображения JPEG, PNG или WebP.' });
      return;
    }
    const fmt = imgMatch[1] === 'jpg' ? 'jpeg' : imgMatch[1];
    const imagePart = {
      inlineData: {
        mimeType: `image/${fmt}`,
        data: imgMatch[2],
      },
    };

    const planPrompt = [
      'Ты архитектор-проектировщик. Твоя задача — перевести изображение 2D-плана квартиры в точную прямоугольную 3D-планировку в метрах.',
      'Внимательно изучи изображение плана: прочитай все подписи комнат, площади (м²) и линейные размеры (в мм, см или м), расположение окон, межкомнатных дверей, арок/проёмов, входной двери и балкона/лоджии.',
      notes ? `Комментарий пользователя: ${notes}` : 'Комментарий пользователя: (не указан).',
      '',
      'СИСТЕМА КООРДИНАТ (вид сверху на план):',
      '- Ось X (width): слева направо (Запад -> Восток), в метрах, начиная от 0.',
      '- Ось Z (depth): сверху вниз на картинке (Север -> Юг), в метрах, начиная от 0.',
      '- Для каждой комнаты: (x, z) — её левый-верхний (северо-западный) угол, width — размер по горизонтали, depth — размер по вертикали.',
      '',
      'КРИТИЧЕСКИ ВАЖНЫЕ ПРАВИЛА ГЕОМЕТРИИ:',
      '1. Смежные комнаты ДОЛЖНЫ ПЛОТНО ПРИМЫКАТЬ друг к другу без зазоров и без наложений (если комната B справа от A, то B.x == A.x + A.width; если C снизу от A, то C.z == A.z + A.depth).',
      '2. Если на плане указаны площади комнат (например 16.5 м², 10.2 м²) или линейные размеры (например 3200 мм, 4.1 м) — ОБЯЗАТЕЛЬНО соблюдай их, чтобы width * depth соответствовало площади!',
      '3. Если на плане нет цифр, оцени реалистичные пропорции жилой квартиры (ширина санузла ~1.7–2.2 м, прихожей ~1.5–2.2 м, спальни ~3.0–3.8 м, гостиной ~3.4–4.8 м, кухни ~2.6–3.6 м, балкона ~1.1–1.5 м).',
      '4. Выдели до 12 основных помещений. Тип kind: living, bedroom, kitchen, bathroom, hallway, balcony, office, closet. Названия на русском (Гостиная, Спальня, Кухня, Санузел, Прихожая, Балкон и т.д.).',
      '5. Для КАЖДОГО окна, межкомнатной двери, открытого проёма, балконной двери и входной двери добавь запись в openings:',
      '   - roomIndex: индекс комнаты в массиве rooms (начиная с 0).',
      '   - wall: "north" (верхняя стена комнаты), "south" (нижняя), "west" (левая), "east" (правая).',
      '   - kind: "window" (окно на наружной стене), "door" (межкомнатная дверь), "arch" (широкий открытый проём между комнатами, например прихожая-гостиная или кухня-гостиная), "balcony_door" (выход на балкон/лоджию), "entry_door" (входная дверь с лестничной площадки).',
      '   - offsetM: расстояние в метрах от начала стены (от левого края для north/south, от верхнего края для west/east) до ЦЕНТРА проёма.',
      '   - widthM: ширина проёма в метрах (окно 1.2–2.2, дверь 0.75–0.9, входная 0.9–1.0, арка 1.1–2.4, балконный блок 1.0–1.5).',
      '   - ВАЖНО: каждая внутренняя комната должна иметь хотя бы одну дверь или проём (door/arch) к смежной комнате, чтобы по квартире можно было ходить! Не дублируй одну и ту же внутреннюю дверь на обеих смежных комнатах — достаточно указать её у одной из двух комнат.',
      '6. suggestedName: короткое нейтральное название плана на русском (например «План 52 м²» или «Студия 38 м²»).',
      '7. ceilingHeightM: высота потолков в метрах (обычно 2.7–2.8, если не указано иначе).',
      '8. summary: 1 короткое предложение на русском, что распознано на плане (число комнат и ориентировочная площадь).',
    ].join('\n');

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: GEMINI_CATALOG_MODEL,
          contents: [imagePart, planPrompt],
          config: {
            responseMimeType: 'application/json',
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.MEDIUM,
            },
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                suggestedName: { type: Type.STRING },
                ceilingHeightM: { type: Type.NUMBER },
                summary: { type: Type.STRING },
                rooms: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      kind: {
                        type: Type.STRING,
                        enum: Array.from(ALLOWED_PLAN_ROOM_KINDS),
                      },
                      x: { type: Type.NUMBER },
                      z: { type: Type.NUMBER },
                      width: { type: Type.NUMBER },
                      depth: { type: Type.NUMBER },
                    },
                    required: ['name', 'kind', 'x', 'z', 'width', 'depth'],
                  },
                },
                openings: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      roomIndex: { type: Type.INTEGER },
                      wall: {
                        type: Type.STRING,
                        enum: Array.from(ALLOWED_PLAN_WALLS),
                      },
                      kind: {
                        type: Type.STRING,
                        enum: Array.from(ALLOWED_PLAN_OPENING_KINDS),
                      },
                      offsetM: { type: Type.NUMBER },
                      widthM: { type: Type.NUMBER },
                    },
                    required: ['roomIndex', 'wall', 'kind', 'offsetM', 'widthM'],
                  },
                },
              },
              required: ['suggestedName', 'ceilingHeightM', 'summary', 'rooms', 'openings'],
            },
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new Error('Empty response from Gemini API');
        }
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        const rawRooms = Array.isArray(parsed.rooms) ? parsed.rooms.slice(0, 14) : [];

        const clampNum = (v: unknown, min: number, max: number, fb: number) =>
          typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;
        const r2 = (v: number) => Math.round(v * 100) / 100;

        interface SanitizedRoom {
          id: string;
          name: string;
          kind: string;
          x: number;
          z: number;
          width: number;
          depth: number;
        }

        const rooms: SanitizedRoom[] = [];
        rawRooms.forEach((entry, i) => {
          if (!entry || typeof entry !== 'object') return;
          const r = entry as Record<string, unknown>;
          const kind =
            typeof r.kind === 'string' && ALLOWED_PLAN_ROOM_KINDS.has(r.kind) ? r.kind : 'living';
          const name =
            typeof r.name === 'string' && r.name.trim()
              ? r.name.trim().slice(0, 40)
              : `Комната ${i + 1}`;
          rooms.push({
            id: `r_${rooms.length + 1}`,
            name,
            kind,
            x: r2(clampNum(r.x, -5, 30, 0)),
            z: r2(clampNum(r.z, -5, 30, 0)),
            width: r2(clampNum(r.width, 0.8, 16, 3.2)),
            depth: r2(clampNum(r.depth, 0.8, 16, 3.2)),
          });
        });

        if (rooms.length === 0) {
          throw new Error('No rooms parsed from floorplan');
        }

        // Shift minX / minZ to 0 so all coordinates are positive
        const minX = Math.min(...rooms.map((r) => r.x));
        const minZ = Math.min(...rooms.map((r) => r.z));
        for (const r of rooms) {
          r.x = r2(Math.max(0, r.x - minX));
          r.z = r2(Math.max(0, r.z - minZ));
        }

        // Gently snap nearly-touching room edges (within 16 cm) so shared walls become watertight
        const SNAP_TOL = 0.16;
        for (let i = 0; i < rooms.length; i++) {
          for (let j = i + 1; j < rooms.length; j++) {
            const a = rooms[i];
            const b = rooms[j];
            const aX2 = a.x + a.width;
            const bX2 = b.x + b.width;
            if (Math.abs(aX2 - b.x) > 0.005 && Math.abs(aX2 - b.x) <= SNAP_TOL) {
              const mid = r2((aX2 + b.x) / 2);
              a.width = r2(Math.max(0.8, mid - a.x));
              b.width = r2(Math.max(0.8, bX2 - mid));
              b.x = mid;
            } else if (Math.abs(bX2 - a.x) > 0.005 && Math.abs(bX2 - a.x) <= SNAP_TOL) {
              const mid = r2((bX2 + a.x) / 2);
              b.width = r2(Math.max(0.8, mid - b.x));
              a.width = r2(Math.max(0.8, aX2 - mid));
              a.x = mid;
            }
            const aZ2 = a.z + a.depth;
            const bZ2 = b.z + b.depth;
            if (Math.abs(aZ2 - b.z) > 0.005 && Math.abs(aZ2 - b.z) <= SNAP_TOL) {
              const mid = r2((aZ2 + b.z) / 2);
              a.depth = r2(Math.max(0.8, mid - a.z));
              b.depth = r2(Math.max(0.8, bZ2 - mid));
              b.z = mid;
            } else if (Math.abs(bZ2 - a.z) > 0.005 && Math.abs(bZ2 - a.z) <= SNAP_TOL) {
              const mid = r2((bZ2 + a.z) / 2);
              b.depth = r2(Math.max(0.8, mid - b.z));
              a.depth = r2(Math.max(0.8, aZ2 - mid));
              a.z = mid;
            }
          }
        }

        const rawOpenings = Array.isArray(parsed.openings) ? parsed.openings.slice(0, 40) : [];
        const openings: Array<{
          id: string;
          roomId: string;
          wall: string;
          kind: string;
          offsetM: number;
          widthM: number;
        }> = [];

        rawOpenings.forEach((entry) => {
          if (!entry || typeof entry !== 'object') return;
          const o = entry as Record<string, unknown>;
          const rIdx = typeof o.roomIndex === 'number' ? Math.round(o.roomIndex) : -1;
          if (rIdx < 0 || rIdx >= rooms.length) return;
          const room = rooms[rIdx];
          const wall = typeof o.wall === 'string' && ALLOWED_PLAN_WALLS.has(o.wall) ? o.wall : '';
          const kind =
            typeof o.kind === 'string' && ALLOWED_PLAN_OPENING_KINDS.has(o.kind) ? o.kind : '';
          if (!wall || !kind) return;

          const wallLen = wall === 'north' || wall === 'south' ? room.width : room.depth;
          if (wallLen < 0.7) return;
          const maxW = Math.max(0.55, wallLen - 0.24);
          const widthM = r2(clampNum(o.widthM, 0.55, Math.min(4.2, maxW), 0.9));
          const minOff = widthM / 2 + 0.1;
          const maxOff = Math.max(minOff, wallLen - widthM / 2 - 0.1);
          const offsetM = r2(clampNum(o.offsetM, minOff, maxOff, wallLen / 2));

          openings.push({
            id: `op_${openings.length + 1}`,
            roomId: room.id,
            wall,
            kind,
            offsetM,
            widthM,
          });
        });

        const totalArea = rooms.reduce((sum, r) => sum + r.width * r.depth, 0);
        const suggestedName =
          typeof parsed.suggestedName === 'string' && parsed.suggestedName.trim()
            ? parsed.suggestedName.trim().slice(0, 64)
            : `План ${totalArea.toFixed(1)} м²`;
        const ceilingHeightM = r2(clampNum(parsed.ceilingHeightM, 2.2, 4.2, 2.75));
        const summary =
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 220)
            : `Распознано ${rooms.length} помещений, ~${totalArea.toFixed(1)} м².`;

        res.status(200).json({
          suggestedName,
          ceilingHeightM,
          summary,
          rooms,
          openings,
          model: GEMINI_CATALOG_MODEL,
        });
        return;
      } catch (err) {
        lastErr = err;
        const classified = classifyGeminiError(err);
        if (!classified.retryable || attempt === 1) {
          res.status(classified.status).json({ error: classified.message });
          return;
        }
        await new Promise((r) => setTimeout(r, 700));
      }
    }

    const fallbackClassified = classifyGeminiError(lastErr);
    res.status(fallbackClassified.status).json({ error: fallbackClassified.message });
  });

  // Never let unknown /api/* requests fall through to SPA index.html with HTTP 200
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API маршрут не найден.' });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
