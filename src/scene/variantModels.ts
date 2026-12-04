import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  CustomPartSpec,
  inferShapeSpecForVariant,
  ObjectVariantSpec,
  VariantMaterialBundle,
  VariantShapeSpec,
} from './objectCatalog';
import { disposeGlbModelGroup } from './glbModelLoader';

export interface EditableSlotPlacement {
  /** Rotation around Y in parent-local space so model's +Z front faces into the room */
  facingYaw: number;
  /** Keep back edge flush to the original object's wall side when depth changes */
  backAnchor: boolean;
  /** Preserve elevated Y floor offset (for wall-hung cabinets/consoles/mirrors/pendants) unless the variant has floor legs */
  elevatedByDefault?: boolean;
  /** Object hangs from ceiling (preserve top Y instead of floor Y) */
  ceilingAnchored?: boolean;
}

/**
 * Exact canonical facing & wall-anchoring metadata for every editable object slot in the apartment.
 * Local procedural models are built with width along X, height along +Y (grounded at y=0),
 * depth along Z, and primary front facing +Z.
 */
const SLOT_PLACEMENT_MAP: Record<string, EditableSlotPlacement> = {
  // Storage & cabinets
  living_console: { facingYaw: 0, backAnchor: true },
  bedroom_dresser: { facingYaw: 0, backAnchor: true },
  closet_wardrobe: { facingYaw: 0, backAnchor: true },
  entry_wardrobe: { facingYaw: Math.PI / 2, backAnchor: true },
  entry_console: { facingYaw: 0, backAnchor: true, elevatedByDefault: true },
  tv_console: { facingYaw: Math.PI / 2, backAnchor: true, elevatedByDefault: true },
  nightstand_l: { facingYaw: Math.PI, backAnchor: true },
  nightstand_r: { facingYaw: Math.PI, backAnchor: true },
  bath_cabinet: { facingYaw: -Math.PI / 2, backAnchor: true, elevatedByDefault: true },

  // Tables
  coffee_table: { facingYaw: -Math.PI / 2, backAnchor: false },
  dining_table: { facingYaw: 0, backAnchor: false },
  study_desk: { facingYaw: 0, backAnchor: true },

  // Chairs & pouf (dining_chair_* & desk_chair already carry group rotation.y)
  dining_chair_1: { facingYaw: 0, backAnchor: false },
  dining_chair_2: { facingYaw: 0, backAnchor: false },
  dining_chair_3: { facingYaw: 0, backAnchor: false },
  dining_chair_4: { facingYaw: 0, backAnchor: false },
  desk_chair: { facingYaw: 0, backAnchor: false },
  entry_pouf: { facingYaw: 0, backAnchor: false },

  // Sofa & Bed
  sofa_main: { facingYaw: -Math.PI / 2, backAnchor: true },
  bed_main: { facingYaw: Math.PI, backAnchor: true },

  // Lighting
  floor_lamp: { facingYaw: -Math.PI / 2, backAnchor: false },
  dining_pendant: { facingYaw: 0, backAnchor: false, ceilingAnchored: true },
  bed_sconce_l: { facingYaw: Math.PI, backAnchor: true, elevatedByDefault: true },
  bed_sconce_r: { facingYaw: Math.PI, backAnchor: true, elevatedByDefault: true },

  // Wall art & mirror
  living_art_l: { facingYaw: 0, backAnchor: true, elevatedByDefault: true },
  living_art_r: { facingYaw: 0, backAnchor: true, elevatedByDefault: true },
  bedroom_art: { facingYaw: 0, backAnchor: true, elevatedByDefault: true },
  entry_mirror: { facingYaw: 0, backAnchor: true, elevatedByDefault: true },
};

export function getSlotPlacement(objectId: string): EditableSlotPlacement {
  return SLOT_PLACEMENT_MAP[objectId] ?? { facingYaw: 0, backAnchor: false };
}

/**
 * Determines whether a given object + variant should construct a true procedural 3D replacement mesh
 * (instead of only re-skinning the existing geometry's materials).
 */
export function shouldUseProceduralModel(
  objectId: string,
  spec: ObjectVariantSpec
): boolean {
  if (spec.isCustom && Array.isArray(spec.parts) && spec.parts.length >= 2) {
    return true;
  }

  // Built-in sofa/bed/kitchen/media/bath assemblies keep their bespoke apartment geometry unless
  // this is a custom uploaded item with explicit 3D procedural geometry.
  if (
    spec.type === 'storage' ||
    spec.type === 'table' ||
    spec.type === 'chair' ||
    spec.type === 'mirror'
  ) {
    // Keep bath_cabinet wall-fit geometry unless replaced with an explicit/custom cabinet design
    if (objectId === 'bath_cabinet' && !spec.isCustom && !spec.shape) return false;
    return inferShapeSpecForVariant(spec) !== null;
  }

  if (spec.isCustom && (spec.type === 'sofa' || spec.type === 'bed' || spec.type === 'lighting' || spec.type === 'art')) {
    return inferShapeSpecForVariant(spec) !== null;
  }

  if (
    spec.isCustom &&
    (spec.type === 'bath_fixtures' || spec.type === 'kitchen' || spec.type === 'media_decor' || spec.type === 'decor')
  ) {
    return true;
  }

  return false;
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  castShadow = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.004, w), Math.max(0.004, h), Math.max(0.004, d)),
    mat
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCyl(
  parent: THREE.Object3D,
  rTop: number,
  rBot: number,
  h: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  segs = 18,
  castShadow = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(
      Math.max(0.003, rTop),
      Math.max(0.003, rBot),
      Math.max(0.004, h),
      segs
    ),
    mat
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Applies uniform world-meter box-projected UVs so soft upholstered cushions and extruded bolsters
 * share identical fabric weave density without stretching on narrow edges.
 */
function applyBoxMeterUVs(geo: THREE.BufferGeometry, uvScale = 0.85): void {
  const pos = geo.attributes.position;
  if (!pos) return;
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const norm = geo.attributes.normal;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    if (ny >= nx && ny >= nz) {
      uvs[i * 2] = x * uvScale;
      uvs[i * 2 + 1] = z * uvScale;
    } else if (nx >= nz) {
      uvs[i * 2] = z * uvScale;
      uvs[i * 2 + 1] = y * uvScale;
    } else {
      uvs[i * 2] = x * uvScale;
      uvs[i * 2 + 1] = y * uvScale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

function addRoundedBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  radius: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  segments = 4,
  castShadow = true
): THREE.Mesh {
  const cw = Math.max(0.01, w);
  const ch = Math.max(0.01, h);
  const cd = Math.max(0.01, d);
  const r = Math.max(0.002, Math.min(radius, cw * 0.44, ch * 0.44, cd * 0.44));
  const geo = new RoundedBoxGeometry(cw, ch, cd, segments, r);
  applyBoxMeterUVs(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

interface SoftProfileExtrudeOptions {
  rBotLeft: number;
  rBotRight: number;
  rTopLeft: number;
  rTopRight: number;
  bevelSize: number;
  bevelThickness: number;
  topTaper?: number;
  crown?: number;
  bevelSegments?: number;
  curveSegments?: number;
}

/**
 * Builds a plush, pillowy extruded 3D cushion/bolster with independent corner radii, gentle
 * upper fullness/taper, subtle top crown arch, smooth bevels, and uniform world-meter UVs.
 * Profile lies in XY (width × height) and extrudes along Z (depth), centered at origin.
 */
function createSoftProfileExtrudeGeometry(
  w: number,
  h: number,
  depth: number,
  opts: SoftProfileExtrudeOptions
): THREE.BufferGeometry {
  const cw = Math.max(0.04, w);
  const ch = Math.max(0.04, h);
  const cd = Math.max(0.03, depth);

  const bevelS = Math.max(0.004, Math.min(opts.bevelSize, cw * 0.24, ch * 0.24));
  const bevelT = Math.max(0.004, Math.min(opts.bevelThickness, cd * 0.34));
  const sw = Math.max(0.02, cw - bevelS * 2);
  const sh = Math.max(0.02, ch - bevelS * 2);
  const ed = Math.max(0.008, cd - bevelT * 2);

  const hx = sw * 0.5;
  const hy = sh * 0.5;
  const taper = Math.max(0, Math.min(opts.topTaper ?? 0, sw * 0.14));
  const topW = Math.max(0.016, sw - taper * 2);
  const crown = Math.max(0, Math.min(opts.crown ?? 0, sh * 0.12));

  let rBL = Math.max(0.004, Math.min(opts.rBotLeft, sw * 0.44, sh * 0.44));
  let rBR = Math.max(0.004, Math.min(opts.rBotRight, sw * 0.44, sh * 0.44));
  if (rBL + rBR > sw - 0.006) {
    const k = (sw - 0.006) / (rBL + rBR);
    rBL *= k;
    rBR *= k;
  }

  let rTL = Math.max(0.004, Math.min(opts.rTopLeft, topW * 0.46, sh - rBL - 0.008));
  let rTR = Math.max(0.004, Math.min(opts.rTopRight, topW * 0.46, sh - rBR - 0.008));
  if (rTL + rTR > topW - 0.006) {
    const k = (topW - 0.006) / (rTL + rTR);
    rTL *= k;
    rTR *= k;
  }

  const shape = new THREE.Shape();
  shape.moveTo(-hx + rBL, -hy);
  shape.lineTo(hx - rBR, -hy);
  shape.quadraticCurveTo(hx, -hy, hx, -hy + rBR);

  // Right flank rising smoothly with gentle pillow fullness
  shape.quadraticCurveTo(hx + (taper > 0 ? taper * 0.3 : 0), 0, hx - taper, hy - rTR);
  shape.quadraticCurveTo(hx - taper, hy, hx - taper - rTR, hy);

  // Gently crowned top surface
  if (crown > 0.001) {
    shape.quadraticCurveTo(0, hy + crown, -hx + taper + rTL, hy);
  } else {
    shape.lineTo(-hx + taper + rTL, hy);
  }

  shape.quadraticCurveTo(-hx + taper, hy, -hx + taper, hy - rTL);
  // Left flank descending smoothly back to bottom-left
  shape.quadraticCurveTo(-hx - (taper > 0 ? taper * 0.3 : 0), 0, -hx, -hy + rBL);
  shape.quadraticCurveTo(-hx, -hy, -hx + rBL, -hy);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: ed,
    bevelEnabled: true,
    bevelSize: bevelS,
    bevelThickness: bevelT,
    bevelSegments: opts.bevelSegments ?? 5,
    curveSegments: opts.curveSegments ?? 12,
    steps: 1,
  });
  geo.center();
  geo.computeVertexNormals();
  applyBoxMeterUVs(geo);
  return geo;
}

function hasColorContrast(hexA?: string, hexB?: string): boolean {
  if (!hexA || !hexB) return false;
  const ca = new THREE.Color(hexA);
  const cb = new THREE.Color(hexB);
  const dr = ca.r - cb.r;
  const dg = ca.g - cb.g;
  const db = ca.b - cb.b;
  return Math.sqrt(dr * dr + dg * dg + db * db) > 0.16;
}

function createGlassMat(bundle: VariantMaterialBundle): THREE.Material {
  if (bundle.glass) return bundle.glass;
  return new THREE.MeshStandardMaterial({
    color: 0x353c3a,
    roughness: 0.08,
    metalness: 0.14,
    transparent: true,
    opacity: 0.34,
    envMapIntensity: 1.2,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function buildLegs(
  g: THREE.Group,
  w: number,
  d: number,
  legH: number,
  legStyle: VariantShapeSpec['legStyle'],
  mat: THREE.Material,
  cols = 2,
  allowCenterLegs = true
): void {
  if (legStyle === 'floating' || legH <= 0.01) return;

  if (legStyle === 'plinth') {
    addBox(g, Math.max(0.06, w - 0.06), legH, Math.max(0.06, d - 0.06), 0, legH * 0.5, 0, mat);
    return;
  }

  const isTapered = legStyle === 'tapered';
  const insetX = isTapered ? Math.min(0.065, w * 0.14) : Math.min(0.016, w * 0.04);
  const insetZ = isTapered ? Math.min(0.055, d * 0.18) : Math.min(0.024, d * 0.08);
  const lx = Math.max(0.04, w * 0.5 - insetX);
  const lz = Math.max(0.04, d * 0.5 - insetZ);

  if (legStyle === 'sled') {
    const bar = 0.02;
    for (const sx of [-lx, lx]) {
      addBox(g, bar, bar, Math.max(0.08, lz * 2 + bar), sx, bar * 0.5, 0, mat);
      addBox(g, bar, legH, bar, sx, legH * 0.5, -lz, mat);
      addBox(g, bar, legH, bar, sx, legH * 0.5, lz, mat);
    }
    // Full-width top perimeter rail directly under carcass
    addBox(g, lx * 2 + bar, bar * 0.85, bar, 0, legH - bar * 0.42, lz, mat);
    addBox(g, lx * 2 + bar, bar * 0.85, bar, 0, legH - bar * 0.42, -lz, mat);
    // Intermediate support legs on wide cabinets (>= 1.35 m) when allowed
    if (allowCenterLegs && w >= 1.35) {
      const midXs = cols >= 4 ? [-w * 0.24, w * 0.24] : [0];
      for (const mx of midXs) {
        addBox(g, bar, legH, bar, mx, legH * 0.5, lz, mat);
        addBox(g, bar, legH, bar, mx, legH * 0.5, -lz, mat);
      }
    }
    return;
  }

  // Straight or tapered corner legs + intermediate support legs for wide cabinets
  const legXs: number[] = [-lx, lx];
  if (allowCenterLegs && !isTapered && w >= 1.35) {
    if (cols >= 4) {
      legXs.push(-w * 0.245, w * 0.245);
    } else {
      legXs.push(0);
    }
  }

  for (const sx of legXs) {
    for (const sz of [-lz, lz]) {
      if (isTapered) {
        const leg = addCyl(g, 0.018, 0.01, legH, sx, legH * 0.5, sz, mat, 12);
        leg.rotation.z = sx > 0 ? 0.06 : -0.06;
        leg.rotation.x = sz > 0 ? -0.04 : 0.04;
      } else {
        addBox(g, 0.022, legH, 0.022, sx, legH * 0.5, sz, mat);
      }
    }
  }

  // Sleek metal perimeter underframe apron rail directly under cabinet body
  if (!isTapered && legH >= 0.06) {
    const railH = 0.016;
    const railY = legH - railH * 0.5;
    addBox(g, lx * 2 + 0.022, railH, 0.02, 0, railY, lz, mat);
    addBox(g, lx * 2 + 0.022, railH, 0.02, 0, railY, -lz, mat);
    addBox(g, 0.02, railH, lz * 2, -lx, railY, 0, mat);
    addBox(g, 0.02, railH, lz * 2, lx, railY, 0, mat);
  }
}

function addHandle(
  g: THREE.Group,
  x: number,
  y: number,
  zFront: number,
  style: VariantShapeSpec['handleStyle'],
  mat: THREE.Material
): void {
  if (style === 'none') return;
  if (style === 'knob') {
    const knob = addCyl(g, 0.011, 0.009, 0.022, x, y, zFront + 0.011, mat, 12, false);
    knob.rotation.x = Math.PI / 2;
  } else if (style === 'horizontal_bar') {
    addBox(g, 0.13, 0.011, 0.016, x, y, zFront + 0.009, mat, false);
  } else if (style === 'edge_pull') {
    // Crisp flush top-edge lip tab pull mounted at top edge of door/drawer
    addBox(g, 0.095, 0.017, 0.018, x, y, zFront + 0.004, mat, false);
  } else {
    // vertical_bar
    addBox(g, 0.011, 0.15, 0.016, x, y, zFront + 0.009, mat, false);
  }
}

function createShadedInteriorMat(
  bundle: VariantMaterialBundle,
  useSecondary: boolean
): THREE.MeshStandardMaterial {
  const baseColor = (useSecondary ? bundle.secondary : bundle.primaryFlat).color.clone();
  baseColor.multiplyScalar(0.52);
  return new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.18,
  });
}

function createDarkRevealMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x161918,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.12,
  });
}

/**
 * Builds crisp 3D storage furniture: mixed-bay TV credenzas & sideboards (doors + open shelves + drawers),
 * vitrine cabinets with glass doors & shelves, fluted sideboards, chests of drawers, open shelving,
 * tall wardrobes, and floating consoles.
 */
