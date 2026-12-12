import * as THREE from 'three';
import { hasIgnoredAncestor, isObjectChainVisible, isTransparentWallOccluder } from './raycastFilters';
import { APT, ROOM } from './dimensions';
import { WallDimensionSegment, WallOpeningDim } from './wallHoverDimensions';

export type ElectricalKind =
  | 'socket_1'
  | 'socket_2'
  | 'socket_3'
  | 'switch_1'
  | 'switch_2';

export interface ElectricalCatalogItem {
  kind: ElectricalKind;
  category: 'socket' | 'switch';
  label: string;
  shortLabel: string;
  subtitle: string;
  gangs: number;
  widthM: number;
  heightM: number;
  defaultHeightM: number;
}

export interface ElectricalColorOption {
  hex: string;
  name: string;
  metalness: number;
  roughness: number;
}

export type ElectricalOrientation = 'horizontal' | 'vertical';

export interface PlacedElectricalItem {
  id: string;
  kind: ElectricalKind;
  wallId: string;
  /** Distance from wall local origin (u = 0) along wall basisX to the CENTER of the fixture, in meters */
  u: number;
  /** Height from floor (y = 0) to the CENTER of the fixture, in meters */
  y: number;
  /** Frame & faceplate hex color */
  color: string;
  /** Layout orientation (vertical supported only for 2-gang and 3-gang sockets) */
  orientation?: ElectricalOrientation;
}

export interface ElectricalRulerInfo {
  wallId: string;
  roomName: string;
  wallName: string;
  u: number;
  y: number;
  leftDistM: number;
  rightDistM: number;
  bottomDistM: number;
  topDistM: number;
  leftEdgeU: number;
  rightEdgeU: number;
  bottomEdgeY: number;
  topEdgeY: number;
  wallLength: number;
  wallHeight: number;
  snappedHeightCm: number | null;
  worldPos: THREE.Vector3;
}

export interface ElectricalWallPlacementHit {
  wallId: string;
  roomName: string;
  wallName: string;
  u: number;
  y: number;
  ruler: ElectricalRulerInfo;
}

export interface ElectricalItemPickResult {
  itemId: string;
  item: PlacedElectricalItem;
  roomName: string;
  wallName: string;
  worldPos: THREE.Vector3;
}

export const ELECTRICAL_CATALOG: ElectricalCatalogItem[] = [
  {
    kind: 'socket_1',
    category: 'socket',
    label: 'Розетка одинарная',
    shortLabel: 'Розетка 1',
    subtitle: '220В · 8.4×8.4 см',
    gangs: 1,
    widthM: 0.084,
    heightM: 0.084,
    defaultHeightM: 0.3,
  },
  {
    kind: 'socket_2',
    category: 'socket',
    label: 'Розетка двойная',
    shortLabel: 'Розетка 2',
    subtitle: '2 поста · 15.5×8.4 см',
    gangs: 2,
    widthM: 0.155,
    heightM: 0.084,
    defaultHeightM: 0.3,
  },
  {
    kind: 'socket_3',
    category: 'socket',
    label: 'Розетка тройная',
    shortLabel: 'Розетка 3',
    subtitle: '3 поста · 22.6×8.4 см',
    gangs: 3,
    widthM: 0.226,
    heightM: 0.084,
    defaultHeightM: 0.3,
  },
  {
    kind: 'switch_1',
    category: 'switch',
    label: 'Выключатель 1-кл.',
    shortLabel: 'Выкл. 1-кл.',
    subtitle: '1 клавиша · 8.4×8.4 см',
    gangs: 1,
    widthM: 0.084,
    heightM: 0.084,
    defaultHeightM: 0.9,
  },
  {
    kind: 'switch_2',
    category: 'switch',
    label: 'Выключатель 2-кл.',
    shortLabel: 'Выкл. 2-кл.',
    subtitle: '2 клавиши · 8.4×8.4 см',
    gangs: 1,
    widthM: 0.084,
    heightM: 0.084,
    defaultHeightM: 0.9,
  },
];

export const ELECTRICAL_CATALOG_MAP: Record<ElectricalKind, ElectricalCatalogItem> =
  ELECTRICAL_CATALOG.reduce(
    (acc, item) => {
      acc[item.kind] = item;
      return acc;
    },
    {} as Record<ElectricalKind, ElectricalCatalogItem>
  );

export const ELECTRICAL_COLORS: ElectricalColorOption[] = [
  { hex: '#f4f2ed', name: 'Белый матовый', metalness: 0.02, roughness: 0.34 },
  { hex: '#e5dccb', name: 'Слоновая кость', metalness: 0.02, roughness: 0.36 },
  { hex: '#cabaa5', name: 'Кашемир', metalness: 0.03, roughness: 0.42 },
  { hex: '#94979b', name: 'Алюминий', metalness: 0.65, roughness: 0.3 },
  { hex: '#494c50', name: 'Антрацит', metalness: 0.14, roughness: 0.38 },
  { hex: '#1e2022', name: 'Чёрный матовый', metalness: 0.06, roughness: 0.42 },
  { hex: '#b8945f', name: 'Матовая латунь', metalness: 0.78, roughness: 0.28 },
  { hex: '#7c5d49', name: 'Бронза', metalness: 0.72, roughness: 0.32 },
];

export const DEFAULT_ELECTRICAL_COLOR = '#f4f2ed';

const VALID_KINDS = new Set<string>(ELECTRICAL_CATALOG.map((c) => c.kind));
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ITEM_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_ELECTRICAL_ITEMS = 120;

export function supportsVerticalOrientation(kind: ElectricalKind): boolean {
  return kind === 'socket_2' || kind === 'socket_3';
}

export function resolveElectricalOrientation(
  kind: ElectricalKind,
  orientation?: ElectricalOrientation
): ElectricalOrientation {
  return supportsVerticalOrientation(kind) && orientation === 'vertical'
    ? 'vertical'
    : 'horizontal';
}

export function getElectricalDimensions(
  kind: ElectricalKind,
  orientation?: ElectricalOrientation
): { widthM: number; heightM: number } {
  const meta = ELECTRICAL_CATALOG_MAP[kind];
  if (resolveElectricalOrientation(kind, orientation) === 'vertical') {
    return { widthM: meta.heightM, heightM: meta.widthM };
  }
  return { widthM: meta.widthM, heightM: meta.heightM };
}

export function normalizeElectricalColor(hex: string): string {
  const t = hex.trim();
  return HEX_COLOR_RE.test(t) ? t.toLowerCase() : DEFAULT_ELECTRICAL_COLOR;
}

