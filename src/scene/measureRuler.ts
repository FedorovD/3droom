import * as THREE from 'three';

export type MeasureProjectionMode = '3d' | 'horizontal';
export type MeasureAxisLock = 'none' | 'x' | 'y' | 'z';

export interface MeasureSurfaceHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
}

export interface MeasureSummary {
  /** Number of completed locked measurements */
  count: number;
  /** Whether a first point A is placed and awaiting second point B */
  hasStartPoint: boolean;
  /** Live or most recent measurement metrics (null if nothing placed or hovered) */
  active: {
    distanceM: number;
    horizontalM: number;
    verticalM: number;
    isPreview: boolean;
    mode: MeasureProjectionMode;
    axisLock: MeasureAxisLock;
  } | null;
}

export interface MeasureLineRecord {
  id: number;
  start: THREE.Vector3;
  end: THREE.Vector3;
  mode: MeasureProjectionMode;
  distanceM: number;
  horizontalM: number;
  verticalM: number;
}

interface CompletedVisual {
  record: MeasureLineRecord;
  group: THREE.Group;
  tube: THREE.Mesh;
  hairline: THREE.Line;
  hairlineGeo: THREE.BufferGeometry;
  witnessLines: THREE.LineSegments;
  witnessGeo: THREE.BufferGeometry;
  dotA: THREE.Mesh;
  dotB: THREE.Mesh;
  ringA: THREE.Mesh;
  ringB: THREE.Mesh;
  sprite: THREE.Sprite;
  spriteMat: THREE.SpriteMaterial;
  texture: THREE.CanvasTexture;
  aspect: number;
  lineA: THREE.Vector3;
  lineB: THREE.Vector3;
  mid: THREE.Vector3;
  length: number;
}

export interface MeasureRulerHandle {
  group: THREE.Group;
  pickSurfaceFromNdc: (
    ndc: THREE.Vector2,
    camera: THREE.Camera,
    scene: THREE.Scene,
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  ) => MeasureSurfaceHit | null;
  updateHover: (
    hit: MeasureSurfaceHit | null,
    mode: MeasureProjectionMode,
    shiftHeld: boolean,
    camera: THREE.Camera
  ) => MeasureSummary;
  handleClick: (
    hit: MeasureSurfaceHit | null,
    mode: MeasureProjectionMode,
    shiftHeld: boolean,
    camera: THREE.Camera
  ) => MeasureSummary;
  cancelActivePoint: () => MeasureSummary;
  removeLastCompleted: () => MeasureSummary;
  clearAll: () => MeasureSummary;
  hideReticle: () => void;
  updateFrame: (camera: THREE.Camera) => void;
  getSummary: () => MeasureSummary;
  dispose: () => void;
}

const MAX_COMPLETED_LINES = 16;

// Module-level zero-GC scratch objects
const _raycaster = new THREE.Raycaster();
const _floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _planeHit = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _worldNormal = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _diff = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _lineA = new THREE.Vector3();
const _lineB = new THREE.Vector3();
const _snappedB = new THREE.Vector3();
const _camDir = new THREE.Vector3();

function isObjectChainVisible(obj: THREE.Object3D | null): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function hasIgnoredAncestor(obj: THREE.Object3D | null): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.userData?.ignoreRaycast) return true;
    cur = cur.parent;
  }
  return false;
}

function isInvisibleGlassOrHelper(obj: THREE.Object3D): boolean {
  if (!(obj instanceof THREE.Mesh)) return true;
  const mat = obj.material;
  if (!mat) return true;
  if (Array.isArray(mat)) {
    return mat.length === 0 || mat.every((m) => !m.visible || (m.transparent && m.opacity < 0.08));
  }
  return !mat.visible || Boolean(mat.transparent && mat.opacity < 0.08);
}

export function formatMeasureDistancePrimary(meters: number): string {
  if (meters < 1) {
    const cm = Math.round(meters * 1000) / 10;
    const isInt = Math.abs(cm - Math.round(cm)) < 0.05;
    return isInt ? `${Math.round(cm)} см` : `${cm.toFixed(1)} см`;
  }
  return `${meters.toFixed(2)} м`;
}