function buildStorageModel(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  shape: VariantShapeSpec,
  bundle: VariantMaterialBundle,
  ownedMaterials: THREE.Material[]
): void {
  const legH =
    shape.legStyle === 'floating'
      ? 0
      : THREE.MathUtils.clamp(shape.legHeightM || 0.12, 0.04, Math.min(0.28, h * 0.34));
  const bodyH = Math.max(0.16, h - legH);
  const bodyY0 = legH;
  const wallT = 0.018;
  const topT = shape.hasTopContrast ? 0.024 : 0.018;
  const frontZ = d * 0.5;

  const bays =
    Array.isArray(shape.bays) && shape.bays.length >= 1 && shape.bays.length <= 4
      ? shape.bays
      : null;
  const cols = bays ? bays.length : Math.max(1, Math.min(4, Math.round(shape.columns || 2)));
  const rows = Math.max(1, Math.min(4, Math.round(shape.rows || 2)));

  const bodyMat = bundle.primary;
  const contrastMat = shape.hasTopContrast ? bundle.secondary : bundle.primary;
  const metalMat = bundle.metal;

  const hasOpenOrGlassBay = bays
    ? bays.some((b) => b !== 'door' && b !== 'drawers')
    : shape.silhouette === 'vitrine_cabinet' || shape.silhouette === 'open_shelving';

  // Deep shaded cavity material so open shelving & vitrine interiors show crisp architectural depth
  const shadedBackMat = createShadedInteriorMat(bundle, shape.silhouette === 'vitrine_cabinet');
  const revealMat = createDarkRevealMat();
  ownedMaterials.push(shadedBackMat, revealMat);

  buildLegs(g, w, d, legH, shape.legStyle, metalMat, cols);

  // Outer architectural carcass: flush left/right sides (ending cleanly under top slab to prevent Z-fighting), bottom panel, and top panel
  const topOverhang = shape.hasTopContrast ? 0.008 : 0.0;
  const sideH = Math.max(0.08, bodyH - topT);
  addBox(g, wallT, sideH, d, -w * 0.5 + wallT * 0.5, bodyY0 + sideH * 0.5, 0, bodyMat);
  addBox(g, wallT, sideH, d, w * 0.5 - wallT * 0.5, bodyY0 + sideH * 0.5, 0, bodyMat);
  addBox(g, w - wallT * 2, wallT, d, 0, bodyY0 + wallT * 0.5, 0, bodyMat);
  addBox(
    g,
    w + topOverhang,
    topT,
    d + topOverhang,
    0,
    bodyY0 + bodyH - topT * 0.5,
    0,
    contrastMat
  );

  const innerW = Math.max(0.12, w - wallT * 2);
  const innerH = Math.max(0.12, bodyH - wallT - topT);
  const innerY0 = bodyY0 + wallT;
  const carcassD = Math.max(0.08, d - 0.022);
  const carcassCz = -0.011;
  const backInset = Math.min(0.034, d * 0.14);

  // Recessed interior back panel (clears wall-hung art frames and creates realistic cavity depth)
  addBox(
    g,
    innerW + 0.004,
    innerH + 0.004,
    0.016,
    0,
    innerY0 + innerH * 0.5,
    -d * 0.5 + backInset,
    hasOpenOrGlassBay ? shadedBackMat : revealMat,
    false
  );

  const glassFrameMat =
    shape.glassFrameStyle === 'metal'
      ? metalMat
      : shape.glassFrameStyle === 'secondary'
        ? bundle.secondary
        : bodyMat;
  const upperRatio = THREE.MathUtils.clamp(shape.upperSectionRatio ?? 0.42, 0.25, 0.75);

  // Helper: place handle cleanly on any solid door (edge_pull ALWAYS sits flush at the very top edge!)
  const placeDoorHandle = (
    cx: number,
    cy: number,
    dw: number,
    dh: number,
    doorZFront: number,
    handleSide: number,
    style: VariantShapeSpec['handleStyle'],
    isTallWardrobe = false
  ) => {
    if (style === 'none') return;
    if (style === 'edge_pull') {
      addHandle(g, cx, cy + dh * 0.5 - 0.009, doorZFront, 'edge_pull', metalMat);
      return;
    }
    if (style === 'horizontal_bar') {
      addHandle(g, cx, cy + dh * 0.5 - 0.042, doorZFront, 'horizontal_bar', metalMat);
      return;
    }
    const hx = cx + handleSide * (dw * 0.5 - 0.036);
    const hy = isTallWardrobe ? Math.min(bodyY0 + 1.12, cy) : cy + dh * 0.14;
    addHandle(g, hx, hy, doorZFront, style, metalMat);
  };

  // Helper: framed glass door (respects glassFrameStyle and avoids duplicate edge_pull collisions)
  const addGlassDoor = (
    cx: number,
    cy: number,
    dw: number,
    dh: number,
    doorZFront: number,
    handleSide: number,
    glassMat: THREE.Material,
    isUpperSplit = false
  ) => {
    const frameW = Math.min(0.034, dw * 0.115);
    const doorT = 0.018;
    const dz = doorZFront - doorT * 0.5;
    addBox(g, dw, frameW, doorT, cx, cy + dh * 0.5 - frameW * 0.5, dz, glassFrameMat);
    addBox(g, dw, frameW, doorT, cx, cy - dh * 0.5 + frameW * 0.5, dz, glassFrameMat);
    addBox(g, frameW, dh - frameW * 2, doorT, cx - dw * 0.5 + frameW * 0.5, cy, dz, glassFrameMat);
    addBox(g, frameW, dh - frameW * 2, doorT, cx + dw * 0.5 - frameW * 0.5, cy, dz, glassFrameMat);
    addBox(
      g,
      Math.max(0.04, dw - frameW * 1.92),
      Math.max(0.04, dh - frameW * 1.92),
      0.006,
      cx,
      cy,
      dz - 0.002,
      glassMat,
      false
    );

    if (isUpperSplit && (shape.handleStyle === 'edge_pull' || shape.handleStyle === 'none')) {
      // Sleek vertical inner-stile pull on upper vitrine doors so it never collides with lower door's top edge_pull
      const hx = cx + handleSide * (dw * 0.5 - frameW * 0.5);
      const barH = Math.min(0.14, Math.max(0.075, dh * 0.3));
      addBox(g, 0.012, barH, 0.018, hx, cy, doorZFront + 0.006, metalMat, false);
      return;
    }

    const hStyle = shape.handleStyle === 'none' ? 'vertical_bar' : shape.handleStyle;
    if (hStyle === 'edge_pull') {
      addHandle(g, cx, cy + dh * 0.5 - 0.009, doorZFront, 'edge_pull', metalMat);
    } else {
      addHandle(
        g,
        cx + handleSide * (dw * 0.5 - frameW * 0.52),
        isUpperSplit ? cy : cy - dh * 0.1,
        doorZFront,
        hStyle,
        metalMat
      );
    }
  };

  // Helper: solid inset cabinet door
  const addSolidDoor = (
    cx: number,
    cy: number,
    dw: number,
    dh: number,
    doorZFront: number,
    handleSide: number,
    isTallWardrobe = false
  ) => {
    const doorT = 0.018;
    const dz = doorZFront - doorT * 0.5;
    addBox(g, dw, dh, doorT, cx, cy, dz, bodyMat);
    if (shape.hasFluting) {
      const ribCount = Math.max(3, Math.min(12, Math.floor(dw / 0.045)));
      for (let r = 0; r < ribCount; r++) {
        const rx = cx - dw * 0.5 + ((r + 0.5) * dw) / ribCount;
        addBox(g, 0.011, dh - 0.02, 0.007, rx, cy, doorZFront + 0.003, bodyMat, false);
      }
    }
    const hStyle =
      shape.handleStyle === 'none' && shape.silhouette === 'floating_console'
        ? 'edge_pull'
        : shape.handleStyle;
    placeDoorHandle(cx, cy, dw, dh, doorZFront, handleSide, hStyle, isTallWardrobe);
  };

  // =========================================================================
  // PER-COLUMN ARCHITECTURAL BAY BUILDER (supports mixed doors, open shelves,
  // drawers, glass doors & glass-top vitrine bays accurately from left to right!)
  // =========================================================================
  if (bays) {
    const divT = 0.016;
    const bayW = (innerW - divT * (cols - 1)) / cols;
    const doorGap = 0.004;
    const doorFrontZ = frontZ - 0.002;
    const needsGlass = bays.some((b) => b === 'glass_door' || b === 'glass_top_door');
    let glassMat: THREE.Material | null = null;
    if (needsGlass) {
      glassMat = createGlassMat(bundle);
      if (!bundle.glass) ownedMaterials.push(glassMat);
    }

    // Internal vertical dividers between adjacent bays
    for (let c = 1; c < cols; c++) {
      const dx = -innerW * 0.5 + c * bayW + (c - 0.5) * divT;
      const bordersOpen = bays[c - 1] === 'open_shelves' || bays[c] === 'open_shelves';
      addBox(
        g,
        divT,
        innerH,
        bordersOpen ? d - 0.006 : Math.max(0.06, carcassD - backInset * 0.5),
        dx,
        innerY0 + innerH * 0.5,
        bordersOpen ? -0.003 : carcassCz + backInset * 0.25,
        bordersOpen ? bodyMat : shadedBackMat
      );
    }

    for (let c = 0; c < cols; c++) {
      const bayKind = bays[c];
      const cx = -innerW * 0.5 + c * (bayW + divT) + bayW * 0.5;
      const handleSide = cols === 1 ? 1 : c < cols / 2 ? 1 : -1;

      if (bayKind === 'open_shelves') {
        // Recessed open shelving bay with `rows` visible compartments (rows - 1 interior shelves)
        const compartments = Math.max(2, Math.min(5, rows));
        const shelfD = Math.max(0.08, d - backInset - 0.016);
        const shelfCz = backInset * 0.5 - 0.004;

        // Subtle dark shaded inner side liners inside open cavity for realistic ambient occlusion
        addBox(
          g,
          0.004,
          innerH - 0.004,
          shelfD,
          cx - bayW * 0.5 + 0.002,
          innerY0 + innerH * 0.5,
          shelfCz,
          shadedBackMat,
          false
        );
        addBox(
          g,
          0.004,
          innerH - 0.004,
          shelfD,
          cx + bayW * 0.5 - 0.002,
          innerY0 + innerH * 0.5,
          shelfCz,
          shadedBackMat,
          false
        );

        for (let s = 1; s < compartments; s++) {
          const sy = innerY0 + (innerH * s) / compartments;
          addBox(g, bayW - 0.006, 0.015, shelfD, cx, sy, shelfCz, bodyMat);
        }

        // Subtle cable pass-through holes in back wall for low media/TV consoles
        if (h <= 0.95) {
          const grommetMat = new THREE.MeshStandardMaterial({
            color: 0xd9d8d2,
            roughness: 0.7,
            metalness: 0.05,
          });
          ownedMaterials.push(grommetMat);
          for (let s = 0; s < compartments; s++) {
            const gy = innerY0 + (innerH * (s + 0.5)) / compartments;
            const hole = addCyl(
              g,
              0.018,
              0.018,
              0.006,
              cx,
              gy,
              -d * 0.5 + backInset + 0.01,
              grommetMat,
              14,
              false
            );
            hole.rotation.x = Math.PI / 2;
          }
        }
      } else if (bayKind === 'drawers') {
        const dRows = Math.max(2, Math.min(5, rows));
        const gap = 0.006;
        const cellH = (innerH - gap * (dRows + 1)) / dRows;
        for (let r = 0; r < dRows; r++) {
          const cy = innerY0 + gap + cellH * 0.5 + r * (cellH + gap);
          addBox(g, bayW - doorGap, cellH, 0.018, cx, cy, doorFrontZ - 0.009, bodyMat);
          const hStyle = shape.handleStyle === 'none' ? 'horizontal_bar' : shape.handleStyle;
          addHandle(
            g,
            cx,
            hStyle === 'edge_pull' ? cy + cellH * 0.5 - 0.009 : cy,
            doorFrontZ,
            hStyle,
            metalMat
          );
        }
      } else if (bayKind === 'glass_door' && glassMat) {
        const shelfCount = Math.max(2, Math.min(4, rows >= 2 ? rows : Math.round(innerH / 0.34)));
        const shelfD = Math.max(0.08, d - backInset - 0.048);
        const shelfCz = backInset * 0.5 - 0.012;
        for (let s = 1; s < shelfCount; s++) {
          const sy = innerY0 + (innerH * s) / shelfCount;
          addBox(g, bayW - 0.01, 0.015, shelfD, cx, sy, shelfCz, bodyMat, false);
          if (shape.hasBacklight) {
            addBox(
              g,
              bayW - 0.06,
              0.005,
              0.008,
              cx,
              sy - 0.008,
              -d * 0.5 + backInset + 0.014,
              bundle.emissiveWarm,
              false
            );
          }
        }
        addGlassDoor(
          cx,
          innerY0 + innerH * 0.5,
          bayW - doorGap,
          innerH - doorGap,
          doorFrontZ,
          handleSide,
          glassMat,
          false
        );
      } else if (bayKind === 'glass_top_door' && glassMat) {
        // upperRatio controls upper glass height (e.g. 0.40 = 40% glass top, 60% solid lower door)
        const splitY = innerY0 + innerH * (1 - upperRatio);
        const shelfD = Math.max(0.08, d - backInset - 0.042);
        const shelfCz = backInset * 0.5 - 0.01;
        addBox(g, bayW - 0.004, 0.016, shelfD, cx, splitY, shelfCz, bodyMat);
        const upperZoneH = innerY0 + innerH - splitY;
        const shelfCount = Math.max(
          2,
          Math.min(4, rows >= 2 && rows <= 4 ? rows : Math.round(upperZoneH / 0.28))
        );
        for (let s = 1; s < shelfCount; s++) {
          const sy = splitY + (upperZoneH * s) / shelfCount;
          addBox(g, bayW - 0.01, 0.015, shelfD - 0.016, cx, sy, shelfCz - 0.004, bodyMat, false);
          if (shape.hasBacklight) {
            addBox(
              g,
              bayW - 0.06,
              0.005,
              0.008,
              cx,
              sy - 0.008,
              -d * 0.5 + backInset + 0.014,
              bundle.emissiveWarm,
              false
            );
          }
        }
        const lowerH = Math.max(0.1, splitY - innerY0 - doorGap * 0.5);
        const upperH = Math.max(0.14, innerY0 + innerH - splitY - doorGap * 1.5);
        addSolidDoor(cx, innerY0 + lowerH * 0.5, bayW - doorGap, lowerH, doorFrontZ, handleSide);
        addGlassDoor(
          cx,
          splitY + doorGap + upperH * 0.5,
          bayW - doorGap,
          upperH,
          doorFrontZ,
          handleSide,
          glassMat,
          true
        );
      } else if (bayKind === 'open_top_door') {
        const splitY = innerY0 + innerH * (1 - upperRatio);
        addBox(g, bayW - 0.004, 0.016, d - backInset - 0.018, cx, splitY, backInset * 0.5 - 0.004, bodyMat);
        const lowerH = Math.max(0.1, splitY - innerY0 - doorGap);
        addSolidDoor(cx, innerY0 + lowerH * 0.5, bayW - doorGap, lowerH, doorFrontZ, handleSide);
      } else {
        // Standard solid inset door
        addSolidDoor(
          cx,
          innerY0 + innerH * 0.5,
          bayW - doorGap,
          innerH - doorGap,
          doorFrontZ,
          handleSide,
          shape.silhouette === 'wardrobe_tall'
        );
      }
    }

    if (shape.hasBacklight && shape.silhouette === 'floating_console') {
      addBox(g, w - 0.1, 0.007, 0.014, 0, bodyY0 - 0.005, -d * 0.25, bundle.emissiveWarm, false);
    }
    return;
  }

  // =========================================================================
  // LEGACY / BUILT-IN SILHOUETTE FALLBACKS (when `bays` is not specified)
  // =========================================================================
  if (shape.silhouette === 'vitrine_cabinet') {
    const glassMat = createGlassMat(bundle);
    if (!bundle.glass) ownedMaterials.push(glassMat);

    const hasTopSplit = shape.glassZone === 'top' || (shape.glassZone === 'none' && rows >= 2);
    const isSideSplit = shape.glassZone === 'left' || shape.glassZone === 'right';
    const splitY = hasTopSplit ? innerY0 + innerH * (1 - upperRatio) : innerY0;

    for (let c = 1; c < cols; c++) {
      const dx = -innerW * 0.5 + (innerW * c) / cols;
      addBox(g, 0.016, innerH, carcassD - backInset, dx, innerY0 + innerH * 0.5, carcassCz + backInset * 0.5, shadedBackMat);
    }

    const shelfStartY = hasTopSplit ? splitY : innerY0;
    const shelfZoneH = innerY0 + innerH - shelfStartY;
    const shelfCount = Math.max(2, Math.min(4, Math.round(shelfZoneH / 0.3)));
    if (hasTopSplit) {
      addBox(g, innerW, 0.018, carcassD - backInset, 0, splitY, carcassCz + backInset * 0.5, bodyMat);
    }
    for (let s = 1; s < shelfCount; s++) {
      const sy = shelfStartY + (shelfZoneH * s) / shelfCount;
      addBox(g, innerW - 0.01, 0.014, carcassD - backInset - 0.03, 0, sy, carcassCz + backInset * 0.5 - 0.01, bodyMat, false);
      if (shape.hasBacklight) {
        addBox(
          g,
          innerW - 0.08,
          0.005,
          0.008,
          0,
          sy - 0.009,
          -d * 0.5 + backInset + 0.014,
          bundle.emissiveWarm,
          false
        );
      }
    }
    if (shape.hasBacklight) {
      addBox(
        g,
        innerW - 0.08,
        0.006,
        0.01,
        0,
        innerY0 + innerH - 0.006,
        -d * 0.5 + backInset + 0.014,
        bundle.emissiveWarm,
        false
      );
    }

    const gap = 0.006;
    const colW = (innerW - gap * (cols + 1)) / cols;
    const doorFrontZ = frontZ - 0.002;
    for (let c = 0; c < cols; c++) {
      const cx = -innerW * 0.5 + gap + colW * 0.5 + c * (colW + gap);
      const handleSide = cols === 1 ? 1 : c < cols / 2 ? 1 : -1;

      if (hasTopSplit) {
        const lowerH = Math.max(0.1, splitY - innerY0 - gap);
        const upperH = Math.max(0.14, innerY0 + innerH - splitY - gap);
        addSolidDoor(cx, innerY0 + lowerH * 0.5, colW, lowerH, doorFrontZ, handleSide);
        addGlassDoor(cx, splitY + gap + upperH * 0.5, colW, upperH, doorFrontZ, handleSide, glassMat, true);
      } else if (isSideSplit) {
        const isGlassCol =
          (shape.glassZone === 'left' && c === 0) ||
          (shape.glassZone === 'right' && c === cols - 1);
        if (isGlassCol) {
          addGlassDoor(cx, innerY0 + innerH * 0.5, colW, innerH - gap, doorFrontZ, handleSide, glassMat, false);
        } else {
          addSolidDoor(cx, innerY0 + innerH * 0.5, colW, innerH - gap, doorFrontZ, handleSide);
        }
      } else {
        addGlassDoor(cx, innerY0 + innerH * 0.5, colW, innerH - gap, doorFrontZ, handleSide, glassMat);
      }
    }
    return;
  }

  if (shape.silhouette === 'open_shelving') {
    const hasLowerClosed = h >= 1.1;
    const lowerH = hasLowerClosed ? innerH * 0.3 : 0;
    const shelfCount = Math.max(2, Math.min(5, rows + 1));

    for (let c = 1; c < cols; c++) {
      const dx = -innerW * 0.5 + (innerW * c) / cols;
      addBox(g, 0.018, innerH, carcassD - 0.02, dx, innerY0 + innerH * 0.5, carcassCz, bodyMat);
    }

    const openY0 = innerY0 + lowerH;
    const openH = innerH - lowerH;
    for (let s = 0; s < shelfCount; s++) {
      const sy = openY0 + (openH * s) / shelfCount;
      if (s > 0 || hasLowerClosed) {
        addBox(g, innerW, 0.016, carcassD - 0.015, 0, sy, carcassCz, contrastMat);
      }
    }

    if (hasLowerClosed) {
      const gap = 0.006;
      const colW = (innerW - gap * (cols + 1)) / cols;
      for (let c = 0; c < cols; c++) {
        const cx = -innerW * 0.5 + gap + colW * 0.5 + c * (colW + gap);
        addSolidDoor(cx, innerY0 + lowerH * 0.5, colW, lowerH - gap, frontZ - 0.002, 1);
      }
    }
    return;
  }

  if (shape.silhouette === 'chest_drawers') {
    const drawerCols = w >= 1.15 ? Math.min(2, cols) : 1;
    const drawerRows = Math.max(2, Math.min(5, rows));
    const gap = 0.007;
    const cellW = (innerW - gap * (drawerCols + 1)) / drawerCols;
    const cellH = (innerH - gap * (drawerRows + 1)) / drawerRows;
    const doorFrontZ = frontZ - 0.002;

    for (let r = 0; r < drawerRows; r++) {
      const cy = innerY0 + gap + cellH * 0.5 + r * (cellH + gap);
      for (let c = 0; c < drawerCols; c++) {
        const cx = -innerW * 0.5 + gap + cellW * 0.5 + c * (cellW + gap);
        addBox(g, cellW, cellH, 0.018, cx, cy, doorFrontZ - 0.009, bodyMat);
        if (shape.hasFluting) {
          const ribs = Math.max(4, Math.min(14, Math.floor(cellW / 0.045)));
          for (let k = 0; k < ribs; k++) {
            const rx = cx - cellW * 0.5 + ((k + 0.5) * cellW) / ribs;
            addBox(g, 0.011, cellH - 0.016, 0.007, rx, cy, doorFrontZ + 0.003, bodyMat, false);
          }
        }
        const hStyle = shape.handleStyle === 'none' ? 'horizontal_bar' : shape.handleStyle;
        addHandle(
          g,
          cx,
          hStyle === 'edge_pull' ? cy + cellH * 0.5 - 0.009 : cy,
          doorFrontZ,
          hStyle,
          metalMat
        );
      }
    }
    return;
  }

  // sideboard_doors, wardrobe_tall, floating_console
  const gap = 0.005;
  const colW = (innerW - gap * (cols + 1)) / cols;
  const doorFrontZ = frontZ - 0.002;
  for (let c = 0; c < cols; c++) {
    const cx = -innerW * 0.5 + gap + colW * 0.5 + c * (colW + gap);
    const cy = innerY0 + innerH * 0.5;
    const handleSide = cols === 1 ? 1 : c < cols / 2 ? 1 : -1;
    addSolidDoor(
      cx,
      cy,
      colW,
      innerH - gap,
      doorFrontZ,
      handleSide,
      shape.silhouette === 'wardrobe_tall'
    );
  }
  if (shape.hasBacklight && shape.silhouette === 'floating_console') {
    addBox(g, w - 0.1, 0.007, 0.014, 0, bodyY0 - 0.005, -d * 0.25, bundle.emissiveWarm, false);
  }
}

