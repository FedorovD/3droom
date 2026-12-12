import * as THREE from 'three';
import { APT, CameraPreset, CameraPresetId, FloorFinishId, LightingMode } from './dimensions';
import { DesignConfig, DEFAULT_DESIGN_CONFIG } from './designCatalog';
import { ObjectEditsMap } from './editableObjects';
import { PlacedElectricalItem } from './electricalSystem';
import { WallPaintsMap } from './wallPaintSystem';
import {
  ColliderBox,
  getInitialWalkPose as getDemoInitialWalkPose,
  getRoomNameAt as getDemoRoomNameAt,
  isInsideApartment as isInsideDemoApartment,
  PLAYER_RADIUS,
  resolveWalkCollision as resolveDemoWalkCollision,
  WALK_COLLIDERS as DEMO_WALK_COLLIDERS,
} from './walkCollision';
import { VR_VIEWPOINTS, VrViewpoint, VrViewpointId } from './vrPanorama';
import { CAMERA_PRESETS } from './dimensions';

export const DEMO_APARTMENT_ID = 'demo';

export type RoomKind =
  | 'living'
  | 'bedroom'
  | 'kitchen'
  | 'bathroom'
  | 'hallway'
  | 'balcony'
  | 'office'
  | 'closet';

export type OpeningKind = 'door' | 'arch' | 'window' | 'balcony_door' | 'entry_door';
export type OpeningWall = 'north' | 'south' | 'east' | 'west';
export type RoomFloorKind = 'wood' | 'tile' | 'balcony';

export interface PlanRoom {
  id: string;
  name: string;
  kind: RoomKind;
  /** West edge in meters */
  x: number;
  /** North edge in meters */
  z: number;
  /** West -> East width in meters */
  width: number;
  /** North -> South depth in meters */
  depth: number;
  floorKind?: RoomFloorKind;
}

export interface PlanOpening {
  id: string;
  roomId: string;
  wall: OpeningWall;
  kind: OpeningKind;
  /** Distance from the wall's start corner (West for N/S walls, North for E/W walls) to the opening center, in meters */
  offsetM: number;
  widthM: number;
  heightM?: number;
  sillM?: number;
}

export interface PlanUnderlayConfig {
  opacity: number;
  scale: number;
  offsetX: number;
  offsetZ: number;
  visible: boolean;
}

export interface ApartmentDesignState {
  floorFinish: FloorFinishId;
  wallFinish: DesignConfig['wallFinish'];
  bedroomWallFinish: DesignConfig['bedroomWallFinish'];
  ceilingStyle: DesignConfig['ceilingStyle'];
  lightingMode: LightingMode;
  objectEdits: ObjectEditsMap;
  wallPaints?: WallPaintsMap;
  electricalItems?: PlacedElectricalItem[];
}

export interface CustomApartmentProject {
  id: string;
  name: string;
  ceilingHeightM: number;
  rooms: PlanRoom[];
  openings: PlanOpening[];
  planImageUrl?: string;
  underlay?: PlanUnderlayConfig;
  designState?: ApartmentDesignState;
  createdAt: number;
  updatedAt: number;
}

export interface ApartmentCameraPreset {
  id: string;
  label: string;
  shortKey: string;
  position: [number, number, number];
  target: [number, number, number];
  preferredViewMode: 'cutaway' | 'interior';
  fov: number;
}

export interface ApartmentVrViewpoint {
  id: string;
  label: string;
  x: number;
  z: number;
  initialYaw: number;
}

export interface ApartmentBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
  centerX: number;
  centerZ: number;
  totalAreaM2: number;
}

export interface SceneNavigationAdapter {
  bounds: ApartmentBounds;
  ceilingHeightM: number;
  colliders: ColliderBox[];
  cameraPresets: ApartmentCameraPreset[];
  vrViewpoints: ApartmentVrViewpoint[];
  resolveWalkCollision: (x: number, z: number, radius?: number) => { x: number; z: number; collided: boolean };
  isInsideApartment: (x: number, z: number) => boolean;
  getRoomNameAt: (x: number, z: number) => string;
  getInitialWalkPose: (
    cameraPos: THREE.Vector3,
    cameraTarget: THREE.Vector3,
    activePresetId: string
  ) => { x: number; z: number; yaw: number; pitch: number };
}

export const ROOM_KIND_META: Record<
  RoomKind,
  { label: string; color: string; stroke: string; defaultFloor: RoomFloorKind }
