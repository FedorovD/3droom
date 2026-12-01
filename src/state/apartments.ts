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
  ApartmentDesignState,
  CustomApartmentProject,
  DEFAULT_APARTMENT_DESIGN_STATE,
  DEFAULT_UNDERLAY_CONFIG,
  DEMO_APARTMENT_ID,
  normalizeApartmentGeometry,
  OpeningKind,
  OpeningWall,
  PlanOpening,
  PlanRoom,
  PlanUnderlayConfig,
  RoomFloorKind,
  RoomKind,
  roundPlanMeters,
} from '../scene/apartmentPlan';
import { CEILING_STYLES, WALL_FINISHES } from '../scene/designCatalog';
import { FLOOR_FINISHES } from '../scene/dimensions';
import { isPlacedObjectId, ObjectEditsMap, ObjectEditState } from '../scene/editableObjects';
import { sanitizeElectricalItems } from '../scene/electricalSystem';
import { sanitizeWallPaints } from '../scene/wallPaintSystem';
import { migrateLegacyStorageKey } from './storage';

const COLLECTION_NAME = 'customApartments';
const LOCAL_APARTMENTS_KEY = 'interior_3d_custom_plans_v1';
const ACTIVE_APARTMENT_KEY = 'interior_3d_active_plan_v1';
const LEGACY_LOCAL_APARTMENTS_SUFFIX = '_custom_apartments_v1';
const LEGACY_ACTIVE_APARTMENT_SUFFIX = '_active_apartment_v1';

const APT_ID_REGEX = /^apt_[a-zA-Z0-9]{6,24}$/;
const APT_ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const MAX_APARTMENTS = 40;
const MAX_ROOMS = 14;
const MAX_OPENINGS = 40;
const MAX_PLAN_IMAGE_LEN = 320_000;
const MAX_OBJECT_EDITS = 80;

const VALID_ROOM_KINDS = new Set<RoomKind>([
  'living',
  'bedroom',
  'kitchen',
  'bathroom',
  'hallway',
  'balcony',
  'office',
  'closet',
]);
const VALID_OPENING_KINDS = new Set<OpeningKind>([
  'door',
  'arch',
  'window',
  'balcony_door',
  'entry_door',
]);
const VALID_WALLS = new Set<OpeningWall>(['north', 'south', 'east', 'west']);
const VALID_FLOOR_KINDS = new Set<RoomFloorKind>(['wood', 'tile', 'balcony']);
const VALID_FLOOR_FINISHES = new Set<string>(FLOOR_FINISHES.map((f) => f.id));
const VALID_WALL_FINISHES = new Set<string>(WALL_FINISHES.map((w) => w.id));
const VALID_CEILING_STYLES = new Set<string>(CEILING_STYLES.map((c) => c.id));
const VALID_LIGHTING = new Set<string>(['daylight', 'warm3000', 'cozy2700']);
const IMAGE_DATA_URL_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function generateApartmentId(): string {
  const bytes = new Uint8Array(8);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let suffix = '';
  for (let i = 0; i < bytes.length; i++) {
    suffix += APT_ID_ALPHABET[bytes[i] % APT_ID_ALPHABET.length];
  }
  return `apt_${suffix}`;
}

export function loadActiveApartmentId(): string {
  try {
    const migrated = migrateLegacyStorageKey(ACTIVE_APARTMENT_KEY, LEGACY_ACTIVE_APARTMENT_SUFFIX);
    const raw = migrated ?? window.localStorage.getItem(ACTIVE_APARTMENT_KEY);
    if (raw && (raw === DEMO_APARTMENT_ID || APT_ID_REGEX.test(raw))) {
      return raw;
    }
  } catch {
    // Ignore storage restriction
  }
  return DEMO_APARTMENT_ID;
}

export function saveActiveApartmentId(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_APARTMENT_KEY, id);
  } catch {
    // Ignore storage restriction
  }
}

function clamp(val: unknown, min: number, max: number, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val)
    ? Math.max(min, Math.min(max, val))
    : fallback;
}