function buildTableModel(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  shape: VariantShapeSpec,
  bundle: VariantMaterialBundle,
  ownedMaterials: THREE.Material[],
  spec?: ObjectVariantSpec
): void {
  const topT = Math.min(0.044, Math.max(0.022, h * 0.055));
  const topY = h - topT * 0.5;
  const text = `${spec?.label ?? ''} ${spec?.subtitle ?? ''}`.toLowerCase();

  if (shape.silhouette === 'round_pedestal') {
    const isOval = Math.max(w, d) / Math.max(0.01, Math.min(w, d)) > 1.18;
    const rx = Math.max(0.2, w * 0.5);
    const rz = Math.max(0.2, d * 0.5);
    const baseR = Math.min(rx, rz);

    // Top slab (exact circle or true oval preserving full w × d footprint)
    const topMesh = addCyl(g, baseR, baseR, topT, 0, topY, 0, bundle.primary, 36);
    if (isOval) {
      topMesh.scale.set(rx / baseR, 1, rz / baseR);
    }

    const pedH = Math.max(0.14, h - topT - 0.022);
    const pedR = Math.max(0.08, baseR * 0.34);
    const pedOffsets = isOval && w >= d * 1.35 ? [-w * 0.24, w * 0.24] : [0];

    for (const px of pedOffsets) {
      const pr = pedOffsets.length > 1 ? Math.min(pedR, d * 0.18) : pedR;
      addCyl(g, pr * 0.9, pr, pedH, px, 0.022 + pedH * 0.5, 0, bundle.primary, 24);
      if (shape.hasFluting) {
        const ribs = 14;
        for (let i = 0; i < ribs; i++) {
          const ang = (i / ribs) * Math.PI * 2;
          addCyl(
            g,
            0.014,
            0.015,
            pedH - 0.02,
            px + Math.cos(ang) * (pr + 0.004),
            0.022 + pedH * 0.5,
            Math.sin(ang) * (pr + 0.004),
            bundle.primary,
            8,
            false
          );
        }
      }
      addCyl(g, Math.max(pr + 0.04, baseR * 0.52), Math.max(pr + 0.05, baseR * 0.54), 0.022, px, 0.011, 0, bundle.metal, 28);
    }
    return;
  }

  if (shape.silhouette === 'oval_glass') {
    const glassMat = createGlassMat(bundle);
    if (!bundle.glass) ownedMaterials.push(glassMat);

    const isRoundOrOval =
      /овал|кругл|oval|round/i.test(text) && !/прямоуг|квадрат|rect|square/i.test(text);
    const frameH = 0.024;
    const frameW = 0.022;

    if (isRoundOrOval) {
      const rx = Math.max(0.2, w * 0.5);
      const rz = Math.max(0.2, d * 0.5);
      const baseR = Math.min(rx, rz);
      const rimGeo = new THREE.TorusGeometry(baseR - 0.012, 0.013, 12, 36);
      rimGeo.rotateX(Math.PI / 2);
      const rim = new THREE.Mesh(rimGeo, bundle.metal);
      rim.position.set(0, topY, 0);
      rim.scale.set(rx / baseR, 1, rz / baseR);
      rim.castShadow = true;
      rim.receiveShadow = true;
      g.add(rim);

      const glassTop = addCyl(g, baseR - 0.016, baseR - 0.016, 0.01, 0, topY + 0.002, 0, glassMat, 36, false);
      glassTop.scale.set(rx / baseR, 1, rz / baseR);

      if (shape.rows >= 2 && h <= 0.58) {
        const shelf = addCyl(g, baseR * 0.82, baseR * 0.82, 0.018, 0, h * 0.34, 0, bundle.primary, 32);
        shelf.scale.set(rx / baseR, 1, rz / baseR);
      }

      const legRx = rx * 0.64;
      const legRz = rz * 0.64;
      const legH = Math.max(0.14, h - frameH);
      for (const [lx, lz] of [[-legRx, -legRz], [legRx, -legRz], [-legRx, legRz], [legRx, legRz]]) {
        addCyl(g, 0.013, 0.012, legH, lx, legH * 0.5, lz, bundle.metal, 14);
      }
      return;
    }

    // Sleek rectangular glass table with perimeter metal frame
    addBox(g, w, frameH, frameW, 0, topY, d * 0.5 - frameW * 0.5, bundle.metal);
    addBox(g, w, frameH, frameW, 0, topY, -d * 0.5 + frameW * 0.5, bundle.metal);
    addBox(g, frameW, frameH, d - frameW * 2, -w * 0.5 + frameW * 0.5, topY, 0, bundle.metal);
    addBox(g, frameW, frameH, d - frameW * 2, w * 0.5 - frameW * 0.5, topY, 0, bundle.metal);
    addBox(g, w - frameW * 1.8, 0.01, d - frameW * 1.8, 0, topY + 0.004, 0, glassMat, false);
    if (shape.rows >= 2 && h <= 0.58) {
      addBox(g, w - 0.08, 0.02, d - 0.08, 0, h * 0.34, 0, bundle.primary);
    }
    buildLegs(g, w, d, h - frameH, 'straight', bundle.metal, 2, false);
    return;
  }

  if (shape.silhouette === 'nesting_plinth') {
    const mainW = w * 0.78;
    const mainD = d * 0.78;
    const mainH = h * 0.84;
    addRoundedBox(g, mainW, 0.04, mainD, 0.01, -w * 0.08, mainH - 0.02, d * 0.06, bundle.primary, 3);
    addRoundedBox(g, mainW * 0.62, mainH - 0.04, mainD * 0.62, 0.012, -w * 0.08, (mainH - 0.04) * 0.5, d * 0.06, bundle.secondary, 3);

    const sideR = Math.max(0.18, Math.min(w, d) * 0.32);
    addCyl(g, sideR, sideR, 0.032, w * 0.24, h - 0.016, -d * 0.2, bundle.secondary, 26);
    addCyl(g, sideR * 0.34, sideR * 0.42, h - 0.032, w * 0.24, (h - 0.032) * 0.5, -d * 0.2, bundle.metal, 20);
    return;
  }

  // rect_legs (rectangular dining table / coffee table / study desk)
  const legStyle = shape.legStyle === 'floating' ? 'straight' : shape.legStyle;
  addRoundedBox(g, w, topT, d, Math.min(0.01, topT * 0.28), 0, topY, 0, bundle.primary, 2);
  // Subtle recessed wood apron only for tapered legs (straight/sled legs already include their perimeter metal apron)
  if (legStyle === 'tapered') {
    addBox(g, Math.max(0.1, w - 0.14), 0.042, Math.max(0.1, d - 0.14), 0, topY - topT * 0.5 - 0.021, 0, bundle.primary);
  }
  buildLegs(g, w, d, h - topT, legStyle, bundle.metal, 2, false);
}

function buildChairModel(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  shape: VariantShapeSpec,
  bundle: VariantMaterialBundle,
  spec?: ObjectVariantSpec
): void {
  if (shape.silhouette === 'round_pouf') {
    const rad = Math.max(0.16, Math.min(w, d) * 0.5);
    const plinthH = 0.04;
    const bodyH = Math.max(0.22, h - plinthH);
    addCyl(g, rad * 0.9, rad * 0.93, plinthH, 0, plinthH * 0.5, 0, bundle.metal, 24);
    // Softly domed plush pouf body using LatheGeometry so top edge is upholstered rather than sharp
    const rBevel = Math.min(0.065, rad * 0.24, bodyH * 0.26);
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(rad - rBevel * 0.5, 0),
      new THREE.Vector2(rad, rBevel * 0.45),
      new THREE.Vector2(rad, bodyH - rBevel),
      new THREE.Vector2(rad - rBevel * 0.25, bodyH - rBevel * 0.35),
      new THREE.Vector2(rad - rBevel, bodyH),
      new THREE.Vector2(0.001, bodyH + 0.012),
    ];
    const poufGeo = new THREE.LatheGeometry(pts, 32);
    poufGeo.computeVertexNormals();
    applyBoxMeterUVs(poufGeo);
    const pouf = new THREE.Mesh(poufGeo, bundle.primary);
    pouf.position.set(0, plinthH, 0);
    pouf.castShadow = true;
    pouf.receiveShadow = true;
    g.add(pouf);
    if (shape.hasFluting) {
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        addCyl(
          g,
          0.02,
          0.02,
          bodyH - rBevel * 1.2,
          Math.cos(ang) * (rad - 0.005),
          plinthH + (bodyH - rBevel * 0.4) * 0.5,
          Math.sin(ang) * (rad - 0.005),
          bundle.primary,
          8,
          false
        );
      }
    }
    return;
  }

  const isLounge = shape.silhouette === 'lounge_armchair';
  const seatH = isLounge ? Math.min(0.42, h * 0.48) : Math.min(0.47, h * 0.56);
  const seatT = isLounge ? 0.15 : 0.065;
  const backH = Math.max(0.24, h - seatH);
  const isLowBase = isLounge && (shape.legStyle === 'plinth' || (shape.legHeightM !== undefined && shape.legHeightM <= 0.06));

  if (isLowBase) {
    const glideH = 0.024;
    const baseH = seatH - glideH;
    for (const gx of [-w * 0.34, w * 0.34]) {
      for (const gz of [-d * 0.34, d * 0.34]) {
        addCyl(g, 0.026, 0.024, glideH, gx, glideH * 0.5, gz, bundle.metal, 10, false);
      }
    }
    addRoundedBox(g, w * 0.94, baseH, d * 0.94, Math.min(0.08, baseH * 0.25), 0, glideH + baseH * 0.5, 0, bundle.primary);
  } else {
    buildLegs(
      g,
      w * 0.86,
      d * 0.86,
      seatH - seatT * 0.5,
      shape.legStyle === 'floating' || shape.legStyle === 'plinth' ? 'tapered' : shape.legStyle,
      bundle.metal,
      1,
      false
    );
    // Softly rounded upholstered seat cushion
    addRoundedBox(g, w * 0.94, seatT, d * 0.9, Math.min(0.045, seatT * 0.42), 0, seatH, 0, bundle.primary);
  }

  // Softly rounded ergonomic backrest anchored cleanly into the rear of the seat
  const backD = isLounge ? 0.16 : 0.068;
  const backGeo = createSoftProfileExtrudeGeometry(w * 0.9, backH + 0.03, backD, {
    rBotLeft: 0.03,
    rBotRight: 0.03,
    rTopLeft: Math.min(w * 0.24, backH * 0.36),
    rTopRight: Math.min(w * 0.24, backH * 0.36),
    bevelSize: isLounge ? 0.032 : 0.018,
    bevelThickness: isLounge ? 0.045 : 0.022,
    crown: isLounge ? 0.012 : 0.008,
  });
  const back = new THREE.Mesh(backGeo, bundle.primary);
  back.position.set(0, seatH - 0.015 + (backH + 0.03) * 0.5, -d * 0.44 + backD * 0.5);
  back.rotation.x = isLounge ? -0.14 : -0.09;
  back.castShadow = true;
  back.receiveShadow = true;
  g.add(back);

  if (isLounge) {
    const armH = Math.max(0.18, backH * 0.56);
    const armT = Math.min(0.14, w * 0.17);
    const armBottomY = isLowBase ? 0.024 : seatH - seatT * 0.4;
    const armTotalH = seatH + armH - armBottomY;
    const armGeo = createSoftProfileExtrudeGeometry(armT, armTotalH, d * 0.88, {
      rBotLeft: 0.02,
      rBotRight: 0.02,
      rTopLeft: armT * 0.4,
      rTopRight: armT * 0.4,
      bevelSize: Math.min(0.03, armT * 0.22),
      bevelThickness: 0.045,
      topTaper: armT * 0.05,
      crown: 0.01,
    });
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(armGeo, bundle.primary);
      arm.position.set(sx * (w * 0.5 - armT * 0.5), armBottomY + armTotalH * 0.5, -d * 0.02);
      arm.castShadow = true;
      arm.receiveShadow = true;
      g.add(arm);
    }
    if (spec && hasColorContrast(spec.primaryHex, spec.secondaryHex) && shape.hasTopContrast) {
      const accent = addRoundedBox(
        g,
        w * 0.44,
        0.24,
        0.1,
        0.042,
        0,
        seatH + 0.14,
        -d * 0.2,
        bundle.secondary
      );
      accent.rotation.x = -0.22;
    }
  }
}