> = {
  living: { label: 'Гостиная', color: 'rgba(138, 166, 145, 0.22)', stroke: '#8ea896', defaultFloor: 'wood' },
  bedroom: { label: 'Спальня', color: 'rgba(156, 146, 178, 0.22)', stroke: '#a49bb8', defaultFloor: 'wood' },
  kitchen: { label: 'Кухня', color: 'rgba(198, 165, 118, 0.22)', stroke: '#c6a77c', defaultFloor: 'wood' },
  bathroom: { label: 'Санузел', color: 'rgba(114, 155, 172, 0.26)', stroke: '#7aa4b5', defaultFloor: 'tile' },
  hallway: { label: 'Прихожая', color: 'rgba(168, 156, 138, 0.22)', stroke: '#b0a594', defaultFloor: 'tile' },
  balcony: { label: 'Балкон / лоджия', color: 'rgba(122, 164, 152, 0.16)', stroke: '#7da89c', defaultFloor: 'balcony' },
  office: { label: 'Кабинет', color: 'rgba(148, 160, 132, 0.22)', stroke: '#9aa88a', defaultFloor: 'wood' },
  closet: { label: 'Гардеробная', color: 'rgba(164, 145, 136, 0.22)', stroke: '#ab978d', defaultFloor: 'wood' },
};

export const OPENING_KIND_META: Record<
  OpeningKind,
  { label: string; shortLabel: string; defaultWidthM: number; defaultHeightM: number; defaultSillM: number; color: string }
> = {
  window: { label: 'Окно', shortLabel: 'Окно', defaultWidthM: 1.4, defaultHeightM: 1.55, defaultSillM: 0.85, color: '#7cc5e8' },
  door: { label: 'Межкомнатная дверь', shortLabel: 'Дверь', defaultWidthM: 0.85, defaultHeightM: 2.1, defaultSillM: 0, color: '#d8b47c' },
  arch: { label: 'Открытый проём / арка', shortLabel: 'Проём', defaultWidthM: 1.4, defaultHeightM: 2.25, defaultSillM: 0, color: '#9cb8a4' },
  balcony_door: { label: 'Балконная дверь', shortLabel: 'Балкон', defaultWidthM: 1.1, defaultHeightM: 2.25, defaultSillM: 0, color: '#6ec2b8' },
  entry_door: { label: 'Входная дверь', shortLabel: 'Вход', defaultWidthM: 0.95, defaultHeightM: 2.1, defaultSillM: 0, color: '#d88c7c' },
};

export const WALL_LABEL_RU: Record<OpeningWall, string> = {
  north: 'Север (верх)',
  south: 'Юг (низ)',
  west: 'Запад (лево)',
  east: 'Восток (право)',
};

export const DEFAULT_APARTMENT_DESIGN_STATE: ApartmentDesignState = {
  floorFinish: 'okovango',
  wallFinish: DEFAULT_DESIGN_CONFIG.wallFinish,
  bedroomWallFinish: DEFAULT_DESIGN_CONFIG.bedroomWallFinish,
  ceilingStyle: DEFAULT_DESIGN_CONFIG.ceilingStyle,
  lightingMode: 'daylight',
  objectEdits: {},
};

export const DEFAULT_UNDERLAY_CONFIG: PlanUnderlayConfig = {
  opacity: 0.45,
  scale: 1,
  offsetX: 0,
  offsetZ: 0,
  visible: true,
};

