import * as THREE from 'three';
import { APT, ROOM, ViewMode } from './dimensions';

export interface WallOpeningDim {
  startM: number;
  endM: number;
  kind: 'window' | 'door' | 'arch';
  label?: string;
  bottomY?: number;
  topY?: number;
  cornerRadius?: number;
}

export interface WallDimensionSegment {
  id: string;
  roomName: string;
  wallName: string;
  start: [number, number, number];
  end: [number, number, number];
  height: number;
  normal: [number, number, number];
  hitDepth?: number;
  cutawayGroup?: THREE.Object3D;
  openings?: WallOpeningDim[];
  paintable?: boolean;
  nonPaintableReason?: string;
}

export interface WallHoverVisualizer {
  group: THREE.Group;
  overlayGroup: THREE.Group;
  hitGroup: THREE.Group;
  updateHoverFromNdc: (
    ndc: THREE.Vector2,
    camera: THREE.Camera,
    viewMode: ViewMode,
    walkMode: boolean
  ) => boolean;
  clearHover: () => boolean;
  updateFrame: (camera: THREE.Camera, dt: number, instant: boolean) => boolean;
  dispose: () => void;
}

interface CompiledWallSegment {
  seg: WallDimensionSegment;
  start: THREE.Vector3;
  end: THREE.Vector3;
  mid: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  length: number;
  height: number;
  spans: Array<{
    a: number;
    b: number;
    kind: 'wall' | 'window' | 'door' | 'arch';
    label: string;
  }>;
}

const MAX_SUB_SPANS = 9;

// Module-level zero-GC scratch objects
const _raycaster = new THREE.Raycaster();
const _toCam = new THREE.Vector3();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _p3 = new THREE.Vector3();
const _spriteWorld = new THREE.Vector3();

function formatMetersCm(meters: number): string {
  const cmExact = Math.round(meters * 1000) / 10;
  const hasHalfCm = Math.abs(cmExact - Math.round(cmExact)) >= 0.25;
  const cmLabel = hasHalfCm ? cmExact.toFixed(1) : `${Math.round(cmExact)}`;
  const mLabel = hasHalfCm ? meters.toFixed(3) : meters.toFixed(2);
  return `${mLabel} м  (${cmLabel} см)`;
}

function formatCmShort(meters: number): string {
  const cmExact = Math.round(meters * 1000) / 10;
  const hasHalfCm = Math.abs(cmExact - Math.round(cmExact)) >= 0.25;
  return hasHalfCm ? `${cmExact.toFixed(1)} см` : `${Math.round(cmExact)} см`;
}

function buildSpansForSegment(
  length: number,
  openings?: WallOpeningDim[]
): CompiledWallSegment['spans'] {
  if (!openings || openings.length === 0) return [];
  const sorted = openings
    .map((o) => ({
      a: Math.max(0, Math.min(length, o.startM)),
      b: Math.max(0, Math.min(length, o.endM)),
      kind: o.kind,
      label: o.label,
    }))
    .filter((o) => o.b - o.a >= 0.2)
    .sort((u, v) => u.a - v.a);

  if (sorted.length === 0) return [];

  const spans: CompiledWallSegment['spans'] = [];
  let cursor = 0;
  for (const op of sorted) {
    if (op.a > cursor + 0.05) {
      const w = op.a - cursor;
      spans.push({ a: cursor, b: op.a, kind: 'wall', label: formatCmShort(w) });
    }
    const start = Math.max(cursor, op.a);
    const end = Math.min(length, op.b);
    if (end - start >= 0.2) {
      const prefix =
        op.label ??
        (op.kind === 'window' ? 'Окно' : op.kind === 'arch' ? 'Арка' : 'Дверь');
      spans.push({
        a: start,
        b: end,
        kind: op.kind,
        label: `${prefix} ${formatCmShort(end - start)}`,
      });
      cursor = end;
    }
  }
  if (length - cursor > 0.05) {
    spans.push({ a: cursor, b: length, kind: 'wall', label: formatCmShort(length - cursor) });
  }
  return spans.slice(0, MAX_SUB_SPANS);
}

function createPrimaryBadgeTexture(
  primaryText: string,
  secondaryText: string,
  anisotropy: number
): { texture: THREE.CanvasTexture; aspect: number } {
  const w = 680;
  const h = 152;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Crisp architectural dark obsidian card with warm gold frame
  ctx.fillStyle = 'rgba(15, 18, 17, 0.94)';
  ctx.strokeStyle = 'rgba(242, 206, 126, 0.92)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(8, 8, w - 16, h - 16, 14);
  ctx.fill();
  ctx.stroke();

  // Subtle top accent bar
  ctx.fillStyle = 'rgba(242, 206, 126, 0.2)';
  ctx.beginPath();
  ctx.roundRect(14, 14, w - 28, 6, 3);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#fff8e7';
  ctx.font = '700 46px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(primaryText, w * 0.5, 62);

  ctx.fillStyle = '#a8cbb6';
  ctx.font = '600 25px "Manrope", system-ui, sans-serif';
  ctx.fillText(secondaryText.slice(0, 46), w * 0.5, 114);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(anisotropy, 4);
  texture.needsUpdate = true;
  return { texture, aspect: w / h };
}

function createCompactBadgeTexture(
  text: string,
  borderHex: string,
  textHex: string,
  anisotropy: number
): { texture: THREE.CanvasTexture; aspect: number } {
  const w = 320;
  const h = 76;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(15, 18, 17, 0.92)';
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textHex;
  ctx.font = '700 30px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(text.slice(0, 18), w * 0.5, h * 0.5 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(anisotropy, 4);
  texture.needsUpdate = true;
  return { texture, aspect: w / h };
}

function writeSeg(
  arr: Float32Array,
  vertIdx: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): number {
  const o = vertIdx * 3;
  arr[o] = ax;
  arr[o + 1] = ay;
  arr[o + 2] = az;
  arr[o + 3] = bx;
  arr[o + 4] = by;
  arr[o + 5] = bz;
  return vertIdx + 2;
}