function buildSofaModel(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  shape: VariantShapeSpec,
  bundle: VariantMaterialBundle,
  spec?: ObjectVariantSpec
): void {
  const isCorner = shape.silhouette === 'l_sectional';
  const isLowPlush =
    !isCorner &&
    (shape.silhouette === 'low_modular' ||
      shape.legStyle === 'plinth' ||
      (shape.legHeightM !== undefined && shape.legHeightM <= 0.06));

  const cols = Math.max(
    1,
    Math.min(4, Math.round(shape.columns || (w <= 1.5 ? 1 : w <= 2.55 ? 2 : 3)))
  );
  const backZ = -d * 0.5;
  const showThrowPillows =
    Boolean(spec && hasColorContrast(spec.primaryHex, spec.secondaryHex)) &&
    (isCorner || Boolean(shape.hasTopContrast));

  // =========================================================================
  // 1. LOW-PROFILE PLUSH / CLOUD MODULAR FLOOR SOFA
  //    Deep monolithic rounded seat modules, chunky domed armrests flush with
  //    seat fronts, plump asymmetric-shoulder back cushions, tiny dark glides,
  //    and a compact rear support strictly hidden between the armrests.
  // =========================================================================
  if (isLowPlush) {
    const glideH = 0.022;
    const armW = THREE.MathUtils.clamp(w * 0.135, 0.18, 0.34);
    const armH = THREE.MathUtils.clamp(h * 0.635, 0.4, Math.min(0.62, h * 0.72));
    const armD = d;

    const armTuck = 0.004;
    const innerW = Math.max(0.42, w - armW * 2 - armTuck * 2);
    const seatGap = 0.008;
    const cushW = (innerW - seatGap * (cols - 1)) / cols;
    const seatH = THREE.MathUtils.clamp(h * 0.465, 0.32, 0.44);
    const seatTopY = glideH + seatH;
    const seatD = Math.max(0.45, d - 0.02);

    // Subtle hidden dark floor glides (gives crisp shadow gap without tall legs)
    const glideInsetZ = Math.min(0.14, d * 0.18);
    const glideXs = [-w * 0.5 + armW * 0.5, -innerW * 0.28, innerW * 0.28, w * 0.5 - armW * 0.5];
    for (const gx of glideXs) {
      for (const gz of [backZ + glideInsetZ, d * 0.5 - glideInsetZ]) {
        addCyl(g, 0.028, 0.026, glideH, gx, glideH * 0.5, gz, bundle.metal, 10, false);
      }
    }

    // Chunky, deeply rounded domed armrests aligned flush from back to front
    const armGeo = createSoftProfileExtrudeGeometry(armW, armH, armD, {
      rBotLeft: 0.024,
      rBotRight: 0.024,
      rTopLeft: Math.min(armW * 0.42, armH * 0.42),
      rTopRight: Math.min(armW * 0.42, armH * 0.42),
      bevelSize: Math.min(0.052, armW * 0.2, armH * 0.13),
      bevelThickness: Math.min(0.075, armD * 0.09),
      topTaper: armW * 0.075,
      crown: 0.014,
      bevelSegments: 5,
      curveSegments: 14,
    });
    for (const sx of [-1, 1]) {
      const armMesh = new THREE.Mesh(armGeo, bundle.primary);
      armMesh.position.set(sx * (w * 0.5 - armW * 0.5), glideH + armH * 0.5, 0);
      armMesh.castShadow = true;
      armMesh.receiveShadow = true;
      g.add(armMesh);
    }

    // Compact rear support bolster strictly INSIDE innerW and LOWER than back cushions
    // (finishes the back cleanly without ever protruding above or behind the armrests)
    const rearSupportD = Math.min(0.12, d * 0.12);
    const rearSupportH = Math.max(0.28, (h - glideH) * 0.72);
    addRoundedBox(
      g,
      Math.max(0.2, innerW - 0.02),
      rearSupportH,
      rearSupportD,
      0.032,
      0,
      glideH + rearSupportH * 0.5,
      backZ + rearSupportD * 0.5 + 0.005,
      bundle.primary,
      3
    );

    // Monolithic plush seat modules (YZ side-profile extruded along X for soft front knee-roll & tucked vertical seams)
    const seatGeo = createSoftProfileExtrudeGeometry(seatD, seatH, cushW, {
      rBotLeft: 0.02,
      rBotRight: 0.026,
      rTopLeft: 0.05,
      rTopRight: Math.min(0.115, seatH * 0.4),
      bevelSize: Math.min(0.036, seatH * 0.12),
      bevelThickness: Math.min(0.046, cushW * 0.09),
      crown: 0.015,
      bevelSegments: 5,
      curveSegments: 12,
    });
    seatGeo.rotateY(-Math.PI / 2);
    seatGeo.computeVertexNormals();
    applyBoxMeterUVs(seatGeo);

    // Plump domed-shoulder back cushions resting snugly on seat modules
    const backCushH = Math.max(0.28, h - seatTopY + 0.048);
    const backCushD = THREE.MathUtils.clamp(d * 0.27, 0.2, 0.3);
    const backCushY = seatTopY - 0.038 + backCushH * 0.5;
    const backCushZ = backZ + rearSupportD * 0.8 + backCushD * 0.5;

    for (let c = 0; c < cols; c++) {
      const cx = -innerW * 0.5 + c * (cushW + seatGap) + cushW * 0.5;
      const seatMesh = new THREE.Mesh(seatGeo, bundle.primary);
      seatMesh.position.set(cx, glideH + seatH * 0.5, 0.01);
      seatMesh.castShadow = true;
      seatMesh.receiveShadow = true;
      g.add(seatMesh);

      const isLeftOuter = c === 0;
      const isRightOuter = c === cols - 1;
      const rOuter = Math.min(cushW * 0.32, backCushH * 0.58);
      const rInner = Math.min(cushW * 0.1, backCushH * 0.18);
      const bcGeo = createSoftProfileExtrudeGeometry(cushW, backCushH, backCushD, {
        rBotLeft: 0.04,
        rBotRight: 0.04,
        rTopLeft: isLeftOuter ? rOuter : rInner,
        rTopRight: isRightOuter ? rOuter : rInner,
        bevelSize: Math.min(0.046, backCushH * 0.14, cushW * 0.12),
        bevelThickness: Math.min(0.074, backCushD * 0.32),
        topTaper: cushW * 0.04,
        crown: 0.014,
        bevelSegments: 5,
        curveSegments: 14,
      });
      const bcMesh = new THREE.Mesh(bcGeo, bundle.primary);
      bcMesh.position.set(cx, backCushY, backCushZ);
      bcMesh.rotation.x = -0.09;
      bcMesh.castShadow = true;
      bcMesh.receiveShadow = true;
      g.add(bcMesh);
    }

    if (showThrowPillows) {
      for (const px of [-innerW * 0.36, innerW * 0.36]) {
        const p = addRoundedBox(
          g,
          0.36,
          0.32,
          0.11,
          0.048,
          px,
          seatTopY + 0.14,
          backCushZ + backCushD * 0.5 + 0.04,
          bundle.secondary,
          3
        );
        p.rotation.set(-0.22, px < 0 ? 0.24 : -0.24, 0);
      }
    }
    return;
  }

  // =========================================================================
  // 2. STRAIGHT SOFA ON LEGS & L-SECTIONAL SOFA (softly rounded upholstery,
  //    flush armrests, non-protruding backrest frame, optional accent pillows)
  // =========================================================================
  const legH =
    shape.legStyle === 'plinth'
      ? 0.04
      : THREE.MathUtils.clamp(shape.legHeightM || 0.14, 0.04, 0.22);
  const deckH = 0.16;
  const seatCushH = 0.17;
  const seatTopY = legH + deckH + seatCushH;
  const armW = THREE.MathUtils.clamp(w * 0.095, 0.14, 0.24);
  const mainD = isCorner ? Math.min(d * 0.64, 1.04) : d;
  const mainCenterZ = backZ + mainD * 0.5;

  buildLegs(
    g,
    w - 0.1,
    mainD - 0.1,
    legH,
    shape.legStyle === 'floating' ? 'straight' : shape.legStyle,
    bundle.metal,
    cols
  );
  if (isCorner) {
    g.children.forEach((ch) => {
      ch.position.z += mainCenterZ;
    });
  }

  // Softly beveled upholstered base deck
  addRoundedBox(g, w, deckH, mainD, 0.032, 0, legH + deckH * 0.5, mainCenterZ, bundle.primary, 3);

  const innerW = Math.max(0.42, w - armW * 2 - 0.008);
  const seatGap = 0.01;
  const cushW = (innerW - seatGap * (cols - 1)) / cols;
  const backFrameD = 0.15;
  const backFrameH = Math.max(0.3, (h - legH) * 0.78);
  const backCushH = Math.max(0.28, h - seatTopY + 0.05);
  const backCushD = Math.min(0.23, mainD * 0.24);

  // Back frame strictly between armrests so it never sticks up as sharp corner towers
  addRoundedBox(
    g,
    innerW + 0.02,
    backFrameH,
    backFrameD,
    0.042,
    0,
    legH + backFrameH * 0.5,
    backZ + backFrameD * 0.5,
    bundle.primary,
    3
  );

  // Rounded armrests aligned flush from backZ to front of main seat deck
  const armH = Math.max(0.34, seatTopY - legH + 0.15);
  const armLeftGeo = createSoftProfileExtrudeGeometry(armW, armH, mainD, {
    rBotLeft: 0.02,
    rBotRight: 0.02,
    rTopLeft: Math.min(armW * 0.36, 0.065),
    rTopRight: Math.min(armW * 0.36, 0.065),
    bevelSize: Math.min(0.032, armW * 0.18),
    bevelThickness: 0.045,
    crown: 0.008,
    bevelSegments: 4,
    curveSegments: 10,
  });
  const leftArm = new THREE.Mesh(armLeftGeo, bundle.primary);
  leftArm.position.set(-w * 0.5 + armW * 0.5, legH + armH * 0.5, mainCenterZ);
  leftArm.castShadow = true;
  leftArm.receiveShadow = true;
  g.add(leftArm);

  const rightArmD = isCorner ? Math.max(mainD, d * 0.65) : mainD;
  const armRightGeo =
    Math.abs(rightArmD - mainD) < 0.01
      ? armLeftGeo
      : createSoftProfileExtrudeGeometry(armW, armH, rightArmD, {
          rBotLeft: 0.02,
          rBotRight: 0.02,
          rTopLeft: Math.min(armW * 0.36, 0.065),
          rTopRight: Math.min(armW * 0.36, 0.065),
          bevelSize: Math.min(0.032, armW * 0.18),
          bevelThickness: 0.045,
          crown: 0.008,
          bevelSegments: 4,
          curveSegments: 10,
        });
  const rightArm = new THREE.Mesh(armRightGeo, bundle.primary);
  rightArm.position.set(w * 0.5 - armW * 0.5, legH + armH * 0.5, backZ + rightArmD * 0.5);
  rightArm.castShadow = true;
  rightArm.receiveShadow = true;
  g.add(rightArm);

  // Plump rounded seat cushions (aligned flush with deck & armrests — zero overhang notch) + domed back cushions
  for (let c = 0; c < cols; c++) {
    const cx = -innerW * 0.5 + c * (cushW + seatGap) + cushW * 0.5;
    const isChaise = isCorner && c === cols - 1;
    const seatD = isChaise ? Math.max(0.5, d - backFrameD) : Math.max(0.45, mainD - backFrameD);
    const seatCenterZ = backZ + backFrameD + seatD * 0.5;

    if (isChaise) {
      // Chaise lower deck extension + front legs
      addRoundedBox(g, cushW + armW * 0.5, deckH, d, 0.032, cx + armW * 0.25, legH + deckH * 0.5, 0, bundle.primary, 3);
      if (legH > 0.03) {
        addCyl(g, 0.018, 0.014, legH, cx - cushW * 0.34, legH * 0.5, d * 0.5 - 0.1, bundle.metal, 12);
        addCyl(g, 0.018, 0.014, legH, cx + cushW * 0.34, legH * 0.5, d * 0.5 - 0.1, bundle.metal, 12);
      }
    }

    addRoundedBox(
      g,
      cushW,
      seatCushH,
      seatD,
      Math.min(0.058, seatCushH * 0.38),
      cx,
      legH + deckH + seatCushH * 0.5 - 0.004,
      seatCenterZ,
      bundle.primary,
      4
    );

    const isLeftOuter = c === 0;
    const isRightOuter = c === cols - 1;
    const rOuter = Math.min(cushW * 0.26, backCushH * 0.44);
    const rInner = Math.min(cushW * 0.09, backCushH * 0.16);
    const bcGeo = createSoftProfileExtrudeGeometry(cushW - 0.008, backCushH, backCushD, {
      rBotLeft: 0.036,
      rBotRight: 0.036,
      rTopLeft: isLeftOuter ? rOuter : rInner,
      rTopRight: isRightOuter ? rOuter : rInner,
      bevelSize: Math.min(0.04, backCushH * 0.13),
      bevelThickness: Math.min(0.06, backCushD * 0.3),
      crown: 0.01,
      bevelSegments: 4,
      curveSegments: 12,
    });
    const bc = new THREE.Mesh(bcGeo, bundle.primary);
    bc.position.set(cx, seatTopY - 0.025 + backCushH * 0.5, backZ + backFrameD * 0.8 + backCushD * 0.5);
    bc.rotation.x = -0.12;
    bc.castShadow = true;
    bc.receiveShadow = true;
    g.add(bc);
  }

  // Soft rounded contrasting accent throw pillows ONLY when sofa actually has a contrasting secondary color
  if (showThrowPillows) {
    for (const px of [-innerW * 0.36, innerW * 0.34]) {
      const p = addRoundedBox(
        g,
        0.36,
        0.32,
        0.11,
        0.046,
        px,
        seatTopY + 0.14,
        backZ + backFrameD + backCushD + 0.04,
        bundle.secondary,
        3
      );
      p.rotation.set(-0.22, px < 0 ? 0.26 : -0.22, 0);
    }
  }
}

function buildBedModel(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  shape: VariantShapeSpec,
  bundle: VariantMaterialBundle,
  ownedMaterials: THREE.Material[],
  spec?: ObjectVariantSpec
): void {
  const isWoodFrame = shape.silhouette === 'wood_frame_bed';
  const isWinged = shape.silhouette === 'tall_winged_bed';
  const legH =
    shape.legStyle === 'plinth'
      ? 0.04
      : isWoodFrame
        ? THREE.MathUtils.clamp(shape.legHeightM || 0.18, 0.1, 0.26)
        : THREE.MathUtils.clamp(shape.legHeightM || 0.1, 0.04, 0.18);
  const frameH = isWoodFrame ? 0.16 : 0.23;
  const headH = Math.max(isWinged ? 1.15 : 0.88, h);
  const headT = isWoodFrame ? 0.055 : 0.12;
  const headZ = -d * 0.5 + headT * 0.5;

  // Use neutral soft linen for bedding when primary & secondary are nearly identical
  let beddingMat: THREE.Material = bundle.secondary;
  if (spec && !hasColorContrast(spec.primaryHex, spec.secondaryHex)) {
    const linenMat = new THREE.MeshStandardMaterial({
      color: 0xf2eee7,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.2,
    });
    ownedMaterials.push(linenMat);
    beddingMat = linenMat;
  }

  buildLegs(
    g,
    w - 0.1,
    d - 0.1,
    legH,
    shape.legStyle === 'floating' ? 'straight' : shape.legStyle,
    isWoodFrame ? bundle.primary : bundle.metal,
    2,
    false
  );

  if (isWoodFrame) {
    // Sleek wooden headboard with corner stiles reaching the floor + horizontal top/bottom rails or vertical slats
    const postT = 0.048;
    addBox(g, postT, headH, headT, -w * 0.5 + postT * 0.5, headH * 0.5, headZ, bundle.primary);
    addBox(g, postT, headH, headT, w * 0.5 - postT * 0.5, headH * 0.5, headZ, bundle.primary);
    addBox(g, w - postT * 2, 0.055, headT, 0, headH - 0.028, headZ, bundle.primary);
    addBox(g, w - postT * 2, 0.055, headT, 0, legH + frameH, headZ, bundle.primary);
    const panelH = Math.max(0.24, headH - (legH + frameH) - 0.055);
    const panelCy = legH + frameH + 0.028 + panelH * 0.5;
    if (shape.hasFluting) {
      const slats = Math.max(6, Math.min(16, Math.round(w / 0.12)));
      for (let i = 0; i < slats; i++) {
        const sx = -(w - postT * 2) * 0.5 + ((i + 0.5) * (w - postT * 2)) / slats;
        addBox(g, 0.032, panelH, headT * 0.65, sx, panelCy, headZ, bundle.primary);
      }
    } else {
      addRoundedBox(g, w - postT * 2, panelH, headT * 0.72, 0.012, 0, panelCy, headZ, bundle.primary, 2);
    }
  } else {
    // Plush upholstered headboard grounded cleanly to base
    const headBaseY = shape.legStyle === 'plinth' ? 0.02 : legH * 0.4;
    const headBodyH = headH - headBaseY;
    addRoundedBox(
      g,
      w,
      headBodyH,
      headT,
      0.042,
      0,
      headBaseY + headBodyH * 0.5,
      headZ,
      bundle.primary,
      4
    );

    if (shape.hasFluting) {
      const panels = Math.max(4, Math.min(10, Math.round(w / 0.24)));
      const pw = (w - 0.06) / panels - 0.012;
      for (let i = 0; i < panels; i++) {
        const px = -(w - 0.06) * 0.5 + (i + 0.5) * ((w - 0.06) / panels);
        addRoundedBox(
          g,
          pw,
          headBodyH - 0.18,
          0.04,
          0.018,
          px,
          headBaseY + 0.14 + (headBodyH - 0.18) * 0.5,
          headZ + headT * 0.5 + 0.012,
          bundle.primary,
          2,
          false
        );
      }
    }

    if (isWinged) {
      const wingD = Math.min(0.26, d * 0.14);
      const wingT = 0.085;
      for (const sx of [-1, 1]) {
        addRoundedBox(
          g,
          wingT,
          headBodyH * 0.96,
          wingD,
          0.034,
          sx * (w * 0.5 - wingT * 0.5),
          headBaseY + headBodyH * 0.48,
          headZ + wingD * 0.5 - 0.01,
          bundle.primary,
          3
        );
      }
    }
  }

  // Frame, softly rounded mattress, duvet throw & plump pillows
  const bodyD = d - headT;
  const bodyCz = headT * 0.5;
  addRoundedBox(g, w, frameH, bodyD, isWoodFrame ? 0.014 : 0.03, 0, legH + frameH * 0.5, bodyCz, bundle.primary, 3);
  const mattH = 0.22;
  const mattY = legH + frameH + mattH * 0.46;
  addRoundedBox(g, w - 0.07, mattH, bodyD - 0.08, 0.055, 0, mattY, bodyCz, beddingMat, 4);
  // Folded throw runner at foot
  addRoundedBox(
    g,
    w - 0.03,
    0.065,
    Math.min(0.56, bodyD * 0.3),
    0.028,
    0,
    mattY + mattH * 0.5 + 0.01,
    d * 0.5 - Math.min(0.32, bodyD * 0.17),
    bundle.primary,
    3
  );
  // Paired soft pillows
  for (const px of [-w * 0.23, w * 0.23]) {
    const p = addRoundedBox(
      g,
      w * 0.37,
      0.16,
      0.38,
      0.068,
      px,
      mattY + mattH * 0.5 + 0.065,
      headZ + headT * 0.5 + 0.22,
      beddingMat,
      3
    );
    p.rotation.x = -0.22;
  }
}