function sanitizeRoom(raw: unknown, idx: number): PlanRoom | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const rawId = typeof r.id === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(r.id) ? r.id : `r_${idx + 1}`;
  const kind = typeof r.kind === 'string' && VALID_ROOM_KINDS.has(r.kind as RoomKind)
    ? (r.kind as RoomKind)
    : 'living';
  const name = typeof r.name === 'string' && r.name.trim()
    ? r.name.trim().slice(0, 40)
    : `Комната ${idx + 1}`;
  const x = roundPlanMeters(clamp(r.x, 0, 30, 0));
  const z = roundPlanMeters(clamp(r.z, 0, 30, 0));
  const width = roundPlanMeters(clamp(r.width, 0.7, 20, 3.2));
  const depth = roundPlanMeters(clamp(r.depth, 0.7, 20, 3.2));
  const floorKind =
    typeof r.floorKind === 'string' && VALID_FLOOR_KINDS.has(r.floorKind as RoomFloorKind)
      ? (r.floorKind as RoomFloorKind)
      : undefined;
  return {
    id: rawId,
    name,
    kind,
    x,
    z,
    width,
    depth,
    ...(floorKind ? { floorKind } : {}),
  };
}

function sanitizeOpening(raw: unknown, idx: number): PlanOpening | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(o.id) ? o.id : `op_${idx + 1}`;
  const roomId = typeof o.roomId === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(o.roomId) ? o.roomId : '';
  const wall = typeof o.wall === 'string' && VALID_WALLS.has(o.wall as OpeningWall)
    ? (o.wall as OpeningWall)
    : null;
  const kind = typeof o.kind === 'string' && VALID_OPENING_KINDS.has(o.kind as OpeningKind)
    ? (o.kind as OpeningKind)
    : null;
  if (!roomId || !wall || !kind) return null;
  const offsetM = roundPlanMeters(clamp(o.offsetM, 0.1, 20, 1.0));
  const widthM = roundPlanMeters(clamp(o.widthM, 0.45, 5.0, 0.9));
  const heightM =
    typeof o.heightM === 'number' && Number.isFinite(o.heightM)
      ? roundPlanMeters(clamp(o.heightM, 0.5, 3.5, 2.1))
      : undefined;
  const sillM =
    typeof o.sillM === 'number' && Number.isFinite(o.sillM)
      ? roundPlanMeters(clamp(o.sillM, 0, 2.2, 0.85))
      : undefined;
  return {
    id,
    roomId,
    wall,
    kind,
    offsetM,
    widthM,
    ...(heightM !== undefined ? { heightM } : {}),
    ...(sillM !== undefined ? { sillM } : {}),
  };
}

function sanitizeObjectEditsListToMap(rawEdits: unknown): ObjectEditsMap {
  const map: ObjectEditsMap = {};
  const entries: Array<[string, Record<string, unknown>]> = [];
  if (Array.isArray(rawEdits)) {
    for (const item of rawEdits.slice(0, MAX_OBJECT_EDITS)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(rec.id)) {
        entries.push([rec.id, rec]);
      }
    }
  } else if (rawEdits && typeof rawEdits === 'object') {
    for (const [id, val] of Object.entries(rawEdits as Record<string, unknown>).slice(0, MAX_OBJECT_EDITS)) {
      if (/^[a-zA-Z0-9_-]{1,64}$/.test(id) && val && typeof val === 'object') {
        entries.push([id, val as Record<string, unknown>]);
      }
    }
  }

  for (const [id, rec] of entries) {
    if (!isPlacedObjectId(id)) continue;
    const clean: ObjectEditState = {};
    if (
      Array.isArray(rec.offset) &&
      rec.offset.length === 3 &&
      rec.offset.every((n) => typeof n === 'number' && Number.isFinite(n))
    ) {
      clean.offset = [
        Number(clamp(rec.offset[0], -25, 25, 0).toFixed(3)),
        Number(clamp(rec.offset[1], -5, 5, 0).toFixed(3)),
        Number(clamp(rec.offset[2], -25, 25, 0).toFixed(3)),
      ];
    }
    if (typeof rec.rotY === 'number' && Number.isFinite(rec.rotY) && Math.abs(rec.rotY) <= 360) {
      clean.rotY = Number(rec.rotY.toFixed(1));
    }
    if (rec.deleted === true) clean.deleted = true;
    if (typeof rec.variant === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(rec.variant)) {
      clean.variant = rec.variant;
    }
    if (clean.offset || clean.rotY !== undefined || clean.deleted || clean.variant) {
      map[id] = clean;
    }
  }
  return map;
}