export function formatMeasureDistanceSecondary(
  meters: number,
  horizontalM: number,
  verticalM: number,
  mode: MeasureProjectionMode,
  axisLock: MeasureAxisLock
): string {
  const cmExact = Math.round(meters * 1000) / 10;
  const cmStr =
    Math.abs(cmExact - Math.round(cmExact)) < 0.05
      ? `${Math.round(cmExact)} см`
      : `${cmExact.toFixed(1)} см`;

  if (axisLock === 'y') return `Высота · ${cmStr}`;
  if (axisLock === 'x') return `Ось X · ${cmStr}`;
  if (axisLock === 'z') return `Ось Z · ${cmStr}`;
  if (mode === 'horizontal') return `По плану · ${cmStr}`;

  if (horizontalM >= 0.03 && verticalM >= 0.03) {
    return `↔ ${Math.round(horizontalM * 100)} см · ↕ ${Math.round(verticalM * 100)} см`;
  }
  if (meters >= 1) {
    return cmStr;
  }
  return `${meters.toFixed(3)} м`;
}

function drawMeasureBadge(
  canvas: HTMLCanvasElement,
  primary: string,
  secondary: string,
  accentHex: string
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(14, 17, 16, 0.94)';
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(8, 8, w - 16, h - 16, 12);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#fff8e8';
  ctx.font = '700 46px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(primary, w * 0.5, 56);

  ctx.fillStyle = '#c2d4c9';
  ctx.font = '600 24px "Manrope", system-ui, sans-serif';
  ctx.fillText(secondary.slice(0, 34), w * 0.5, 102);
}

function createBadgeTexture(
  primary: string,
  secondary: string,
  accentHex: string,
  anisotropy: number
): { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; aspect: number } {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 136;
  drawMeasureBadge(canvas, primary, secondary, accentHex);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(anisotropy, 4);
  texture.needsUpdate = true;
  return { canvas, texture, aspect: canvas.width / canvas.height };
}

function applyAxisSnap(
  start: THREE.Vector3,
  rawEnd: THREE.Vector3,
  mode: MeasureProjectionMode,
  shiftHeld: boolean,
  out: THREE.Vector3
): MeasureAxisLock {
  out.copy(rawEnd);
  if (!shiftHeld) return 'none';

  const dx = rawEnd.x - start.x;
  const dy = mode === 'horizontal' ? 0 : rawEnd.y - start.y;
  const dz = rawEnd.z - start.z;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);

  if (ax < 1e-4 && ay < 1e-4 && az < 1e-4) return 'none';

  if (mode === 'horizontal') {
    if (ax >= az) {
      out.set(rawEnd.x, rawEnd.y, start.z);
      return 'x';
    }
    out.set(start.x, rawEnd.y, rawEnd.z);
    return 'z';
  }

  if (ay >= ax && ay >= az) {
    out.set(start.x, rawEnd.y, start.z);
    return 'y';
  }
  if (ax >= az) {
    out.set(rawEnd.x, start.y, start.z);
    return 'x';
  }
  out.set(start.x, start.y, rawEnd.z);
  return 'z';
}

function computeDisplayEndpoints(
  start: THREE.Vector3,
  end: THREE.Vector3,
  mode: MeasureProjectionMode,
  outA: THREE.Vector3,
  outB: THREE.Vector3
): { distanceM: number; horizontalM: number; verticalM: number } {
  const horiz = Math.hypot(end.x - start.x, end.z - start.z);
  const vert = Math.abs(end.y - start.y);

  if (mode === 'horizontal') {
    const lineY = Math.max(start.y, end.y) + 0.025;
    outA.set(start.x, lineY, start.z);
    outB.set(end.x, lineY, end.z);
    return { distanceM: horiz, horizontalM: horiz, verticalM: 0 };
  }

  outA.copy(start);
  outB.copy(end);
  return {
    distanceM: start.distanceTo(end),
    horizontalM: horiz,
    verticalM: vert,
  };
}

function positionTubeBetween(
  tube: THREE.Mesh,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number
): number {
  _diff.subVectors(b, a);
  const len = _diff.length();
  if (len < 1e-4) {
    tube.visible = false;
    return 0;
  }
  tube.visible = true;
  _mid.addVectors(a, b).multiplyScalar(0.5);
  _dir.copy(_diff).divideScalar(len);
  _quat.setFromUnitVectors(_upAxis, _dir);
  tube.position.copy(_mid);
  tube.quaternion.copy(_quat);
  tube.scale.set(radius, len, radius);
  return len;
}

export function isTopDownCameraView(camera: THREE.Camera, walkMode: boolean): boolean {
  if (walkMode) return false;
  camera.getWorldDirection(_camDir);
  return _camDir.y < -0.82;
}