function buildLightingModel(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  shape: VariantShapeSpec,
  bundle: VariantMaterialBundle,
  spec?: ObjectVariantSpec
): void {
  if (shape.silhouette === 'linear_pendant') {
    const barW = Math.max(0.55, w);
    const barY = 0.08;
    const cordH = Math.max(0.25, h - 0.1);
    addBox(g, barW * 0.6, 0.024, 0.06, 0, h - 0.012, 0, bundle.metal);
    for (const sx of [-barW * 0.34, barW * 0.34]) {
      addCyl(g, 0.004, 0.004, cordH, sx, barY + cordH * 0.5, 0, bundle.metal, 8, false);
    }
    addBox(g, barW, 0.048, 0.045, 0, barY, 0, bundle.metal);
    addBox(g, barW - 0.04, 0.014, 0.032, 0, barY - 0.024, 0, bundle.emissiveWarm, false);
    return;
  }

  if (shape.silhouette === 'globe_pendant') {
    const cols = Math.max(1, Math.min(4, Math.round(shape.columns || 1)));
    const canopyW = cols > 1 ? Math.max(0.32, w * 0.78) : 0.11;
    if (cols > 1) {
      addBox(g, canopyW, 0.024, 0.07, 0, h - 0.012, 0, bundle.metal);
    } else {
      addCyl(g, 0.055, 0.055, 0.02, 0, h - 0.01, 0, bundle.metal, 18);
    }
    const maxGlobeR = cols > 1 ? Math.min(0.14, (w / cols) * 0.36) : Math.min(0.24, Math.min(w, d) * 0.42);
    const globeR = Math.max(0.075, maxGlobeR);
    for (let c = 0; c < cols; c++) {
      const gx = cols === 1 ? 0 : -w * 0.36 + (c * (w * 0.72)) / (cols - 1);
      const dropOffset = cols > 1 ? (c % 2) * 0.08 : 0;
      const globeY = globeR + dropOffset;
      const cordH = Math.max(0.16, h - globeY - globeR - 0.015);
      addCyl(g, 0.004, 0.004, cordH, gx, globeY + globeR + cordH * 0.5, 0, bundle.metal, 8, false);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(globeR, 22, 16), bundle.emissiveWarm);
      globe.position.set(gx, globeY, 0);
      g.add(globe);
    }
    return;
  }

  if (shape.silhouette === 'wall_sconce') {
    const plate = addCyl(g, 0.048, 0.048, 0.018, 0, h * 0.5, -d * 0.5 + 0.009, bundle.metal, 18);
    plate.rotation.x = Math.PI / 2;
    const arm = addCyl(g, 0.008, 0.008, Math.max(0.08, d * 0.6), 0, h * 0.5, 0, bundle.metal, 10);
    arm.rotation.x = Math.PI / 2;
    const shade = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.06, Math.min(w, h) * 0.35), 18, 14),
      bundle.emissiveWarm
    );
    shade.position.set(0, h * 0.5 + 0.04, d * 0.25);
    g.add(shade);
    return;
  }

  // Floor lamps: true curved arc_floor_lamp OR splayed 3-leg tripod_shade / standing lamp
  const lampH = Math.max(1.2, h);
  const shadeR = Math.max(0.14, Math.min(0.26, Math.min(w, d) * 0.44));
  const text = `${spec?.label ?? ''} ${spec?.subtitle ?? ''}`.toLowerCase();
  const isTripod =
    shape.silhouette === 'tripod_shade' &&
    (shape.legStyle === 'tapered' || /треног|триног|tripod/i.test(text));

  if (shape.silhouette === 'arc_floor_lamp') {
    const baseR = Math.max(0.15, Math.min(0.24, Math.min(w, d) * 0.4));
    const reachZ = Math.min(0.45, Math.max(0.24, d * 0.52));
    addCyl(g, baseR, baseR * 1.04, 0.055, 0, 0.0275, -reachZ * 0.45, bundle.metal, 24);

    // Smooth curved metallic arc stem using TubeGeometry
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0.05, -reachZ * 0.45),
      new THREE.Vector3(0, lampH * 1.06, -reachZ * 0.42),
      new THREE.Vector3(0, lampH - 0.16, reachZ * 0.55)
    );
    const stemGeo = new THREE.TubeGeometry(curve, 24, 0.011, 10, false);
    const stem = new THREE.Mesh(stemGeo, bundle.metal);
    stem.castShadow = true;
    g.add(stem);

    const shadeZ = reachZ * 0.55;
    addCyl(g, shadeR * 0.42, shadeR, 0.24, 0, lampH - 0.24, shadeZ, bundle.primaryDoubleSide, 24);
    addCyl(g, shadeR * 0.55, shadeR * 0.55, 0.02, 0, lampH - 0.34, shadeZ, bundle.emissiveWarm, 18, false);
    return;
  }

  if (isTripod) {
    const collarY = lampH - 0.34;
    const footR = Math.max(0.2, Math.min(0.32, Math.min(w, d) * 0.46));
    addCyl(g, 0.032, 0.032, 0.04, 0, collarY, 0, bundle.metal, 16);
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const start = new THREE.Vector3(Math.cos(ang) * footR, 0, Math.sin(ang) * footR);
      const end = new THREE.Vector3(Math.cos(ang) * 0.02, collarY, Math.sin(ang) * 0.02);
      const legLen = start.distanceTo(end);
      const mid = start.clone().add(end).multiplyScalar(0.5);
      const legMesh = addCyl(g, 0.012, 0.018, legLen, mid.x, mid.y, mid.z, bundle.metal, 12);
      legMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(start).normalize());
    }
    addCyl(g, 0.01, 0.01, 0.18, 0, collarY + 0.09, 0, bundle.metal, 10);
    addCyl(g, shadeR * 0.78, shadeR, 0.28, 0, lampH - 0.16, 0, bundle.primaryDoubleSide, 26);
    addCyl(g, shadeR * 0.55, shadeR * 0.55, 0.02, 0, lampH - 0.27, 0, bundle.emissiveWarm, 18, false);
    return;
  }

  // Standard standing floor lamp
  const baseR = Math.max(0.14, Math.min(0.24, Math.min(w, d) * 0.42));
  addCyl(g, baseR, baseR * 1.04, 0.032, 0, 0.016, 0, bundle.metal, 24);
  addCyl(g, 0.012, 0.015, lampH - 0.22, 0, (lampH - 0.22) * 0.5 + 0.03, 0, bundle.metal, 12);
  addCyl(g, shadeR * 0.72, shadeR, 0.26, 0, lampH - 0.15, 0, bundle.primaryDoubleSide, 24);
  addCyl(g, shadeR * 0.55, shadeR * 0.55, 0.02, 0, lampH - 0.25, 0, bundle.emissiveWarm, 18, false);
}

function createArchMirrorGeometry(w: number, h: number, depth: number): THREE.ExtrudeGeometry {
  const halfW = w * 0.5;
  const r = Math.min(halfW, h * 0.45);
  const straightH = Math.max(0.05, h - r);
  const s = new THREE.Shape();
  s.moveTo(-halfW, 0);
  s.lineTo(halfW, 0);
  s.lineTo(halfW, straightH);
  s.absarc(0, straightH, r, 0, Math.PI, false);
  s.lineTo(-halfW, 0);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: false,
    curveSegments: 24,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

function buildArtModel(
  g: THREE.Group,
  w: number,
  h: number,
  shape: VariantShapeSpec,
  bundle: VariantMaterialBundle,
  ownedMaterials: THREE.Material[],
  isMirror = false
): void {
  const frameT = 0.022;
  const depth = 0.026;
  const useMirrorSurface =
    isMirror || shape.silhouette === 'round_mirror' || shape.silhouette === 'arch_mirror';

  let mirrorGlassMat: THREE.MeshStandardMaterial | null = null;
  if (useMirrorSurface) {
    mirrorGlassMat = new THREE.MeshStandardMaterial({
      color: 0xdce4ea,
      roughness: 0.06,
      metalness: 0.94,
      envMapIntensity: 1.45,
    });
    ownedMaterials.push(mirrorGlassMat);
  }

  if (shape.silhouette === 'round_mirror' && mirrorGlassMat) {
    const rad = Math.max(0.12, Math.min(w, h) * 0.5);
    if (shape.hasBacklight) {
      const halo = addCyl(g, rad + 0.024, rad + 0.024, 0.01, 0, rad, -0.01, bundle.emissiveWarm, 36, false);
      halo.rotation.x = Math.PI / 2;
    }
    const frame = addCyl(g, rad + 0.016, rad + 0.016, depth, 0, rad, 0, bundle.metal, 36);
    frame.rotation.x = Math.PI / 2;
    const face = addCyl(g, rad - 0.004, rad - 0.004, depth + 0.004, 0, rad, 0.004, mirrorGlassMat, 36, false);
    face.rotation.x = Math.PI / 2;
    return;
  }

  if (shape.silhouette === 'arch_mirror' && mirrorGlassMat) {
    if (shape.hasBacklight) {
      const haloGeo = createArchMirrorGeometry(w + 0.024, h + 0.024, 0.01);
      const haloMesh = new THREE.Mesh(haloGeo, bundle.emissiveWarm);
      haloMesh.position.set(0, -0.012, -0.01);
      g.add(haloMesh);
    }
    const frameGeo = createArchMirrorGeometry(w, h, depth);
    const frameMesh = new THREE.Mesh(frameGeo, bundle.metal);
    frameMesh.castShadow = true;
    frameMesh.receiveShadow = true;
    g.add(frameMesh);

    const glassGeo = createArchMirrorGeometry(
      Math.max(0.12, w - frameT * 1.8),
      Math.max(0.16, h - frameT * 1.8),
      0.01
    );
    const glassMesh = new THREE.Mesh(glassGeo, mirrorGlassMat);
    glassMesh.position.set(0, frameT * 0.9, depth * 0.5 + 0.001);
    g.add(glassMesh);
    return;
  }

  // Rectangular framed mirror OR framed artwork / photo
  addBox(g, w, frameT, depth, 0, h - frameT * 0.5, 0, bundle.metal);
  addBox(g, w, frameT, depth, 0, frameT * 0.5, 0, bundle.metal);
  addBox(g, frameT, h - frameT * 2, depth, -w * 0.5 + frameT * 0.5, h * 0.5, 0, bundle.metal);
  addBox(g, frameT, h - frameT * 2, depth, w * 0.5 - frameT * 0.5, h * 0.5, 0, bundle.metal);

  const surfaceMat = useMirrorSurface && mirrorGlassMat ? mirrorGlassMat : (bundle.photoArt ?? bundle.primary);
  addBox(g, w - frameT * 1.9, h - frameT * 1.9, 0.012, 0, h * 0.5, 0.004, surfaceMat, false);
  if (shape.hasBacklight) {
    addBox(g, w - 0.04, h - 0.04, 0.008, 0, h * 0.5, -0.012, bundle.emissiveWarm, false);
  }
}

/**
 * Builds an arbitrary 3D object directly from Gemini-synthesized normalized primitives (`spec.parts`).
 * Preserves true circularity for front-facing portholes/dials/rings (never squashing circles into ovals),
 * bakes primitive axis orientation cleanly so optional Euler rotations never conflict, and grounds
 * floor-standing assemblies flush at y = 0.
 */
function buildCustomPartsModel(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  parts: CustomPartSpec[],
  bundle: VariantMaterialBundle,
  ownedMaterials: THREE.Material[]
): void {
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x181b1a,
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 0.35,
  });
  ownedMaterials.push(darkMat);

  let defaultGlassMat: THREE.Material | null = null;
  const customMatCache = new Map<string, THREE.Material>();

  const resolvePartMaterial = (part: CustomPartSpec): THREE.Material => {
    const hex = part.colorHex && /^#[0-9a-fA-F]{6}$/.test(part.colorHex) ? part.colorHex.toLowerCase() : '';
    if (hex) {
      const cacheKey = `${part.mat}:${hex}`;
      const cached = customMatCache.get(cacheKey);
      if (cached) return cached;

      let mat: THREE.MeshStandardMaterial;
      if (part.mat === 'glass') {
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(hex),
          roughness: 0.08,
          metalness: 0.22,
          transparent: true,
          opacity: 0.62,
          envMapIntensity: 1.5,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
      } else if (part.mat === 'emissive') {
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(hex),
          emissive: new THREE.Color(hex),
          emissiveIntensity: 0.9,
          roughness: 0.28,
          metalness: 0.05,
        });
      } else if (part.mat === 'metal') {
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(hex),
          roughness: 0.28,
          metalness: 0.82,
          envMapIntensity: 1.15,
        });
      } else if (part.mat === 'dark') {
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(hex),
          roughness: 0.62,
          metalness: 0.14,
          envMapIntensity: 0.5,
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(hex),
          roughness: 0.56,
          metalness: 0.05,
          envMapIntensity: 0.65,
        });
      }
      customMatCache.set(cacheKey, mat);
      ownedMaterials.push(mat);
      return mat;
    }

    if (part.mat === 'secondary') return bundle.secondary;
    if (part.mat === 'metal') return bundle.metal;
    if (part.mat === 'emissive') return bundle.emissiveWarm;
    if (part.mat === 'dark') return darkMat;
    if (part.mat === 'glass') {
      if (!defaultGlassMat) {
        defaultGlassMat = createGlassMat(bundle);
        if (!bundle.glass) ownedMaterials.push(defaultGlassMat);
      }
      return defaultGlassMat;
    }
    return bundle.primary;
  };

  const shouldStayCircular = (dimA: number, dimB: number, normA: number, normB: number): boolean => {
    if (Math.abs(normA - normB) <= 0.03) return true;
    const ratio = Math.max(dimA, dimB) / Math.max(0.001, Math.min(dimA, dimB));
    return ratio <= 1.35;
  };

  for (const part of parts) {
    const dimX = Math.max(0.004, part.sx * w);
    const dimY = Math.max(0.004, part.sy * h);
    const dimZ = Math.max(0.004, part.sz * d);
    const posX = part.x * w;
    const posY = part.y * h;
    const posZ = part.z * d;
    const axis = part.axis ?? (part.kind === 'torus' ? 'z' : 'y');
    const mat = resolvePartMaterial(part);
    const castShadow = part.mat !== 'glass' && part.mat !== 'emissive';

    let geo: THREE.BufferGeometry;
    let scaleX = 1;
    let scaleY = 1;
    let scaleZ = 1;

    if (part.kind === 'cylinder') {
      if (axis === 'z') {
        const circular = shouldStayCircular(dimX, dimY, part.sx, part.sy);
        if (circular) {
          const r = Math.max(0.003, Math.min(dimX, dimY) * 0.5);
          geo = new THREE.CylinderGeometry(r, r, dimZ, 28);
        } else {
          geo = new THREE.CylinderGeometry(0.5, 0.5, dimZ, 28);
          scaleX = dimX;
          scaleY = dimY;
        }
        geo.rotateX(Math.PI / 2);
      } else if (axis === 'x') {
        const circular = shouldStayCircular(dimY, dimZ, part.sy, part.sz);
        if (circular) {
          const r = Math.max(0.003, Math.min(dimY, dimZ) * 0.5);
          geo = new THREE.CylinderGeometry(r, r, dimX, 28);
        } else {
          geo = new THREE.CylinderGeometry(0.5, 0.5, dimX, 28);
          scaleY = dimY;
          scaleZ = dimZ;
        }
        geo.rotateZ(Math.PI / 2);
      } else {
        const circular = shouldStayCircular(dimX, dimZ, part.sx, part.sz);
        if (circular) {
          const r = Math.max(0.003, Math.min(dimX, dimZ) * 0.5);
          geo = new THREE.CylinderGeometry(r, r, dimY, 28);
        } else {
          geo = new THREE.CylinderGeometry(0.5, 0.5, dimY, 28);
          scaleX = dimX;
          scaleZ = dimZ;
        }
      }
    } else if (part.kind === 'torus') {
      // TorusGeometry defaults to lying in XY plane with hole axis along +Z
      if (axis === 'z') {
        const circular = shouldStayCircular(dimX, dimY, part.sx, part.sy);
        const diam = Math.max(0.012, circular ? Math.min(dimX, dimY) : Math.max(dimX, dimY));
        const tube = THREE.MathUtils.clamp(dimZ * 0.46, diam * 0.055, diam * 0.22);
        const majorR = Math.max(0.005, diam * 0.5 - tube);
        geo = new THREE.TorusGeometry(majorR, tube, 14, 34);
        if (!circular) {
          scaleX = dimX / diam;
          scaleY = dimY / diam;
        }
      } else if (axis === 'y') {
        const circular = shouldStayCircular(dimX, dimZ, part.sx, part.sz);
        const diam = Math.max(0.012, circular ? Math.min(dimX, dimZ) : Math.max(dimX, dimZ));
        const tube = THREE.MathUtils.clamp(dimY * 0.46, diam * 0.055, diam * 0.22);
        const majorR = Math.max(0.005, diam * 0.5 - tube);
        geo = new THREE.TorusGeometry(majorR, tube, 14, 34);
        geo.rotateX(Math.PI / 2);
        if (!circular) {
          scaleX = dimX / diam;
          scaleZ = dimZ / diam;
        }
      } else {
        const circular = shouldStayCircular(dimY, dimZ, part.sy, part.sz);
        const diam = Math.max(0.012, circular ? Math.min(dimY, dimZ) : Math.max(dimY, dimZ));
        const tube = THREE.MathUtils.clamp(dimX * 0.46, diam * 0.055, diam * 0.22);
        const majorR = Math.max(0.005, diam * 0.5 - tube);
        geo = new THREE.TorusGeometry(majorR, tube, 14, 34);
        geo.rotateY(Math.PI / 2);
        if (!circular) {
          scaleY = dimY / diam;
          scaleZ = dimZ / diam;
        }
      }
    } else if (part.kind === 'sphere') {
      geo = new THREE.SphereGeometry(0.5, 22, 16);
      const uniform =
        Math.abs(part.sx - part.sy) <= 0.03 &&
        Math.abs(part.sy - part.sz) <= 0.03;
      if (uniform) {
        const diam = Math.min(dimX, dimY, dimZ);
        scaleX = diam;
        scaleY = diam;
        scaleZ = diam;
      } else {
        scaleX = dimX;
        scaleY = dimY;
        scaleZ = dimZ;
      }
    } else if (part.kind === 'capsule') {
      if (axis === 'x') {
        const r = Math.max(0.004, Math.min(dimY, dimZ) * 0.5);
        const straight = Math.max(0.002, dimX - r * 2);
        geo = new THREE.CapsuleGeometry(r, straight, 8, 16);
        geo.rotateZ(Math.PI / 2);
      } else if (axis === 'z') {
        const r = Math.max(0.004, Math.min(dimX, dimY) * 0.5);
        const straight = Math.max(0.002, dimZ - r * 2);
        geo = new THREE.CapsuleGeometry(r, straight, 8, 16);
        geo.rotateX(Math.PI / 2);
      } else {
        const r = Math.max(0.004, Math.min(dimX, dimZ) * 0.5);
        const straight = Math.max(0.002, dimY - r * 2);
        geo = new THREE.CapsuleGeometry(r, straight, 8, 16);
      }
    } else {
      geo = new THREE.BoxGeometry(dimX, dimY, dimZ);
    }

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(posX, posY, posZ);
    if (scaleX !== 1 || scaleY !== 1 || scaleZ !== 1) {
      mesh.scale.set(scaleX, scaleY, scaleZ);
    }
    if (part.rotX || part.rotY || part.rotZ) {
      mesh.rotation.set(
        THREE.MathUtils.degToRad(part.rotX ?? 0),
        THREE.MathUtils.degToRad(part.rotY ?? 0),
        THREE.MathUtils.degToRad(part.rotZ ?? 0)
      );
    }
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    g.add(mesh);
  }

  // Ground floor-standing assemblies flush at y = 0 so feet/plinths never float or sink
  g.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(g);
  if (!bounds.isEmpty() && bounds.min.y < 0.35 && Math.abs(bounds.min.y) > 0.002) {
    const shiftY = -bounds.min.y;
    for (const ch of g.children) {
      ch.position.y += shiftY;
    }
  }
}