function serializeObjectEditsMapToList(edits: ObjectEditsMap): Array<{
  id: string;
  offset?: [number, number, number];
  rotY?: number;
  deleted?: boolean;
  variant?: string;
}> {
  const list: Array<{
    id: string;
    offset?: [number, number, number];
    rotY?: number;
    deleted?: boolean;
    variant?: string;
  }> = [];
  for (const [id, e] of Object.entries(edits)) {
    if (list.length >= MAX_OBJECT_EDITS) break;
    if (!isPlacedObjectId(id) || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
    const item: {
      id: string;
      offset?: [number, number, number];
      rotY?: number;
      deleted?: boolean;
      variant?: string;
    } = { id };
    if (e.offset) {
      item.offset = [
        Number(clamp(e.offset[0], -25, 25, 0).toFixed(3)),
        Number(clamp(e.offset[1], -5, 5, 0).toFixed(3)),
        Number(clamp(e.offset[2], -25, 25, 0).toFixed(3)),
      ];
    }
    if (typeof e.rotY === 'number' && Number.isFinite(e.rotY) && Math.abs(e.rotY) >= 0.05) {
      item.rotY = Number(clamp(e.rotY, -360, 360, 0).toFixed(1));
    }
    if (e.deleted) item.deleted = true;
    if (typeof e.variant === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(e.variant)) {
      item.variant = e.variant;
    }
    if (item.offset || item.rotY !== undefined || item.deleted || item.variant) {
      list.push(item);
    }
  }
  return list;
}

export function sanitizeCustomApartment(raw: unknown): CustomApartmentProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const id = typeof d.id === 'string' && APT_ID_REGEX.test(d.id) ? d.id : '';
  if (!id) return null;
  const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 80) : 'Новый план';
  const ceilingHeightM = roundPlanMeters(clamp(d.ceilingHeightM, 2.2, 4.5, 2.75));

  const rawRooms = Array.isArray(d.rooms) ? d.rooms.slice(0, MAX_ROOMS) : [];
  const rooms = rawRooms.map(sanitizeRoom).filter((r): r is PlanRoom => r !== null);
  if (rooms.length === 0) return null;

  const rawOpenings = Array.isArray(d.openings) ? d.openings.slice(0, MAX_OPENINGS) : [];
  const openings = rawOpenings.map(sanitizeOpening).filter((o): o is PlanOpening => o !== null);
  const normalized = normalizeApartmentGeometry(rooms, openings);

  const planImageUrl =
    typeof d.planImageUrl === 'string' &&
    d.planImageUrl.length >= 30 &&
    d.planImageUrl.length <= MAX_PLAN_IMAGE_LEN &&
    IMAGE_DATA_URL_REGEX.test(d.planImageUrl)
      ? d.planImageUrl
      : undefined;

  let underlay: PlanUnderlayConfig | undefined;
  if (d.underlay && typeof d.underlay === 'object') {
    const u = d.underlay as Record<string, unknown>;
    underlay = {
      opacity: Number(clamp(u.opacity, 0.05, 1, DEFAULT_UNDERLAY_CONFIG.opacity).toFixed(2)),
      scale: Number(clamp(u.scale, 0.2, 4, DEFAULT_UNDERLAY_CONFIG.scale).toFixed(3)),
      offsetX: roundPlanMeters(clamp(u.offsetX, -20, 20, 0)),
      offsetZ: roundPlanMeters(clamp(u.offsetZ, -20, 20, 0)),
      visible: typeof u.visible === 'boolean' ? u.visible : true,
    };
  }

  let designState: ApartmentDesignState | undefined;
  if (d.designState && typeof d.designState === 'object') {
    const ds = d.designState as Record<string, unknown>;
    designState = {
      floorFinish:
        typeof ds.floorFinish === 'string' && VALID_FLOOR_FINISHES.has(ds.floorFinish)
          ? (ds.floorFinish as ApartmentDesignState['floorFinish'])
          : DEFAULT_APARTMENT_DESIGN_STATE.floorFinish,
      wallFinish:
        typeof ds.wallFinish === 'string' && VALID_WALL_FINISHES.has(ds.wallFinish)
          ? (ds.wallFinish as ApartmentDesignState['wallFinish'])
          : DEFAULT_APARTMENT_DESIGN_STATE.wallFinish,
      bedroomWallFinish:
        ds.bedroomWallFinish === 'same'
          ? 'same'
          : typeof ds.bedroomWallFinish === 'string' && VALID_WALL_FINISHES.has(ds.bedroomWallFinish)
            ? (ds.bedroomWallFinish as ApartmentDesignState['bedroomWallFinish'])
            : DEFAULT_APARTMENT_DESIGN_STATE.bedroomWallFinish,
      ceilingStyle:
        typeof ds.ceilingStyle === 'string' && VALID_CEILING_STYLES.has(ds.ceilingStyle)
          ? (ds.ceilingStyle as ApartmentDesignState['ceilingStyle'])
          : DEFAULT_APARTMENT_DESIGN_STATE.ceilingStyle,
      lightingMode:
        typeof ds.lightingMode === 'string' && VALID_LIGHTING.has(ds.lightingMode)
          ? (ds.lightingMode as ApartmentDesignState['lightingMode'])
          : DEFAULT_APARTMENT_DESIGN_STATE.lightingMode,
      objectEdits: sanitizeObjectEditsListToMap(ds.objectEdits),
      ...(ds.wallPaints && Object.keys(sanitizeWallPaints(ds.wallPaints)).length > 0
        ? { wallPaints: sanitizeWallPaints(ds.wallPaints) }
        : {}),
      ...(ds.electricalItems && sanitizeElectricalItems(ds.electricalItems).length > 0
        ? { electricalItems: sanitizeElectricalItems(ds.electricalItems) }
        : {}),
    };
  }

  const now = Date.now();
  const createdAt = clamp(d.createdAt, 1700000000000, 4102444800000, now);
  const updatedAt = clamp(d.updatedAt, 1700000000000, 4102444800000, now);

  return {
    id,
    name,
    ceilingHeightM,
    rooms: normalized.rooms,
    openings: normalized.openings,
    ...(planImageUrl ? { planImageUrl } : {}),
    ...(underlay ? { underlay } : {}),
    ...(designState ? { designState } : {}),
    createdAt,
    updatedAt,
  };
}