export function createDefaultRoomId(idx: number): string {
  return `r_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createDefaultOpeningId(idx: number): string {
  return `op_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`;
}

export function roundPlanMeters(val: number): number {
  return Number(Math.round(val * 100) / 100);
}

export function snapPlanMeters(val: number, step = 0.05): number {
  return roundPlanMeters(Math.round(val / step) * step);
}

export function getWallLengthM(room: PlanRoom, wall: OpeningWall): number {
  return wall === 'north' || wall === 'south' ? room.width : room.depth;
}

export function computeApartmentBounds(rooms: PlanRoom[]): ApartmentBounds {
  if (!rooms.length) {
    return {
      minX: 0,
      maxX: 6,
      minZ: 0,
      maxZ: 5,
      width: 6,
      depth: 5,
      centerX: 3,
      centerZ: 2.5,
      totalAreaM2: 0,
    };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let totalArea = 0;

  for (const r of rooms) {
    minX = Math.min(minX, r.x);
    maxX = Math.max(maxX, r.x + r.width);
    minZ = Math.min(minZ, r.z);
    maxZ = Math.max(maxZ, r.z + r.depth);
    totalArea += r.width * r.depth;
  }

  const width = Math.max(0.8, maxX - minX);
  const depth = Math.max(0.8, maxZ - minZ);
  return {
    minX: roundPlanMeters(minX),
    maxX: roundPlanMeters(maxX),
    minZ: roundPlanMeters(minZ),
    maxZ: roundPlanMeters(maxZ),
    width: roundPlanMeters(width),
    depth: roundPlanMeters(depth),
    centerX: roundPlanMeters(minX + width * 0.5),
    centerZ: roundPlanMeters(minZ + depth * 0.5),
    totalAreaM2: Number(totalArea.toFixed(1)),
  };
}

export function normalizeApartmentGeometry(
  rooms: PlanRoom[],
  openings: PlanOpening[]
): { rooms: PlanRoom[]; openings: PlanOpening[] } {
  if (!rooms.length) return { rooms: [], openings: [] };
  let minX = Infinity;
  let minZ = Infinity;
  for (const r of rooms) {
    minX = Math.min(minX, r.x);
    minZ = Math.min(minZ, r.z);
  }
  const shiftX = Number.isFinite(minX) ? minX : 0;
  const shiftZ = Number.isFinite(minZ) ? minZ : 0;

  const normRooms: PlanRoom[] = rooms.map((r) => ({
    ...r,
    x: roundPlanMeters(Math.max(0, r.x - shiftX)),
    z: roundPlanMeters(Math.max(0, r.z - shiftZ)),
    width: roundPlanMeters(Math.max(0.7, Math.min(20, r.width))),
    depth: roundPlanMeters(Math.max(0.7, Math.min(20, r.depth))),
    floorKind: r.floorKind ?? ROOM_KIND_META[r.kind]?.defaultFloor ?? 'wood',
  }));

  const roomMap = new Map(normRooms.map((r) => [r.id, r]));
  const normOpenings: PlanOpening[] = [];
  for (const op of openings) {
    const room = roomMap.get(op.roomId);
    if (!room) continue;
    const wallLen = getWallLengthM(room, op.wall);
    const maxW = Math.max(0.45, wallLen - 0.16);
    const widthM = roundPlanMeters(Math.max(0.45, Math.min(maxW, op.widthM)));
    const halfW = widthM * 0.5;
    const minOff = halfW + 0.08;
    const maxOff = Math.max(minOff, wallLen - halfW - 0.08);
    const offsetM = roundPlanMeters(Math.max(minOff, Math.min(maxOff, op.offsetM)));
    normOpenings.push({
      ...op,
      widthM,
      offsetM,
    });
  }

  return { rooms: normRooms, openings: normOpenings };
}

export function scaleApartmentGeometry(
  rooms: PlanRoom[],
  openings: PlanOpening[],
  factor: number
): { rooms: PlanRoom[]; openings: PlanOpening[] } {
  const safeFactor = Math.max(0.4, Math.min(2.5, factor));
  const scaledRooms: PlanRoom[] = rooms.map((r) => ({
    ...r,
    x: roundPlanMeters(r.x * safeFactor),
    z: roundPlanMeters(r.z * safeFactor),
    width: roundPlanMeters(Math.max(0.7, Math.min(20, r.width * safeFactor))),
    depth: roundPlanMeters(Math.max(0.7, Math.min(20, r.depth * safeFactor))),
  }));
  const scaledOpenings: PlanOpening[] = openings.map((op) => ({
    ...op,
    offsetM: roundPlanMeters(op.offsetM * safeFactor),
    // Scale windows/arches gently, keep standard doors reasonable
    widthM:
      op.kind === 'door' || op.kind === 'entry_door'
        ? op.widthM
        : roundPlanMeters(Math.max(0.5, Math.min(4.8, op.widthM * safeFactor))),
  }));
  return normalizeApartmentGeometry(scaledRooms, scaledOpenings);
}

/** Built-in starter floorplan templates so users can start immediately even without uploading an image */
export interface StarterTemplate {
  id: string;
  label: string;
  subtitle: string;
  ceilingHeightM: number;
  rooms: PlanRoom[];
  openings: PlanOpening[];
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'studio_36',
    label: 'Студия ~36 м²',
    subtitle: 'Прихожая, санузел, кухня-гостиная и балкон',
    ceilingHeightM: 2.75,
    rooms: [
      { id: 'r_hall', name: 'Прихожая', kind: 'hallway', x: 0, z: 0, width: 2.1, depth: 2.3, floorKind: 'tile' },
      { id: 'r_bath', name: 'Санузел', kind: 'bathroom', x: 2.1, z: 0, width: 2.3, depth: 2.3, floorKind: 'tile' },
      { id: 'r_main', name: 'Кухня-гостиная', kind: 'living', x: 0, z: 2.3, width: 4.4, depth: 5.4, floorKind: 'wood' },
      { id: 'r_balc', name: 'Балкон', kind: 'balcony', x: 0.4, z: 7.7, width: 3.4, depth: 1.2, floorKind: 'balcony' },
    ],
    openings: [
      { id: 'op_entry', roomId: 'r_hall', wall: 'north', kind: 'entry_door', offsetM: 1.05, widthM: 0.95 },
      { id: 'op_bath', roomId: 'r_hall', wall: 'east', kind: 'door', offsetM: 1.2, widthM: 0.78 },
      { id: 'op_main', roomId: 'r_hall', wall: 'south', kind: 'arch', offsetM: 1.1, widthM: 1.35 },
      { id: 'op_win1', roomId: 'r_main', wall: 'south', kind: 'window', offsetM: 1.25, widthM: 1.3 },
      { id: 'op_balc', roomId: 'r_main', wall: 'south', kind: 'balcony_door', offsetM: 2.95, widthM: 1.05 },
    ],
  },
  {
    id: 'one_bed_48',
    label: 'Евродвушка ~48 м²',
    subtitle: 'Кухня-гостиная, отдельная спальня, санузел и прихожая',
    ceilingHeightM: 2.75,
    rooms: [
      { id: 'r_hall', name: 'Прихожая', kind: 'hallway', x: 0, z: 0, width: 2.6, depth: 2.2, floorKind: 'tile' },
      { id: 'r_bath', name: 'Санузел', kind: 'bathroom', x: 2.6, z: 0, width: 2.2, depth: 2.2, floorKind: 'tile' },
      { id: 'r_liv', name: 'Кухня-гостиная', kind: 'living', x: 0, z: 2.2, width: 4.8, depth: 4.4, floorKind: 'wood' },
      { id: 'r_bed', name: 'Спальня', kind: 'bedroom', x: 4.8, z: 0, width: 3.4, depth: 4.6, floorKind: 'wood' },
      { id: 'r_closet', name: 'Гардеробная', kind: 'closet', x: 4.8, z: 4.6, width: 3.4, depth: 2.0, floorKind: 'wood' },
    ],
    openings: [
      { id: 'op_entry', roomId: 'r_hall', wall: 'north', kind: 'entry_door', offsetM: 1.2, widthM: 0.95 },
      { id: 'op_bath', roomId: 'r_hall', wall: 'east', kind: 'door', offsetM: 1.15, widthM: 0.78 },
      { id: 'op_hall_liv', roomId: 'r_hall', wall: 'south', kind: 'arch', offsetM: 1.35, widthM: 1.4 },
      { id: 'op_liv_bed', roomId: 'r_liv', wall: 'east', kind: 'door', offsetM: 1.1, widthM: 0.85 },
      { id: 'op_bed_cl', roomId: 'r_bed', wall: 'south', kind: 'arch', offsetM: 1.7, widthM: 1.0 },
      { id: 'op_win_liv1', roomId: 'r_liv', wall: 'south', kind: 'window', offsetM: 1.5, widthM: 1.6 },
      { id: 'op_win_liv2', roomId: 'r_liv', wall: 'south', kind: 'window', offsetM: 3.6, widthM: 1.4 },
      { id: 'op_win_bed', roomId: 'r_bed', wall: 'east', kind: 'window', offsetM: 2.2, widthM: 1.6 },
    ],
  },
  {
    id: 'two_bed_64',
    label: '2-комнатная ~64 м²',
    subtitle: 'Гостиная, спальня, кухня, санузел, прихожая и балкон',
    ceilingHeightM: 2.8,
    rooms: [
      { id: 'r_bed', name: 'Спальня', kind: 'bedroom', x: 0, z: 0, width: 3.4, depth: 5.0, floorKind: 'wood' },
      { id: 'r_liv', name: 'Гостиная', kind: 'living', x: 3.4, z: 1.8, width: 4.0, depth: 4.8, floorKind: 'wood' },
      { id: 'r_hall', name: 'Прихожая', kind: 'hallway', x: 3.4, z: 0, width: 4.0, depth: 1.8, floorKind: 'tile' },
      { id: 'r_bath', name: 'Санузел', kind: 'bathroom', x: 7.4, z: 0, width: 2.4, depth: 2.4, floorKind: 'tile' },
      { id: 'r_kit', name: 'Кухня', kind: 'kitchen', x: 7.4, z: 2.4, width: 2.8, depth: 4.2, floorKind: 'wood' },
      { id: 'r_balc', name: 'Балкон', kind: 'balcony', x: 3.8, z: 6.6, width: 3.2, depth: 1.2, floorKind: 'balcony' },
    ],
    openings: [
      { id: 'op_entry', roomId: 'r_hall', wall: 'north', kind: 'entry_door', offsetM: 2.0, widthM: 0.95 },
      { id: 'op_hall_bed', roomId: 'r_hall', wall: 'west', kind: 'door', offsetM: 0.95, widthM: 0.85 },
      { id: 'op_hall_bath', roomId: 'r_hall', wall: 'east', kind: 'door', offsetM: 0.95, widthM: 0.78 },
      { id: 'op_hall_liv', roomId: 'r_hall', wall: 'south', kind: 'arch', offsetM: 2.0, widthM: 1.6 },
      { id: 'op_liv_kit', roomId: 'r_liv', wall: 'east', kind: 'arch', offsetM: 2.8, widthM: 1.5 },
      { id: 'op_win_bed', roomId: 'r_bed', wall: 'west', kind: 'window', offsetM: 2.4, widthM: 1.6 },
      { id: 'op_win_liv', roomId: 'r_liv', wall: 'south', kind: 'window', offsetM: 1.2, widthM: 1.3 },
      { id: 'op_balc_liv', roomId: 'r_liv', wall: 'south', kind: 'balcony_door', offsetM: 2.75, widthM: 1.05 },
      { id: 'op_win_kit', roomId: 'r_kit', wall: 'south', kind: 'window', offsetM: 1.4, widthM: 1.4 },
    ],
  },
];

export function buildApartmentCameraPresets(
  rooms: PlanRoom[],
  ceilingHeightM: number
): ApartmentCameraPreset[] {
  const b = computeApartmentBounds(rooms);
  const diag = Math.max(4.5, Math.hypot(b.width, b.depth));
  const presets: ApartmentCameraPreset[] = [
    {
      id: 'apartment',
      label: 'Обзор 3/4',
      shortKey: '1',
      position: [
        roundPlanMeters(b.centerX + diag * 0.14),
        roundPlanMeters(Math.max(5.5, diag * 0.72)),
        roundPlanMeters(b.maxZ + diag * 0.56),
      ],
      target: [b.centerX, 0.75, b.centerZ],
      preferredViewMode: 'cutaway',
      fov: 40,
    },
    {
      id: 'plan',
      label: 'План сверху',
      shortKey: '2',
      position: [b.centerX, roundPlanMeters(Math.max(8.5, diag * 1.15)), roundPlanMeters(b.centerZ + 0.35)],
      target: [b.centerX, 0.1, b.centerZ],
      preferredViewMode: 'cutaway',
      fov: 38,
    },
  ];

  // Up to 7 room presets (keys 3..9)
  const roomList = rooms.slice(0, 7);
  roomList.forEach((r, idx) => {
    const cx = r.x + r.width * 0.5;
    const cz = r.z + r.depth * 0.5;
    const camY = Math.min(1.56, ceilingHeightM - 0.6);
    const lookY = Math.min(1.22, ceilingHeightM * 0.45);
    const px = roundPlanMeters(r.x + Math.min(r.width * 0.24, 0.9));
    const pz = roundPlanMeters(r.z + Math.min(r.depth * 0.24, 0.9));
    presets.push({
      id: `room_${r.id}`,
      label: r.name.length > 16 ? `${r.name.slice(0, 15)}…` : r.name,
      shortKey: String(idx + 3),
      position: [px, camY, pz],
      target: [roundPlanMeters(cx + r.width * 0.18), lookY, roundPlanMeters(cz + r.depth * 0.18)],
      preferredViewMode: 'interior',
      fov: 58,
    });
  });

  return presets;
}

export function buildApartmentVrViewpoints(rooms: PlanRoom[]): ApartmentVrViewpoint[] {
  if (!rooms.length) {
    return [{ id: 'center', label: 'Центр', x: 2, z: 2, initialYaw: 0 }];
  }
  return rooms.map((r) => ({
    id: r.id,
    label: r.name,
    x: roundPlanMeters(r.x + r.width * 0.5),
    z: roundPlanMeters(r.z + r.depth * 0.5),
    initialYaw: r.kind === 'balcony' ? Math.PI : Math.PI * 0.72,
  }));
}

export function createCustomNavigationAdapter(
  rooms: PlanRoom[],
  ceilingHeightM: number,
  colliders: ColliderBox[]
): SceneNavigationAdapter {
  const bounds = computeApartmentBounds(rooms);
  const cameraPresets = buildApartmentCameraPresets(rooms, ceilingHeightM);
  const vrViewpoints = buildApartmentVrViewpoints(rooms);

  const isInsideApartment = (x: number, z: number): boolean => {
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (x >= r.x + 0.08 && x <= r.x + r.width - 0.08 && z >= r.z + 0.08 && z <= r.z + r.depth - 0.08) {
        return true;
      }
    }
    return false;
  };

  const getRoomNameAt = (x: number, z: number): string => {
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (x >= r.x - 0.06 && x <= r.x + r.width + 0.06 && z >= r.z - 0.06 && z <= r.z + r.depth + 0.06) {
        return r.name;
      }
    }
    return rooms[0]?.name ?? 'План';
  };

  const resolveWalkCollision = (
    x: number,
    z: number,
    radius = PLAYER_RADIUS
  ): { x: number; z: number; collided: boolean } => {
    let px = THREE.MathUtils.clamp(x, bounds.minX + radius, bounds.maxX - radius);
    let pz = THREE.MathUtils.clamp(z, bounds.minZ + radius, bounds.maxZ - radius);
    let collided = px !== x || pz !== z;

    for (let pass = 0; pass < 4; pass++) {
      const startX = px;
      const startZ = pz;
      for (let i = 0; i < colliders.length; i++) {
        const b = colliders[i];
        const closestX = Math.max(b.x0, Math.min(px, b.x1));
        const closestZ = Math.max(b.z0, Math.min(pz, b.z1));
        const dx = px - closestX;
        const dz = pz - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          collided = true;
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            px += (dx / dist) * push;
            pz += (dz / dist) * push;
          } else {
            const dl = Math.abs(px - b.x0);
            const dr = Math.abs(b.x1 - px);
            const dt = Math.abs(pz - b.z0);
            const db = Math.abs(b.z1 - pz);
            const minD = Math.min(dl, dr, dt, db);
            if (minD === dl) px = b.x0 - radius;
            else if (minD === dr) px = b.x1 + radius;
            else if (minD === dt) pz = b.z0 - radius;
            else pz = b.z1 + radius;
          }
        }
      }
      // A full pass with unchanged coordinates would repeat exactly.
      if (Object.is(px, startX) && Object.is(pz, startZ)) break;
    }
    return { x: px, z: pz, collided };
  };

  const getInitialWalkPose = (
    cameraPos: THREE.Vector3,
    cameraTarget: THREE.Vector3,
    _activePresetId: string
  ) => {
    if (cameraPos.y >= 0.4 && cameraPos.y <= ceilingHeightM - 0.15 && isInsideApartment(cameraPos.x, cameraPos.z)) {
      const resolved = resolveWalkCollision(cameraPos.x, cameraPos.z);
      const dx = cameraTarget.x - cameraPos.x;
      const dy = cameraTarget.y - 1.65;
      const dz = cameraTarget.z - cameraPos.z;
      const horiz = Math.hypot(dx, dz) || 1;
      return {
        x: resolved.x,
        z: resolved.z,
        yaw: Math.atan2(-dx, -dz),
        pitch: THREE.MathUtils.clamp(Math.atan2(dy, horiz), -0.5, 0.5),
      };
    }
    // Spawn in hallway or living room or first room
    const spawnRoom =
      rooms.find((r) => r.kind === 'hallway') ??
      rooms.find((r) => r.kind === 'living') ??
      rooms[0];
    if (!spawnRoom) {
      return { x: bounds.centerX, z: bounds.centerZ, yaw: 0, pitch: -0.04 };
    }
    const sx = spawnRoom.x + spawnRoom.width * 0.5;
    const sz = spawnRoom.z + spawnRoom.depth * 0.5;
    const resolved = resolveWalkCollision(sx, sz);
    const yaw = Math.atan2(-(bounds.centerX - resolved.x), -(bounds.centerZ - resolved.z));
    return {
      x: resolved.x,
      z: resolved.z,
      yaw: Number.isFinite(yaw) ? yaw : 0,
      pitch: -0.04,
    };
  };

  return {
    bounds,
    ceilingHeightM,
    colliders,
    cameraPresets,
    vrViewpoints,
    resolveWalkCollision,
    isInsideApartment,
    getRoomNameAt,
    getInitialWalkPose,
  };
}

/** Exact navigation adapter for the built-in Demo apartment (zero change to existing behavior) */
export const DEMO_NAVIGATION_ADAPTER: SceneNavigationAdapter = {
  bounds: {
    minX: APT.X0,
    maxX: APT.X7,
    minZ: APT.Z0,
    maxZ: 8.56,
    width: APT.X7 - APT.X0,
    depth: 8.56 - APT.Z0,
    centerX: (APT.X0 + APT.X7) * 0.5,
    centerZ: 3.7,
    totalAreaM2: 55.2,
  },
  ceilingHeightM: 2.92,
  colliders: DEMO_WALK_COLLIDERS,
  cameraPresets: CAMERA_PRESETS.map((p: CameraPreset) => ({ ...p })),
  vrViewpoints: VR_VIEWPOINTS.map((v: VrViewpoint) => ({ ...v })),
  resolveWalkCollision: resolveDemoWalkCollision,
  isInsideApartment: isInsideDemoApartment,
  getRoomNameAt: getDemoRoomNameAt,
  getInitialWalkPose: (cameraPos, cameraTarget, activePresetId) =>
    getDemoInitialWalkPose(cameraPos, cameraTarget, activePresetId as CameraPresetId),
};

export function syncDemoNavigationBounds(totalAreaM2?: number): void {
  const maxZ = roundPlanMeters(APT.Z2 + APT.EXT_T + APT.BALC_DEPTH);
  DEMO_NAVIGATION_ADAPTER.bounds.minX = roundPlanMeters(APT.X0);
  DEMO_NAVIGATION_ADAPTER.bounds.maxX = roundPlanMeters(APT.X7);
  DEMO_NAVIGATION_ADAPTER.bounds.minZ = roundPlanMeters(APT.Z0);
  DEMO_NAVIGATION_ADAPTER.bounds.maxZ = maxZ;
  DEMO_NAVIGATION_ADAPTER.bounds.width = roundPlanMeters(APT.X7 - APT.X0);
  DEMO_NAVIGATION_ADAPTER.bounds.depth = roundPlanMeters(maxZ - APT.Z0);
  DEMO_NAVIGATION_ADAPTER.bounds.centerX = roundPlanMeters((APT.X0 + APT.X7) * 0.5);
  DEMO_NAVIGATION_ADAPTER.bounds.centerZ = roundPlanMeters((APT.Z0 + APT.Z2) * 0.5);
  if (typeof totalAreaM2 === 'number' && Number.isFinite(totalAreaM2)) {
    DEMO_NAVIGATION_ADAPTER.bounds.totalAreaM2 = Number(totalAreaM2.toFixed(1));
  }
  DEMO_NAVIGATION_ADAPTER.ceilingHeightM = APT.H;
}

export function findVrViewpointInList(
  viewpoints: ApartmentVrViewpoint[],
  id: string
): ApartmentVrViewpoint {
  return viewpoints.find((v) => v.id === id) ?? viewpoints[0] ?? {
    id: 'living' as VrViewpointId,
    label: 'Центр',
    x: 3,
    z: 3,
    initialYaw: 0,
  };
}

export function findNearestVrViewpointInList(
  viewpoints: ApartmentVrViewpoint[],
  x: number,
  z: number
): ApartmentVrViewpoint {
  let best = viewpoints[0];
  let bestDistSq = Infinity;
  for (let i = 0; i < viewpoints.length; i++) {
    const vp = viewpoints[i];
    const dx = vp.x - x;
    const dz = vp.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = vp;
    }
  }
  return best ?? { id: 'center', label: 'Центр', x, z, initialYaw: 0 };
}