/**
 * Detailed front-load washing machine / tumble dryer procedural builder (fallback when `spec.parts`
 * is not yet present on an existing item, guaranteeing a crisp circular drum porthole & control fascia).
 */
function buildWasherDryerModel(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  bundle: VariantMaterialBundle,
  ownedMaterials: THREE.Material[]
): void {
  const footH = Math.min(0.024, h * 0.03);
  const lidH = Math.min(0.036, h * 0.045);
  const bodyH = Math.max(0.3, h - footH - lidH);
  const bodyD = Math.max(0.24, d - 0.042);
  const bodyZ = -0.021;
  const frontFaceZ = bodyZ + bodyD * 0.5;

  const darkRubberMat = new THREE.MeshStandardMaterial({
    color: 0x16181a,
    roughness: 0.72,
    metalness: 0.1,
    envMapIntensity: 0.45,
  });
  const bezelDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e21,
    roughness: 0.24,
    metalness: 0.28,
    envMapIntensity: 1.05,
  });
  const drumSteelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa2aa,
    roughness: 0.28,
    metalness: 0.84,
    envMapIntensity: 1.15,
  });
  const doorGlassMat = new THREE.MeshStandardMaterial({
    color: 0x14181d,
    roughness: 0.07,
    metalness: 0.26,
    transparent: true,
    opacity: 0.66,
    envMapIntensity: 1.55,
    depthWrite: false,
  });
  const ledAccentMat = new THREE.MeshStandardMaterial({
    color: 0xd8ebe2,
    emissive: 0x8ec9ad,
    emissiveIntensity: 0.85,
    roughness: 0.25,
    metalness: 0.05,
  });
  ownedMaterials.push(darkRubberMat, bezelDarkMat, drumSteelMat, doorGlassMat, ledAccentMat);

  // 4 adjustable dark rubber leveling feet
  const footX = w * 0.5 - 0.055;
  const footZ = bodyD * 0.5 - 0.055;
  for (const sx of [-footX, footX]) {
    for (const sz of [-footZ, footZ]) {
      addCyl(g, 0.022, 0.024, footH, sx, footH * 0.5, bodyZ + sz, darkRubberMat, 14);
    }
  }

  // Main enameled cabinet carcass + matching top worktop lid
  addBox(g, w - 0.006, bodyH, bodyD, 0, footH + bodyH * 0.5, bodyZ, bundle.primary);
  addBox(g, w, lidH, bodyD + 0.012, 0, footH + bodyH + lidH * 0.5, bodyZ + 0.004, bundle.primary);

  // Upper control fascia divider seam
  const fasciaH = Math.min(0.14, bodyH * 0.19);
  const fasciaY = footH + bodyH - fasciaH * 0.5;
  addBox(g, w - 0.012, 0.004, 0.006, 0, footH + bodyH - fasciaH, frontFaceZ + 0.002, darkRubberMat, false);

  // Detergent dispenser drawer (left) with recessed finger pull
  const drawerW = w * 0.29;
  const drawerH = fasciaH * 0.78;
  const drawerX = -w * 0.31;
  addBox(g, drawerW, drawerH, 0.014, drawerX, fasciaY, frontFaceZ + 0.006, bundle.primary);
  addBox(g, drawerW * 0.72, 0.014, 0.008, drawerX, fasciaY - drawerH * 0.26, frontFaceZ + 0.012, darkRubberMat, false);

  // Central rotary program selector dial
  const dialR = Math.min(0.032, fasciaH * 0.25);
  const dialRing = addCyl(g, dialR, dialR, 0.022, 0, fasciaY, frontFaceZ + 0.011, drumSteelMat, 24, false);
  dialRing.rotation.x = Math.PI / 2;
  const dialCap = addCyl(g, dialR * 0.76, dialR * 0.76, 0.026, 0, fasciaY, frontFaceZ + 0.013, bezelDarkMat, 22, false);
  dialCap.rotation.x = Math.PI / 2;

  // Right glossy black LED display panel + glowing readout bar + touch indicators
  const dispW = w * 0.31;
  const dispH = fasciaH * 0.56;
  const dispX = w * 0.28;
  addBox(g, dispW, dispH, 0.012, dispX, fasciaY, frontFaceZ + 0.005, bezelDarkMat, false);
  addBox(g, dispW * 0.42, dispH * 0.24, 0.004, dispX - dispW * 0.14, fasciaY + dispH * 0.08, frontFaceZ + 0.011, ledAccentMat, false);
  for (let i = 0; i < 3; i++) {
    addBox(g, 0.018, 0.007, 0.004, dispX - dispW * 0.24 + i * 0.032, fasciaY - dispH * 0.24, frontFaceZ + 0.011, drumSteelMat, false);
  }

  // Front-load circular drum porthole window
  const drumCenterY = footH + (bodyH - fasciaH) * 0.53;
  const outerR = Math.min(w * 0.365, (bodyH - fasciaH) * 0.38);
  const tubeR = outerR * 0.19;
  const torusMajorR = Math.max(0.04, outerR - tubeR);

  // Outer glossy black circular door bezel (TorusGeometry lies in XY plane facing +Z)
  const bezelGeo = new THREE.TorusGeometry(torusMajorR, tubeR, 16, 40);
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelDarkMat);
  bezelMesh.position.set(0, drumCenterY, frontFaceZ + tubeR * 0.55);
  bezelMesh.castShadow = true;
  bezelMesh.receiveShadow = true;
  g.add(bezelMesh);

  // Subtle dark inner rubber door gasket
  const gasketGeo = new THREE.TorusGeometry(torusMajorR * 0.84, tubeR * 0.42, 12, 32);
  const gasketMesh = new THREE.Mesh(gasketGeo, darkRubberMat);
  gasketMesh.position.set(0, drumCenterY, frontFaceZ + 0.008);
  g.add(gasketMesh);

  // Deep recessed metallic stainless drum backplate + 3 radial laundry lifter paddles
  const innerDrumR = Math.max(0.05, torusMajorR - tubeR * 0.55);
  const drumCavity = addCyl(g, innerDrumR, innerDrumR, 0.014, 0, drumCenterY, frontFaceZ + 0.004, darkRubberMat, 32, false);
  drumCavity.rotation.x = Math.PI / 2;
  const drumBack = addCyl(g, innerDrumR * 0.82, innerDrumR * 0.82, 0.016, 0, drumCenterY, frontFaceZ + 0.007, drumSteelMat, 30, false);
  drumBack.rotation.x = Math.PI / 2;
  for (let p = 0; p < 3; p++) {
    const ang = (p / 3) * Math.PI * 2 + 0.4;
    const paddle = addBox(
      g,
      innerDrumR * 0.45,
      0.016,
      0.014,
      Math.cos(ang) * innerDrumR * 0.36,
      drumCenterY + Math.sin(ang) * innerDrumR * 0.36,
      frontFaceZ + 0.012,
      darkRubberMat,
      false
    );
    paddle.rotation.z = ang;
  }

  // Smoked dark glossy circular glass porthole pane
  const glassPane = addCyl(g, innerDrumR * 0.98, innerDrumR * 0.98, 0.016, 0, drumCenterY, frontFaceZ + tubeR * 0.72, doorGlassMat, 36, false);
  glassPane.rotation.x = Math.PI / 2;

  // Ergonomic side door handle tab (right-upper edge of porthole rim) + left hinge plate
  const handleAng = 0.35;
  addBox(
    g,
    0.028,
    outerR * 0.42,
    tubeR * 1.4,
    Math.cos(handleAng) * (outerR - 0.006),
    drumCenterY + Math.sin(handleAng) * (outerR - 0.006),
    frontFaceZ + tubeR * 0.65,
    bezelDarkMat
  );
  addBox(g, 0.022, outerR * 0.34, 0.016, -outerR + 0.004, drumCenterY, frontFaceZ + 0.008, drumSteelMat, false);

  // Bottom-right drain filter service hatch
  addBox(g, w * 0.19, 0.075, 0.006, w * 0.32, footH + 0.065, frontFaceZ + 0.003, darkRubberMat, false);
  addBox(g, w * 0.175, 0.064, 0.008, w * 0.32, footH + 0.065, frontFaceZ + 0.004, bundle.primary, false);
}

/**
 * Smart domain-aware fallback builder for `bath_fixtures`, `kitchen`, `media_decor`, and `decor`
 * when `spec.parts` has not yet been generated (e.g. legacy saved items in Firestore).
 */
