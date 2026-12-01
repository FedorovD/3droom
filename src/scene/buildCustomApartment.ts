import * as THREE from 'three';
import {
  ApartmentBounds,
  computeApartmentBounds,
  createCustomNavigationAdapter,
  CustomApartmentProject,
  OPENING_KIND_META,
  OpeningWall,
  PlanOpening,
  PlanRoom,
  ROOM_KIND_META,
} from './apartmentPlan';
import { BathroomSceneController } from './buildBathroom';
import { DesignConfig, WALL_FINISHES, WallFinishId, WallFinishOption } from './designCatalog';
import { DimensionMode, FLOOR_FINISHES, FloorFinishId, LightingMode, ViewMode } from './dimensions';
import {
  applyObjectEdits,
  indexEditableObjects,
  ObjectEditsCallbacks,
  ObjectEditsMap,
} from './editableObjects';
import { applyWorldBoxUVs } from './fixtures';
import { buildLaminateTextures } from './laminateTexture';
import { createObjectVariantMaterialCache } from './objectCatalog';
import { createMaterialLibrary, MaterialLibrary } from './textures';
import { disposeVariantModelGroup } from './variantModels';
import { ColliderBox } from './walkCollision';
import {
  createWallHoverVisualizer,
  WallDimensionSegment,
  WallOpeningDim,
} from './wallHoverDimensions';
import { createElectricalSystem } from './electricalSystem';
import { createWallPaintSystem } from './wallPaintSystem';

const EXT_WALL_T = 0.26;
const INT_WALL_T = 0.12;
const ADJ_EPS = 0.2; // Tolerance for detecting shared interior walls between neighboring rooms

interface SegmentInterval {
  a: number;
  b: number;
  kind: 'exterior' | 'shared';
  neighborRoom?: PlanRoom;
}

interface WallOpeningSpan {
  a: number;
  b: number;
  opening: PlanOpening;
}

/** Deterministic lightweight wall paint texture (matching wallFinishSystem.ts aesthetic) */
function createSimpleWallPaintTexture(
  opt: WallFinishOption,
  anisotropy: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const [br, bg, bb] = opt.rgb;
  const isLime = opt.finishType === 'limewash';

  let seed = 1337;
  for (let i = 0; i < opt.id.length; i++) seed = (seed * 31 + opt.id.charCodeAt(i)) >>> 0;
  const nextRand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wave = isLime
        ? Math.sin((x / size) * Math.PI * 6 + Math.cos((y / size) * Math.PI * 4) * 1.4) * 9
        : Math.sin((x / size) * Math.PI * 4) * 2.5;
      const grain = (nextRand() - 0.5) * (isLime ? 7 : 3.5);
      const delta = wave + grain;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.max(25, Math.min(246, br + delta));
      img.data[idx + 1] = Math.max(25, Math.min(246, bg + delta * 0.98));
      img.data[idx + 2] = Math.max(25, Math.min(246, bb + delta * 0.95));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Crisp room label sprite for top-down / cutaway plan */
function createRoomLabelSprite(index: number, room: PlanRoom): THREE.Sprite {
  const area = (room.width * room.depth).toFixed(1);
  const title = `${index}. ${room.name}`;
  const sub = `${area} м²  ·  ${Math.round(room.width * 100)}×${Math.round(room.depth * 100)} см`;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 148;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(20, 23, 22, 0.84)';
  ctx.strokeStyle = 'rgba(156, 184, 164, 0.42)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(12, 14, 488, 120, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f2f0ea';
  ctx.font = '600 34px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(title.slice(0, 24), 256, 54);

  ctx.fillStyle = '#a8c2af';
  ctx.font = '500 26px "JetBrains Mono", monospace';
  ctx.fillText(sub, 256, 100);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  const scaleW = Math.min(Math.max(1.05, Math.min(room.width, room.depth) * 0.78), 2.15);
  sprite.scale.set(scaleW, scaleW * (148 / 512), 1);
  sprite.position.set(room.x + room.width * 0.5, 0.14, room.z + room.depth * 0.5);
  sprite.renderOrder = 15;
  sprite.userData.ignoreRaycast = true;
  return sprite;
}

/** Crisp 3D architectural dimension line + label sprite */
function createDimensionCallout(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  label: string,
  colorHex = 0xc9d7cd
): THREE.Group {
  const grp = new THREE.Group();
  grp.userData.ignoreRaycast = true;

  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.15) return grp;

  const nx = -dz / len;
  const nz = dx / len;
  const tick = 0.08;

  const pts = [
    new THREE.Vector3(x0, y, z0),
    new THREE.Vector3(x1, y, z1),
    new THREE.Vector3(x0 - nx * tick, y, z0 - nz * tick),
    new THREE.Vector3(x0 + nx * tick, y, z0 + nz * tick),
    new THREE.Vector3(x1 - nx * tick, y, z1 - nz * tick),
    new THREE.Vector3(x1 + nx * tick, y, z1 + nz * tick),
  ];
  const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
  const lineMat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85 });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.userData.ignoreRaycast = true;
  grp.add(lines);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(20, 22, 21, 0.88)';
  ctx.strokeStyle = 'rgba(201, 215, 205, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 56, 6);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#eff3f0';
  ctx.font = '600 30px "JetBrains Mono", monospace';
  ctx.fillText(label, 128, 37);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(spMat);
  sp.scale.set(0.76, 0.21, 1);
  sp.position.set((x0 + x1) * 0.5, y + 0.06, (z0 + z1) * 0.5);
  sp.renderOrder = 20;
  sp.userData.ignoreRaycast = true;
  grp.add(sp);

  return grp;
}