export function readLocalCustomApartments(): CustomApartmentProject[] {
  return readLocalApartments();
}

export function stripLeakedDemoEdits(
  project: CustomApartmentProject,
  demoEdits: ObjectEditsMap
): { project: CustomApartmentProject; cleaned: boolean } {
  const existing = project.designState?.objectEdits;
  if (!existing || Object.keys(existing).length === 0) {
    return { project, cleaned: false };
  }
  const nextEdits: ObjectEditsMap = {};
  let cleaned = false;
  for (const [id, edit] of Object.entries(existing)) {
    if (!isPlacedObjectId(id) || id in demoEdits) {
      cleaned = true;
      continue;
    }
    nextEdits[id] = edit;
  }
  if (!cleaned) return { project, cleaned: false };
  return {
    cleaned: true,
    project: {
      ...project,
      designState: {
        ...(project.designState ?? DEFAULT_APARTMENT_DESIGN_STATE),
        objectEdits: nextEdits,
      },
      updatedAt: Date.now(),
    },
  };
}

function readLocalApartments(): CustomApartmentProject[] {
  try {
    const existingRaw = window.localStorage.getItem(LOCAL_APARTMENTS_KEY);
    const migratedRaw = migrateLegacyStorageKey(
      LOCAL_APARTMENTS_KEY,
      LEGACY_LOCAL_APARTMENTS_SUFFIX
    );
    const parseList = (raw: string | null): CustomApartmentProject[] => {
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map(sanitizeCustomApartment)
        .filter((x): x is CustomApartmentProject => x !== null);
    };
    const byId = new Map<string, CustomApartmentProject>();
    for (const item of [...parseList(migratedRaw), ...parseList(existingRaw)]) {
      const prev = byId.get(item.id);
      if (!prev || item.updatedAt >= prev.updatedAt) {
        byId.set(item.id, item);
      }
    }
    const merged = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    if (migratedRaw && merged.length > 0) {
      writeLocalApartments(merged);
    }
    return merged;
  } catch {
    return [];
  }
}