function buildApplianceOrFixtureFallback(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  spec: ObjectVariantSpec,
  bundle: VariantMaterialBundle,
  ownedMaterials: THREE.Material[]
): void {
  const text = `${spec.label} ${spec.subtitle} ${spec.specsText ?? ''}`.toLowerCase();

  // 1. Washing machine / tumble dryer
  if (/стиральн|сушильн|washer|washing|dryer|beko|wspe|indesit|candy|haier.*hw|bosch.*w/i.test(text)) {
    buildWasherDryerModel(g, w, h, d, bundle, ownedMaterials);
    return;
  }

  // 2. Refrigerator / tall freezer
  if (/холодильник|морозильн|fridge|refrigerator/i.test(text)) {
    const footH = 0.03;
    const bodyH = Math.max(0.5, h - footH);
    const bodyD = Math.max(0.3, d - 0.03);
    const doorT = 0.024;
    const frontZ = bodyD * 0.5;
    const darkSeam = createDarkRevealMat();
    ownedMaterials.push(darkSeam);

    addBox(g, w - 0.04, footH, bodyD - 0.04, 0, footH * 0.5, -0.01, darkSeam);
    addBox(g, w, bodyH, bodyD, 0, footH + bodyH * 0.5, -0.015, bundle.primary);
    const splitY = footH + bodyH * 0.36;
    const lowerH = splitY - footH - 0.008;
    const upperH = footH + bodyH - splitY - 0.008;
    addBox(g, w - 0.008, lowerH, doorT, 0, footH + lowerH * 0.5, frontZ, bundle.primary);
    addBox(g, w - 0.008, upperH, doorT, 0, splitY + 0.008 + upperH * 0.5, frontZ, bundle.primary);
    addBox(g, w - 0.01, 0.008, 0.016, 0, splitY, frontZ + 0.002, darkSeam, false);
    addBox(g, 0.016, Math.min(0.42, upperH * 0.45), 0.024, -w * 0.42, splitY + upperH * 0.32, frontZ + 0.02, bundle.metal);
    addBox(g, 0.016, Math.min(0.28, lowerH * 0.45), 0.024, -w * 0.42, footH + lowerH * 0.65, frontZ + 0.02, bundle.metal);
    return;
  }

  // 3. Oven / microwave / dishwasher
  if (/духов|микроволн|посудомо|oven|microwave|dishwasher/i.test(text)) {
    const darkMat = createDarkRevealMat();
    const glassMat = createGlassMat(bundle);
    ownedMaterials.push(darkMat);
    if (!bundle.glass) ownedMaterials.push(glassMat);

    const bodyD = Math.max(0.22, d - 0.03);
    const frontZ = bodyD * 0.5;
    addBox(g, w, h, bodyD, 0, h * 0.5, -0.015, bundle.primary);
    // Upper control bar with rotary knobs
    const ctrlH = Math.min(0.12, h * 0.22);
    addBox(g, w - 0.01, ctrlH, 0.016, 0, h - ctrlH * 0.5 - 0.005, frontZ + 0.006, darkMat);
    for (const kx of [-w * 0.28, w * 0.28]) {
      const knob = addCyl(g, 0.02, 0.02, 0.02, kx, h - ctrlH * 0.5 - 0.005, frontZ + 0.02, bundle.metal, 18, false);
      knob.rotation.x = Math.PI / 2;
    }
    // Front door window + horizontal handle bar
    const doorH = Math.max(0.15, h - ctrlH - 0.025);
    addBox(g, w - 0.018, doorH, 0.018, 0, doorH * 0.5 + 0.01, frontZ + 0.006, darkMat);
    addBox(g, w * 0.72, doorH * 0.56, 0.008, 0, doorH * 0.48 + 0.01, frontZ + 0.015, glassMat, false);
    addBox(g, w * 0.78, 0.016, 0.028, 0, doorH - 0.035, frontZ + 0.026, bundle.metal);
    return;
  }

  // 4. Toilet
  if (/унитаз|биде|инсталляц|toilet|bidet/i.test(text)) {
    const seatY = Math.min(0.43, h * 0.52);
    const bowlD = d * 0.62;
    const cisternD = d * 0.28;
    addCyl(g, w * 0.34, w * 0.38, seatY * 0.68, 0, seatY * 0.34, d * 0.08, bundle.primary, 24);
    addCyl(g, w * 0.46, w * 0.38, seatY * 0.38, 0, seatY * 0.82, d * 0.14, bundle.primary, 26);
    const rimGeo = new THREE.TorusGeometry(w * 0.34, 0.028, 12, 28);
    rimGeo.rotateX(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, bundle.secondary);
    rim.position.set(0, seatY + 0.02, d * 0.14);
    g.add(rim);
    if (h > 0.58) {
      const cisH = h - seatY * 0.4;
      addBox(g, w * 0.92, cisH, cisternD, 0, seatY * 0.4 + cisH * 0.5, -d * 0.5 + cisternD * 0.5, bundle.primary);
      addCyl(g, 0.028, 0.028, 0.014, 0, h + 0.005, -d * 0.5 + cisternD * 0.5, bundle.metal, 18, false);
    }
    addBox(g, w * 0.12, 0.01, bowlD * 0.1, 0, seatY + 0.03, -d * 0.12, bundle.metal, false);
    return;
  }

  // 5. Bathtub
  if (/ванн|купел|bath|tub/i.test(text) && !/тумб|шкаф|зеркал/i.test(text)) {
    const rimT = Math.min(0.075, Math.min(w, d) * 0.11);
    const cavityMat = createShadedInteriorMat(bundle, true);
    ownedMaterials.push(cavityMat);
    addBox(g, w, h, rimT, 0, h * 0.5, d * 0.5 - rimT * 0.5, bundle.primary);
    addBox(g, w, h, rimT, 0, h * 0.5, -d * 0.5 + rimT * 0.5, bundle.primary);
    addBox(g, rimT, h, d - rimT * 2, -w * 0.5 + rimT * 0.5, h * 0.5, 0, bundle.primary);
    addBox(g, rimT, h, d - rimT * 2, w * 0.5 - rimT * 0.5, h * 0.5, 0, bundle.primary);
    addBox(g, w - rimT * 1.8, 0.08, d - rimT * 1.8, 0, 0.08, 0, cavityMat, false);
    addCyl(g, 0.026, 0.026, 0.01, -w * 0.3, 0.125, 0, bundle.metal, 16, false);
    return;
  }

  // 5b. Dedicated Lauter Velvet 21СК6696С wall-mounted bath mixer (244 x 206 mm, 188 mm spout reach, 150 mm inlets)
  if (spec.id === 'bath_lauter_velvet_21ck6696c') {
    buildLauterVelvetMixerModel(g, bundle, ownedMaterials);
    return;
  }

  // 6. Bathroom vanity / sink cabinet
  if (spec.type === 'bath_fixtures') {
    const legH = Math.min(0.14, h * 0.16);
    const topT = 0.045;
    const bodyH = Math.max(0.24, h - legH - topT);
    const darkReveal = createDarkRevealMat();
    ownedMaterials.push(darkReveal);

    buildLegs(g, w, d, legH, 'straight', bundle.metal, 2);
    addBox(g, w, bodyH, d - 0.02, 0, legH + bodyH * 0.5, -0.01, bundle.primary);
    // Two drawer fronts + horizontal handles
    const dH = (bodyH - 0.02) * 0.5;
    for (let r = 0; r < 2; r++) {
      const cy = legH + 0.008 + dH * 0.5 + r * (dH + 0.006);
      addBox(g, w - 0.012, dH, 0.018, 0, cy, d * 0.5 - 0.009, bundle.primary);
      addHandle(g, 0, cy + dH * 0.28, d * 0.5, 'horizontal_bar', bundle.metal);
    }
    // Ceramic countertop + recessed basin + curved faucet
    addBox(g, w + 0.016, topT, d + 0.016, 0, legH + bodyH + topT * 0.5, 0, bundle.secondary);
    addBox(g, w * 0.56, 0.012, d * 0.56, 0, h + 0.002, 0.02, darkReveal, false);
    addCyl(g, 0.02, 0.022, 0.16, 0, h + 0.08, -d * 0.34, bundle.metal, 16);
    const spout = addCyl(g, 0.012, 0.012, 0.13, 0, h + 0.15, -d * 0.24, bundle.metal, 14);
    spout.rotation.x = Math.PI / 2;
    return;
  }

  // 7. TV / Monitor / Media screen
  if (spec.type === 'media_decor' || /телевизор|монитор|экран|tv|oled|qled/i.test(text)) {
    const darkScreen = createDarkRevealMat();
    ownedMaterials.push(darkScreen);
    const standH = Math.min(0.14, h * 0.16);
    const screenH = Math.max(0.24, h - standH);
    const screenT = Math.min(0.055, d * 0.45);
    addBox(g, w, screenH, screenT, 0, standH + screenH * 0.5, 0, bundle.metal);
    addBox(g, w - 0.028, screenH - 0.028, 0.008, 0, standH + screenH * 0.5, screenT * 0.5 + 0.002, darkScreen, false);
    for (const sx of [-w * 0.32, w * 0.32]) {
      addBox(g, 0.022, standH, 0.024, sx, standH * 0.5, 0, bundle.metal);
      addBox(g, 0.026, 0.014, Math.max(0.18, d), sx, 0.007, 0.02, bundle.metal);
    }
    return;
  }

  // 7b. Potted indoor plant / ficus / monstera / tree in planter
  if (/растен|цвет|фикус|монстер|пальм|дерев|кашпо|горшок|plant|ficus|monstera|tree|pot/i.test(text)) {
    const potR = Math.max(0.09, Math.min(w, d) * 0.34);
    const potH = Math.min(0.45, h * 0.36);
    const soilMat = createDarkRevealMat();
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x3b6340,
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.3,
    });
    const stemMat = new THREE.MeshStandardMaterial({
      color: 0x5c4632,
      roughness: 0.85,
      metalness: 0.02,
    });
    ownedMaterials.push(soilMat, leafMat, stemMat);

    addCyl(g, potR, potR * 0.82, potH, 0, potH * 0.5, 0, bundle.primary, 24);
    addCyl(g, potR * 0.92, potR * 0.92, 0.02, 0, potH - 0.015, 0, soilMat, 20, false);
    const canopyBaseY = potH + (h - potH) * 0.28;
    addCyl(g, 0.016, 0.024, Math.max(0.12, canopyBaseY - potH + 0.1), 0, potH + (canopyBaseY - potH) * 0.5, 0, stemMat, 10);
    const canopyR = Math.max(0.12, Math.min(w, d) * 0.36);
    const crownH = Math.max(0.18, h - canopyBaseY);
    const clusterCoords: Array<[number, number, number, number]> = [
      [0, canopyBaseY + crownH * 0.55, 0, canopyR * 0.82],
      [-canopyR * 0.52, canopyBaseY + crownH * 0.35, canopyR * 0.32, canopyR * 0.65],
      [canopyR * 0.5, canopyBaseY + crownH * 0.42, -canopyR * 0.28, canopyR * 0.68],
      [canopyR * 0.22, canopyBaseY + crownH * 0.22, canopyR * 0.48, canopyR * 0.58],
      [-canopyR * 0.28, canopyBaseY + crownH * 0.66, -canopyR * 0.3, canopyR * 0.55],
    ];
    for (const [lx, ly, lz, lr] of clusterCoords) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(lr, 16, 12), leafMat);
      puff.position.set(lx, ly, lz);
      puff.scale.set(1.12, 0.78, 1.05);
      puff.castShadow = true;
      puff.receiveShadow = true;
      g.add(puff);
    }
    return;
  }

  // 7c. Sculptural ceramic vase / tabletop decor
  if (spec.type === 'decor') {
    const rad = Math.min(w, d) * 0.42;
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(rad * 0.72, 0),
      new THREE.Vector2(rad, h * 0.34),
      new THREE.Vector2(rad * 0.78, h * 0.66),
      new THREE.Vector2(rad * 0.42, h * 0.84),
      new THREE.Vector2(rad * 0.5, h),
      new THREE.Vector2(rad * 0.4, h),
    ];
    const vaseGeo = new THREE.LatheGeometry(pts, 28);
    vaseGeo.computeVertexNormals();
    const vase = new THREE.Mesh(vaseGeo, bundle.primary);
    vase.castShadow = true;
    vase.receiveShadow = true;
    g.add(vase);
    return;
  }

  // 8. Generic clean cabinet module with doors & handles (never a blank featureless block)
  const topT = 0.024;
  const baseH = Math.min(0.09, h * 0.12);
  const bodyH = Math.max(0.16, h - topT - baseH);
  const cols = w >= 0.9 ? 2 : 1;
  addBox(g, w - 0.04, baseH, d - 0.04, 0, baseH * 0.5, -0.01, bundle.metal);
  addBox(g, w, bodyH, d - 0.02, 0, baseH + bodyH * 0.5, -0.01, bundle.primary);
  addBox(g, w + 0.01, topT, d + 0.01, 0, h - topT * 0.5, 0, bundle.secondary);
  const doorW = (w - 0.01 * (cols + 1)) / cols;
  for (let c = 0; c < cols; c++) {
    const cx = -w * 0.5 + 0.01 + doorW * 0.5 + c * (doorW + 0.01);
    addBox(g, doorW, bodyH - 0.014, 0.018, cx, baseH + bodyH * 0.5, d * 0.5 - 0.009, bundle.primary);
    addHandle(g, cx, baseH + bodyH - 0.025, d * 0.5, 'edge_pull', bundle.metal);
  }
}

/**
 * Bespoke architectural 3D model of the wall-mounted Lauter Velvet 21СК6696С chrome bath mixer:
 *   - Total width: 244 mm (x = -0.108 .. +0.136 around midpoint of 150 mm wall inlets)
 *   - Total depth from wall: 206 mm (z = 0.000 .. +0.206, wall backplate at z = 0)
 *   - Spout reach to aerator: 188 mm (z = 0.188), flat-topped left-mounted blade spout
 *   - Wall rosette spacing: 150 mm (x = -0.075 hot left, x = +0.075 cold right), axis at y = 0.055
 */
function buildLauterVelvetMixerModel(
  g: THREE.Group,
  bundle: VariantMaterialBundle,
  ownedMaterials: THREE.Material[]
): void {
  const chromeMat = bundle.metal;
  const darkSeamMat = createDarkRevealMat();
  const aeratorMeshMat = new THREE.MeshStandardMaterial({
    color: 0x3b4044,
    roughness: 0.55,
    metalness: 0.55,
  });
  ownedMaterials.push(darkSeamMat, aeratorMeshMat);

  const axisY = 0.055; // Rosette & barrel centerline height above local y = 0 (bottom G1/2" tip clears y >= 0.008)
  const barrelZ = 0.074; // Horizontal barrel axis distance from wall plane (z = 0)
  const barrelR = 0.021; // Ø 42 mm cylindrical body

  // 1) Twin conical wall escutcheon rosettes + hex union nuts + rear connector necks (exact 150 mm c/c)
  const rosettePts = [
    new THREE.Vector2(0.034, 0.0),
    new THREE.Vector2(0.034, 0.003),
    new THREE.Vector2(0.0285, 0.011),
    new THREE.Vector2(0.0215, 0.02),
    new THREE.Vector2(0.0156, 0.027),
    new THREE.Vector2(0.013, 0.027),
  ];
  const rosetteGeo = new THREE.LatheGeometry(rosettePts, 32);
  rosetteGeo.rotateX(Math.PI / 2);

  const gasketGeo = new THREE.CylinderGeometry(0.0338, 0.0338, 0.0014, 28);
  gasketGeo.rotateX(Math.PI / 2);

  const hexNutGeo = new THREE.CylinderGeometry(0.0174, 0.0174, 0.0165, 6);
  hexNutGeo.rotateX(Math.PI / 2);

  const neckGeo = new THREE.CylinderGeometry(0.0128, 0.0132, 0.032, 20);
  neckGeo.rotateX(Math.PI / 2);

  for (const sx of [-0.075, 0.075]) {
    const gasket = new THREE.Mesh(gasketGeo, darkSeamMat);
    gasket.position.set(sx, axisY, 0.0007);
    g.add(gasket);

    const ros = new THREE.Mesh(rosetteGeo, chromeMat);
    ros.position.set(sx, axisY, 0.0);
    ros.castShadow = true;
    ros.receiveShadow = true;
    g.add(ros);

    const nut = new THREE.Mesh(hexNutGeo, chromeMat);
    nut.position.set(sx, axisY, 0.0345);
    nut.rotation.z = Math.PI / 6;
    nut.castShadow = true;
    nut.receiveShadow = true;
    g.add(nut);

    const neck = new THREE.Mesh(neckGeo, chromeMat);
    neck.position.set(sx, axisY, 0.056);
    neck.castShadow = true;
    g.add(neck);
  }

  // 2) Main horizontal cylindrical body (x = -0.105 .. +0.095 -> 200 mm)
  const mainBodyLen = 0.2;
  const mainBodyMidX = -0.005;
  const mainBodyGeo = new THREE.CylinderGeometry(barrelR, barrelR, mainBodyLen, 32);
  mainBodyGeo.rotateZ(Math.PI / 2);
  const mainBody = new THREE.Mesh(mainBodyGeo, chromeMat);
  mainBody.position.set(mainBodyMidX, axisY, barrelZ);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  g.add(mainBody);

  // Flush recessed circular chrome end disc on left cap (x = -0.108)
  const leftGrooveGeo = new THREE.CylinderGeometry(0.0188, 0.0188, 0.0018, 28);
  leftGrooveGeo.rotateZ(Math.PI / 2);
  const leftGroove = new THREE.Mesh(leftGrooveGeo, darkSeamMat);
  leftGroove.position.set(-0.1054, axisY, barrelZ);
  g.add(leftGroove);

  const leftCapGeo = new THREE.CylinderGeometry(0.0176, 0.0182, 0.0028, 28);
  leftCapGeo.rotateZ(Math.PI / 2);
  const leftCap = new THREE.Mesh(leftCapGeo, chromeMat);
  leftCap.position.set(-0.1066, axisY, barrelZ);
  leftCap.castShadow = true;
  g.add(leftCap);

  // 3) Right rotating cartridge sleeve & ultra-slim flat side lever (extends to x = +0.136 -> total width 244 mm!)
  const seamGeo = new THREE.CylinderGeometry(barrelR - 0.0005, barrelR - 0.0005, 0.002, 28);
  seamGeo.rotateZ(Math.PI / 2);
  const seam = new THREE.Mesh(seamGeo, darkSeamMat);
  seam.position.set(0.0956, axisY, barrelZ);
  g.add(seam);

  const capLen = 0.0395;
  const handleCapGeo = new THREE.CylinderGeometry(barrelR, barrelR, capLen, 32);
  handleCapGeo.rotateZ(Math.PI / 2);
  const handleCap = new THREE.Mesh(handleCapGeo, chromeMat);
  handleCap.position.set(0.0965 + capLen * 0.5, axisY, barrelZ);
  handleCap.castShadow = true;
  handleCap.receiveShadow = true;
  g.add(handleCap);

  // Minimalist flat-blade side paddle lever projecting forward (+Z) on right end
  const leverLen = 0.072;
  const leverGeo = new RoundedBoxGeometry(0.0105, 0.0056, leverLen, 3, 0.0022);
  const lever = new THREE.Mesh(leverGeo, chromeMat);
  lever.position.set(0.1235, axisY - 0.002, barrelZ + 0.014 + leverLen * 0.5);
  lever.rotation.x = 0.04;
  lever.castShadow = true;
  lever.receiveShadow = true;
  g.add(lever);

  // 4) Sculpted flat-topped architectural left-mounted spout (reach 188 mm to aerator, total 206 mm from wall)
  const spoutX = -0.078; // Positioned cleanly on the left over the hot inlet, matching both product photos
  const spoutW = 0.035;
  const spoutShape = new THREE.Shape();
  // Profile in (Z, Y) plane: z runs horizontally, y runs vertically
  spoutShape.moveTo(barrelZ - 0.002, axisY + barrelR); // Flush tangent with top of cylindrical barrel
  spoutShape.lineTo(0.204, axisY + barrelR - 0.003); // Razor-flat gently pitched top deck out to tip
  spoutShape.quadraticCurveTo(0.2065, axisY + barrelR - 0.0035, 0.206, axisY + barrelR - 0.0085); // Crisp rounded nose
  spoutShape.lineTo(0.205, axisY + 0.0085); // Slim 10 mm tip thickness
  spoutShape.lineTo(0.145, axisY + 0.0075); // Clean flat underside of blade
  spoutShape.quadraticCurveTo(0.106, axisY + 0.006, 0.091, axisY - 0.015); // Smooth swept fillet into barrel underside
  spoutShape.lineTo(barrelZ, axisY - 0.015);
  spoutShape.closePath();

  const spoutGeo = new THREE.ExtrudeGeometry(spoutShape, {
    depth: spoutW,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0016,
    bevelSegments: 3,
    curveSegments: 16,
  });
  // ExtrudeGeometry builds shape in (X=z, Y=y) and extrudes along +Z=width; rotate so shape X -> +Z, extrude Z -> +X
  spoutGeo.translate(0, 0, -spoutW * 0.5);
  spoutGeo.rotateY(-Math.PI / 2);
  const spoutMesh = new THREE.Mesh(spoutGeo, chromeMat);
  spoutMesh.position.set(spoutX, 0, 0);
  spoutMesh.castShadow = true;
  spoutMesh.receiveShadow = true;
  g.add(spoutMesh);

  // Recessed circular aerator collar & mesh nozzle centered at exact 188 mm reach (z = 0.188)
  const aeratorHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0145, 0.0115, 0.0095, 24),
    chromeMat
  );
  aeratorHousing.position.set(spoutX, axisY + 0.0035, 0.188);
  aeratorHousing.castShadow = true;
  g.add(aeratorHousing);

  const aeratorMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0102, 0.0102, 0.002, 20),
    aeratorMeshMat
  );
  aeratorMesh.position.set(spoutX, axisY - 0.0015, 0.188);
  g.add(aeratorMesh);

  // 5) Bottom G1/2" threaded shower hose outlet under left-center of barrel (x = -0.036, z = 0.074)
  const hoseX = -0.036;
  const hoseNeck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0138, 0.0124, 0.009, 20),
    chromeMat
  );
  hoseNeck.position.set(hoseX, axisY - barrelR - 0.002, barrelZ);
  g.add(hoseNeck);

  const threadBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0104, 0.0104, 0.015, 22),
    chromeMat
  );
  threadBarrel.position.set(hoseX, axisY - barrelR - 0.013, barrelZ);
  threadBarrel.castShadow = true;
  g.add(threadBarrel);

  const threadRingGeo = new THREE.TorusGeometry(0.0105, 0.00075, 6, 20);
  threadRingGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const ring = new THREE.Mesh(threadRingGeo, chromeMat);
    ring.position.set(hoseX, axisY - barrelR - 0.0085 - i * 0.0024, barrelZ);
    g.add(ring);
  }

  const hoseBore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0072, 0.0072, 0.002, 16),
    darkSeamMat
  );
  hoseBore.position.set(hoseX, axisY - barrelR - 0.0205, barrelZ);
  g.add(hoseBore);
}