/**
 * Interactive 3D Straight-Line Tape Measure ("Рулетка").
 * Works uniformly in Walk Mode (1st-person), 3/4 Perspective Cutaway, and Top-Down Plan views.
 */
export function createMeasureRuler(anisotropy: number): MeasureRulerHandle {
  const group = new THREE.Group();
  group.name = 'MeasureRulerRoot';
  group.userData.ignoreRaycast = true;

  // Shared lightweight unit primitives (disposed cleanly in dispose())
  const unitCylGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  const unitSphereGeo = new THREE.SphereGeometry(1, 14, 12);
  const unitRingGeo = new THREE.RingGeometry(1.45, 2.15, 28);
  const reticleCrossGeo = new THREE.BufferGeometry();
  const crossGap = 0.7;
  const crossArm = 2.6;
  reticleCrossGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        -crossArm, 0, 0, -crossGap, 0, 0,
        crossGap, 0, 0, crossArm, 0, 0,
        0, -crossArm, 0, 0, -crossGap, 0,
        0, crossGap, 0, 0, crossArm, 0,
      ],
      3
    )
  );

  // Materials (high-contrast warm gold + sage/cyan axis-lock feedback)
  const previewTubeMat = new THREE.MeshBasicMaterial({
    color: 0xf5d68e,
    transparent: true,
    opacity: 0.94,
    depthTest: false,
    depthWrite: false,
  });
  const previewHairMat = new THREE.LineBasicMaterial({
    color: 0xfff8e2,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const previewWitnessMat = new THREE.LineBasicMaterial({
    color: 0xf5d68e,
    transparent: true,
    opacity: 0.55,
    depthTest: false,
    depthWrite: false,
  });
  const lockedTubeMat = new THREE.MeshBasicMaterial({
    color: 0xe6bf6e,
    transparent: true,
    opacity: 0.92,
    depthTest: false,
    depthWrite: false,
  });
  const lockedHairMat = new THREE.LineBasicMaterial({
    color: 0xfff4d6,
    transparent: true,
    opacity: 0.88,
    depthTest: false,
    depthWrite: false,
  });
  const lockedWitnessMat = new THREE.LineBasicMaterial({
    color: 0xe6bf6e,
    transparent: true,
    opacity: 0.45,
    depthTest: false,
    depthWrite: false,
  });
  const dotMat = new THREE.MeshBasicMaterial({
    color: 0xfff6dc,
    depthTest: false,
    depthWrite: false,
  });
  const dotRingMat = new THREE.MeshBasicMaterial({
    color: 0xf5d68e,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const reticleDotMat = new THREE.MeshBasicMaterial({
    color: 0xf5d68e,
    depthTest: false,
    depthWrite: false,
  });
  const reticleRingMat = new THREE.MeshBasicMaterial({
    color: 0xfff6dc,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthTest: false,
    depthWrite: false,
  });
  const reticleCrossMat = new THREE.LineBasicMaterial({
    color: 0xf5d68e,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
    depthWrite: false,
  });

  // 1) Hover Surface Reticle
  const reticleGroup = new THREE.Group();
  reticleGroup.visible = false;
  reticleGroup.userData.ignoreRaycast = true;

  const reticleDot = new THREE.Mesh(unitSphereGeo, reticleDotMat);
  reticleDot.renderOrder = 66;
  const reticleRing = new THREE.Mesh(unitRingGeo, reticleRingMat);
  reticleRing.renderOrder = 65;
  const reticleCross = new THREE.LineSegments(reticleCrossGeo, reticleCrossMat);
  reticleCross.renderOrder = 65;
  reticleGroup.add(reticleDot, reticleRing, reticleCross);
  group.add(reticleGroup);

  // 2) Live Preview Measurement Group (Point A -> Hover Point B)
  const previewGroup = new THREE.Group();
  previewGroup.visible = false;
  previewGroup.userData.ignoreRaycast = true;
  group.add(previewGroup);

  const previewTube = new THREE.Mesh(unitCylGeo, previewTubeMat);
  previewTube.renderOrder = 62;
  previewTube.frustumCulled = false;

  const previewHairPos = new Float32Array(6);
  const previewHairGeo = new THREE.BufferGeometry();
  previewHairGeo.setAttribute('position', new THREE.BufferAttribute(previewHairPos, 3));
  const previewHair = new THREE.Line(previewHairGeo, previewHairMat);
  previewHair.renderOrder = 63;
  previewHair.frustumCulled = false;

  // Vertical witness drop lines (2 segments = 4 vertices) when projecting onto horizontal plan
  const previewWitnessPos = new Float32Array(12);
  const previewWitnessGeo = new THREE.BufferGeometry();
  previewWitnessGeo.setAttribute('position', new THREE.BufferAttribute(previewWitnessPos, 3));
  const previewWitness = new THREE.LineSegments(previewWitnessGeo, previewWitnessMat);
  previewWitness.renderOrder = 61;
  previewWitness.frustumCulled = false;
  previewWitness.visible = false;

  const previewDotA = new THREE.Mesh(unitSphereGeo, dotMat);
  previewDotA.renderOrder = 64;
  const previewRingA = new THREE.Mesh(unitRingGeo, dotRingMat);
  previewRingA.renderOrder = 63;

  const previewDotB = new THREE.Mesh(unitSphereGeo, dotMat);
  previewDotB.renderOrder = 64;
  const previewRingB = new THREE.Mesh(unitRingGeo, dotRingMat);
  previewRingB.renderOrder = 63;

  const previewBadge = createBadgeTexture('0 см', 'Наведите вторую точку', '#f2ce7e', anisotropy);
  const previewSpriteMat = new THREE.SpriteMaterial({
    map: previewBadge.texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const previewSprite = new THREE.Sprite(previewSpriteMat);
  previewSprite.renderOrder = 68;

  previewGroup.add(
    previewTube,
    previewHair,
    previewWitness,
    previewDotA,
    previewRingA,
    previewDotB,
    previewRingB,
    previewSprite
  );

  // 3) Completed Locked Measurements Group
  const completedGroup = new THREE.Group();
  completedGroup.userData.ignoreRaycast = true;
  group.add(completedGroup);

  const completedVisuals: CompletedVisual[] = [];
  let nextLineId = 1;

  // State
  let startPoint: THREE.Vector3 | null = null;
  let previewEndPoint: THREE.Vector3 | null = null;
  let previewLineA = new THREE.Vector3();
  let previewLineB = new THREE.Vector3();
  let previewMid = new THREE.Vector3();
  let previewDistanceM = 0;
  let previewHorizontalM = 0;
  let previewVerticalM = 0;
  let previewMode: MeasureProjectionMode = '3d';
  let previewAxisLock: MeasureAxisLock = 'none';
  let lastPreviewBadgeKey = '';

  const reticleWorldPos = new THREE.Vector3();
  const reticleNormal = new THREE.Vector3(0, 1, 0);
  const zAxis = new THREE.Vector3(0, 0, 1);

  const buildSummary = (): MeasureSummary => {
    if (startPoint && previewEndPoint && previewDistanceM >= 0.002) {
      return {
        count: completedVisuals.length,
        hasStartPoint: true,
        active: {
          distanceM: previewDistanceM,
          horizontalM: previewHorizontalM,
          verticalM: previewVerticalM,
          isPreview: true,
          mode: previewMode,
          axisLock: previewAxisLock,
        },
      };
    }
    const last = completedVisuals[completedVisuals.length - 1];
    return {
      count: completedVisuals.length,
      hasStartPoint: Boolean(startPoint),
      active: last
        ? {
            distanceM: last.record.distanceM,
            horizontalM: last.record.horizontalM,
            verticalM: last.record.verticalM,
            isPreview: false,
            mode: last.record.mode,
            axisLock: 'none',
          }
        : null,
    };
  };

  const syncScales = (camera: THREE.Camera) => {
    const camPos = camera.position;

    if (reticleGroup.visible) {
      const dist = Math.max(0.6, camPos.distanceTo(reticleWorldPos));
      const r = THREE.MathUtils.clamp(dist * 0.0062, 0.007, 0.068);
      reticleDot.scale.setScalar(r);
      reticleRing.scale.setScalar(r);
      reticleCross.scale.setScalar(r);
    }

    if (previewGroup.visible && startPoint) {
      const distA = Math.max(0.6, camPos.distanceTo(previewLineA));
      const rA = THREE.MathUtils.clamp(distA * 0.0068, 0.0085, 0.072);
      previewDotA.scale.setScalar(rA);
      previewRingA.scale.setScalar(rA);
      previewRingA.quaternion.copy(camera.quaternion);

      if (previewEndPoint && previewDistanceM >= 0.002) {
        const distB = Math.max(0.6, camPos.distanceTo(previewLineB));
        const rB = THREE.MathUtils.clamp(distB * 0.0068, 0.0085, 0.072);
        previewDotB.scale.setScalar(rB);
        previewRingB.scale.setScalar(rB);
        previewRingB.quaternion.copy(camera.quaternion);

        const distMid = Math.max(0.7, camPos.distanceTo(previewMid));
        const tubeR = THREE.MathUtils.clamp(distMid * 0.0025, 0.0032, 0.026);
        positionTubeBetween(previewTube, previewLineA, previewLineB, tubeR);

        const spriteH = THREE.MathUtils.clamp(distMid * 0.056, 0.12, 0.56);
        previewSprite.scale.set(spriteH * previewBadge.aspect, spriteH, 1);
      }
    }

    for (let i = 0; i < completedVisuals.length; i++) {
      const vis = completedVisuals[i];
      const distA = Math.max(0.6, camPos.distanceTo(vis.lineA));
      const rA = THREE.MathUtils.clamp(distA * 0.0062, 0.0075, 0.066);
      vis.dotA.scale.setScalar(rA);
      vis.ringA.scale.setScalar(rA);
      vis.ringA.quaternion.copy(camera.quaternion);

      const distB = Math.max(0.6, camPos.distanceTo(vis.lineB));
      const rB = THREE.MathUtils.clamp(distB * 0.0062, 0.0075, 0.066);
      vis.dotB.scale.setScalar(rB);
      vis.ringB.scale.setScalar(rB);
      vis.ringB.quaternion.copy(camera.quaternion);

      const distMid = Math.max(0.7, camPos.distanceTo(vis.mid));
      const tubeR = THREE.MathUtils.clamp(distMid * 0.0022, 0.0028, 0.023);
      positionTubeBetween(vis.tube, vis.lineA, vis.lineB, tubeR);

      const spriteH = THREE.MathUtils.clamp(distMid * 0.052, 0.11, 0.52);
      vis.sprite.scale.set(spriteH * vis.aspect, spriteH, 1);
    }
  };

  const updatePreviewVisual = (camera: THREE.Camera) => {
    if (!startPoint) {
      previewGroup.visible = false;
      return;
    }

    previewGroup.visible = true;
    const accentHex =
      previewAxisLock === 'y'
        ? '#7fd4ee'
        : previewAxisLock === 'x' || previewAxisLock === 'z'
          ? '#8be2b8'
          : '#f2ce7e';
    const tubeColorHex =
      previewAxisLock === 'y'
        ? 0x7fd4ee
        : previewAxisLock === 'x' || previewAxisLock === 'z'
          ? 0x8be2b8
          : 0xf5d68e;
    previewTubeMat.color.setHex(tubeColorHex);
    previewWitnessMat.color.setHex(tubeColorHex);

    if (!previewEndPoint) {
      previewLineA.copy(startPoint);
      previewDotA.position.copy(previewLineA);
      previewRingA.position.copy(previewLineA);
      previewDotA.visible = true;
      previewRingA.visible = true;
      previewDotB.visible = false;
      previewRingB.visible = false;
      previewTube.visible = false;
      previewHair.visible = false;
      previewWitness.visible = false;
      previewSprite.visible = false;
      syncScales(camera);
      return;
    }

    const metrics = computeDisplayEndpoints(
      startPoint,
      previewEndPoint,
      previewMode,
      previewLineA,
      previewLineB
    );
    previewDistanceM = metrics.distanceM;
    previewHorizontalM = metrics.horizontalM;
    previewVerticalM = metrics.verticalM;

    previewDotA.position.copy(previewLineA);
    previewRingA.position.copy(previewLineA);
    previewDotA.visible = true;
    previewRingA.visible = true;

    if (metrics.distanceM < 0.002) {
      previewDotB.visible = false;
      previewRingB.visible = false;
      previewTube.visible = false;
      previewHair.visible = false;
      previewWitness.visible = false;
      previewSprite.visible = false;
      syncScales(camera);
      return;
    }

    previewDotB.position.copy(previewLineB);
    previewRingB.position.copy(previewLineB);
    previewDotB.visible = true;
    previewRingB.visible = true;

    previewHairPos[0] = previewLineA.x;
    previewHairPos[1] = previewLineA.y;
    previewHairPos[2] = previewLineA.z;
    previewHairPos[3] = previewLineB.x;
    previewHairPos[4] = previewLineB.y;
    previewHairPos[5] = previewLineB.z;
    (previewHairGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    previewHair.visible = true;

    // Witness drop lines when horizontal projection lifts above start/end surface height
    const dropA = Math.abs(previewLineA.y - startPoint.y);
    const dropB = Math.abs(previewLineB.y - previewEndPoint.y);
    if (previewMode === 'horizontal' && (dropA > 0.06 || dropB > 0.06)) {
      previewWitnessPos[0] = startPoint.x;
      previewWitnessPos[1] = startPoint.y;
      previewWitnessPos[2] = startPoint.z;
      previewWitnessPos[3] = previewLineA.x;
      previewWitnessPos[4] = previewLineA.y;
      previewWitnessPos[5] = previewLineA.z;
      previewWitnessPos[6] = previewEndPoint.x;
      previewWitnessPos[7] = previewEndPoint.y;
      previewWitnessPos[8] = previewEndPoint.z;
      previewWitnessPos[9] = previewLineB.x;
      previewWitnessPos[10] = previewLineB.y;
      previewWitnessPos[11] = previewLineB.z;
      (previewWitnessGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      previewWitness.visible = true;
    } else {
      previewWitness.visible = false;
    }

    previewMid.addVectors(previewLineA, previewLineB).multiplyScalar(0.5);
    const camDist = Math.max(0.7, camera.position.distanceTo(previewMid));
    const liftY = THREE.MathUtils.clamp(camDist * 0.036, 0.075, 0.36);
    previewSprite.position.set(previewMid.x, previewMid.y + liftY, previewMid.z);
    previewSprite.visible = true;

    const primary = formatMeasureDistancePrimary(metrics.distanceM);
    const secondary = formatMeasureDistanceSecondary(
      metrics.distanceM,
      metrics.horizontalM,
      metrics.verticalM,
      previewMode,
      previewAxisLock
    );
    const badgeKey = `${primary}|${secondary}|${accentHex}`;
    if (badgeKey !== lastPreviewBadgeKey) {
      lastPreviewBadgeKey = badgeKey;
      drawMeasureBadge(previewBadge.canvas, primary, secondary, accentHex);
      previewBadge.texture.needsUpdate = true;
    }

    syncScales(camera);
  };

  const disposeCompletedVisual = (vis: CompletedVisual) => {
    completedGroup.remove(vis.group);
    vis.hairlineGeo.dispose();
    vis.witnessGeo.dispose();
    vis.spriteMat.dispose();
    vis.texture.dispose();
  };

  const addCompletedLine = (
    start: THREE.Vector3,
    end: THREE.Vector3,
    mode: MeasureProjectionMode,
    axisLock: MeasureAxisLock,
    camera: THREE.Camera
  ) => {
    if (completedVisuals.length >= MAX_COMPLETED_LINES) {
      const oldest = completedVisuals.shift();
      if (oldest) disposeCompletedVisual(oldest);
    }

    const lineA = new THREE.Vector3();
    const lineB = new THREE.Vector3();
    const metrics = computeDisplayEndpoints(start, end, mode, lineA, lineB);
    if (metrics.distanceM < 0.005) return;

    const record: MeasureLineRecord = {
      id: nextLineId++,
      start: start.clone(),
      end: end.clone(),
      mode,
      distanceM: metrics.distanceM,
      horizontalM: metrics.horizontalM,
      verticalM: metrics.verticalM,
    };

    const itemGroup = new THREE.Group();
    itemGroup.userData.ignoreRaycast = true;

    const tube = new THREE.Mesh(unitCylGeo, lockedTubeMat);
    tube.renderOrder = 60;
    tube.frustumCulled = false;

    const hairlineGeo = new THREE.BufferGeometry();
    hairlineGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [lineA.x, lineA.y, lineA.z, lineB.x, lineB.y, lineB.z],
        3
      )
    );
    const hairline = new THREE.Line(hairlineGeo, lockedHairMat);
    hairline.renderOrder = 61;
    hairline.frustumCulled = false;

    const witnessGeo = new THREE.BufferGeometry();
    const dropA = Math.abs(lineA.y - start.y);
    const dropB = Math.abs(lineB.y - end.y);
    const hasWitness = mode === 'horizontal' && (dropA > 0.06 || dropB > 0.06);
    witnessGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          start.x, start.y, start.z, lineA.x, lineA.y, lineA.z,
          end.x, end.y, end.z, lineB.x, lineB.y, lineB.z,
        ],
        3
      )
    );
    const witnessLines = new THREE.LineSegments(witnessGeo, lockedWitnessMat);
    witnessLines.renderOrder = 59;
    witnessLines.frustumCulled = false;
    witnessLines.visible = hasWitness;

    const dotA = new THREE.Mesh(unitSphereGeo, dotMat);
    dotA.position.copy(lineA);
    dotA.renderOrder = 62;
    const ringA = new THREE.Mesh(unitRingGeo, dotRingMat);
    ringA.position.copy(lineA);
    ringA.renderOrder = 61;

    const dotB = new THREE.Mesh(unitSphereGeo, dotMat);
    dotB.position.copy(lineB);
    dotB.renderOrder = 62;
    const ringB = new THREE.Mesh(unitRingGeo, dotRingMat);
    ringB.position.copy(lineB);
    ringB.renderOrder = 61;

    const primary = formatMeasureDistancePrimary(metrics.distanceM);
    const secondary = formatMeasureDistanceSecondary(
      metrics.distanceM,
      metrics.horizontalM,
      metrics.verticalM,
      mode,
      axisLock
    );
    const badge = createBadgeTexture(primary, secondary, '#e6bf6e', anisotropy);
    const spriteMat = new THREE.SpriteMaterial({
      map: badge.texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.renderOrder = 67;

    const mid = new THREE.Vector3().addVectors(lineA, lineB).multiplyScalar(0.5);
    const camDist = Math.max(0.7, camera.position.distanceTo(mid));
    const liftY = THREE.MathUtils.clamp(camDist * 0.032, 0.07, 0.34);
    sprite.position.set(mid.x, mid.y + liftY, mid.z);

    itemGroup.add(tube, hairline, witnessLines, dotA, ringA, dotB, ringB, sprite);
    completedGroup.add(itemGroup);

    completedVisuals.push({
      record,
      group: itemGroup,
      tube,
      hairline,
      hairlineGeo,
      witnessLines,
      witnessGeo,
      dotA,
      dotB,
      ringA,
      ringB,
      sprite,
      spriteMat,
      texture: badge.texture,
      aspect: badge.aspect,
      lineA,
      lineB,
      mid,
      length: metrics.distanceM,
    });
  };

  const pickSurfaceFromNdc = (
    ndc: THREE.Vector2,
    camera: THREE.Camera,
    scene: THREE.Scene,
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  ): MeasureSurfaceHit | null => {
    _raycaster.setFromCamera(ndc, camera);
    const hits = _raycaster.intersectObjects(scene.children, true);

    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (!isObjectChainVisible(h.object)) continue;
      if (hasIgnoredAncestor(h.object)) continue;
      if (isInvisibleGlassOrHelper(h.object)) continue;
      if (h.distance < 0.08) continue;

      if (h.face) {
        _normalMatrix.getNormalMatrix(h.object.matrixWorld);
        _worldNormal.copy(h.face.normal).applyMatrix3(_normalMatrix).normalize();
        if (_worldNormal.dot(_raycaster.ray.direction) > 0) {
          _worldNormal.negate();
        }
      } else {
        _worldNormal.set(0, 1, 0);
      }

      return {
        point: h.point.clone(),
        normal: _worldNormal.clone(),
      };
    }

    // Fallback to floor plane inside apartment footprint + balcony margin
    if (_raycaster.ray.intersectPlane(_floorPlane, _planeHit)) {
      const pad = 2.4;
      if (
        _planeHit.x >= bounds.minX - pad &&
        _planeHit.x <= bounds.maxX + pad &&
        _planeHit.z >= bounds.minZ - pad &&
        _planeHit.z <= bounds.maxZ + pad
      ) {
        return {
          point: _planeHit.clone(),
          normal: new THREE.Vector3(0, 1, 0),
        };
      }
    }

    return null;
  };

  const updateReticle = (hit: MeasureSurfaceHit | null, posOverride?: THREE.Vector3) => {
    if (!hit) {
      reticleGroup.visible = false;
      return;
    }
    const pos = posOverride ?? hit.point;
    reticleNormal.copy(hit.normal);
    if (reticleNormal.lengthSq() < 1e-4) reticleNormal.set(0, 1, 0);
    reticleNormal.normalize();

    reticleWorldPos.copy(pos).addScaledVector(reticleNormal, 0.008);
    reticleGroup.position.copy(reticleWorldPos);
    _quat.setFromUnitVectors(zAxis, reticleNormal);
    reticleGroup.quaternion.copy(_quat);
    reticleGroup.visible = true;
  };

  const updateHover = (
    hit: MeasureSurfaceHit | null,
    mode: MeasureProjectionMode,
    shiftHeld: boolean,
    camera: THREE.Camera
  ): MeasureSummary => {
    previewMode = mode;
    if (!hit) {
      reticleGroup.visible = false;
      previewEndPoint = null;
      previewAxisLock = 'none';
      previewDistanceM = 0;
      updatePreviewVisual(camera);
      return buildSummary();
    }

    if (startPoint) {
      previewAxisLock = applyAxisSnap(startPoint, hit.point, mode, shiftHeld, _snappedB);
      previewEndPoint = _snappedB.clone();
      updateReticle(hit, previewEndPoint);
      updatePreviewVisual(camera);
    } else {
      previewAxisLock = 'none';
      previewEndPoint = null;
      updateReticle(hit);
      syncScales(camera);
    }

    return buildSummary();
  };

  const handleClick = (
    hit: MeasureSurfaceHit | null,
    mode: MeasureProjectionMode,
    shiftHeld: boolean,
    camera: THREE.Camera
  ): MeasureSummary => {
    if (!hit) return buildSummary();
    previewMode = mode;

    if (!startPoint) {
      startPoint = hit.point.clone();
      previewEndPoint = null;
      previewDistanceM = 0;
      previewAxisLock = 'none';
      updateReticle(hit);
      updatePreviewVisual(camera);
      return buildSummary();
    }

    const lock = applyAxisSnap(startPoint, hit.point, mode, shiftHeld, _snappedB);
    const metrics = computeDisplayEndpoints(startPoint, _snappedB, mode, _lineA, _lineB);
    if (metrics.distanceM < 0.01) {
      // Clicking practically on top of point A cancels point A cleanly
      startPoint = null;
      previewEndPoint = null;
      previewDistanceM = 0;
      previewAxisLock = 'none';
      updatePreviewVisual(camera);
      return buildSummary();
    }

    addCompletedLine(startPoint, _snappedB, mode, lock, camera);
    startPoint = null;
    previewEndPoint = null;
    previewDistanceM = 0;
    previewAxisLock = 'none';
    updatePreviewVisual(camera);
    syncScales(camera);
    return buildSummary();
  };

  const cancelActivePoint = (): MeasureSummary => {
    startPoint = null;
    previewEndPoint = null;
    previewDistanceM = 0;
    previewAxisLock = 'none';
    previewGroup.visible = false;
    return buildSummary();
  };

  const removeLastCompleted = (): MeasureSummary => {
    const last = completedVisuals.pop();
    if (last) disposeCompletedVisual(last);
    return buildSummary();
  };

  const clearAll = (): MeasureSummary => {
    startPoint = null;
    previewEndPoint = null;
    previewDistanceM = 0;
    previewAxisLock = 'none';
    previewGroup.visible = false;
    reticleGroup.visible = false;
    while (completedVisuals.length > 0) {
      const vis = completedVisuals.pop();
      if (vis) disposeCompletedVisual(vis);
    }
    return buildSummary();
  };

  const hideReticle = () => {
    reticleGroup.visible = false;
  };

  const updateFrame = (camera: THREE.Camera) => {
    if (!reticleGroup.visible && !previewGroup.visible && completedVisuals.length === 0) {
      return;
    }
    syncScales(camera);
  };

  const dispose = () => {
    clearAll();
    group.parent?.remove(group);
    unitCylGeo.dispose();
    unitSphereGeo.dispose();
    unitRingGeo.dispose();
    reticleCrossGeo.dispose();
    previewHairGeo.dispose();
    previewWitnessGeo.dispose();
    previewTubeMat.dispose();
    previewHairMat.dispose();
    previewWitnessMat.dispose();
    lockedTubeMat.dispose();
    lockedHairMat.dispose();
    lockedWitnessMat.dispose();
    dotMat.dispose();
    dotRingMat.dispose();
    reticleDotMat.dispose();
    reticleRingMat.dispose();
    reticleCrossMat.dispose();
    previewSpriteMat.dispose();
    previewBadge.texture.dispose();
  };

  return {
    group,
    pickSurfaceFromNdc,
    updateHover,
    handleClick,
    cancelActivePoint,
    removeLastCompleted,
    clearAll,
    hideReticle,
    updateFrame,
    getSummary: buildSummary,
    dispose,
  };
}