function writeLocalApartments(items: CustomApartmentProject[]): void {
  try {
    window.localStorage.setItem(LOCAL_APARTMENTS_KEY, JSON.stringify(items.slice(0, MAX_APARTMENTS)));
  } catch {
    // Fallback without plan images if localStorage quota is tight
    try {
      const slim = items.slice(0, MAX_APARTMENTS).map(({ planImageUrl: _img, ...rest }) => rest);
      window.localStorage.setItem(LOCAL_APARTMENTS_KEY, JSON.stringify(slim));
    } catch {
      // Ignore
    }
  }
}

function buildFirestorePayload(project: CustomApartmentProject): Record<string, unknown> {
  const clean = sanitizeCustomApartment(project);
  if (!clean) throw new Error('Некорректные данные планировки.');

  const payload: Record<string, unknown> = {
    id: clean.id,
    name: clean.name,
    ceilingHeightM: clean.ceilingHeightM,
    rooms: clean.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      x: r.x,
      z: r.z,
      width: r.width,
      depth: r.depth,
      ...(r.floorKind ? { floorKind: r.floorKind } : {}),
    })),
    openings: clean.openings.map((o) => ({
      id: o.id,
      roomId: o.roomId,
      wall: o.wall,
      kind: o.kind,
      offsetM: o.offsetM,
      widthM: o.widthM,
      ...(o.heightM !== undefined ? { heightM: o.heightM } : {}),
      ...(o.sillM !== undefined ? { sillM: o.sillM } : {}),
    })),
    createdAt: clean.createdAt,
    updatedAt: clean.updatedAt,
  };

  if (clean.planImageUrl) {
    payload.planImageUrl = clean.planImageUrl;
  }
  if (clean.underlay) {
    payload.underlay = clean.underlay;
  }
  if (clean.designState) {
    payload.designState = {
      floorFinish: clean.designState.floorFinish,
      wallFinish: clean.designState.wallFinish,
      bedroomWallFinish: clean.designState.bedroomWallFinish,
      ceilingStyle: clean.designState.ceilingStyle,
      lightingMode: clean.designState.lightingMode,
      objectEdits: serializeObjectEditsMapToList(clean.designState.objectEdits),
    };
  }
  return payload;
}

export async function listCustomApartments(): Promise<CustomApartmentProject[]> {
  const local = readLocalApartments();
  try {
    const snap = await getDocs(query(collection(db, COLLECTION_NAME), limit(MAX_APARTMENTS)));
    const byId = new Map<string, CustomApartmentProject>();
    for (const item of local) byId.set(item.id, item);
    snap.forEach((docSnap) => {
      const parsed = sanitizeCustomApartment(docSnap.data());
      if (parsed) {
        const prev = byId.get(parsed.id);
        if (!prev || parsed.updatedAt >= prev.updatedAt) {
          byId.set(parsed.id, parsed);
        }
      }
    });
    const merged = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    writeLocalApartments(merged);
    return merged;
  } catch (err) {
    // Graceful local fallback if offline or rules not yet propagated
    console.warn('Custom apartments cloud load failed, using local cache:', err);
    return local;
  }
}