/** Build a composite 3D architectural window (frame, mullions, oak sill, glass) centered at local (0,0,0), width along X */
function createCustomWindowAssembly(
  width: number,
  height: number,
  wallT: number,
  mats: MaterialLibrary
): THREE.Group {
  const g = new THREE.Group();
  const frameT = 0.055;
  const frameD = 0.075;
  const panes = width >= 2.0 ? 3 : width >= 1.05 ? 2 : 1;

  const top = new THREE.Mesh(new THREE.BoxGeometry(width, frameT, frameD), mats.windowFrameWhite);
  top.position.set(0, height * 0.5 - frameT * 0.5, 0);
  const bot = new THREE.Mesh(new THREE.BoxGeometry(width, frameT, frameD), mats.windowFrameWhite);
  bot.position.set(0, -height * 0.5 + frameT * 0.5, 0);
  const left = new THREE.Mesh(new THREE.BoxGeometry(frameT, height, frameD), mats.windowFrameWhite);
  left.position.set(-width * 0.5 + frameT * 0.5, 0, 0);
  const right = new THREE.Mesh(new THREE.BoxGeometry(frameT, height, frameD), mats.windowFrameWhite);
  right.position.set(width * 0.5 - frameT * 0.5, 0, 0);
  g.add(top, bot, left, right);

  for (let i = 1; i < panes; i++) {
    const mx = -width * 0.5 + (width * i) / panes;
    const mullion = new THREE.Mesh(
      new THREE.BoxGeometry(0.046, height - frameT * 2, frameD),
      mats.windowFrameWhite
    );
    mullion.position.set(mx, 0, 0);
    g.add(mullion);
  }

  // Interior wooden windowsill
  const sill = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.08, 0.036, wallT * 0.78),
    mats.oakSill
  );
  sill.position.set(0, -height * 0.5 - 0.018, -wallT * 0.14);
  sill.castShadow = true;
  sill.receiveShadow = true;
  g.add(sill);

  // Glass pane
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.1, width - frameT * 2), Math.max(0.1, height - frameT * 2), 0.016),
    mats.windowGlass
  );
  g.add(glass);

  return g;
}

/** Build a clean architectural doorway frame / casing (passable open doorway or closed entry door) */
function createDoorFrameAssembly(
  width: number,
  height: number,
  wallT: number,
  kind: PlanOpening['kind'],
  mats: MaterialLibrary
): THREE.Group {
  const g = new THREE.Group();
  const jambT = 0.045;
  const frameD = wallT + 0.025;
  const frameMat = kind === 'entry_door' ? mats.darkMetal : mats.windowFrameWhite;

  const left = new THREE.Mesh(new THREE.BoxGeometry(jambT, height, frameD), frameMat);
  left.position.set(-width * 0.5 + jambT * 0.5, height * 0.5, 0);
  const right = new THREE.Mesh(new THREE.BoxGeometry(jambT, height, frameD), frameMat);
  right.position.set(width * 0.5 - jambT * 0.5, height * 0.5, 0);
  const top = new THREE.Mesh(new THREE.BoxGeometry(width, jambT, frameD), frameMat);
  top.position.set(0, height - jambT * 0.5, 0);
  g.add(left, right, top);

  if (kind === 'entry_door') {
    const leaf = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.2, width - jambT * 2), height - jambT, 0.065),
      mats.entryDoorMat
    );
    leaf.position.set(0, (height - jambT) * 0.5, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    g.add(leaf);

    // Door handle on both faces
    for (const side of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.022, 0.045), mats.chromeBrushed);
      handle.position.set(width * 0.32, 1.0, side * 0.055);
      g.add(handle);
    }
  } else if (kind === 'balcony_door') {
    // Sleek open-able balcony glass framing on the sides (leaves clear passage in Walk Mode)
    const leafW = Math.min(0.26, width * 0.22);
    const sidelight = new THREE.Mesh(
      new THREE.BoxGeometry(leafW, height - jambT, 0.055),
      mats.windowFrameWhite
    );
    sidelight.position.set(-width * 0.5 + jambT + leafW * 0.5, (height - jambT) * 0.5, 0);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.06, leafW - 0.08), height - 0.35, 0.014),
      mats.windowGlass
    );
    glass.position.set(sidelight.position.x, height * 0.52, 0);
    g.add(sidelight, glass);
  }

  return g;
}

/** Build a sleek metal balcony railing along an exterior balcony edge (local width along X) */
function createBalconyRailing(length: number, mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const railH = 1.04;
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(length, 0.04, 0.05), mats.darkMetal);
  topBar.position.set(0, railH, 0);
  topBar.castShadow = true;
  g.add(topBar);

  const botBar = new THREE.Mesh(new THREE.BoxGeometry(length, 0.03, 0.035), mats.darkMetal);
  botBar.position.set(0, 0.09, 0);
  g.add(botBar);

  const balusters = Math.max(2, Math.floor(length / 0.16));
  for (let i = 0; i <= balusters; i++) {
    const x = -length * 0.5 + (length * i) / balusters;
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(i === 0 || i === balusters ? 0.032 : 0.016, railH - 0.09, 0.025),
      mats.darkMetal
    );
    post.position.set(x, 0.09 + (railH - 0.09) * 0.5, 0);
    g.add(post);
  }

  // Tempered glass infill panel
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.1, length - 0.08), railH - 0.14, 0.012),
    mats.windowGlass
  );
  glass.position.set(0, 0.09 + (railH - 0.14) * 0.5, 0);
  g.add(glass);

  return g;
}

/**
 * Splits a room wall [0..wallLen] into contiguous exterior vs shared-with-neighbor intervals.
 */