function isObjectChainVisible(obj?: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj ?? null;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

/**
 * Interactive real-time 3D Wall Dimension Visualizer.
 * Uses lightweight invisible proxy boxes (< 0.05 ms raycast) and pre-allocated GPU buffers
 * to display live CAD dimension lines, wall height, and pier/opening spans on wall hover.
 */
export function createWallHoverVisualizer(
  rawSegments: WallDimensionSegment[],
  anisotropy: number
): WallHoverVisualizer {
  const group = new THREE.Group();
  group.name = 'WallHoverDimensionsRoot';
  group.userData.ignoreRaycast = true;

  const hitGroup = new THREE.Group();
  hitGroup.name = 'WallHoverHitProxies';
  hitGroup.userData.ignoreRaycast = true;
  group.add(hitGroup);

  const overlayGroup = new THREE.Group();
  overlayGroup.name = 'WallHoverDynamicOverlay';
  overlayGroup.userData.ignoreRaycast = true;
  overlayGroup.visible = false;
  group.add(overlayGroup);

  const compiled: CompiledWallSegment[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitGeos: THREE.BufferGeometry[] = [];

  for (const seg of rawSegments) {
    const start = new THREE.Vector3(...seg.start);
    const end = new THREE.Vector3(...seg.end);
    const diff = new THREE.Vector3().subVectors(end, start);
    const length = Math.hypot(diff.x, diff.z);
    if (length < 0.14 || seg.height < 0.25) continue;

    const tangent = new THREE.Vector3(diff.x / length, 0, diff.z / length);
    const normal = new THREE.Vector3(...seg.normal);
    normal.y = 0;
    if (normal.lengthSq() < 1e-6) continue;
    normal.normalize();

    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    const idx = compiled.length;
    compiled.push({
      seg,
      start,
      end,
      mid,
      tangent,
      normal,
      length,
      height: seg.height,
      spans: buildSpansForSegment(length, seg.openings),
    });

    const depth = seg.hitDepth ?? 0.07;
    const geo = new THREE.BoxGeometry(length, seg.height, depth);
    hitGeos.push(geo);
    const mesh = new THREE.Mesh(geo, hitMat);
    mesh.position.set(
      mid.x - normal.x * (depth * 0.5),
      start.y + seg.height * 0.5,
      mid.z - normal.z * (depth * 0.5)
    );
    mesh.rotation.y = Math.atan2(normal.x, normal.z);
    mesh.userData = { ignoreRaycast: true, wallSegmentIndex: idx };
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    hitGroup.add(mesh);
    hitMeshes.push(mesh);
  }

  // 1) Translucent wall face highlight sheen
  const highlightGeo = new THREE.PlaneGeometry(1, 1);
  const highlightMat = new THREE.MeshBasicMaterial({
    color: 0x8be2b8,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const highlightMesh = new THREE.Mesh(highlightGeo, highlightMat);
  highlightMesh.renderOrder = 45;
  highlightMesh.userData.ignoreRaycast = true;
  overlayGroup.add(highlightMesh);

  // 2) Crisp wall face perimeter outline (4 edges = 8 vertices)
  const outlinePos = new Float32Array(8 * 3);
  const outlineGeo = new THREE.BufferGeometry();
  outlineGeo.setAttribute('position', new THREE.BufferAttribute(outlinePos, 3));
  const outlineMat = new THREE.LineBasicMaterial({
    color: 0x8be2b8,
    transparent: true,
    opacity: 0,
    depthTest: false,
  });
  const outlineLines = new THREE.LineSegments(outlineGeo, outlineMat);
  outlineLines.renderOrder = 48;
  outlineLines.frustumCulled = false;
  outlineLines.userData.ignoreRaycast = true;
  overlayGroup.add(outlineLines);

  // 3) Primary architectural length dimension line + witness extensions + 45° ticks + top-down endbars (7 segments = 14 vertices)
  const mainLinePos = new Float32Array(14 * 3);
  const mainLineGeo = new THREE.BufferGeometry();
  mainLineGeo.setAttribute('position', new THREE.BufferAttribute(mainLinePos, 3));
  const mainLineMat = new THREE.LineBasicMaterial({
    color: 0xf5d68e,
    transparent: true,
    opacity: 0,
    depthTest: false,
  });
  const mainLines = new THREE.LineSegments(mainLineGeo, mainLineMat);
  mainLines.renderOrder = 52;
  mainLines.frustumCulled = false;
  mainLines.userData.ignoreRaycast = true;
  overlayGroup.add(mainLines);

  // 4) Primary length badge sprite
  const primarySpriteMat = new THREE.SpriteMaterial({
    transparent: true,
    opacity: 0,
    depthTest: false,
  });
  const primarySprite = new THREE.Sprite(primarySpriteMat);
  primarySprite.renderOrder = 56;
  primarySprite.userData.ignoreRaycast = true;
  overlayGroup.add(primarySprite);

  // 5) Secondary vertical wall-height dimension line (3 segments = 6 vertices) + compact badge
  const heightLinePos = new Float32Array(6 * 3);
  const heightLineGeo = new THREE.BufferGeometry();
  heightLineGeo.setAttribute('position', new THREE.BufferAttribute(heightLinePos, 3));
  const heightLineMat = new THREE.LineBasicMaterial({
    color: 0x92dbb6,
    transparent: true,
    opacity: 0,
    depthTest: false,
  });
  const heightLines = new THREE.LineSegments(heightLineGeo, heightLineMat);
  heightLines.renderOrder = 51;
  heightLines.frustumCulled = false;
  heightLines.userData.ignoreRaycast = true;
  overlayGroup.add(heightLines);

  const heightSpriteMat = new THREE.SpriteMaterial({
    transparent: true,
    opacity: 0,
    depthTest: false,
  });
  const heightSprite = new THREE.Sprite(heightSpriteMat);
  heightSprite.renderOrder = 55;
  heightSprite.userData.ignoreRaycast = true;
  overlayGroup.add(heightSprite);

  // 6) Reusable pool for opening/pier sub-segment breakdown lines & badges
  interface SubSpanVisual {
    lineGeo: THREE.BufferGeometry;
    linePos: Float32Array;
    lineMat: THREE.LineBasicMaterial;
    lines: THREE.LineSegments;
    spriteMat: THREE.SpriteMaterial;
    sprite: THREE.Sprite;
    aspect: number;
    active: boolean;
  }

  const subPool: SubSpanVisual[] = [];
  for (let i = 0; i < MAX_SUB_SPANS; i++) {
    const linePos = new Float32Array(6 * 3); // main bar + 2 end ticks
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xd8c79e,
      transparent: true,
      opacity: 0,
      depthTest: false,
    });
    const lines = new THREE.LineSegments(lineGeo, lineMat);
    lines.renderOrder = 51;
    lines.frustumCulled = false;
    lines.visible = false;
    lines.userData.ignoreRaycast = true;

    const spriteMat = new THREE.SpriteMaterial({
      transparent: true,
      opacity: 0,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.renderOrder = 54;
    sprite.visible = false;
    sprite.userData.ignoreRaycast = true;

    overlayGroup.add(lines, sprite);
    subPool.push({
      lineGeo,
      linePos,
      lineMat,
      lines,
      spriteMat,
      sprite,
      aspect: 320 / 76,
      active: false,
    });
  }

  // Texture caches (zero redraw on repeated wall hover!)
  const primaryTexCache = new Map<string, { texture: THREE.CanvasTexture; aspect: number }>();
  const compactTexCache = new Map<string, { texture: THREE.CanvasTexture; aspect: number }>();

  const getPrimaryBadge = (primary: string, secondary: string) => {
    const key = `${primary}|${secondary}`;
    let entry = primaryTexCache.get(key);
    if (!entry) {
      entry = createPrimaryBadgeTexture(primary, secondary, anisotropy);
      primaryTexCache.set(key, entry);
    }
    return entry;
  };

  const getCompactBadge = (text: string, borderHex: string, textHex: string) => {
    const key = `${text}|${borderHex}|${textHex}`;
    let entry = compactTexCache.get(key);
    if (!entry) {
      entry = createCompactBadgeTexture(text, borderHex, textHex, anisotropy);
      compactTexCache.set(key, entry);
    }
    return entry;
  };

  let activeIndex = -1;
  let lastElevated = false;
  let lastShowHeight = true;
  let primaryAspect = 680 / 152;
  let heightAspect = 320 / 76;
  let currentOpacity = 0;
  let targetOpacity = 0;

  const rebuildGeometryForSegment = (
    comp: CompiledWallSegment,
    camera: THREE.Camera,
    viewMode: ViewMode,
    walkMode: boolean
  ) => {
    const { start, end, mid, tangent, normal, length, height, seg, spans } = comp;
    const y0 = start.y;
    const yTop = y0 + height;

    const camPos = camera.position;
    const isElevated = !walkMode && (viewMode === 'cutaway' || camPos.y > yTop + 0.85);
    const isTopDown = camPos.y > yTop + 5.2 && Math.hypot(camPos.x - mid.x, camPos.z - mid.z) < 4.5;
    const showHeight = !isTopDown && height >= 0.8;

    lastElevated = isElevated;
    lastShowHeight = showHeight;

    // 1) Highlight sheen plane hugging interior wall face
    highlightMesh.position.set(
      mid.x + normal.x * 0.012,
      y0 + height * 0.5,
      mid.z + normal.z * 0.012
    );
    highlightMesh.rotation.set(0, Math.atan2(normal.x, normal.z), 0);
    highlightMesh.scale.set(length, height, 1);

    // 2) Wall face perimeter outline
    const out = 0.018;
    _p0.set(start.x + normal.x * out, y0 + 0.01, start.z + normal.z * out);
    _p1.set(end.x + normal.x * out, y0 + 0.01, end.z + normal.z * out);
    _p2.set(end.x + normal.x * out, yTop, end.z + normal.z * out);
    _p3.set(start.x + normal.x * out, yTop, start.z + normal.z * out);

    let vi = 0;
    vi = writeSeg(outlinePos, vi, _p0.x, _p0.y, _p0.z, _p1.x, _p1.y, _p1.z);
    vi = writeSeg(outlinePos, vi, _p1.x, _p1.y, _p1.z, _p2.x, _p2.y, _p2.z);
    vi = writeSeg(outlinePos, vi, _p2.x, _p2.y, _p2.z, _p3.x, _p3.y, _p3.z);
    writeSeg(outlinePos, vi, _p3.x, _p3.y, _p3.z, _p0.x, _p0.y, _p0.z);
    (outlineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // 3) Primary architectural length dimension line
    const dimOut = isElevated ? 0.06 : 0.1;
    const dimY = isElevated
      ? yTop + 0.2
      : y0 + Math.min(height - 0.34, Math.max(1.15, height * 0.58));

    const ax = start.x + normal.x * dimOut;
    const az = start.z + normal.z * dimOut;
    const bx = end.x + normal.x * dimOut;
    const bz = end.z + normal.z * dimOut;

    const tickS = 0.055;
    const nTick = 0.075;
    let mi = 0;
    // Main span line
    mi = writeSeg(mainLinePos, mi, ax, dimY, az, bx, dimY, bz);

    if (isElevated) {
      // Vertical witness extension lines from top wall corners
      mi = writeSeg(mainLinePos, mi, ax, yTop + 0.01, az, ax, dimY + 0.075, az);
      mi = writeSeg(mainLinePos, mi, bx, yTop + 0.01, bz, bx, dimY + 0.075, bz);
    } else {
      // Horizontal witness lines from wall face into room
      const w0x = start.x + normal.x * 0.015;
      const w0z = start.z + normal.z * 0.015;
      const w1x = end.x + normal.x * 0.015;
      const w1z = end.z + normal.z * 0.015;
      mi = writeSeg(
        mainLinePos,
        mi,
        w0x,
        dimY,
        w0z,
        start.x + normal.x * (dimOut + 0.055),
        dimY,
        start.z + normal.z * (dimOut + 0.055)
      );
      mi = writeSeg(
        mainLinePos,
        mi,
        w1x,
        dimY,
        w1z,
        end.x + normal.x * (dimOut + 0.055),
        dimY,
        end.z + normal.z * (dimOut + 0.055)
      );
    }

    // 45° architectural CAD ticks at both endpoints (visible in 3/4 & interior views)
    mi = writeSeg(
      mainLinePos,
      mi,
      ax - tangent.x * tickS,
      dimY - tickS,
      az - tangent.z * tickS,
      ax + tangent.x * tickS,
      dimY + tickS,
      az + tangent.z * tickS
    );
    mi = writeSeg(
      mainLinePos,
      mi,
      bx - tangent.x * tickS,
      dimY - tickS,
      bz - tangent.z * tickS,
      bx + tangent.x * tickS,
      dimY + tickS,
      bz + tangent.z * tickS
    );

    // Horizontal perpendicular endbars (crisp readability from Top Plan view too)
    mi = writeSeg(
      mainLinePos,
      mi,
      ax - normal.x * nTick,
      dimY,
      az - normal.z * nTick,
      ax + normal.x * nTick,
      dimY,
      az + normal.z * nTick
    );
    writeSeg(
      mainLinePos,
      mi,
      bx - normal.x * nTick,
      dimY,
      bz - normal.z * nTick,
      bx + normal.x * nTick,
      dimY,
      bz + normal.z * nTick
    );
    (mainLineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // 4) Primary label sprite
    const primaryLabel = formatMetersCm(length);
    const secondaryLabel =
      height >= 1.5
        ? `${seg.roomName} · ${seg.wallName} · H ${Math.round(height * 100)} см`
        : `${seg.roomName} · ${seg.wallName}`;
    const primaryBadge = getPrimaryBadge(primaryLabel, secondaryLabel);
    primaryAspect = primaryBadge.aspect;
    primarySpriteMat.map = primaryBadge.texture;
    primarySpriteMat.needsUpdate = true;
    primarySprite.position.set(
      mid.x + normal.x * (dimOut + 0.03),
      dimY + (isElevated ? 0.17 : 0.14),
      mid.z + normal.z * (dimOut + 0.03)
    );

    // 5) Vertical height line along the edge nearer to the camera
    heightLines.visible = showHeight;
    heightSprite.visible = showHeight;
    if (showHeight) {
      const distStart = camPos.distanceToSquared(start);
      const distEnd = camPos.distanceToSquared(end);
      const useStart = distStart <= distEnd;
      const inset = Math.min(0.14, length * 0.18);
      const hx = (useStart ? start.x + tangent.x * inset : end.x - tangent.x * inset) + normal.x * 0.085;
      const hz = (useStart ? start.z + tangent.z * inset : end.z - tangent.z * inset) + normal.z * 0.085;
      const hTick = 0.06;

      let hi = 0;
      hi = writeSeg(heightLinePos, hi, hx, y0 + 0.02, hz, hx, yTop - 0.02, hz);
      hi = writeSeg(
        heightLinePos,
        hi,
        hx - tangent.x * hTick,
        y0 + 0.02,
        hz - tangent.z * hTick,
        hx + tangent.x * hTick,
        y0 + 0.02,
        hz + tangent.z * hTick
      );
      writeSeg(
        heightLinePos,
        hi,
        hx - tangent.x * hTick,
        yTop - 0.02,
        hz - tangent.z * hTick,
        hx + tangent.x * hTick,
        yTop - 0.02,
        hz + tangent.z * hTick
      );
      (heightLineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      const hBadge = getCompactBadge(
        `H ${Math.round(height * 100)} см`,
        'rgba(146, 219, 182, 0.85)',
        '#c4f0d8'
      );
      heightAspect = hBadge.aspect;
      heightSpriteMat.map = hBadge.texture;
      heightSpriteMat.needsUpdate = true;
      heightSprite.position.set(hx + normal.x * 0.03, y0 + height * 0.5, hz + normal.z * 0.03);
    }

    // 6) Sub-segment opening & pier breakdown along lower wall
    const subY = y0 + (isElevated ? 0.14 : 0.24);
    const subOut = 0.095;
    for (let i = 0; i < MAX_SUB_SPANS; i++) {
      const slot = subPool[i];
      if (i >= spans.length) {
        slot.active = false;
        slot.lines.visible = false;
        slot.sprite.visible = false;
        continue;
      }
      const sp = spans[i];
      slot.active = true;
      slot.lines.visible = true;
      slot.sprite.visible = true;

      const isWin = sp.kind === 'window';
      const isDoor = sp.kind === 'door' || sp.kind === 'arch';
      const lineHex = isWin ? 0x7fd4ee : isDoor ? 0xeba988 : 0xd8cdb0;
      const borderHex = isWin
        ? 'rgba(127, 212, 238, 0.88)'
        : isDoor
          ? 'rgba(235, 169, 136, 0.88)'
          : 'rgba(216, 205, 176, 0.78)';
      const textHex = isWin ? '#c7f1ff' : isDoor ? '#ffdac7' : '#f2ecdc';

      slot.lineMat.color.setHex(lineHex);

      const s0x = start.x + tangent.x * sp.a + normal.x * subOut;
      const s0z = start.z + tangent.z * sp.a + normal.z * subOut;
      const s1x = start.x + tangent.x * sp.b + normal.x * subOut;
      const s1z = start.z + tangent.z * sp.b + normal.z * subOut;

      let si = 0;
      si = writeSeg(slot.linePos, si, s0x, subY, s0z, s1x, subY, s1z);
      si = writeSeg(slot.linePos, si, s0x, subY - 0.06, s0z, s0x, subY + 0.06, s0z);
      writeSeg(slot.linePos, si, s1x, subY - 0.06, s1z, s1x, subY + 0.06, s1z);
      (slot.lineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      const badge = getCompactBadge(sp.label, borderHex, textHex);
      slot.aspect = badge.aspect;
      slot.spriteMat.map = badge.texture;
      slot.spriteMat.needsUpdate = true;
      slot.sprite.position.set(
        (s0x + s1x) * 0.5 + normal.x * 0.02,
        subY + 0.12,
        (s0z + s1z) * 0.5 + normal.z * 0.02
      );
    }
  };

  const syncSpriteScales = (camera: THREE.Camera) => {
    const camPos = camera.position;

    primarySprite.getWorldPosition(_spriteWorld);
    const pDist = Math.max(1.2, camPos.distanceTo(_spriteWorld));
    const pHeight = THREE.MathUtils.clamp(pDist * 0.056, 0.16, 0.44);
    primarySprite.scale.set(pHeight * primaryAspect, pHeight, 1);

    if (heightSprite.visible) {
      heightSprite.getWorldPosition(_spriteWorld);
      const hDist = Math.max(1.2, camPos.distanceTo(_spriteWorld));
      const hHeight = THREE.MathUtils.clamp(hDist * 0.034, 0.11, 0.25);
      heightSprite.scale.set(hHeight * heightAspect, hHeight, 1);
    }

    for (let i = 0; i < subPool.length; i++) {
      const slot = subPool[i];
      if (!slot.active) continue;
      slot.sprite.getWorldPosition(_spriteWorld);
      const sDist = Math.max(1.2, camPos.distanceTo(_spriteWorld));
      const sHeight = THREE.MathUtils.clamp(sDist * 0.032, 0.1, 0.23);
      slot.sprite.scale.set(sHeight * slot.aspect, sHeight, 1);
    }
  };

  const applyOpacity = (alpha: number) => {
    highlightMat.opacity = alpha * 0.1;
    outlineMat.opacity = alpha * 0.68;
    mainLineMat.opacity = alpha * 0.96;
    primarySpriteMat.opacity = alpha;
    heightLineMat.opacity = alpha * 0.85;
    heightSpriteMat.opacity = alpha * 0.94;
    for (let i = 0; i < subPool.length; i++) {
      const slot = subPool[i];
      if (!slot.active) continue;
      slot.lineMat.opacity = alpha * 0.9;
      slot.spriteMat.opacity = alpha * 0.95;
    }
    overlayGroup.visible = alpha > 0.005;
  };

  const updateHoverFromNdc = (
    ndc: THREE.Vector2,
    camera: THREE.Camera,
    viewMode: ViewMode,
    walkMode: boolean
  ): boolean => {
    if (hitMeshes.length === 0) return false;

    _raycaster.setFromCamera(ndc, camera);
    const hits = _raycaster.intersectObjects(hitMeshes, false);

    let nextIndex = -1;
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      const idx = hit.object.userData.wallSegmentIndex as number | undefined;
      if (idx === undefined || idx < 0 || idx >= compiled.length) continue;
      const comp = compiled[idx];
      if (comp.seg.cutawayGroup && !isObjectChainVisible(comp.seg.cutawayGroup)) {
        continue;
      }
      // Prefer the visible room-facing wall side (or top-down glancing hit)
      _toCam.subVectors(camera.position, hit.point).normalize();
      const dot = _toCam.dot(comp.normal);
      const isLookingDown = camera.position.y > comp.start.y + comp.height + 1.5;
      if (dot > -0.18 || isLookingDown) {
        nextIndex = idx;
        break;
      }
    }

    if (nextIndex === -1) {
      if (targetOpacity === 0) return false;
      targetOpacity = 0;
      return true;
    }

    const comp = compiled[nextIndex];
    const isElevated = !walkMode && (viewMode === 'cutaway' || camera.position.y > comp.start.y + comp.height + 0.85);
    const isTopDown =
      camera.position.y > comp.start.y + comp.height + 5.2 &&
      Math.hypot(camera.position.x - comp.mid.x, camera.position.z - comp.mid.z) < 4.5;
    const showHeight = !isTopDown && comp.height >= 0.8;

    const changedWall = nextIndex !== activeIndex;
    const changedLayout = isElevated !== lastElevated || showHeight !== lastShowHeight;
    const wasHidden = targetOpacity === 0;

    if (changedWall || changedLayout || wasHidden) {
      activeIndex = nextIndex;
      targetOpacity = 1;
      rebuildGeometryForSegment(comp, camera, viewMode, walkMode);
      syncSpriteScales(camera);
      overlayGroup.visible = true;
      return true;
    }
    return false;
  };

  const clearHover = (): boolean => {
    if (targetOpacity === 0 && currentOpacity === 0 && !overlayGroup.visible) {
      return false;
    }
    targetOpacity = 0;
    if (currentOpacity < 0.02) {
      currentOpacity = 0;
      activeIndex = -1;
      applyOpacity(0);
    }
    return true;
  };

  const updateFrame = (camera: THREE.Camera, dt: number, instant: boolean): boolean => {
    if (currentOpacity === 0 && targetOpacity === 0) {
      return false;
    }

    if (instant) {
      currentOpacity = targetOpacity;
    } else {
      currentOpacity = THREE.MathUtils.damp(currentOpacity, targetOpacity, 18, dt);
      if (Math.abs(currentOpacity - targetOpacity) < 0.01) {
        currentOpacity = targetOpacity;
      }
    }

    applyOpacity(currentOpacity);

    if (currentOpacity > 0.005 && activeIndex >= 0) {
      syncSpriteScales(camera);
    } else if (currentOpacity === 0) {
      activeIndex = -1;
    }

    return currentOpacity !== targetOpacity;
  };

  const dispose = () => {
    group.parent?.remove(group);
    hitGeos.forEach((g) => g.dispose());
    hitMat.dispose();
    highlightGeo.dispose();
    highlightMat.dispose();
    outlineGeo.dispose();
    outlineMat.dispose();
    mainLineGeo.dispose();
    mainLineMat.dispose();
    primarySpriteMat.dispose();
    heightLineGeo.dispose();
    heightLineMat.dispose();
    heightSpriteMat.dispose();
    subPool.forEach((slot) => {
      slot.lineGeo.dispose();
      slot.lineMat.dispose();
      slot.spriteMat.dispose();
    });
    primaryTexCache.forEach((v) => v.texture.dispose());
    primaryTexCache.clear();
    compactTexCache.forEach((v) => v.texture.dispose());
    compactTexCache.clear();
  };

  return {
    group,
    overlayGroup,
    hitGroup,
    updateHoverFromNdc,
    clearHover,
    updateFrame,
    dispose,
  };
}

/**
 * Authoritative wall segments for the built-in Demo floorplan, derived directly from APT & ROOM constants.
 * Real-world compass orientation: -X = Север (bedroom 2-window wall), -Z = Восток (entryway side),
 * +X = Юг (kitchen/bath far side), +Z = Запад (balcony & living/kitchen windows side).
 */
export function buildDemoWallSegments(cutaway: {
  north: THREE.Object3D;
  south: THREE.Object3D;
  west: THREE.Object3D;
  east: THREE.Object3D;
  balcony: THREE.Object3D;
  bathNorth: THREE.Object3D;
  bathSouth: THREE.Object3D;
  bathEast: THREE.Object3D;
  bathWest: THREE.Object3D;
}): WallDimensionSegment[] {
  const H = APT.H;
  const closetN = APT.BED_CLOSET_Z - APT.THIN_T * 0.5;
  const closetS = APT.BED_CLOSET_Z + APT.THIN_T * 0.5;
  const fridgeBackZ = APT.Z_HALL_S + APT.NICHE_DIVIDER_T;

  return [
    // --- СПАЛЬНЯ + ГАРДЕРОБНАЯ ---
    {
      id: 'bed_north',
      roomName: 'Спальня',
      wallName: 'Восточная стена',
      start: [APT.X0, 0, APT.Z1],
      end: [APT.X1, 0, APT.Z1],
      height: H,
      normal: [0, 0, 1],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.north,
    },
    {
      id: 'bed_west',
      roomName: 'Спальня',
      wallName: 'Северная стена',
      start: [APT.X0, 0, APT.Z1],
      end: [APT.X0, 0, closetN],
      height: H,
      normal: [1, 0, 0],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.west,
      openings: [
        { startM: APT.WIN_BED1_Z0 - APT.Z1, endM: APT.WIN_BED1_Z1 - APT.Z1, kind: 'window', label: 'Окно' },
        { startM: APT.WIN_BED2_Z0 - APT.Z1, endM: APT.WIN_BED2_Z1 - APT.Z1, kind: 'window', label: 'Окно' },
      ],
    },
    {
      id: 'closet_west',
      roomName: 'Гардеробная',
      wallName: 'Северная стена',
      start: [APT.X0, 0, closetS],
      end: [APT.X0, 0, APT.Z2],
      height: H,
      normal: [1, 0, 0],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.west,
    },
    {
      id: 'bed_east',
      roomName: 'Спальня',
      wallName: 'Южная стена',
      start: [APT.X1, 0, APT.Z1],
      end: [APT.X1, 0, closetN],
      height: H,
      normal: [-1, 0, 0],
      hitDepth: APT.INT_T * 0.5,
      openings: [
        { startM: APT.BED_DOOR_Z0 - APT.Z1, endM: APT.BED_DOOR_Z1 - APT.Z1, kind: 'door', label: 'Дверь' },
      ],
    },
    {
      id: 'closet_east',
      roomName: 'Гардеробная',
      wallName: 'Южная стена',
      start: [APT.X1, 0, closetS],
      end: [APT.X1, 0, APT.Z2],
      height: H,
      normal: [-1, 0, 0],
      hitDepth: APT.INT_T * 0.5,
    },
    {
      id: 'bed_closet_north',
      roomName: 'Спальня',
      wallName: 'Перегородка гардеробной',
      start: [APT.X0, 0, closetN],
      end: [APT.X1, 0, closetN],
      height: H,
      normal: [0, 0, -1],
      hitDepth: APT.THIN_T * 0.5,
      openings: [
        {
          startM: APT.BED_CLOSET_X1 - APT.X0,
          endM: APT.X1 - APT.X0,
          kind: 'door',
          label: 'Проём',
          bottomY: 0,
          topY: ROOM.DOOR_H,
        },
      ],
    },
    {
      id: 'bed_closet_south',
      roomName: 'Гардеробная',
      wallName: 'Перегородка спальни',
      start: [APT.X0, 0, closetS],
      end: [APT.X1, 0, closetS],
      height: H,
      normal: [0, 0, 1],
      hitDepth: APT.THIN_T * 0.5,
      openings: [
        {
          startM: APT.BED_CLOSET_X1 - APT.X0,
          endM: APT.X1 - APT.X0,
          kind: 'door',
          label: 'Проём',
          bottomY: 0,
          topY: ROOM.DOOR_H,
        },
      ],
    },
    {
      id: 'bed_south',
      roomName: 'Гардеробная',
      wallName: 'Западная стена',
      start: [APT.X0, 0, APT.Z2],
      end: [APT.X1, 0, APT.Z2],
      height: H,
      normal: [0, 0, -1],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.south,
    },

    // --- ГОСТИНАЯ ---
    {
      id: 'liv_west',
      roomName: 'Гостиная',
      wallName: 'Стена ТВ-зоны',
      start: [APT.X2, 0, APT.Z1],
      end: [APT.X2, 0, APT.Z2 - APT.LIV_RISER_D],
      height: H,
      normal: [1, 0, 0],
      hitDepth: APT.INT_T * 0.5,
      openings: [
        { startM: APT.BED_DOOR_Z0 - APT.Z1, endM: APT.BED_DOOR_Z1 - APT.Z1, kind: 'door', label: 'Дверь' },
      ],
    },
    {
      id: 'liv_sw_riser_n',
      roomName: 'Гостиная',
      wallName: 'Короб стояка (фронт)',
      start: [APT.X2, 0, APT.Z2 - APT.LIV_RISER_D],
      end: [APT.X2 + APT.LIV_RISER_W, 0, APT.Z2 - APT.LIV_RISER_D],
      height: H,
      normal: [0, 0, -1],
      hitDepth: APT.LIV_RISER_D * 0.5,
      cutawayGroup: cutaway.south,
    },
    {
      id: 'liv_sw_riser_e',
      roomName: 'Гостиная',
      wallName: 'Короб стояка (глубина)',
      start: [APT.X2 + APT.LIV_RISER_W, 0, APT.Z2 - APT.LIV_RISER_D],
      end: [APT.X2 + APT.LIV_RISER_W, 0, APT.Z2],
      height: H,
      normal: [1, 0, 0],
      hitDepth: APT.LIV_RISER_W * 0.5,
      cutawayGroup: cutaway.south,
    },
    {
      id: 'liv_north',
      roomName: 'Гостиная',
      wallName: 'Восточная стена',
      start: [APT.X2, 0, APT.Z1],
      end: [APT.X_ARCH_L, 0, APT.Z1],
      height: H,
      normal: [0, 0, 1],
      hitDepth: (APT.Z1 - APT.Z_ARCH_N) * 0.5,
      cutawayGroup: cutaway.north,
    },
    {
      id: 'hall_arch_stub',
      roomName: 'Гостиная',
      wallName: 'Простенок до санузла',
      start: [APT.X_ARCH_R, 0, APT.Z1],
      end: [APT.X5, 0, APT.Z1],
      height: H,
      normal: [0, 0, 1],
      hitDepth: (APT.Z1 - APT.Z_ARCH_N) * 0.5,
      cutawayGroup: cutaway.north,
    },
    {
      id: 'entry_arch_header',
      roomName: 'Прихожая',
      wallName: 'Входная арка',
      start: [APT.X_ARCH_L, APT.ARCH_H, APT.Z1],
      end: [APT.X_ARCH_R, APT.ARCH_H, APT.Z1],
      height: H - APT.ARCH_H,
      normal: [0, 0, 1],
      hitDepth: (APT.Z1 - APT.Z_ARCH_N) * 0.5,
      cutawayGroup: cutaway.north,
    },
    {
      id: 'entry_arch_jamb_l',
      roomName: 'Прихожая',
      wallName: 'Глубина арки',
      start: [APT.X_ARCH_L, 0, APT.Z_ARCH_N],
      end: [APT.X_ARCH_L, 0, APT.Z1],
      height: APT.ARCH_H,
      normal: [1, 0, 0],
      hitDepth: 0.06,
      cutawayGroup: cutaway.north,
    },
    {
      id: 'entry_arch_jamb_r',
      roomName: 'Прихожая',
      wallName: 'Глубина арки',
      start: [APT.X_ARCH_R, 0, APT.Z_ARCH_N],
      end: [APT.X_ARCH_R, 0, APT.Z1],
      height: APT.ARCH_H,
      normal: [-1, 0, 0],
      hitDepth: 0.06,
      cutawayGroup: cutaway.north,
    },
    {
      id: 'liv_south',
      roomName: 'Гостиная',
      wallName: 'Западная стена',
      start: [APT.X2, 0, APT.Z2],
      end: [APT.X3, 0, APT.Z2],
      height: H,
      normal: [0, 0, -1],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.south,
      openings: [
        {
          startM: APT.WIN_LIV_X0 - APT.X2,
          endM: APT.WIN_LIV_X1 - APT.X2,
          kind: 'window',
          label: 'Окно',
          bottomY: APT.WIN_SILL_Y,
          topY: APT.WIN_TOP_Y,
        },
        {
          startM: APT.BALC_DOOR_X0 - APT.X2,
          endM: APT.BALC_DOOR_X1 - APT.X2,
          kind: 'door',
          label: 'Балкон',
          bottomY: 0,
          topY: APT.WIN_TOP_Y,
        },
      ],
    },
    {
      id: 'liv_east',
      roomName: 'Гостиная',
      wallName: 'Южная стена',
      start: [APT.X3, 0, APT.Z_HALL_CLOSET_N],
      end: [APT.X3, 0, APT.Z2],
      height: H,
      normal: [-1, 0, 0],
      hitDepth: APT.INT_T * 0.5,
      openings: [
        {
          startM: APT.Z_KIT_PORTAL_N - APT.Z_HALL_CLOSET_N,
          endM: APT.Z_KIT_PORTAL_S - APT.Z_HALL_CLOSET_N,
          kind: 'arch',
          label: 'Арка',
          bottomY: 0,
          topY: H - 0.21,
          cornerRadius: 0.42,
        },
      ],
    },

    // --- КУХНЯ ---
    {
      id: 'kit_south',
      roomName: 'Кухня',
      wallName: 'Западная стена',
      start: [APT.X4, 0, APT.Z2],
      end: [APT.X7, 0, APT.Z2],
      height: H,
      normal: [0, 0, -1],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.south,
      openings: [
        { startM: APT.WIN_KIT_X0 - APT.X4, endM: APT.WIN_KIT_X1 - APT.X4, kind: 'window', label: 'Окно' },
      ],
    },
    {
      id: 'kit_east',
      roomName: 'Кухня',
      wallName: 'Южная стена',
      start: [APT.X7, 0, APT.Z_KIT_N],
      end: [APT.X7, 0, APT.Z2],
      height: H,
      normal: [-1, 0, 0],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.east,
    },
    {
      id: 'kit_north',
      roomName: 'Кухня',
      wallName: 'Восточная стена',
      start: [APT.X5, 0, APT.Z_KIT_N],
      end: [APT.X7, 0, APT.Z_KIT_N],
      height: H,
      normal: [0, 0, 1],
      hitDepth: 0.08,
    },
    {
      id: 'kit_fridge_niche',
      roomName: 'Кухня',
      wallName: 'Ниша холодильника',
      start: [APT.X4, 0, fridgeBackZ],
      end: [APT.X5, 0, fridgeBackZ],
      height: H,
      normal: [0, 0, 1],
      hitDepth: APT.NICHE_DIVIDER_T * 0.5,
    },
    {
      id: 'kit_west',
      roomName: 'Кухня',
      wallName: 'Северная стена',
      start: [APT.X4, 0, fridgeBackZ],
      end: [APT.X4, 0, APT.Z2],
      height: H,
      normal: [1, 0, 0],
      hitDepth: APT.INT_T * 0.5,
      openings: [
        {
          startM: APT.Z_KIT_PORTAL_N - fridgeBackZ,
          endM: APT.Z_KIT_PORTAL_S - fridgeBackZ,
          kind: 'arch',
          label: 'Арка',
          bottomY: 0,
          topY: H - 0.21,
          cornerRadius: 0.42,
        },
      ],
    },

    // --- ПРИХОЖАЯ ---
    {
      id: 'entry_north',
      roomName: 'Прихожая',
      wallName: 'Восточная стена',
      start: [APT.X_HALL_W, 0, APT.Z0],
      end: [APT.X_VEST_E, 0, APT.Z0],
      height: H,
      normal: [0, 0, 1],
      hitDepth: APT.VEST_T,
      cutawayGroup: cutaway.north,
    },
    {
      id: 'entry_west',
      roomName: 'Прихожая',
      wallName: 'Северная стена',
      start: [APT.X_HALL_W, 0, APT.Z0],
      end: [APT.X_HALL_W, 0, APT.Z_ARCH_N],
      height: H,
      normal: [1, 0, 0],
      hitDepth: APT.VEST_T,
      cutawayGroup: cutaway.north,
    },
    {
      id: 'entry_east',
      roomName: 'Прихожая',
      wallName: 'Южная стена',
      start: [APT.X_VEST_E, 0, APT.Z0],
      end: [APT.X_VEST_E, 0, APT.Z_ARCH_N],
      height: H,
      normal: [-1, 0, 0],
      hitDepth: APT.VEST_T,
      cutawayGroup: cutaway.north,
      openings: [
        {
          startM: APT.ENTRY_DOOR_Z0 - APT.Z0,
          endM: APT.ENTRY_DOOR_Z1 - APT.Z0,
          kind: 'door',
          label: 'Вход',
        },
      ],
    },
    {
      id: 'entry_arch',
      roomName: 'Прихожая',
      wallName: 'Западная стена (арка)',
      start: [APT.X_HALL_W, 0, APT.Z_ARCH_N],
      end: [APT.X_VEST_E, 0, APT.Z_ARCH_N],
      height: H,
      normal: [0, 0, -1],
      hitDepth: (APT.Z1 - APT.Z_ARCH_N) * 0.5,
      cutawayGroup: cutaway.north,
      openings: [
        {
          startM: APT.X_ARCH_L - APT.X_HALL_W,
          endM: APT.X_ARCH_R - APT.X_HALL_W,
          kind: 'arch',
          label: 'Арка',
          bottomY: 0,
          topY: APT.ARCH_H,
        },
      ],
    },
    {
      id: 'hall_niche',
      roomName: 'Холл',
      wallName: 'Ниша стиралки (задняя стена)',
      start: [APT.X4, 0, APT.Z_HALL_S],
      end: [APT.X5, 0, APT.Z_HALL_S],
      height: H,
      normal: [0, 0, -1],
      hitDepth: APT.NICHE_DIVIDER_T * 0.5,
    },
    {
      id: 'hall_niche_west',
      roomName: 'Холл',
      wallName: 'Ниша стиралки (перегородка)',
      start: [APT.X4, 0, APT.Z_HALL_CLOSET_N],
      end: [APT.X4, 0, APT.Z_HALL_S],
      height: H,
      normal: [1, 0, 0],
      hitDepth: APT.INT_T * 0.5,
    },
    {
      id: 'hall_bath_ext',
      roomName: 'Холл',
      wallName: 'Стена санузла / ниша стиралки',
      start: [APT.X5, 0, APT.Z1],
      end: [APT.X5, 0, APT.Z_HALL_S],
      height: H,
      normal: [-1, 0, 0],
      hitDepth: APT.INT_T * 0.5,
      cutawayGroup: cutaway.bathWest,
      openings: [
        { startM: ROOM.DOOR_X0, endM: ROOM.DOOR_X1, kind: 'door', label: 'Дверь' },
      ],
    },

    // --- САНУЗЕЛ (облицован плиткой — покраска запрещена) ---
    {
      id: 'bath_north',
      roomName: 'Санузел',
      wallName: 'Восточная стена',
      start: [APT.X6, 0, APT.Z1],
      end: [APT.X7, 0, APT.Z1],
      height: ROOM.H,
      normal: [0, 0, 1],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.bathNorth,
      paintable: false,
      nonPaintableReason: 'Плитку красить нельзя',
    },
    {
      id: 'bath_tub_wall',
      roomName: 'Санузел',
      wallName: 'Зона ванны',
      start: [APT.X7, 0, APT.Z1],
      end: [APT.X7, 0, APT.Z1 + ROOM.SHOWER_X0],
      height: ROOM.H,
      normal: [-1, 0, 0],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.bathEast,
      paintable: false,
      nonPaintableReason: 'Плитку красить нельзя',
    },
    {
      id: 'bath_shower_zone',
      roomName: 'Санузел',
      wallName: 'Зона трапа (душ)',
      start: [APT.X7, 0, APT.Z1 + ROOM.SHOWER_X0],
      end: [APT.X7, 0, APT.Z1 + ROOM.COL_X0],
      height: ROOM.H,
      normal: [-1, 0, 0],
      hitDepth: APT.EXT_T,
      cutawayGroup: cutaway.bathEast,
      paintable: false,
      nonPaintableReason: 'Плитку красить нельзя',
    },
    {
      id: 'bath_box_depth',
      roomName: 'Санузел',
      wallName: 'Глубина короба мойки',
      start: [APT.X7 - ROOM.COL_Z, 0, APT.Z1 + ROOM.COL_X0],
      end: [APT.X7, 0, APT.Z1 + ROOM.COL_X0],
      height: ROOM.H,
      normal: [0, 0, -1],
      hitDepth: 0.08,
      cutawayGroup: cutaway.bathEast,
      paintable: false,
      nonPaintableReason: 'Плитку красить нельзя',
    },
    {
      id: 'bath_sink_wall',
      roomName: 'Санузел',
      wallName: 'Короб мойки (терраццо)',
      start: [APT.X7 - ROOM.COL_Z, 0, APT.Z1 + ROOM.COL_X0],
      end: [APT.X7 - ROOM.COL_Z, 0, APT.Z1 + ROOM.LEDGE_X],
      height: ROOM.H,
      normal: [-1, 0, 0],
      hitDepth: ROOM.COL_Z,
      cutawayGroup: cutaway.bathEast,
      paintable: false,
      nonPaintableReason: 'Плитку красить нельзя',
    },
    {
      id: 'bath_south',
      roomName: 'Санузел',
      wallName: 'Стена инсталляции',
      start: [APT.X6, 0, APT.Z1 + ROOM.LEDGE_X],
      end: [APT.X7 - ROOM.COL_Z, 0, APT.Z1 + ROOM.LEDGE_X],
      height: ROOM.H,
      normal: [0, 0, -1],
      hitDepth: ROOM.LEDGE_DEPTH,
      cutawayGroup: cutaway.bathSouth,
      paintable: false,
      nonPaintableReason: 'Плитку красить нельзя',
    },
    {
      id: 'bath_west',
      roomName: 'Санузел',
      wallName: 'Северная стена (дверь / сушилка)',
      start: [APT.X6, 0, APT.Z1],
      end: [APT.X6, 0, APT.Z1 + ROOM.LEDGE_X],
      height: ROOM.H,
      normal: [1, 0, 0],
      hitDepth: APT.INT_T * 0.5,
      cutawayGroup: cutaway.bathWest,
      openings: [
        { startM: ROOM.DOOR_X0, endM: ROOM.DOOR_X1, kind: 'door', label: 'Дверь' },
      ],
      paintable: false,
      nonPaintableReason: 'Плитку красить нельзя',
    },

    // --- БАЛКОН ---
    {
      id: 'balc_front',
      roomName: 'Балкон',
      wallName: 'Фронтальное ограждение',
      start: [APT.WIN_LIV_X0 - 0.3, 0, APT.Z2 + APT.EXT_T + APT.BALC_DEPTH],
      end: [APT.BALC_DOOR_X1 + 0.28, 0, APT.Z2 + APT.EXT_T + APT.BALC_DEPTH],
      height: 1.05,
      normal: [0, 0, -1],
      hitDepth: 0.12,
      cutawayGroup: cutaway.balcony,
      paintable: false,
    },
  ];
}