export async function saveCustomApartment(
  project: CustomApartmentProject
): Promise<CustomApartmentProject> {
  const stamped: CustomApartmentProject = {
    ...project,
    updatedAt: Date.now(),
  };
  const clean = sanitizeCustomApartment(stamped);
  if (!clean) throw new Error('Не удалось сохранить планировку: проверьте комнаты.');

  // Update local cache immediately for snappy UX
  const current = readLocalApartments().filter((a) => a.id !== clean.id);
  writeLocalApartments([clean, ...current]);

  const docPath = `${COLLECTION_NAME}/${clean.id}`;
  try {
    await setDoc(doc(db, COLLECTION_NAME, clean.id), buildFirestorePayload(clean));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
  return clean;
}

export async function deleteCustomApartment(apartmentId: string): Promise<void> {
  if (!APT_ID_REGEX.test(apartmentId)) return;
  const remaining = readLocalApartments().filter((a) => a.id !== apartmentId);
  writeLocalApartments(remaining);

  const docPath = `${COLLECTION_NAME}/${apartmentId}`;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, apartmentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

/**
 * Compresses an uploaded floor plan image File into two data URLs:
 * - `analysisDataUrl`: crisp up to 1600px JPEG for Gemini Vision OCR of dimensions & walls
 * - `storageDataUrl`: compact up to 1200px JPEG <= 260 KB for Firestore & 2D underlay
 */
export async function prepareFloorplanImage(file: File): Promise<{
  analysisDataUrl: string;
  storageDataUrl: string;
  aspectRatio: number;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось прочитать изображение плана.'));
      el.src = objectUrl;
    });

    const renderJpeg = (maxDim: number, quality: number): string => {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const w = Math.max(64, Math.round(img.naturalWidth * scale));
      const h = Math.max(64, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', quality);
    };

    const analysisDataUrl = renderJpeg(1600, 0.86);
    let storageDataUrl = renderJpeg(1150, 0.74);
    if (storageDataUrl.length > 260_000) {
      storageDataUrl = renderJpeg(900, 0.64);
    }
    if (storageDataUrl.length > 260_000) {
      storageDataUrl = renderJpeg(720, 0.55);
    }

    return {
      analysisDataUrl,
      storageDataUrl,
      aspectRatio: img.naturalWidth / Math.max(1, img.naturalHeight),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface AnalyzeFloorplanResult {
  suggestedName: string;
  ceilingHeightM: number;
  rooms: PlanRoom[];
  openings: PlanOpening[];
  summary?: string;
}

export async function analyzeFloorplanImage(
  imageDataUrl: string,
  notes: string
): Promise<AnalyzeFloorplanResult> {
  const res = await fetch('/api/apartments/analyze-plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image: imageDataUrl,
      notes: notes.trim(),
    }),
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    if (!res.ok) {
      throw new Error(
        res.status === 404
          ? 'Сервер распознавания недоступен на статическом хостинге. Вы можете собрать план вручную по шаблону поверх картинки.'
          : `Ошибка сервера распознавания плана (HTTP ${res.status}).`
      );
    }
  }

  if (!res.ok) {
    const msg = typeof parsed.error === 'string' && parsed.error ? parsed.error : `Ошибка анализа плана (${res.status})`;
    throw new Error(msg);
  }

  const rawRooms = Array.isArray(parsed.rooms) ? parsed.rooms : [];
  const rooms = rawRooms.map(sanitizeRoom).filter((r): r is PlanRoom => r !== null);
  if (rooms.length === 0) {
    throw new Error('Не удалось распознать комнаты на плане. Попробуйте более чёткое изображение или выберите шаблон.');
  }

  const rawOpenings = Array.isArray(parsed.openings) ? parsed.openings : [];
  const openings = rawOpenings.map(sanitizeOpening).filter((o): o is PlanOpening => o !== null);
  const norm = normalizeApartmentGeometry(rooms, openings);

  return {
    suggestedName:
      typeof parsed.suggestedName === 'string' && parsed.suggestedName.trim()
        ? parsed.suggestedName.trim().slice(0, 64)
        : 'Новый план',
    ceilingHeightM: roundPlanMeters(clamp(parsed.ceilingHeightM, 2.2, 4.5, 2.75)),
    rooms: norm.rooms,
    openings: norm.openings,
    summary: typeof parsed.summary === 'string' ? parsed.summary : undefined,
  };
}