export function createElectricalItemId(): string {
  return `el_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function sanitizeElectricalItems(raw: unknown): PlacedElectricalItem[] {
  if (!Array.isArray(raw)) return [];
  const out: PlacedElectricalItem[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (out.length >= MAX_ELECTRICAL_ITEMS) break;
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const id = typeof rec.id === 'string' && ITEM_ID_RE.test(rec.id) ? rec.id : '';
    const kind =
      typeof rec.kind === 'string' && VALID_KINDS.has(rec.kind)
        ? (rec.kind as ElectricalKind)
        : null;
    const wallId =
      typeof rec.wallId === 'string' && ITEM_ID_RE.test(rec.wallId) ? rec.wallId : '';
    const u = typeof rec.u === 'number' && Number.isFinite(rec.u) ? rec.u : NaN;
    const y = typeof rec.y === 'number' && Number.isFinite(rec.y) ? rec.y : NaN;
    const color =
      typeof rec.color === 'string' && HEX_COLOR_RE.test(rec.color.trim())
        ? rec.color.trim().toLowerCase()
        : DEFAULT_ELECTRICAL_COLOR;

    if (!id || seen.has(id) || !kind || !wallId) continue;
    if (u < 0 || u > 25 || y < 0.04 || y > 5) continue;
    const orientation =
      supportsVerticalOrientation(kind) && rec.orientation === 'vertical'
        ? ('vertical' as const)
        : undefined;
    seen.add(id);
    out.push({
      id,
      kind,
      wallId,
      u: Math.round(u * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
      color,
      ...(orientation ? { orientation } : {}),
    });
  }
  return out;
}

export interface ElectricalSystemHandle {
  group: THREE.Group;
  setItems: (items: PlacedElectricalItem[]) => void;
  setSelectedItemId: (itemId: string | null) => void;
  setPreview: (
    preview: {
      kind: ElectricalKind;
      color: string;
      wallId: string;
      u: number;
      y: number;
      orientation?: ElectricalOrientation;
    } | null,
    excludeItemId?: string | null
  ) => ElectricalRulerInfo | null;
  showRulerForItem: (itemId: string | null) => ElectricalRulerInfo | null;
  pickWallPlacementFromNdc: (
    ndc: THREE.Vector2,
    camera: THREE.Camera,
    kind: ElectricalKind,
    sceneRoot?: THREE.Object3D,
    snap?: boolean,
    orientation?: ElectricalOrientation
  ) => ElectricalWallPlacementHit | null;
  pickPlacedItemFromNdc: (
    ndc: THREE.Vector2,
    camera: THREE.Camera
  ) => ElectricalItemPickResult | null;
  getItemAnchorWorld: (itemId: string) => THREE.Vector3 | null;
  computeItemRulerInfo: (item: PlacedElectricalItem) => ElectricalRulerInfo | null;
  clampItemPosition: (
    wallId: string,
    kind: ElectricalKind,
    u: number,
    y: number,
    orientation?: ElectricalOrientation
  ) => { u: number; y: number } | null;
  syncCutawayVisibility: () => boolean;
  updateRulerScales: (camera: THREE.Camera) => void;
  dispose: () => void;
}

interface NormalizedOpening {
  u0: number;
  u1: number;
  bottomY: number;
  topY: number;
}

interface CompiledElectricalWall {
  id: string;
  seg: WallDimensionSegment;
  origin: THREE.Vector3;
  basisX: THREE.Vector3;
  normal: THREE.Vector3;
  quat: THREE.Quaternion;
  length: number;
  height: number;
  openings: NormalizedOpening[];
  hitMesh: THREE.Mesh;
  hitGeo: THREE.ShapeGeometry;
}

const _raycaster = new THREE.Raycaster();
const _toCam = new THREE.Vector3();
const _basisY = new THREE.Vector3(0, 1, 0);
const _rotMat = new THREE.Matrix4();
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();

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

  const bottomY = THREE.MathUtils.clamp(
    op.bottomY ?? (op.kind === 'window' ? APT.WIN_SILL_Y : 0),
    0,
    Math.max(0, wallHeight - 0.05)
  );
  const topY = THREE.MathUtils.clamp(
    op.topY ??
      (op.kind === 'window' ? APT.WIN_TOP_Y : op.kind === 'arch' ? APT.ARCH_H : ROOM.DOOR_H),
    bottomY + 0.05,
    wallHeight
  );
  return { u0, u1, bottomY, topY };
}

function buildWallHitGeometry(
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
    if (!touchesStart) shape.lineTo(a, topY);
    shape.lineTo(b, topY);
    if (!touchesEnd) shape.lineTo(b, 0);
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
  return new THREE.ShapeGeometry(shape, 12);
}

function formatCmLabel(meters: number): string {
  const cm = Math.round(meters * 100);
  return `${cm} см`;
}

function createRulerBadgeTexture(
  text: string,
  accent: 'primary' | 'secondary' | 'snap',
  anisotropy: number
): { texture: THREE.CanvasTexture; aspect: number } {
  const canvas = document.createElement('canvas');
  const h = 76;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '700 34px "JetBrains Mono", "Inter", system-ui, sans-serif';
  const textW = Math.ceil(ctx.measureText(text).width);
  const w = Math.max(118, textW + 40);
  canvas.width = w;
  canvas.height = h;

  const bg =
    accent === 'snap'
      ? 'rgba(26, 46, 35, 0.96)'
      : accent === 'primary'
        ? 'rgba(30, 26, 18, 0.96)'
        : 'rgba(20, 24, 22, 0.92)';
  const border =
    accent === 'snap'
      ? '#7fe0a6'
      : accent === 'primary'
        ? '#f2c977'
        : '#88b39a';
  const fg =
    accent === 'snap'
      ? '#c8f8db'
      : accent === 'primary'
        ? '#fce6b3'
        : '#dce8e1';

  ctx.fillStyle = bg;
  ctx.fillRect(2, 2, w - 4, h - 4);
  ctx.strokeStyle = border;
  ctx.lineWidth = 3.5;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  ctx.font = '700 34px "JetBrains Mono", "Inter", system-ui, sans-serif';
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w * 0.5, h * 0.52);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return { texture, aspect: w / h };
}

/**
 * Shared procedural material & geometry pool for crisp European modular sockets & switches.
 * All fixture geometries are centered at (0, 0, 0) flush on the wall face, protruding along +Z.
 */
interface SharedFixtureResources {
  seamMat: THREE.MeshStandardMaterial;
  pinHoleMat: THREE.MeshStandardMaterial;
  groundClipMat: THREE.MeshStandardMaterial;
  ghostEdgeMat: THREE.LineBasicMaterial;
  hitMat: THREE.MeshBasicMaterial;
  frameMatCache: Map<string, THREE.MeshStandardMaterial>;
  getFrameMaterial: (hex: string, ghost: boolean) => THREE.MeshStandardMaterial;
  dispose: () => void;
}

function createSharedFixtureResources(): SharedFixtureResources {
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c1e,
    roughness: 0.75,
    metalness: 0.05,
  });
  const pinHoleMat = new THREE.MeshStandardMaterial({
    color: 0x0c0d0e,
    roughness: 0.9,
    metalness: 0.02,
  });
  const groundClipMat = new THREE.MeshStandardMaterial({
    color: 0xd0d4d8,
    roughness: 0.22,
    metalness: 0.92,
  });
  const ghostEdgeMat = new THREE.LineBasicMaterial({
    color: 0xf4cb78,
    transparent: true,
    opacity: 0.9,
  });
  const hitMat = new THREE.MeshBasicMaterial({
    visible: false,
    side: THREE.DoubleSide,
  });

  const frameMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const colorMetaMap = new Map<string, ElectricalColorOption>(
    ELECTRICAL_COLORS.map((c) => [c.hex.toLowerCase(), c])
  );

  const getFrameMaterial = (hex: string, ghost: boolean): THREE.MeshStandardMaterial => {
    const clean = normalizeElectricalColor(hex);
    const key = `${clean}:${ghost ? 'g' : 's'}`;
    let mat = frameMatCache.get(key);
    if (!mat) {
      const preset = colorMetaMap.get(clean);
      mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(clean),
        roughness: preset?.roughness ?? 0.36,
        metalness: preset?.metalness ?? 0.04,
        envMapIntensity: preset && preset.metalness > 0.4 ? 0.9 : 0.45,
        transparent: ghost,
        opacity: ghost ? 0.86 : 1,
      });
      frameMatCache.set(key, mat);
    }
    return mat;
  };

  return {
    seamMat,
    pinHoleMat,
    groundClipMat,
    ghostEdgeMat,
    hitMat,
    frameMatCache,
    getFrameMaterial,
    dispose: () => {
      seamMat.dispose();
      pinHoleMat.dispose();
      groundClipMat.dispose();
      ghostEdgeMat.dispose();
      hitMat.dispose();
      frameMatCache.forEach((m) => m.dispose());
      frameMatCache.clear();
    },
  };
}

function buildElectricalFixtureGroup(
  kind: ElectricalKind,
  color: string,
  res: SharedFixtureResources,
  options: { ghost?: boolean; itemId?: string; orientation?: ElectricalOrientation } = {}
): THREE.Group {
  const meta = ELECTRICAL_CATALOG_MAP[kind];
  const ghost = Boolean(options.ghost);
  const isVertical = resolveElectricalOrientation(kind, options.orientation) === 'vertical';
  const g = new THREE.Group();
  g.name = options.itemId ? `Electrical_${options.itemId}` : `ElectricalGhost_${kind}`;

  const frameMat = res.getFrameMaterial(color, ghost);
  const { widthM: frameW, heightM: frameH } = getElectricalDimensions(kind, options.orientation);
  const frameD = 0.0095;

  // 1) Subtle wall-contact shadow-gap backplate
  const shadowPlate = new THREE.Mesh(
    new THREE.BoxGeometry(frameW - 0.004, frameH - 0.004, 0.002),
    res.seamMat
  );
  shadowPlate.position.set(0, 0, 0.001);
  g.add(shadowPlate);

  // 2) Outer beveled architectural frame (2-step crisp profile)
  const outerBase = new THREE.Mesh(
    new THREE.BoxGeometry(frameW, frameH, frameD * 0.72),
    frameMat
  );
  outerBase.position.set(0, 0, 0.002 + frameD * 0.36);
  outerBase.castShadow = !ghost;
  outerBase.receiveShadow = true;
  g.add(outerBase);

  const outerFace = new THREE.Mesh(
    new THREE.BoxGeometry(frameW - 0.004, frameH - 0.004, frameD * 0.42),
    frameMat
  );
  outerFace.position.set(0, 0, 0.002 + frameD * 0.79);
  outerFace.castShadow = !ghost;
  outerFace.receiveShadow = true;
  g.add(outerFace);

  const frontZ = 0.002 + frameD;

  if (meta.category === 'socket') {
    const pitch = 0.071; // Standard 71 mm European modular socket spacing
    const gangs = meta.gangs;
    const startOffset = -((gangs - 1) * pitch) * 0.5;

    for (let i = 0; i < gangs; i++) {
      const offset = startOffset + i * pitch;
      const cx = isVertical ? 0 : offset;
      const cy = isVertical ? offset : 0;

      // Dark hairline seam around the 55x55 mm inner module insert
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.057, 0.057, 0.0016), res.seamMat);
      seam.position.set(cx, cy, frontZ + 0.0005);
      g.add(seam);

      // Module faceplate
      const insert = new THREE.Mesh(new THREE.BoxGeometry(0.0545, 0.0545, 0.0026), frameMat);
      insert.position.set(cx, cy, frontZ + 0.0014);
      insert.receiveShadow = true;
      g.add(insert);

      // Recessed Schuko circular well (outer dark ring + slightly recessed base)
      const wellRing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0205, 0.0205, 0.0022, 24),
        res.seamMat
      );
      wellRing.rotation.x = Math.PI / 2;
      wellRing.position.set(cx, cy, frontZ + 0.0022);
      g.add(wellRing);

      const wellFace = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0182, 0.0182, 0.002, 24),
        frameMat
      );
      wellFace.rotation.x = Math.PI / 2;
      wellFace.position.set(cx, cy, frontZ + 0.0026);
      g.add(wellFace);

      // Twin Schuko pin holes (±9.5 mm horizontal inside each module)
      for (const sx of [-0.0095, 0.0095]) {
        const pin = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0026, 0.0026, 0.0022, 12),
          res.pinHoleMat
        );
        pin.rotation.x = Math.PI / 2;
        pin.position.set(cx + sx, cy, frontZ + 0.0032);
        g.add(pin);
      }

      // Top & bottom metallic spring grounding clips
      for (const sy of [-0.016, 0.016]) {
        const clip = new THREE.Mesh(
          new THREE.BoxGeometry(0.0046, 0.0036, 0.0032),
          res.groundClipMat
        );
        clip.position.set(cx, cy + sy, frontZ + 0.0034);
        g.add(clip);
      }
    }
  } else {
    // Rocker light switch (1-gang or 2-gang split paddles)
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.059, 0.059, 0.0018), res.seamMat);
    seam.position.set(0, 0, frontZ + 0.0005);
    g.add(seam);

    if (kind === 'switch_1') {
      const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.0555, 0.0555, 0.0068), frameMat);
      paddle.position.set(0, 0, frontZ + 0.0042);
      paddle.rotation.x = 0.085; // Authentic angled light-switch rocker silhouette
      paddle.castShadow = !ghost;
      paddle.receiveShadow = true;
      g.add(paddle);
    } else {
      const paddleW = 0.0268;
      for (const sx of [-0.0144, 0.0144]) {
        const paddle = new THREE.Mesh(new THREE.BoxGeometry(paddleW, 0.0555, 0.0068), frameMat);
        paddle.position.set(sx, 0, frontZ + 0.0042);
        paddle.rotation.x = sx < 0 ? 0.085 : 0.065;
        paddle.castShadow = !ghost;
        paddle.receiveShadow = true;
        g.add(paddle);
      }
    }
  }

  // Generous invisible picking proxy so double-clicking a small socket/switch feels effortless
  if (!ghost && options.itemId) {
    const hitBox = new THREE.Mesh(
      new THREE.BoxGeometry(frameW + 0.04, frameH + 0.04, 0.036),
      res.hitMat
    );
    hitBox.position.set(0, 0, 0.016);
    hitBox.userData.electricalItemId = options.itemId;
    g.add(hitBox);
  }

  if (ghost) {
    g.userData.ignoreRaycast = true;
    const outlinePts = [
      new THREE.Vector3(-frameW * 0.5 - 0.006, -frameH * 0.5 - 0.006, frontZ + 0.008),
      new THREE.Vector3(frameW * 0.5 + 0.006, -frameH * 0.5 - 0.006, frontZ + 0.008),
      new THREE.Vector3(frameW * 0.5 + 0.006, frameH * 0.5 + 0.006, frontZ + 0.008),
      new THREE.Vector3(-frameW * 0.5 - 0.006, frameH * 0.5 + 0.006, frontZ + 0.008),
      new THREE.Vector3(-frameW * 0.5 - 0.006, -frameH * 0.5 - 0.006, frontZ + 0.008),
    ];
    const outline = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(outlinePts),
      res.ghostEdgeMat
    );
    g.add(outline);
  }

  return g;
}

function disposeGroupGeometries(g: THREE.Object3D) {
  g.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      (obj as THREE.Mesh).geometry.dispose();
    } else if ((obj as THREE.Line).isLine) {
      (obj as THREE.Line).geometry.dispose();
    }
  });
}

export function createElectricalSystem(
  segments: WallDimensionSegment[],
  anisotropy: number
): ElectricalSystemHandle {
  const group = new THREE.Group();
  group.name = 'ElectricalSystem';

  const fixturesGroup = new THREE.Group();
  fixturesGroup.name = 'ElectricalFixtures';
  group.add(fixturesGroup);

  const wallHitGroup = new THREE.Group();
  wallHitGroup.name = 'ElectricalWallHitProxies';
  wallHitGroup.userData.ignoreRaycast = true;
  group.add(wallHitGroup);

  const previewGroup = new THREE.Group();
  previewGroup.name = 'ElectricalPreview';
  previewGroup.userData.ignoreRaycast = true;
  group.add(previewGroup);

  const rulerGroup = new THREE.Group();
  rulerGroup.name = 'ElectricalRuler';
  rulerGroup.visible = false;
  rulerGroup.userData.ignoreRaycast = true;
  group.add(rulerGroup);

  const res = createSharedFixtureResources();
  const wallHitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.FrontSide });

  const compiledWalls: CompiledElectricalWall[] = [];
  const wallById = new Map<string, CompiledElectricalWall>();
  const wallHitMeshes: THREE.Mesh[] = [];

  for (const seg of segments) {
    // Allow electrical fixtures on ALL interior full-height walls (including bathroom walls), skip low balcony railings
    if (seg.height < 1.25 || seg.id === 'balc_front') continue;

    const start = new THREE.Vector3(...seg.start);
    const end = new THREE.Vector3(...seg.end);
    const tangent = new THREE.Vector3().subVectors(end, start);
    const length = tangent.length();
    if (length < 0.1) continue;
    tangent.divideScalar(length);

    const normal = new THREE.Vector3(...seg.normal).normalize();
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
        const norm = resolveOpeningBounds(op, length, seg.height, flipU);
        if (norm) openings.push(norm);
      }
    }

    const hitGeo = buildWallHitGeometry(length, seg.height, openings);
    _rotMat.makeBasis(basisX, _basisY, normal);
    const quat = new THREE.Quaternion().setFromRotationMatrix(_rotMat);

    const hitMesh = new THREE.Mesh(hitGeo, wallHitMat);
    hitMesh.position.copy(origin).addScaledVector(normal, 0.006);
    hitMesh.quaternion.copy(quat);
    hitMesh.matrixAutoUpdate = false;
    hitMesh.updateMatrix();
    hitMesh.userData.electricalWallId = seg.id;
    wallHitGroup.add(hitMesh);
    wallHitMeshes.push(hitMesh);

    const cw: CompiledElectricalWall = {
      id: seg.id,
      seg,
      origin,
      basisX,
      normal,
      quat,
      length,
      height: seg.height,
      openings,
      hitMesh,
      hitGeo,
    };
    compiledWalls.push(cw);
    wallById.set(seg.id, cw);
  }

  // --- Helper: wall-local (u, y) to world position ---
  const wallLocalToWorld = (
    wall: CompiledElectricalWall,
    u: number,
    y: number,
    normalOffset: number,
    out: THREE.Vector3
  ): THREE.Vector3 => {
    return out
      .copy(wall.origin)
      .addScaledVector(wall.basisX, u)
      .addScaledVector(_basisY, y)
      .addScaledVector(wall.normal, normalOffset);
  };

  // --- Helper: find nearest wall/opening bounds around center (u, y) ---
  const computeNearestBounds = (
    wall: CompiledElectricalWall,
    u: number,
    y: number,
    halfW: number,
    halfH: number
  ) => {
    let leftEdgeU = 0;
    let rightEdgeU = wall.length;
    let bottomEdgeY = 0;
    let topEdgeY = wall.height;

    for (const op of wall.openings) {
      // Opening overlaps our vertical band -> constrains horizontal edges
      if (y + halfH > op.bottomY + 0.005 && y - halfH < op.topY - 0.005) {
        if (op.u1 <= u + 0.02 && op.u1 > leftEdgeU) {
          leftEdgeU = op.u1;
        }
        if (op.u0 >= u - 0.02 && op.u0 < rightEdgeU) {
          rightEdgeU = op.u0;
        }
      }
      // Opening overlaps our horizontal band -> constrains vertical edges (e.g. under window sill or above door)
      if (u + halfW > op.u0 + 0.005 && u - halfW < op.u1 - 0.005) {
        if (op.topY <= y + 0.02 && op.topY > bottomEdgeY) {
          bottomEdgeY = op.topY;
        }
        if (op.bottomY >= y - 0.02 && op.bottomY < topEdgeY) {
          topEdgeY = op.bottomY;
        }
      }
    }

    return { leftEdgeU, rightEdgeU, bottomEdgeY, topEdgeY };
  };

  const clampAndMeasureOnWall = (
    wall: CompiledElectricalWall,
    kind: ElectricalKind,
    rawU: number,
    rawY: number,
    snap: boolean,
    orientation?: ElectricalOrientation
  ): ElectricalRulerInfo | null => {
    const meta = ELECTRICAL_CATALOG_MAP[kind];
    const dims = getElectricalDimensions(kind, orientation);
    const halfW = dims.widthM * 0.5;
    const halfH = dims.heightM * 0.5;
    const edgeMargin = 0.015; // 1.5 cm minimum clearance from wall corner/jamb to frame edge

    let u = THREE.MathUtils.clamp(rawU, halfW + edgeMargin, Math.max(halfW + edgeMargin, wall.length - halfW - edgeMargin));
    let y = THREE.MathUtils.clamp(rawY, halfH + 0.06, Math.max(halfH + 0.06, wall.height - halfH - 0.06));

    // Snap to 1 cm grid + magnetic ergonomic heights (30 cm socket, 90 cm switch, 110 cm countertop)
    let snappedHeightCm: number | null = null;
    if (snap) {
      u = Math.round(u * 100) / 100;
      y = Math.round(y * 100) / 100;
      const snapTargets = meta.category === 'socket' ? [0.3, 1.1, 0.9] : [0.9, 1.0, 0.3];
      for (const targetY of snapTargets) {
        if (Math.abs(y - targetY) <= 0.03) {
          y = targetY;
          snappedHeightCm = Math.round(targetY * 100);
          break;
        }
      }
    }

    const bounds = computeNearestBounds(wall, u, y, halfW, halfH);
    const minU = bounds.leftEdgeU + halfW + edgeMargin;
    const maxU = bounds.rightEdgeU - halfW - edgeMargin;
    const minY = bounds.bottomEdgeY + halfH + (bounds.bottomEdgeY > 0.01 ? 0.02 : 0.06);
    const maxY = bounds.topEdgeY - halfH - (bounds.topEdgeY < wall.height - 0.01 ? 0.02 : 0.06);

    if (minU > maxU || minY > maxY) {
      return null;
    }

    u = THREE.MathUtils.clamp(u, minU, maxU);
    y = THREE.MathUtils.clamp(y, minY, maxY);

    if (snap) {
      // Snap distance from nearest horizontal edge to clean 1 cm steps if inside bounds
      const distL = u - bounds.leftEdgeU;
      const distR = bounds.rightEdgeU - u;
      if (distL <= distR) {
        const snappedDistL = Math.round(distL * 100) / 100;
        const candidateU = bounds.leftEdgeU + snappedDistL;
        if (candidateU >= minU && candidateU <= maxU) u = candidateU;
      } else {
        const snappedDistR = Math.round(distR * 100) / 100;
        const candidateU = bounds.rightEdgeU - snappedDistR;
        if (candidateU >= minU && candidateU <= maxU) u = candidateU;
      }
    }

    const finalBounds = computeNearestBounds(wall, u, y, halfW, halfH);
    const worldPos = wallLocalToWorld(wall, u, y, 0.014, new THREE.Vector3());

    return {
      wallId: wall.id,
      roomName: wall.seg.roomName,
      wallName: wall.seg.wallName,
      u: Math.round(u * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
      leftDistM: Math.max(0, u - finalBounds.leftEdgeU),
      rightDistM: Math.max(0, finalBounds.rightEdgeU - u),
      bottomDistM: Math.max(0, y - finalBounds.bottomEdgeY),
      topDistM: Math.max(0, finalBounds.topEdgeY - y),
      leftEdgeU: finalBounds.leftEdgeU,
      rightEdgeU: finalBounds.rightEdgeU,
      bottomEdgeY: finalBounds.bottomEdgeY,
      topEdgeY: finalBounds.topEdgeY,
      wallLength: wall.length,
      wallHeight: wall.height,
      snappedHeightCm,
      worldPos,
    };
  };

  // --- 3D Live Tape Measure / Ruler Overlay (from fixture CENTER to nearest edges) ---
  interface RulerAxisVisual {
    lineGeo: THREE.BufferGeometry;
    lineMat: THREE.LineBasicMaterial;
    line: THREE.LineSegments;
    spriteMat: THREE.SpriteMaterial;
    sprite: THREE.Sprite;
    aspect: number;
    baseScale: number;
    visible: boolean;
  }

  const makeRulerAxis = (): RulerAxisVisual => {
    // 3 line segments: main span + 2 end ticks = 6 vertices
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18), 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xf2c977,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      depthWrite: false,
    });
    const line = new THREE.LineSegments(lineGeo, lineMat);
    line.renderOrder = 22;
    line.visible = false;
    rulerGroup.add(line);

    const spriteMat = new THREE.SpriteMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.renderOrder = 24;
    sprite.visible = false;
    rulerGroup.add(sprite);

    return {
      lineGeo,
      lineMat,
      line,
      spriteMat,
      sprite,
      aspect: 1.6,
      baseScale: 0.14,
      visible: false,
    };
  };

  const rulerLeft = makeRulerAxis();
  const rulerRight = makeRulerAxis();
  const rulerBottom = makeRulerAxis();
  const rulerTop = makeRulerAxis();
  const rulerAxes = [rulerLeft, rulerRight, rulerBottom, rulerTop];

  // Center crosshair at exact fixture center (emphasizing measurement is FROM CENTER)
  const crossGeo = new THREE.BufferGeometry();
  crossGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  const crossMat = new THREE.LineBasicMaterial({
    color: 0xf4cb78,
    transparent: true,
    opacity: 0.96,
    depthTest: false,
    depthWrite: false,
  });
  const crossLines = new THREE.LineSegments(crossGeo, crossMat);
  crossLines.renderOrder = 23;
  rulerGroup.add(crossLines);

  const badgeCache = new Map<string, { texture: THREE.CanvasTexture; aspect: number }>();
  const getBadge = (text: string, accent: 'primary' | 'secondary' | 'snap') => {
    const key = `${accent}:${text}`;
    let entry = badgeCache.get(key);
    if (!entry) {
      entry = createRulerBadgeTexture(text, accent, anisotropy);
      badgeCache.set(key, entry);
    }
    return entry;
  };

  const setRulerAxis = (
    axis: RulerAxisVisual,
    wall: CompiledElectricalWall,
    p0u: number,
    p0y: number,
    p1u: number,
    p1y: number,
    horizontal: boolean,
    distM: number,
    accent: 'primary' | 'secondary' | 'snap',
    labelSuffix?: string
  ) => {
    if (distM < 0.03) {
      axis.line.visible = false;
      axis.sprite.visible = false;
      axis.visible = false;
      return;
    }

    const zOff = 0.024;
    const tickHalf = 0.032;
    const pos = axis.lineGeo.attributes.position as THREE.BufferAttribute;

    const writePt = (idx: number, u: number, y: number) => {
      wallLocalToWorld(wall, u, y, zOff, _tmpVec);
      pos.setXYZ(idx, _tmpVec.x, _tmpVec.y, _tmpVec.z);
    };

    // Main line
    writePt(0, p0u, p0y);
    writePt(1, p1u, p1y);
    if (horizontal) {
      // Vertical end ticks
      writePt(2, p0u, p0y - tickHalf);
      writePt(3, p0u, p0y + tickHalf);
      writePt(4, p1u, p1y - tickHalf);
      writePt(5, p1u, p1y + tickHalf);
    } else {
      // Horizontal end ticks
      writePt(2, p0u - tickHalf, p0y);
      writePt(3, p0u + tickHalf, p0y);
      writePt(4, p1u - tickHalf, p1y);
      writePt(5, p1u + tickHalf, p1y);
    }
    pos.needsUpdate = true;
    axis.lineGeo.computeBoundingSphere();

    axis.lineMat.color.setHex(
      accent === 'snap' ? 0x7fe0a6 : accent === 'primary' ? 0xf2c977 : 0x8bb89f
    );
    axis.lineMat.opacity = accent === 'secondary' ? 0.72 : 0.96;
    axis.line.visible = true;

    const label = labelSuffix ? `${formatCmLabel(distM)} ${labelSuffix}` : formatCmLabel(distM);
    const badge = getBadge(label, accent);
    axis.spriteMat.map = badge.texture;
    axis.spriteMat.needsUpdate = true;
    axis.aspect = badge.aspect;
    axis.baseScale = accent === 'secondary' ? 0.115 : 0.132;

    const midU = (p0u + p1u) * 0.5;
    const midY = (p0y + p1y) * 0.5;
    // Offset label slightly off the ruler line so the line stays crisp behind/beside it
    const offU = horizontal ? 0 : 0.075;
    const offY = horizontal ? 0.055 : 0;
    wallLocalToWorld(wall, midU + offU, midY + offY, zOff + 0.012, axis.sprite.position);
    axis.sprite.visible = true;
    axis.visible = true;
  };

  const renderRuler = (info: ElectricalRulerInfo | null) => {
    if (!info) {
      rulerGroup.visible = false;
      return;
    }
    const wall = wallById.get(info.wallId);
    if (!wall) {
      rulerGroup.visible = false;
      return;
    }

    // Center crosshair (2.4 cm cross at center of fixture)
    const crossPos = crossGeo.attributes.position as THREE.BufferAttribute;
    const cr = 0.028;
    const zOff = 0.028;
    wallLocalToWorld(wall, info.u - cr, info.y, zOff, _tmpVec);
    crossPos.setXYZ(0, _tmpVec.x, _tmpVec.y, _tmpVec.z);
    wallLocalToWorld(wall, info.u + cr, info.y, zOff, _tmpVec);
    crossPos.setXYZ(1, _tmpVec.x, _tmpVec.y, _tmpVec.z);
    wallLocalToWorld(wall, info.u, info.y - cr, zOff, _tmpVec);
    crossPos.setXYZ(2, _tmpVec.x, _tmpVec.y, _tmpVec.z);
    wallLocalToWorld(wall, info.u, info.y + cr, zOff, _tmpVec);
    crossPos.setXYZ(3, _tmpVec.x, _tmpVec.y, _tmpVec.z);
    crossPos.needsUpdate = true;
    crossGeo.computeBoundingSphere();

    const leftIsNearer = info.leftDistM <= info.rightDistM;
    const bottomIsNearer = info.bottomDistM <= info.topDistM;

    setRulerAxis(
      rulerLeft,
      wall,
      info.leftEdgeU,
      info.y,
      info.u,
      info.y,
      true,
      info.leftDistM,
      leftIsNearer ? 'primary' : 'secondary'
    );
    setRulerAxis(
      rulerRight,
      wall,
      info.u,
      info.y,
      info.rightEdgeU,
      info.y,
      true,
      info.rightDistM,
      leftIsNearer ? 'secondary' : 'primary'
    );
    setRulerAxis(
      rulerBottom,
      wall,
      info.u,
      info.bottomEdgeY,
      info.u,
      info.y,
      false,
      info.bottomDistM,
      info.snappedHeightCm !== null
        ? 'snap'
        : bottomIsNearer
          ? 'primary'
          : 'secondary'
    );
    setRulerAxis(
      rulerTop,
      wall,
      info.u,
      info.y,
      info.u,
      info.topEdgeY,
      false,
      info.topDistM,
      bottomIsNearer ? 'secondary' : 'primary'
    );

    rulerGroup.visible = true;
  };

  // --- Selection Highlight Frame around double-clicked fixture ---
  const selOutlineGeo = new THREE.BufferGeometry();
  selOutlineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(15), 3));
  const selOutlineMat = new THREE.LineBasicMaterial({
    color: 0xf2c977,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const selOutline = new THREE.Line(selOutlineGeo, selOutlineMat);
  selOutline.renderOrder = 21;
  selOutline.visible = false;
  selOutline.userData.ignoreRaycast = true;
  group.add(selOutline);

  // --- Committed Items State ---
  interface FixtureRecord {
    item: PlacedElectricalItem;
    mesh: THREE.Group;
    wall: CompiledElectricalWall;
    hits: THREE.Mesh[];
  }

  let committedItems: PlacedElectricalItem[] = [];
  let itemMeshMap = new Map<string, FixtureRecord>();
  const itemHitMeshes: THREE.Mesh[] = [];
  let selectedItemId: string | null = null;
  let hiddenItemId: string | null = null;
  let previewMesh: THREE.Group | null = null;
  let previewSignature = '';

  const updateSelectionOutline = () => {
    if (!selectedItemId) {
      selOutline.visible = false;
      return;
    }
    const rec = itemMeshMap.get(selectedItemId);
    if (!rec || !rec.mesh.visible) {
      selOutline.visible = false;
      return;
    }
    const dims = getElectricalDimensions(rec.item.kind, rec.item.orientation);
    const hw = dims.widthM * 0.5 + 0.01;
    const hh = dims.heightM * 0.5 + 0.01;
    const pos = selOutlineGeo.attributes.position as THREE.BufferAttribute;
    const pts: Array<[number, number]> = [
      [rec.item.u - hw, rec.item.y - hh],
      [rec.item.u + hw, rec.item.y - hh],
      [rec.item.u + hw, rec.item.y + hh],
      [rec.item.u - hw, rec.item.y + hh],
      [rec.item.u - hw, rec.item.y - hh],
    ];
    for (let i = 0; i < 5; i++) {
      wallLocalToWorld(rec.wall, pts[i][0], pts[i][1], 0.02, _tmpVec);
      pos.setXYZ(i, _tmpVec.x, _tmpVec.y, _tmpVec.z);
    }
    pos.needsUpdate = true;
    selOutlineGeo.computeBoundingSphere();
    selOutline.visible = true;
  };

  const sameFixture = (a: PlacedElectricalItem, b: PlacedElectricalItem) =>
    a.kind === b.kind && a.color === b.color && a.orientation === b.orientation;

  const samePlacement = (a: PlacedElectricalItem, b: PlacedElectricalItem) =>
    a.wallId === b.wallId && a.u === b.u && a.y === b.y;

  const createFixture = (item: PlacedElectricalItem, wall: CompiledElectricalWall): FixtureRecord => {
    const mesh = buildElectricalFixtureGroup(item.kind, item.color, res, {
      ghost: false,
      itemId: item.id,
      orientation: item.orientation,
    });
    const hits: THREE.Mesh[] = [];
    mesh.traverse((child) => {
      if (child instanceof THREE.Mesh && child.userData.electricalItemId === item.id) {
        hits.push(child);
      }
    });
    return { item, mesh, wall, hits };
  };

  const setItems = (items: PlacedElectricalItem[]) => {
    // The design also changes for unrelated edits (wall finishes, furniture, etc.).
    if (items.length === committedItems.length && items.every((item, i) => {
      const prev = committedItems[i];
      return prev.id === item.id && sameFixture(prev, item) && samePlacement(prev, item);
    })) {
      // Preview may already have changed visibility without refreshing the outline.
      const visibilityChanged = syncCutawayVisibility();
      if (!visibilityChanged && selectedItemId) {
        const selected = itemMeshMap.get(selectedItemId);
        if (selOutline.visible !== Boolean(selected?.mesh.visible)) updateSelectionOutline();
      }
      return;
    }

    committedItems = items.map((item) => ({ ...item }));
    const next = new Map<string, FixtureRecord>();
    for (const item of committedItems) {
      const wall = wallById.get(item.wallId);
      if (!wall) continue;

      const prev = itemMeshMap.get(item.id);
      const record = prev && sameFixture(prev.item, item) ? prev : createFixture(item, wall);
      if (record !== prev || !samePlacement(record.item, item)) {
        wallLocalToWorld(wall, item.u, item.y, 0.005, record.mesh.position);
        record.mesh.quaternion.copy(wall.quat);
      }
      record.wall = wall;
      record.item = item;
      record.mesh.visible = item.id !== hiddenItemId && isObjectChainVisible(wall.seg.cutawayGroup);
      next.set(item.id, record);
    }

    let structureChanged = false;
    for (const [id, record] of itemMeshMap) {
      if (next.get(id) === record) continue;
      fixturesGroup.remove(record.mesh);
      disposeGroupGeometries(record.mesh);
      structureChanged = true;
    }
    itemMeshMap = next;

    // Preserve insertion order for overlapping picks. Appending a fixture leaves
    // existing meshes attached. Reorder only the suffix after the first mismatch.
    let index = 0;
    for (const { mesh } of next.values()) {
      if (fixturesGroup.children[index] !== mesh) {
        for (const child of fixturesGroup.children.slice(index)) fixturesGroup.remove(child);
        fixturesGroup.add(mesh);
        structureChanged = true;
      }
      index++;
    }
    if (structureChanged) {
      itemHitMeshes.length = 0;
      for (const record of next.values()) itemHitMeshes.push(...record.hits);
    }
    updateSelectionOutline();
  };

  const setSelectedItemId = (itemId: string | null) => {
    selectedItemId = itemId;
    updateSelectionOutline();
  };

  const setPreview = (
    preview: {
      kind: ElectricalKind;
      color: string;
      wallId: string;
      u: number;
      y: number;
      orientation?: ElectricalOrientation;
    } | null,
    excludeItemId: string | null = null
  ): ElectricalRulerInfo | null => {
    if (hiddenItemId !== excludeItemId) {
      hiddenItemId = excludeItemId;
      itemMeshMap.forEach((rec, id) => {
        const cutawayVisible =
          !rec.wall.seg.cutawayGroup || isObjectChainVisible(rec.wall.seg.cutawayGroup);
        rec.mesh.visible = cutawayVisible && id !== hiddenItemId;
      });
    }

    if (!preview) {
      if (previewMesh) {
        previewMesh.visible = false;
      }
      renderRuler(null);
      return null;
    }

    const wall = wallById.get(preview.wallId);
    if (!wall) {
      if (previewMesh) previewMesh.visible = false;
      renderRuler(null);
      return null;
    }

    const resolvedOrientation = resolveElectricalOrientation(preview.kind, preview.orientation);
    const sig = `${preview.kind}:${normalizeElectricalColor(preview.color)}:${resolvedOrientation}`;
    if (!previewMesh || previewSignature !== sig) {
      if (previewMesh) {
        previewGroup.remove(previewMesh);
        disposeGroupGeometries(previewMesh);
      }
      previewMesh = buildElectricalFixtureGroup(preview.kind, preview.color, res, {
        ghost: true,
        orientation: resolvedOrientation,
      });
      previewGroup.add(previewMesh);
      previewSignature = sig;
    }

    const info = clampAndMeasureOnWall(
      wall,
      preview.kind,
      preview.u,
      preview.y,
      false,
      resolvedOrientation
    );
    if (!info) {
      previewMesh.visible = false;
      renderRuler(null);
      return null;
    }

    wallLocalToWorld(wall, info.u, info.y, 0.0055, previewMesh.position);
    previewMesh.quaternion.copy(wall.quat);
    previewMesh.visible = true;
    renderRuler(info);
    return info;
  };

  const showRulerForItem = (itemId: string | null): ElectricalRulerInfo | null => {
    if (!itemId) {
      renderRuler(null);
      return null;
    }
    const rec = itemMeshMap.get(itemId);
    if (!rec) {
      renderRuler(null);
      return null;
    }
    const info = clampAndMeasureOnWall(
      rec.wall,
      rec.item.kind,
      rec.item.u,
      rec.item.y,
      false,
      rec.item.orientation
    );
    renderRuler(info);
    return info;
  };

  const pickWallPlacementFromNdc = (
    ndc: THREE.Vector2,
    camera: THREE.Camera,
    kind: ElectricalKind,
    sceneRoot?: THREE.Object3D,
    snap = true,
    orientation?: ElectricalOrientation
  ): ElectricalWallPlacementHit | null => {
    if (wallHitMeshes.length === 0) return null;
    _raycaster.setFromCamera(ndc, camera);
    const hits = _raycaster.intersectObjects(wallHitMeshes, false);
    if (hits.length === 0) return null;

    let bestHit: THREE.Intersection | null = null;
    let bestWall: CompiledElectricalWall | null = null;

    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      const wallId = hit.object.userData.electricalWallId as string | undefined;
      if (!wallId) continue;
      const wall = wallById.get(wallId);
      if (!wall) continue;
      if (wall.seg.cutawayGroup && !isObjectChainVisible(wall.seg.cutawayGroup)) continue;
      _toCam.subVectors(camera.position, hit.point).normalize();
      if (_toCam.dot(wall.normal) <= 0.04) continue;
      bestHit = hit;
      bestWall = wall;
      break;
    }

    if (!bestHit || !bestWall) return null;

    // Prevent placing through an occluding structural wall in front of the picked wall
    if (sceneRoot) {
      const sceneHits = _raycaster.intersectObject(sceneRoot, true);
      for (let i = 0; i < sceneHits.length; i++) {
        const sh = sceneHits[i];
        if (sh.distance >= bestHit.distance - 0.06) break;
        const obj = sh.object;
        if (
          obj instanceof THREE.Sprite ||
          obj instanceof THREE.Line ||
          obj instanceof THREE.LineSegments ||
          hasIgnoredAncestor(obj) ||
          !isObjectChainVisible(obj) ||
          isTransparentWallOccluder(obj)
        ) {
          continue;
        }
        if (bestHit.distance - sh.distance > 0.14) {
          let isEditableOrElectrical = false;
          let cur: THREE.Object3D | null = obj;
          while (cur) {
            if (cur.userData?.editableId || cur.userData?.electricalItemId) {
              isEditableOrElectrical = true;
              break;
            }
            cur = cur.parent;
          }
          if (!isEditableOrElectrical) {
            return null;
          }
        }
      }
    }

    // Project hit point onto wall local (u, y)
    _tmpVec2.subVectors(bestHit.point, bestWall.origin);
    const rawU = _tmpVec2.dot(bestWall.basisX);
    const rawY = bestHit.point.y - bestWall.origin.y;

    const ruler = clampAndMeasureOnWall(bestWall, kind, rawU, rawY, snap, orientation);
    if (!ruler) return null;

    return {
      wallId: bestWall.id,
      roomName: bestWall.seg.roomName,
      wallName: bestWall.seg.wallName,
      u: ruler.u,
      y: ruler.y,
      ruler,
    };
  };

  const pickPlacedItemFromNdc = (
    ndc: THREE.Vector2,
    camera: THREE.Camera
  ): ElectricalItemPickResult | null => {
    if (itemHitMeshes.length === 0) return null;
    _raycaster.setFromCamera(ndc, camera);
    const hits = _raycaster.intersectObjects(itemHitMeshes, false);
    for (let i = 0; i < hits.length; i++) {
      const itemId = hits[i].object.userData.electricalItemId as string | undefined;
      if (!itemId) continue;
      const rec = itemMeshMap.get(itemId);
      if (!rec || !rec.mesh.visible) continue;
      _toCam.subVectors(camera.position, hits[i].point).normalize();
      if (_toCam.dot(rec.wall.normal) <= 0.02) continue;
      return {
        itemId,
        item: { ...rec.item },
        roomName: rec.wall.seg.roomName,
        wallName: rec.wall.seg.wallName,
        worldPos: wallLocalToWorld(rec.wall, rec.item.u, rec.item.y, 0.02, new THREE.Vector3()),
      };
    }
    return null;
  };

  const getItemAnchorWorld = (itemId: string): THREE.Vector3 | null => {
    const rec = itemMeshMap.get(itemId);
    if (!rec || !rec.mesh.visible) return null;
    return wallLocalToWorld(rec.wall, rec.item.u, rec.item.y, 0.025, new THREE.Vector3());
  };

  const computeItemRulerInfo = (item: PlacedElectricalItem): ElectricalRulerInfo | null => {
    const wall = wallById.get(item.wallId);
    if (!wall) return null;
    return clampAndMeasureOnWall(wall, item.kind, item.u, item.y, false, item.orientation);
  };

  const clampItemPosition = (
    wallId: string,
    kind: ElectricalKind,
    u: number,
    y: number,
    orientation?: ElectricalOrientation
  ): { u: number; y: number } | null => {
    const wall = wallById.get(wallId);
    if (!wall) return null;
    const info = clampAndMeasureOnWall(wall, kind, u, y, false, orientation);
    if (!info) return null;
    return { u: info.u, y: info.y };
  };

  const syncCutawayVisibility = (): boolean => {
    let changed = false;
    itemMeshMap.forEach((rec, id) => {
      const cutawayVisible =
        !rec.wall.seg.cutawayGroup || isObjectChainVisible(rec.wall.seg.cutawayGroup);
      const nextVis = cutawayVisible && id !== hiddenItemId;
      if (rec.mesh.visible !== nextVis) {
        rec.mesh.visible = nextVis;
        changed = true;
      }
    });
    if (changed) updateSelectionOutline();
    return changed;
  };

  const updateRulerScales = (camera: THREE.Camera) => {
    if (!rulerGroup.visible) return;
    for (let i = 0; i < rulerAxes.length; i++) {
      const ax = rulerAxes[i];
      if (!ax.visible) continue;
      const dist = camera.position.distanceTo(ax.sprite.position);
      const h = THREE.MathUtils.clamp(dist * 0.042, ax.baseScale * 0.72, ax.baseScale * 1.9);
      ax.sprite.scale.set(h * ax.aspect, h, 1);
    }
  };

  const dispose = () => {
    group.parent?.remove(group);
    compiledWalls.forEach((w) => w.hitGeo.dispose());
    wallHitMat.dispose();
    itemMeshMap.forEach((rec) => disposeGroupGeometries(rec.mesh));
    itemMeshMap.clear();
    itemHitMeshes.length = 0;
    committedItems = [];
    if (previewMesh) {
      disposeGroupGeometries(previewMesh);
      previewMesh = null;
    }
    rulerAxes.forEach((ax) => {
      ax.lineGeo.dispose();
      ax.lineMat.dispose();
      ax.spriteMat.dispose();
    });
    crossGeo.dispose();
    crossMat.dispose();
    selOutlineGeo.dispose();
    selOutlineMat.dispose();
    badgeCache.forEach((b) => b.texture.dispose());
    badgeCache.clear();
    res.dispose();
  };

  return {
    group,
    setItems,
    setSelectedItemId,
    setPreview,
    showRulerForItem,
    pickWallPlacementFromNdc,
    pickPlacedItemFromNdc,
    getItemAnchorWorld,
    computeItemRulerInfo,
    clampItemPosition,
    syncCutawayVisibility,
    updateRulerScales,
    dispose,
  };
}