function classifyWallIntervals(
  room: PlanRoom,
  wall: OpeningWall,
  allRooms: PlanRoom[]
): SegmentInterval[] {
  const isHoriz = wall === 'north' || wall === 'south';
  const startCoord = isHoriz ? room.x : room.z;
  const wallLen = isHoriz ? room.width : room.depth;
  const edgeCoord =
    wall === 'north'
      ? room.z
      : wall === 'south'
        ? room.z + room.depth
        : wall === 'west'
          ? room.x
          : room.x + room.width;

  const sharedRanges: Array<{ a: number; b: number; neighbor: PlanRoom }> = [];

  for (const other of allRooms) {
    if (other.id === room.id) continue;
    const otherOppCoord =
      wall === 'north'
        ? other.z + other.depth
        : wall === 'south'
          ? other.z
          : wall === 'west'
            ? other.x + other.width
            : other.x;

    if (Math.abs(otherOppCoord - edgeCoord) > ADJ_EPS) continue;

    const oStart = isHoriz ? other.x : other.z;
    const oEnd = isHoriz ? other.x + other.width : other.z + other.depth;
    const overlapA = Math.max(startCoord, oStart) - startCoord;
    const overlapB = Math.min(startCoord + wallLen, oEnd) - startCoord;
    if (overlapB - overlapA > 0.12) {
      sharedRanges.push({ a: overlapA, b: overlapB, neighbor: other });
    }
  }

  sharedRanges.sort((u, v) => u.a - v.a);

  const result: SegmentInterval[] = [];
  let cursor = 0;
  for (const sr of sharedRanges) {
    const a = Math.max(cursor, sr.a);
    const b = Math.min(wallLen, sr.b);
    if (a > cursor + 0.04) {
      result.push({ a: cursor, b: a, kind: 'exterior' });
    }
    if (b > a + 0.04) {
      result.push({ a, b, kind: 'shared', neighborRoom: sr.neighbor });
      cursor = b;
    }
  }
  if (wallLen - cursor > 0.04) {
    result.push({ a: cursor, b: wallLen, kind: 'exterior' });
  }

  return result;
}

/** Collect all openings affecting a given room's wall (including openings attached to the neighboring room's opposing shared wall!) */
function collectOpeningsForWall(
  room: PlanRoom,
  wall: OpeningWall,
  allRooms: PlanRoom[],
  allOpenings: PlanOpening[]
): WallOpeningSpan[] {
  const isHoriz = wall === 'north' || wall === 'south';
  const startCoord = isHoriz ? room.x : room.z;
  const wallLen = isHoriz ? room.width : room.depth;
  const edgeCoord =
    wall === 'north'
      ? room.z
      : wall === 'south'
        ? room.z + room.depth
        : wall === 'west'
          ? room.x
          : room.x + room.width;

  const oppWall: OpeningWall =
    wall === 'north' ? 'south' : wall === 'south' ? 'north' : wall === 'west' ? 'east' : 'west';

  const roomById = new Map(allRooms.map((r) => [r.id, r]));
  const spans: WallOpeningSpan[] = [];

  for (const op of allOpenings) {
    if (op.roomId === room.id && op.wall === wall) {
      const a = Math.max(0.05, op.offsetM - op.widthM * 0.5);
      const b = Math.min(wallLen - 0.05, op.offsetM + op.widthM * 0.5);
      if (b - a >= 0.35) spans.push({ a, b, opening: op });
      continue;
    }
    // Check if an opening is defined on the opposing wall of an adjacent neighbor room
    if (op.wall === oppWall) {
      const other = roomById.get(op.roomId);
      if (!other || other.id === room.id) continue;
      const otherEdge =
        oppWall === 'north'
          ? other.z
          : oppWall === 'south'
            ? other.z + other.depth
            : oppWall === 'west'
              ? other.x
              : other.x + other.width;
      if (Math.abs(otherEdge - edgeCoord) > ADJ_EPS) continue;
      const otherStart = isHoriz ? other.x : other.z;
      const worldCenter = otherStart + op.offsetM;
      const localCenter = worldCenter - startCoord;
      const a = Math.max(0.05, localCenter - op.widthM * 0.5);
      const b = Math.min(wallLen - 0.05, localCenter + op.widthM * 0.5);
      if (b - a >= 0.35) spans.push({ a, b, opening: op });
    }
  }

  spans.sort((u, v) => u.a - v.a);
  // Deduplicate overlapping openings
  const deduped: WallOpeningSpan[] = [];
  for (const sp of spans) {
    const prev = deduped[deduped.length - 1];
    if (prev && sp.a < prev.b - 0.08) {
      continue;
    }
    deduped.push(sp);
  }
  return deduped;
}

/**
 * Builds a complete, architectural Three.js 3D scene from a CustomApartmentProject.
 * Reuses the exact same PBR materials, laminate floors, wall paint system, lighting modes,
 * 3D dimensions, cutaway peeling, Walk Mode collisions, VR viewpoints, and custom GLB/Gemini furniture!
 */