/**
 * Disposes all geometries and any locally owned materials inside a procedural variant model group.
 */
export function disposeVariantModelGroup(group: THREE.Object3D): void {
  if (group.userData.isGlbModel) {
    disposeGlbModelGroup(group);
    return;
  }
  const owned = group.userData.ownedMaterials as THREE.Material[] | undefined;
  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      (child as THREE.Mesh).geometry.dispose();
    }
  });
  if (owned) {
    for (const m of owned) m.dispose();
  }
}

/**
 * Builds a complete, wall-aligned, floor-grounded procedural 3D replacement model for an editable slot.
 * Returns the configured THREE.Group and the local XZ pivot point for centered self-axis rotation.
 */
export function buildVariantReplacementModel(
  objectId: string,
  spec: ObjectVariantSpec,
  bundle: VariantMaterialBundle,
  origLocalBox: THREE.Box3
): { group: THREE.Group; pivotLocal: THREE.Vector3 } | null {
  const hasCustomParts = Array.isArray(spec.parts) && spec.parts.length >= 2;
  const shape = inferShapeSpecForVariant(spec);
  if (
    !hasCustomParts &&
    !shape &&
    !spec.isCustom &&
    spec.id !== 'bath_lauter_velvet_21ck6696c'
  ) {
    return null;
  }

  const placement = getSlotPlacement(objectId);
  const origSize = new THREE.Vector3();
  const origCenter = new THREE.Vector3();
  origLocalBox.getSize(origSize);
  origLocalBox.getCenter(origCenter);

  // Determine the original slot's canonical width (perpendicular to front), height (Y), and depth (along front)
  const rotated90 = Math.abs(Math.sin(placement.facingYaw)) > 0.7;
  const slotW = Math.max(0.24, rotated90 ? origSize.z : origSize.x);
  const slotH = Math.max(0.18, origSize.y);
  const slotD = Math.max(0.06, rotated90 ? origSize.x : origSize.z);

  // Use exact parsed dimensions from user specsText when present, otherwise fit the original slot gracefully
  let targetW = spec.dimensionsM?.[0] ?? slotW;
  let targetH = spec.dimensionsM?.[1] ?? slotH;
  let targetD = spec.dimensionsM?.[2] ?? slotD;

  // Give vitrines & shelving natural architectural height even when replacing a low console/dresser
  if (!spec.dimensionsM && !hasCustomParts && spec.type === 'storage' && shape) {
    if (shape.silhouette === 'vitrine_cabinet') {
      targetH = Math.max(slotH, 1.38);
      targetW = Math.min(slotW, Math.max(0.85, slotW * 0.72));
      targetD = Math.max(slotD, 0.38);
    } else if (shape.silhouette === 'open_shelving') {
      targetH = Math.max(slotH, 1.52);
      targetD = Math.max(slotD, 0.34);
    }
  }

  // Prevent straight/low-modular sofas without explicit dimensions from inheriting a 1.72 m L-sectional chaise depth
  if (!spec.dimensionsM && !hasCustomParts && spec.type === 'sofa' && shape && shape.silhouette !== 'l_sectional') {
    targetD = Math.min(slotD, 1.06);
    targetW = Math.min(slotW, 2.45);
  }

  targetW = THREE.MathUtils.clamp(targetW, 0.16, 4.8);
  targetH = THREE.MathUtils.clamp(targetH, 0.1, 2.75);
  targetD = THREE.MathUtils.clamp(targetD, 0.04, 3.6);

  const modelGroup = new THREE.Group();
  modelGroup.name = `VariantModel_${spec.id}`;
  modelGroup.userData.isVariantModel = true;
  const ownedMaterials: THREE.Material[] = [];

  if (hasCustomParts && spec.parts) {
    buildCustomPartsModel(modelGroup, targetW, targetH, targetD, spec.parts, bundle, ownedMaterials);
  } else if (spec.type === 'storage' && shape) {
    buildStorageModel(modelGroup, targetW, targetH, targetD, shape, bundle, ownedMaterials);
  } else if (spec.type === 'table' && shape) {
    buildTableModel(modelGroup, targetW, targetH, targetD, shape, bundle, ownedMaterials, spec);
  } else if (spec.type === 'chair' && shape) {
    buildChairModel(modelGroup, targetW, targetH, targetD, shape, bundle, spec);
  } else if (spec.type === 'sofa' && shape) {
    buildSofaModel(modelGroup, targetW, targetH, targetD, shape, bundle, spec);
  } else if (spec.type === 'bed' && shape) {
    buildBedModel(modelGroup, targetW, targetH, targetD, shape, bundle, ownedMaterials, spec);
  } else if (spec.type === 'lighting' && shape) {
    buildLightingModel(modelGroup, targetW, targetH, targetD, shape, bundle, spec);
  } else if ((spec.type === 'art' || spec.type === 'mirror') && shape) {
    buildArtModel(modelGroup, targetW, targetH, shape, bundle, ownedMaterials, spec.type === 'mirror');
  } else if (spec.id === 'bath_lauter_velvet_21ck6696c') {
    buildLauterVelvetMixerModel(modelGroup, bundle, ownedMaterials);
  } else if (
    spec.isCustom &&
    (spec.type === 'bath_fixtures' || spec.type === 'kitchen' || spec.type === 'media_decor' || spec.type === 'decor')
  ) {
    buildApplianceOrFixtureFallback(modelGroup, targetW, targetH, targetD, spec, bundle, ownedMaterials);
  } else {
    return null;
  }

  modelGroup.userData.ownedMaterials = ownedMaterials;

  // Position & orient the model cleanly in the original editable slot's local space
  const frontX = Math.sin(placement.facingYaw);
  const frontZ = Math.cos(placement.facingYaw);

  let posX = origCenter.x;
  let posZ = origCenter.z;
  let posY = 0;

  if (placement.ceilingAnchored) {
    posY = origLocalBox.max.y - targetH;
  } else if (
    spec.type === 'mirror' &&
    shape?.silhouette === 'round_mirror' &&
    placement.elevatedByDefault
  ) {
    const diam = Math.max(0.56, Math.min(targetW, targetH));
    posY = Math.max(origLocalBox.min.y, origCenter.y - diam * 0.42);
  } else if (
    placement.elevatedByDefault &&
    (shape?.legStyle === 'floating' ||
      spec.type === 'art' ||
      spec.type === 'mirror' ||
      spec.type === 'lighting')
  ) {
    posY = origLocalBox.min.y;
  } else {
    // Floor-standing furniture sits flush on floor (y = 0 or origMinY if floor-grounded)
    posY = origLocalBox.min.y > 0.08 ? 0 : Math.max(0, origLocalBox.min.y);
  }

  // Anchor the back face flush to the wall edge of the original object so deeper/shallower items never clip into walls
  if (placement.backAnchor) {
    if (frontZ > 0.7) {
      // Faces +Z, back edge is at origLocalBox.min.z
      posZ = origLocalBox.min.z + targetD * 0.5;
    } else if (frontZ < -0.7) {
      // Faces -Z, back edge is at origLocalBox.max.z
      posZ = origLocalBox.max.z - targetD * 0.5;
    } else if (frontX > 0.7) {
      // Faces +X, back edge is at origLocalBox.min.x
      posX = origLocalBox.min.x + targetD * 0.5;
    } else if (frontX < -0.7) {
      // Faces -X, back edge is at origLocalBox.max.x
      posX = origLocalBox.max.x - targetD * 0.5;
    }
  }

  modelGroup.position.set(posX, posY, posZ);
  modelGroup.rotation.y = placement.facingYaw;
  modelGroup.updateMatrix();
  modelGroup.traverse((ch) => {
    ch.updateMatrix();
    ch.matrixAutoUpdate = false;
  });

  return {
    group: modelGroup,
    pivotLocal: new THREE.Vector3(posX, 0, posZ),
  };
}

const DEFAULT_STANDALONE_DIMS: Record<string, [number, number, number]> = {
  sofa: [2.2, 0.82, 0.95],
  bed: [1.8, 1.05, 2.1],
  chair: [0.68, 0.82, 0.68],
  table: [1.1, 0.45, 0.65],
  storage: [1.2, 0.82, 0.42],
  kitchen: [1.2, 0.88, 0.6],
  lighting: [0.42, 1.55, 0.42],
  art: [0.68, 0.9, 0.04],
  mirror: [0.65, 1.45, 0.04],
  rug: [2.0, 0.02, 1.4],
  textile: [1.2, 2.4, 0.14],
  partition: [1.6, 2.45, 0.08],
  media_decor: [1.8, 1.25, 0.36],
  decor: [0.34, 0.44, 0.34],
  bath_fixtures: [0.85, 0.82, 0.48],
};

/**
 * Builds a standalone floor/wall-ready 3D model centered at local (0, 0, 0) facing +Z
 * for items placed directly into the interior from the user's catalog.
 */
export function buildStandalonePlacedModel(
  spec: ObjectVariantSpec,
  bundle: VariantMaterialBundle
): { group: THREE.Group; pivotLocal: THREE.Vector3 } {
  const fallbackDims = DEFAULT_STANDALONE_DIMS[spec.type] ?? [1.0, 0.8, 0.45];
  const hasCustomParts = Array.isArray(spec.parts) && spec.parts.length >= 2;
  const shape = inferShapeSpecForVariant(spec);

  let targetW = spec.dimensionsM?.[0] ?? fallbackDims[0];
  let targetH = spec.dimensionsM?.[1] ?? fallbackDims[1];
  let targetD = spec.dimensionsM?.[2] ?? fallbackDims[2];

  if (!spec.dimensionsM && !hasCustomParts && spec.type === 'storage' && shape) {
    if (shape.silhouette === 'vitrine_cabinet') {
      targetW = 1.05;
      targetH = 1.42;
      targetD = 0.41;
    } else if (shape.silhouette === 'open_shelving') {
      targetW = 1.0;
      targetH = 1.65;
      targetD = 0.34;
    } else if (shape.silhouette === 'wardrobe_tall') {
      targetW = 1.2;
      targetH = 2.15;
      targetD = 0.56;
    }
  }

  targetW = THREE.MathUtils.clamp(targetW, 0.16, 4.8);
  targetH = THREE.MathUtils.clamp(targetH, 0.015, 2.75);
  targetD = THREE.MathUtils.clamp(targetD, 0.03, 3.6);

  const modelGroup = new THREE.Group();
  modelGroup.name = `PlacedModel_${spec.id}`;
  modelGroup.userData.isVariantModel = true;
  const ownedMaterials: THREE.Material[] = [];

  if (hasCustomParts && spec.parts) {
    buildCustomPartsModel(modelGroup, targetW, targetH, targetD, spec.parts, bundle, ownedMaterials);
  } else if (spec.type === 'storage' && shape) {
    buildStorageModel(modelGroup, targetW, targetH, targetD, shape, bundle, ownedMaterials);
  } else if (spec.type === 'table' && shape) {
    buildTableModel(modelGroup, targetW, targetH, targetD, shape, bundle, ownedMaterials, spec);
  } else if (spec.type === 'chair' && shape) {
    buildChairModel(modelGroup, targetW, targetH, targetD, shape, bundle, spec);
  } else if (spec.type === 'sofa' && shape) {
    buildSofaModel(modelGroup, targetW, targetH, targetD, shape, bundle, spec);
  } else if (spec.type === 'bed' && shape) {
    buildBedModel(modelGroup, targetW, targetH, targetD, shape, bundle, ownedMaterials, spec);
  } else if (spec.type === 'lighting' && shape) {
    buildLightingModel(modelGroup, targetW, targetH, targetD, shape, bundle, spec);
  } else if ((spec.type === 'art' || spec.type === 'mirror') && shape) {
    buildArtModel(modelGroup, targetW, targetH, shape, bundle, ownedMaterials, spec.type === 'mirror');
  } else if (spec.type === 'rug') {
    const rugH = THREE.MathUtils.clamp(targetH, 0.012, 0.032);
    const rugText = `${spec.label} ${spec.subtitle}`.toLowerCase();
    const isRoundRug = /кругл|овал|round|oval/i.test(rugText);
    if (isRoundRug) {
      const rx = targetW * 0.5;
      const rz = targetD * 0.5;
      const baseR = Math.min(rx, rz);
      const disc = addCyl(modelGroup, baseR, baseR, rugH, 0, rugH * 0.5, 0, bundle.primary, 40, false);
      disc.scale.set(rx / baseR, 1, rz / baseR);
    } else {
      addRoundedBox(modelGroup, targetW, rugH, targetD, Math.min(0.012, rugH * 0.45), 0, rugH * 0.5, 0, bundle.primary, 2, false);
      if (hasColorContrast(spec.primaryHex, spec.secondaryHex)) {
        addBox(
          modelGroup,
          Math.max(0.1, targetW - 0.14),
          rugH + 0.002,
          Math.max(0.1, targetD - 0.14),
          0,
          rugH * 0.5 + 0.001,
          0,
          bundle.secondary,
          false
        );
      }
    }
  } else if (spec.type === 'partition') {
    const frameT = 0.032;
    const glassMat = createGlassMat(bundle);
    if (!bundle.glass) ownedMaterials.push(glassMat);
    addBox(modelGroup, targetW, frameT, targetD, 0, targetH - frameT * 0.5, 0, bundle.metal);
    addBox(modelGroup, targetW, frameT, targetD, 0, frameT * 0.5, 0, bundle.metal);
    addBox(modelGroup, frameT, targetH, targetD, -targetW * 0.5 + frameT * 0.5, targetH * 0.5, 0, bundle.metal);
    addBox(modelGroup, frameT, targetH, targetD, targetW * 0.5 - frameT * 0.5, targetH * 0.5, 0, bundle.metal);
    const mullions = Math.max(1, Math.min(5, Math.round(targetW / 0.45) - 1));
    for (let i = 1; i <= mullions; i++) {
      const mx = -targetW * 0.5 + (targetW * i) / (mullions + 1);
      addBox(modelGroup, 0.022, targetH - frameT * 2, targetD * 0.85, mx, targetH * 0.5, 0, bundle.metal);
    }
    if (targetH >= 1.7) {
      const transoms = Math.max(1, Math.min(3, Math.round(targetH / 0.7) - 1));
      for (let t = 1; t <= transoms; t++) {
        const ty = (targetH * t) / (transoms + 1);
        addBox(modelGroup, targetW - frameT * 2, 0.02, targetD * 0.82, 0, ty, 0, bundle.metal);
      }
    }
    addBox(
      modelGroup,
      targetW - frameT * 2,
      targetH - frameT * 2,
      0.01,
      0,
      targetH * 0.5,
      0,
      glassMat,
      false
    );
  } else if (spec.type === 'textile') {
    // Continuous sinusoidal pleated curtain fabric + slim top curtain rod
    const folds = Math.max(5, Math.min(14, Math.round(targetW / 0.14)));
    const segsX = folds * 6;
    const foldDepth = Math.min(0.08, Math.max(0.035, targetD * 0.55));
    const clothH = Math.max(0.2, targetH - 0.035);
    const geo = new THREE.PlaneGeometry(targetW, clothH, segsX, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const t = (x + targetW * 0.5) / targetW;
      pos.setZ(i, Math.sin(t * folds * Math.PI * 2) * foldDepth * 0.5);
    }
    geo.computeVertexNormals();
    const cloth = new THREE.Mesh(geo, bundle.primaryDoubleSide);
    cloth.position.set(0, clothH * 0.5, 0);
    cloth.castShadow = true;
    cloth.receiveShadow = true;
    modelGroup.add(cloth);
    const rod = addCyl(modelGroup, 0.012, 0.012, targetW + 0.08, 0, targetH - 0.018, 0, bundle.metal, 12);
    rod.rotation.z = Math.PI / 2;
  } else {
    buildApplianceOrFixtureFallback(modelGroup, targetW, targetH, targetD, spec, bundle, ownedMaterials);
  }

  modelGroup.userData.ownedMaterials = ownedMaterials;
  modelGroup.updateMatrix();
  modelGroup.traverse((ch) => {
    ch.updateMatrix();
    ch.matrixAutoUpdate = false;
  });

  return {
    group: modelGroup,
    pivotLocal: new THREE.Vector3(0, 0, 0),
  };
}