export function buildCustomApartmentScene(
  project: CustomApartmentProject,
  anisotropy: number,
  isSoftwareGl: boolean,
  onAssetLoaded?: () => void
): BathroomSceneController {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b1e1d);
  scene.fog = new THREE.FogExp2(0x1b1e1d, 0.015);

  const mats = createMaterialLibrary(anisotropy, isSoftwareGl);
  const H = Math.max(2.2, Math.min(4.5, project.ceilingHeightM || 2.75));
  const rooms = project.rooms;
  const openings = project.openings;
  const bounds: ApartmentBounds = computeApartmentBounds(rooms);

  const rootGroup = new THREE.Group();
  rootGroup.name = `CustomApartment_${project.id}`;
  scene.add(rootGroup);

  const floorsGroup = new THREE.Group();
  floorsGroup.name = 'CustomFloors';
  rootGroup.add(floorsGroup);

  const ceilingsGroup = new THREE.Group();
  ceilingsGroup.name = 'CustomCeilings';
  rootGroup.add(ceilingsGroup);

  const interiorWallsGroup = new THREE.Group();
  interiorWallsGroup.name = 'CustomInteriorWalls';
  rootGroup.add(interiorWallsGroup);

  // Directional exterior wall groups for cutaway peeling
  const extNorthGroup = new THREE.Group();
  const extSouthGroup = new THREE.Group();
  const extWestGroup = new THREE.Group();
  const extEastGroup = new THREE.Group();
  rootGroup.add(extNorthGroup, extSouthGroup, extWestGroup, extEastGroup);

  const labelsGroup = new THREE.Group();
  labelsGroup.name = 'RoomLabels';
  rootGroup.add(labelsGroup);

  const dimsBasicGroup = new THREE.Group();
  dimsBasicGroup.name = 'DimsBasic';
  dimsBasicGroup.visible = false;
  rootGroup.add(dimsBasicGroup);

  const dimsDetailedGroup = new THREE.Group();
  dimsDetailedGroup.name = 'DimsDetailed';
  dimsDetailedGroup.visible = false;
  rootGroup.add(dimsDetailedGroup);

  const colliders: ColliderBox[] = [];
  const woodFloorMeshes: THREE.Mesh[] = [];
  const ceilingLightSpots: THREE.PointLight[] = [];
  const ceilingEmissiveDiscs: THREE.Mesh[] = [];

  // Shared architectural wood floor material (swappable between okovango / saguaro / screed!)
  const aptWoodFloorMat = mats.concreteScreed.clone();
  const laminateMatCache = new Map<FloorFinishId, THREE.MeshStandardMaterial>();
  laminateMatCache.set('screed', aptWoodFloorMat);

  // Subtle architectural base slab underneath entire apartment footprint
  const pad = 0.65;
  const underSlab = new THREE.Mesh(
    new THREE.BoxGeometry(bounds.width + pad * 2, 0.16, bounds.depth + pad * 2),
    new THREE.MeshStandardMaterial({ color: 0x202322, roughness: 0.94, metalness: 0.02 })
  );
  underSlab.position.set(bounds.centerX, -0.12, bounds.centerZ);
  underSlab.receiveShadow = true;
  floorsGroup.add(underSlab);

  // Helper to create a wall box with crisp cut-top tone & optional collision box
  const addWallBox = (
    parent: THREE.Group,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    zone: 'main' | 'bedroom' | 'bathroom',
    addCollider: boolean
  ) => {
    const sx = Math.abs(x1 - x0);
    const sy = Math.abs(y1 - y0);
    const sz = Math.abs(z1 - z0);
    if (sx < 0.01 || sy < 0.01 || sz < 0.01) return;

    const geo = new THREE.BoxGeometry(sx, sy, sz);
    applyWorldBoxUVs(geo, (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5, 2.2, 2.2);

    const sideMat =
      zone === 'bathroom'
        ? mats.concreteWall
        : zone === 'bedroom'
          ? mats.bedroomWallMat
          : mats.aptWhiteWall;
    const capMat =
      zone === 'bathroom'
        ? mats.aptWallCutCap
        : zone === 'bedroom'
          ? mats.bedroomWallCutCap
          : mats.aptWallCutCap;

    const mesh = new THREE.Mesh(geo, [sideMat, sideMat, capMat, sideMat, sideMat, sideMat]);
    mesh.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);

    if (addCollider) {
      colliders.push({
        x0: Math.min(x0, x1),
        x1: Math.max(x0, x1),
        z0: Math.min(z0, z1),
        z1: Math.max(z0, z1),
      });
    }
  };

  // 1) Floors, ceilings, labels, room lights & dimension callouts
  rooms.forEach((room, idx) => {
    const floorKind = room.floorKind ?? ROOM_KIND_META[room.kind]?.defaultFloor ?? 'wood';
    const floorGeo = new THREE.BoxGeometry(room.width, 0.04, room.depth);
    applyWorldBoxUVs(
      floorGeo,
      room.x + room.width * 0.5,
      -0.02,
      room.z + room.depth * 0.5,
      floorKind === 'tile' ? 1.2 : 2.2,
      floorKind === 'tile' ? 1.2 : 2.2
    );
    const floorMat =
      floorKind === 'tile'
        ? mats.terrazzoFloor
        : floorKind === 'balcony'
          ? mats.balconyFloor
          : aptWoodFloorMat;

    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.set(room.x + room.width * 0.5, -0.02, room.z + room.depth * 0.5);
    floorMesh.receiveShadow = true;
    floorsGroup.add(floorMesh);

    if (floorKind === 'wood') {
      woodFloorMeshes.push(floorMesh);
    }

    // Ceiling + recessed ceiling spot luminaire for non-balcony rooms
    if (room.kind !== 'balcony') {
      const ceilGeo = new THREE.BoxGeometry(room.width + 0.04, 0.06, room.depth + 0.04);
      const ceilMesh = new THREE.Mesh(ceilGeo, mats.ceilingWhite);
      ceilMesh.position.set(room.x + room.width * 0.5, H + 0.03, room.z + room.depth * 0.5);
      ceilMesh.receiveShadow = true;
      ceilingsGroup.add(ceilMesh);

      // Recessed LED downlight ring
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.085, 0.012, 20),
        mats.emissiveSpotLed
      );
      disc.position.set(room.x + room.width * 0.5, H - 0.006, room.z + room.depth * 0.5);
      ceilingsGroup.add(disc);
      ceilingEmissiveDiscs.push(disc);

      // Add warm room point light (cap at 6 lights for GPU performance)
      if (ceilingLightSpots.length < 6) {
        const pt = new THREE.PointLight(0xffecd2, 0.75, Math.max(5.5, Math.hypot(room.width, room.depth) * 1.35), 1.6);
        pt.position.set(room.x + room.width * 0.5, H - 0.25, room.z + room.depth * 0.5);
        scene.add(pt);
        ceilingLightSpots.push(pt);
      }
    }

    // Floating room label (visible in cutaway / top plan)
    labelsGroup.add(createRoomLabelSprite(idx + 1, room));

    // Detailed per-room dimension callouts
    dimsDetailedGroup.add(
      createDimensionCallout(
        room.x + 0.12,
        room.z + 0.22,
        room.x + room.width - 0.12,
        room.z + 0.22,
        0.04,
        `${Math.round(room.width * 100)} см`
      )
    );
    dimsDetailedGroup.add(
      createDimensionCallout(
        room.x + 0.22,
        room.z + 0.12,
        room.x + 0.22,
        room.z + room.depth - 0.12,
        0.04,
        `${Math.round(room.depth * 100)} см`
      )
    );
  });

  // Basic overall outer apartment dimensions
  dimsBasicGroup.add(
    createDimensionCallout(
      bounds.minX,
      bounds.minZ - 0.55,
      bounds.maxX,
      bounds.minZ - 0.55,
      0.06,
      `${Math.round(bounds.width * 100)} см`,
      0x9cb8a4
    )
  );
  dimsBasicGroup.add(
    createDimensionCallout(
      bounds.minX - 0.55,
      bounds.minZ,
      bounds.minX - 0.55,
      bounds.maxZ,
      0.06,
      `${Math.round(bounds.depth * 100)} см`,
      0x9cb8a4
    )
  );

  // 2) Walls & Openings
  const wallsOrder: OpeningWall[] = ['north', 'south', 'west', 'east'];
  const WALL_LABEL_RU: Record<OpeningWall, string> = {
    north: 'Северная стена',
    south: 'Южная стена',
    west: 'Западная стена',
    east: 'Восточная стена',
  };
  const wallHoverSegments: WallDimensionSegment[] = [];

  for (const room of rooms) {
    const roomZone: 'main' | 'bedroom' | 'bathroom' =
      room.kind === 'bathroom' ? 'bathroom' : room.kind === 'bedroom' ? 'bedroom' : 'main';

    for (const wall of wallsOrder) {
      const isHoriz = wall === 'north' || wall === 'south';
      const intervals = classifyWallIntervals(room, wall, rooms);
      const wallOpenings = collectOpeningsForWall(room, wall, rooms, openings);

      const extTargetGroup =
        wall === 'north'
          ? extNorthGroup
          : wall === 'south'
            ? extSouthGroup
            : wall === 'west'
              ? extWestGroup
              : extEastGroup;

      // Register hover dimension segment for this room wall face
      const isExteriorOnly = intervals.length > 0 && intervals.every((iv) => iv.kind === 'exterior');
      const isBalconyRailing = room.kind === 'balcony' && isExteriorOnly;
      const isSharedInteriorWall =
        room.kind !== 'balcony' &&
        intervals.some((iv) => iv.kind === 'shared' && iv.neighborRoom?.kind !== 'balcony');
      const faceInset = isSharedInteriorWall ? INT_WALL_T * 0.5 : 0;
      const mappedOpenings: WallOpeningDim[] = wallOpenings.map((sp) => {
        const meta = OPENING_KIND_META[sp.opening.kind];
        const opH = Math.min(H - 0.14, sp.opening.heightM ?? meta.defaultHeightM);
        const sillY =
          sp.opening.kind === 'window'
            ? Math.min(H - 0.6, sp.opening.sillM ?? meta.defaultSillM)
            : 0;
        const topY = Math.min(H - 0.1, sillY + opH);
        return {
          startM: sp.a,
          endM: sp.b,
          kind:
            sp.opening.kind === 'window'
              ? 'window'
              : sp.opening.kind === 'arch'
                ? 'arch'
                : 'door',
          label:
            sp.opening.kind === 'window'
              ? 'Окно'
              : sp.opening.kind === 'arch'
                ? 'Арка'
                : sp.opening.kind === 'balcony_door'
                  ? 'Балкон'
                  : sp.opening.kind === 'entry_door'
                    ? 'Вход'
                    : 'Дверь',
          bottomY: sillY,
          topY,
        };
      });
      const segNormal: [number, number, number] =
        wall === 'north'
          ? [0, 0, 1]
          : wall === 'south'
            ? [0, 0, -1]
            : wall === 'west'
              ? [1, 0, 0]
              : [-1, 0, 0];
      const segStart: [number, number, number] =
        wall === 'north'
          ? [room.x, 0, room.z + faceInset]
          : wall === 'south'
            ? [room.x, 0, room.z + room.depth - faceInset]
            : wall === 'west'
              ? [room.x + faceInset, 0, room.z]
              : [room.x + room.width - faceInset, 0, room.z];
      const segEnd: [number, number, number] =
        wall === 'north'
          ? [room.x + room.width, 0, room.z + faceInset]
          : wall === 'south'
            ? [room.x + room.width, 0, room.z + room.depth - faceInset]
            : wall === 'west'
              ? [room.x + faceInset, 0, room.z + room.depth]
              : [room.x + room.width - faceInset, 0, room.z + room.depth];

      const isTiledBathroom = room.kind === 'bathroom';
      wallHoverSegments.push({
        id: `${room.id}_${wall}`,
        roomName: room.name,
        wallName: isBalconyRailing ? 'Ограждение' : WALL_LABEL_RU[wall],
        start: segStart,
        end: segEnd,
        height: isBalconyRailing ? 1.04 : H,
        normal: segNormal,
        hitDepth: isExteriorOnly ? EXT_WALL_T : INT_WALL_T * 0.5,
        cutawayGroup: isExteriorOnly ? extTargetGroup : undefined,
        openings: mappedOpenings.length > 0 ? mappedOpenings : undefined,
        paintable: !isBalconyRailing && !isTiledBathroom,
        nonPaintableReason: isTiledBathroom ? 'Плитку красить нельзя' : undefined,
      });

      for (const iv of intervals) {
        // Deduplicate shared interior walls: build shared partition only from the 'south' or 'east' owner
        // (unless one of the rooms is a balcony, in which case the indoor room builds the thermal exterior wall!)
        if (iv.kind === 'shared') {
          const neighborIsBalcony = iv.neighborRoom?.kind === 'balcony';
          const selfIsBalcony = room.kind === 'balcony';
          if (selfIsBalcony && !neighborIsBalcony) {
            continue; // Let the heated interior room build the wall + balcony door/window
          }
          if (!selfIsBalcony && !neighborIsBalcony) {
            // Only emit shared wall once: from 'south' or 'east' side
            if (wall === 'north' || wall === 'west') {
              continue;
            }
          }
        }

        const isBalconyOuter = room.kind === 'balcony' && iv.kind === 'exterior';
        const isThermalWall =
          iv.kind === 'exterior' || (iv.kind === 'shared' && iv.neighborRoom?.kind === 'balcony');
        const wallT = isThermalWall ? EXT_WALL_T : INT_WALL_T;
        const targetGroup = iv.kind === 'exterior' ? extTargetGroup : interiorWallsGroup;

        // Compute transverse thickness span (thick exterior grows outward; shared interior centers on boundary)
        const getTransverseBounds = (): [number, number] => {
          if (iv.kind === 'shared' && iv.neighborRoom?.kind !== 'balcony') {
            const boundary =
              wall === 'south'
                ? room.z + room.depth
                : wall === 'east'
                  ? room.x + room.width
                  : wall === 'north'
                    ? room.z
                    : room.x;
            return [boundary - wallT * 0.5, boundary + wallT * 0.5];
          }
          if (wall === 'north') return [room.z - wallT, room.z];
          if (wall === 'south') return [room.z + room.depth, room.z + room.depth + wallT];
          if (wall === 'west') return [room.x - wallT, room.x];
          return [room.x + room.width, room.x + room.width + wallT];
        };

        const [t0, t1] = getTransverseBounds();
        const tMid = (t0 + t1) * 0.5;
        const baseU = isHoriz ? room.x : room.z;

        // Balcony exterior edge -> sleek metal & glass railing + collider
        if (isBalconyOuter) {
          const segLen = iv.b - iv.a;
          const midU = baseU + (iv.a + iv.b) * 0.5;
          const railing = createBalconyRailing(segLen, mats);
          if (isHoriz) {
            const rz = wall === 'south' ? room.z + room.depth - 0.04 : room.z + 0.04;
            railing.position.set(midU, 0, rz);
            colliders.push({ x0: baseU + iv.a, x1: baseU + iv.b, z0: rz - 0.06, z1: rz + 0.06 });
          } else {
            const rx = wall === 'east' ? room.x + room.width - 0.04 : room.x + 0.04;
            railing.position.set(rx, 0, midU);
            railing.rotation.y = Math.PI * 0.5;
            colliders.push({ x0: rx - 0.06, x1: rx + 0.06, z0: baseU + iv.a, z1: baseU + iv.b });
          }
          targetGroup.add(railing);
          continue;
        }

        // Gather openings falling inside [iv.a, iv.b]
        const segOpenings = wallOpenings
          .map((sp) => ({
            a: Math.max(iv.a + 0.04, sp.a),
            b: Math.min(iv.b - 0.04, sp.b),
            opening: sp.opening,
          }))
          .filter((sp) => sp.b - sp.a >= 0.35);

        const emitSolidSegment = (uA: number, uB: number, y0: number, y1: number, collide: boolean) => {
          if (uB - uA < 0.02 || y1 - y0 < 0.02) return;
          if (isHoriz) {
            addWallBox(targetGroup, baseU + uA, baseU + uB, y0, y1, t0, t1, roomZone, collide);
          } else {
            addWallBox(targetGroup, t0, t1, y0, y1, baseU + uA, baseU + uB, roomZone, collide);
          }
        };

        let curU = iv.a;
        for (const sp of segOpenings) {
          // Solid wall pier before opening
          if (sp.a > curU + 0.02) {
            emitSolidSegment(curU, sp.a, 0, H, true);
          }

          const op = sp.opening;
          const meta = OPENING_KIND_META[op.kind];
          const opW = sp.b - sp.a;
          const opH = Math.min(H - 0.14, op.heightM ?? meta.defaultHeightM);
          const sillY = op.kind === 'window' ? Math.min(H - 0.6, op.sillM ?? meta.defaultSillM) : 0;
          const topY = Math.min(H - 0.1, sillY + opH);
          const midU = baseU + (sp.a + sp.b) * 0.5;

          // Wall below window sill (solid + collides)
          if (sillY > 0.04) {
            emitSolidSegment(sp.a, sp.b, 0, sillY, true);
          }
          // Header lintel above opening (never blocks walking)
          if (H - topY > 0.04) {
            emitSolidSegment(sp.a, sp.b, topY, H, false);
          }

          // Opening 3D assembly
          if (op.kind === 'window') {
            const winGrp = createCustomWindowAssembly(opW, topY - sillY, wallT, mats);
            if (isHoriz) {
              winGrp.position.set(midU, (sillY + topY) * 0.5, tMid);
              if (wall === 'north') winGrp.rotation.y = Math.PI;
            } else {
              winGrp.position.set(tMid, (sillY + topY) * 0.5, midU);
              winGrp.rotation.y = wall === 'east' ? -Math.PI * 0.5 : Math.PI * 0.5;
            }
            targetGroup.add(winGrp);
          } else if (op.kind !== 'arch') {
            const doorGrp = createDoorFrameAssembly(opW, topY, wallT, op.kind, mats);
            if (isHoriz) {
              doorGrp.position.set(midU, 0, tMid);
            } else {
              doorGrp.position.set(tMid, 0, midU);
              doorGrp.rotation.y = Math.PI * 0.5;
            }
            targetGroup.add(doorGrp);

            // Closed entry door blocks walking out into void
            if (op.kind === 'entry_door') {
              if (isHoriz) {
                colliders.push({ x0: baseU + sp.a, x1: baseU + sp.b, z0: t0, z1: t1 });
              } else {
                colliders.push({ x0: t0, x1: t1, z0: baseU + sp.a, z1: baseU + sp.b });
              }
            }
          }

          curU = sp.b;
        }

        // Remaining solid wall pier
        if (iv.b > curU + 0.02) {
          emitSolidSegment(curU, iv.b, 0, H, true);
        }
      }
    }
  }

  // 3) Studio 3-Point Architectural Lighting (adapted dynamically to apartment bbox!)
  const hemiLight = new THREE.HemisphereLight(0xf6f7fb, 0x8e867c, 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff4e2, 1.55);
  sunLight.position.set(bounds.centerX + 5.5, H + 9.5, bounds.maxZ + 7.5);
  sunLight.target.position.set(bounds.centerX, 0.5, bounds.centerZ);
  sunLight.castShadow = !isSoftwareGl;
  const shadowSpan = Math.max(bounds.width, bounds.depth) * 0.72 + 2.5;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 34;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.022;
  scene.add(sunLight, sunLight.target);

  const fillLight = new THREE.DirectionalLight(0xd9e6f6, 0.42);
  fillLight.position.set(bounds.minX - 6, H + 6, bounds.minZ - 5);
  scene.add(fillLight);

  // Wall paint texture cache
  const wallTexCache = new Map<WallFinishId, THREE.CanvasTexture>();
  const getWallTex = (id: WallFinishId): THREE.CanvasTexture => {
    let tex = wallTexCache.get(id);
    if (!tex) {
      const opt = WALL_FINISHES.find((w) => w.id === id) ?? WALL_FINISHES[0];
      tex = createSimpleWallPaintTexture(opt, anisotropy);
      wallTexCache.set(id, tex);
    }
    return tex;
  };

  const applyWallFinishToMat = (mat: THREE.MeshStandardMaterial, capMat: THREE.MeshStandardMaterial, id: WallFinishId) => {
    const opt = WALL_FINISHES.find((w) => w.id === id) ?? WALL_FINISHES[0];
    mat.map = getWallTex(id);
    mat.color.set(0xffffff);
    mat.roughness = opt.roughness;
    mat.needsUpdate = true;

    const cutColor = new THREE.Color(opt.swatchHex).multiplyScalar(0.76);
    capMat.color.copy(cutColor);
    capMat.needsUpdate = true;
  };

  let pointLightsUserEnabled = true;
  let currentLightingMode: LightingMode = 'daylight';

  const applyLighting = () => {
    if (currentLightingMode === 'daylight') {
      scene.background = new THREE.Color(0x1b1e1d);
      (scene.fog as THREE.FogExp2).color.setHex(0x1b1e1d);
      hemiLight.color.setHex(0xf4f6fa);
      hemiLight.groundColor.setHex(0x8a8278);
      hemiLight.intensity = 1.1;
      sunLight.color.setHex(0xfff4e4);
      sunLight.intensity = 1.52;
      fillLight.intensity = 0.44;
      mats.emissiveSpotLed.emissiveIntensity = 0.35;
      ceilingLightSpots.forEach((l) => {
        l.color.setHex(0xfff1dc);
        l.intensity = pointLightsUserEnabled ? 0.55 : 0;
      });
    } else if (currentLightingMode === 'warm3000') {
      scene.background = new THREE.Color(0x161718);
      (scene.fog as THREE.FogExp2).color.setHex(0x161718);
      hemiLight.color.setHex(0xe8d5be);
      hemiLight.groundColor.setHex(0x5b5147);
      hemiLight.intensity = 0.66;
      sunLight.color.setHex(0xffd7a8);
      sunLight.intensity = 0.62;
      fillLight.intensity = 0.24;
      mats.emissiveSpotLed.emissiveIntensity = 1.45;
      ceilingLightSpots.forEach((l) => {
        l.color.setHex(0xffd8aa);
        l.intensity = pointLightsUserEnabled ? 1.55 : 0;
      });
    } else {
      scene.background = new THREE.Color(0x111214);
      (scene.fog as THREE.FogExp2).color.setHex(0x111214);
      hemiLight.color.setHex(0xc9ae90);
      hemiLight.groundColor.setHex(0x403830);
      hemiLight.intensity = 0.42;
      sunLight.color.setHex(0xffbd7c);
      sunLight.intensity = 0.32;
      fillLight.intensity = 0.14;
      mats.emissiveSpotLed.emissiveIntensity = 0.85;
      ceilingLightSpots.forEach((l) => {
        l.color.setHex(0xffc07c);
        l.intensity = pointLightsUserEnabled ? 1.15 : 0;
      });
    }
  };

  const setLightingMode = (mode: LightingMode) => {
    currentLightingMode = mode;
    applyLighting();
  };

  const setPointLightsEnabled = (enabled: boolean) => {
    pointLightsUserEnabled = enabled;
    applyLighting();
  };

  let activeFloorRequestId = 0;
  const setFloorFinish = (finishId: FloorFinishId) => {
    activeFloorRequestId += 1;
    const reqId = activeFloorRequestId;

    const cached = laminateMatCache.get(finishId);
    if (cached) {
      for (const m of woodFloorMeshes) m.material = cached;
      onAssetLoaded?.();
      return;
    }

    const opt = FLOOR_FINISHES.find((f) => f.id === finishId);
    if (!opt || !opt.swatchSrc) {
      for (const m of woodFloorMeshes) m.material = aptWoodFloorMat;
      onAssetLoaded?.();
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (sceneDisposed || reqId !== activeFloorRequestId) return;
      const set = buildLaminateTextures(img, {
        plankWidthM: opt.plankWidthM,
        plankLengthM: opt.plankLengthM,
        uniquePlanks: opt.uniquePlanks,
        targetRgb: opt.targetRgb,
        grainContrast: opt.grainContrast,
        seed: opt.seed,
        anisotropy,
      });
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        bumpMap: set.bumpMap,
        bumpScale: opt.bumpScale ?? 0.0015,
        roughnessMap: set.roughnessMap,
        roughness: opt.roughness ?? 0.96,
        metalness: 0.02,
      });
      laminateMatCache.set(finishId, mat);
      for (const m of woodFloorMeshes) m.material = mat;
      onAssetLoaded?.();
    };
    img.src = opt.swatchSrc;
  };

  const setDesignConfig = (config: DesignConfig) => {
    applyWallFinishToMat(mats.aptWhiteWall, mats.aptWallCutCap, config.wallFinish);
    const bedId = config.bedroomWallFinish === 'same' ? config.wallFinish : config.bedroomWallFinish;
    applyWallFinishToMat(mats.bedroomWallMat, mats.bedroomWallCutCap, bedId);
    // Toggle recessed LED ceiling fixture glow subtlety based on ceilingStyle
    const showSpots = config.ceilingStyle !== 'basic';
    ceilingEmissiveDiscs.forEach((d) => {
      d.visible = showSpots;
    });
  };

  const setDimensionMode = (mode: DimensionMode) => {
    dimsBasicGroup.visible = mode !== 'off';
    dimsDetailedGroup.visible = false;
  };

  const updateCutaway = (
    viewMode: ViewMode,
    cameraPos: THREE.Vector3,
    activePreset: string
  ): boolean => {
    let changed = false;
    const setVis = (obj: THREE.Object3D, v: boolean) => {
      if (obj.visible !== v) {
        obj.visible = v;
        changed = true;
      }
    };

    const isCutaway = viewMode === 'cutaway';
    const isTopPlan = activePreset === 'plan';

    setVis(ceilingsGroup, !isCutaway);
    setVis(labelsGroup, isCutaway);

    if (!isCutaway || isTopPlan) {
      setVis(extNorthGroup, true);
      setVis(extSouthGroup, true);
      setVis(extWestGroup, true);
      setVis(extEastGroup, true);
      return changed;
    }

    // Peel away exterior perimeter walls that sit directly between the orbit camera and the apartment interior
    setVis(extSouthGroup, cameraPos.z <= bounds.maxZ + 0.65);
    setVis(extNorthGroup, cameraPos.z >= bounds.minZ - 0.65);
    setVis(extEastGroup, cameraPos.x <= bounds.maxX + 0.65);
    setVis(extWestGroup, cameraPos.x >= bounds.minX - 0.65);
    return changed;
  };

  // Placed custom/catalog furniture container
  const placedItemsGroup = new THREE.Group();
  placedItemsGroup.name = 'PlacedCustomItems';
  scene.add(placedItemsGroup);

  scene.updateMatrixWorld(true);
  const editableIndex = indexEditableObjects(scene);
  const variantMatCache = createObjectVariantMaterialCache(anisotropy);
  const navigation = createCustomNavigationAdapter(rooms, H, colliders);

  const wallHover = createWallHoverVisualizer(wallHoverSegments, anisotropy);
  scene.add(wallHover.group);
  wallHover.hitGroup.updateMatrixWorld(true);

  const wallPaint = createWallPaintSystem(wallHoverSegments, anisotropy);
  scene.add(wallPaint.group);
  wallPaint.group.updateMatrixWorld(true);

  const electrical = createElectricalSystem(wallHoverSegments, anisotropy);
  scene.add(electrical.group);
  electrical.group.updateMatrixWorld(true);

  let sceneDisposed = false;

  const setDesignConfigWithPaints = (config: DesignConfig) => {
    setDesignConfig(config);
    wallPaint.setCommittedPaints(config.wallPaints ?? {});
    electrical.setItems(config.electricalItems ?? []);
  };

  const setObjectEdits = (edits: ObjectEditsMap, callbacks?: ObjectEditsCallbacks) => {
    applyObjectEdits(editableIndex, edits, variantMatCache, placedItemsGroup, {
      ...callbacks,
      isDisposed: () => sceneDisposed || Boolean(callbacks?.isDisposed?.()),
    });
  };

  const getEditableObjects = (id: string): THREE.Object3D[] => {
    return editableIndex.get(id) ?? [];
  };

  setLightingMode(project.designState?.lightingMode ?? 'daylight');
  setFloorFinish(project.designState?.floorFinish ?? 'okovango');

  const dispose = () => {
    sceneDisposed = true;
    wallHover.dispose();
    wallPaint.dispose();
    electrical.dispose();
    editableIndex.forEach((objs) => {
      for (const obj of objs) {
        const prevModel = obj.userData.variantModelGroup as THREE.Group | undefined;
        if (prevModel) {
          obj.remove(prevModel);
          disposeVariantModelGroup(prevModel);
          delete obj.userData.variantModelGroup;
        }
      }
    });
    variantMatCache.dispose();
    laminateMatCache.forEach((m) => {
      m.map?.dispose();
      m.bumpMap?.dispose();
      m.roughnessMap?.dispose();
      m.dispose();
    });
    wallTexCache.forEach((t) => t.dispose());
    mats.dispose();
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
      if ((obj as THREE.Sprite).isSprite) {
        const sp = obj as THREE.Sprite;
        sp.material.map?.dispose();
        sp.material.dispose();
      }
      if ((obj as THREE.LineSegments).isLineSegments) {
        const ls = obj as THREE.LineSegments;
        ls.geometry.dispose();
        (ls.material as THREE.Material).dispose();
      }
    });
  };

  return {
    scene,
    materials: mats,
    navigation,
    wallHover,
    wallPaint,
    electrical,
    setLightingMode,
    setPointLightsEnabled,
    setFloorFinish,
    setDesignConfig: setDesignConfigWithPaints,
    setDimensionMode,
    setObjectEdits,
    getEditableObjects,
    updateCutaway: (viewMode, cameraPos, activePreset) => {
      const changed = updateCutaway(viewMode, cameraPos, activePreset);
      const paintChanged = wallPaint.syncCutawayVisibility();
      const elecChanged = electrical.syncCutawayVisibility();
      return changed || paintChanged || elecChanged;
    },
    updateBalconyDoor: () => false,
    dispose,
  };
}
