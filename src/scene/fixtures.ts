import * as THREE from 'three';
import { ROOM } from './dimensions';
import { MaterialLibrary } from './textures';

/**
 * Helper: assign real-world meter-scaled planar UVs onto a BoxGeometry or BufferGeometry
 * so concrete/terrazzo seams align accurately around every corner.
 */
export function applyWorldBoxUVs(
  geo: THREE.BoxGeometry,
  worldOffsetX: number,
  worldOffsetY: number,
  worldOffsetZ: number,
  tileSizeU = 1.2,
  tileSizeV = 1.2
) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + worldOffsetX;
    const y = pos.getY(i) + worldOffsetY;
    const z = pos.getZ(i) + worldOffsetZ;

    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    let u = 0;
    let v = 0;
    if (ny > nx && ny > nz) {
      // Top / bottom faces
      u = x / tileSizeU;
      v = z / tileSizeV;
    } else if (nx > nz) {
      // Left / right faces (X-facing)
      u = z / tileSizeU;
      v = y / tileSizeV;
    } else {
      // Front / back faces (Z-facing)
      u = x / tileSizeU;
      v = y / tileSizeV;
    }
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

/**
 * Sample a closed perimeter ring of a rectangle [x0, x1] x [z0, z1] with rounded corners
 * (separate corner radii rZ0 at faucet end and rZ1 at backrest end).
 * Always produces the exact same vertex count (68) in consistent CCW-from-above order
 * so consecutive rings loft cleanly with outward/upward normals.
 */
function sampleRoundedRectRing(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  rZ0: number,
  rZ1: number,
  y: number
): Array<[number, number, number]> {
  const halfW = (x1 - x0) * 0.5;
  const halfL = (z1 - z0) * 0.5;
  const r0 = Math.min(rZ0, halfW - 0.001, halfL - 0.001);
  const r1 = Math.min(rZ1, halfW - 0.001, halfL - 0.001);

  const pts: Array<[number, number, number]> = [];
  const cornerSegs = 8;
  const shortSegs = 6;
  const longSegs = 12;

  const pushArc = (
    cx: number,
    cz: number,
    rad: number,
    aStart: number,
    aEnd: number
  ) => {
    for (let i = 0; i < cornerSegs; i++) {
      const a = aStart + (i / cornerSegs) * (aEnd - aStart);
      pts.push([cx + Math.cos(a) * rad, y, cz + Math.sin(a) * rad]);
    }
  };

  const pushLine = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    segs: number
  ) => {
    for (let i = 0; i < segs; i++) {
      const t = i / segs;
      pts.push([ax + (bx - ax) * t, y, az + (bz - az) * t]);
    }
  };

  // Corner 0 (x0, z0): PI -> 1.5*PI
  pushArc(x0 + r0, z0 + r0, r0, Math.PI, Math.PI * 1.5);
  // Side Z0 (faucet end, +X)
  pushLine(x0 + r0, z0, x1 - r0, z0, shortSegs);
  // Corner 1 (x1, z0): 1.5*PI -> 2*PI
  pushArc(x1 - r0, z0 + r0, r0, Math.PI * 1.5, Math.PI * 2);
  // Side X1 (front apron side, +Z)
  pushLine(x1, z0 + r0, x1, z1 - r1, longSegs);
  // Corner 2 (x1, z1): 0 -> 0.5*PI
  pushArc(x1 - r1, z1 - r1, r1, 0, Math.PI * 0.5);
  // Side Z1 (backrest/doorway end, -X)
  pushLine(x1 - r1, z1, x0 + r1, z1, shortSegs);
  // Corner 3 (x0, z1): 0.5*PI -> PI
  pushArc(x0 + r1, z1 - r1, r1, Math.PI * 0.5, Math.PI);
  // Side X0 (green tile wall side, -Z)
  pushLine(x0, z1 - r1, x0, z0 + r0, longSegs);

  return pts;
}

/**
 * 1. Built-in Alcove Bathtub Assembly (Seamless Sculpted Lofted Shell + Recessed Tiled Apron)
 *    Positioned along Left green-tile wall: X = 0..ROOM.TUB_W, Z = 0..ROOM.TUB_L, Y = 0..ROOM.TUB_H.
 *    Matches real site photos: slim overhanging rounded white rim, crisp recessed concrete-tile apron,
 *    asymmetric wider faucet & reclined backrest decks, smooth rolled inner lip, coved basin bottom,
 *    flush angled chrome overflow disc on faucet slope, and recessed floor drain.
 */
export function createBathtubAssembly(mats: MaterialLibrary): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BathtubAssembly';

  const W = ROOM.TUB_W; // 0.68 m
  const L = ROOM.TUB_L; // 1.64 m
  const H = ROOM.TUB_H; // 0.58 m
  const lipH = 0.03; // Slim 30 mm white rim overhang above tiled apron
  const apronH = H - lipH + 0.004; // Tucked 4 mm under lip for zero light gap
  const apronRecess = 0.012; // 12 mm clean overhang reveal under white lip

  // 1) Tiled Front Apron (recessed cleanly under the overhanging white tub rim;
  //    tile seam aligned to 120 cm full tile from doorway + 44 cm piece at niche end per photo)
  const apronThick = 0.04;
  const apronGeo = new THREE.BoxGeometry(apronThick, apronH, L);
  applyWorldBoxUVs(
    apronGeo,
    W - apronRecess - apronThick * 0.5,
    apronH * 0.5,
    L * 0.5 - (L - 1.2),
    1.2,
    1.2
  );
  const apron = new THREE.Mesh(apronGeo, mats.concreteDarkWall);
  apron.position.set(W - apronRecess - apronThick * 0.5, apronH * 0.5, L * 0.5);
  apron.castShadow = true;
  apron.receiveShadow = true;
  group.add(apron);

  // Subtle recessed dark shadow joint along floor base (zero protruding white strip)
  const floorJoint = new THREE.Mesh(
    new THREE.BoxGeometry(0.004, 0.004, L),
    mats.darkMetal
  );
  floorJoint.position.set(W - apronRecess - 0.001, 0.002, L * 0.5);
  group.add(floorJoint);

  // 2) Seamless Sculpted Acrylic/Enamel Bathtub Shell (single smooth lofted BufferGeometry)
  const floorY = H - 0.425; // 0.155 m basin floor height
  const lipR = 0.024; // Smooth rolled inner lip radius
  const coveR = 0.092; // Smooth coved transition from inner walls to basin floor

  // Rim deck inner opening edges (matching asymmetric deck proportions in photo)
  const openX0 = 0.046; // Slim ledge along green-tile wall
  const openX1 = W - 0.058; // Front ledge over apron
  const openZ0 = 0.098; // Wider faucet/overflow deck (right side in photo)
  const openZ1 = L - 0.118; // Wider backrest deck (left/doorway side in photo)

  // Wall top (end of rolled lip) & wall bottom (start of bottom cove)
  const wallTopY = H - lipR;
  const wallBotY = floorY + coveR;
  const wtX0 = openX0 + lipR;
  const wtX1 = openX1 - lipR;
  const wtZ0 = openZ0 + lipR;
  const wtZ1 = openZ1 - lipR;

  const wbX0 = wtX0 + 0.042;
  const wbX1 = wtX1 - 0.042;
  const wbZ0 = wtZ0 + 0.068; // ~12.5 deg faucet-end slope
  const wbZ1 = wtZ1 - 0.175; // ~29.5 deg ergonomic reclined backrest

  const rings: Array<Array<[number, number, number]>> = [];

  // A) Outer rim underside return & smooth front bullnose (flush to 3 walls, overhanging front apron)
  rings.push(sampleRoundedRectRing(0, W - apronRecess - 0.006, 0, L, 0.002, 0.002, H - lipH));
  rings.push(sampleRoundedRectRing(0, W - 0.004, 0, L, 0.002, 0.002, H - lipH));
  rings.push(sampleRoundedRectRing(0, W, 0, L, 0.002, 0.002, H - lipH + 0.006));
  rings.push(sampleRoundedRectRing(0, W, 0, L, 0.002, 0.002, H - 0.009));
  rings.push(sampleRoundedRectRing(0, W - 0.005, 0, L, 0.002, 0.002, H - 0.002));
  rings.push(sampleRoundedRectRing(0.004, W - 0.014, 0.004, L - 0.004, 0.004, 0.004, H));

  // B) Smooth rolled inner lip from flat top deck into the basin
  for (let s = 0; s <= 4; s++) {
    const a = (s / 4) * (Math.PI * 0.5);
    const off = lipR * Math.sin(a);
    const dy = lipR * (1 - Math.cos(a));
    rings.push(
      sampleRoundedRectRing(
        openX0 + off,
        openX1 - off,
        openZ0 + off,
        openZ1 - off,
        0.135,
        0.155,
        H - dy
      )
    );
  }

  // C) Smoothly sloped inner basin walls (slight organic ergonomic curve along backrest)
  for (let s = 1; s <= 4; s++) {
    const t = s / 4;
    const bow = Math.sin(t * Math.PI) * 0.009;
    const y = wallTopY + (wallBotY - wallTopY) * t;
    rings.push(
      sampleRoundedRectRing(
        wtX0 + (wbX0 - wtX0) * t,
        wtX1 + (wbX1 - wtX1) * t,
        wtZ0 + (wbZ0 - wtZ0) * t - bow * 0.4,
        wtZ1 + (wbZ1 - wtZ1) * t + bow,
        0.135 - 0.02 * t,
        0.155 - 0.02 * t,
        y
      )
    );
  }

  // D) Generous coved transition curving smoothly into flat basin floor
  for (let s = 1; s <= 4; s++) {
    const b = (s / 4) * (Math.PI * 0.5);
    const inSide = 0.082 * (1 - Math.cos(b));
    const inEnd = 0.092 * (1 - Math.cos(b));
    const y = wallBotY - coveR * Math.sin(b);
    const frac = s / 4;
    rings.push(
      sampleRoundedRectRing(
        wbX0 + inSide,
        wbX1 - inSide,
        wbZ0 + inEnd * 0.9,
        wbZ1 - inEnd,
        0.115 - 0.03 * frac,
        0.135 - 0.04 * frac,
        y
      )
    );
  }

  // E) Flat inner floor transition ring for clean +Y floor shading
  const fX0 = wbX0 + 0.082;
  const fX1 = wbX1 - 0.082;
  const fZ0 = wbZ0 + 0.092 * 0.9;
  const fZ1 = wbZ1 - 0.092;
  rings.push(
    sampleRoundedRectRing(
      fX0 + 0.045,
      fX1 - 0.045,
      fZ0 + 0.065,
      fZ1 - 0.065,
      0.045,
      0.045,
      floorY
    )
  );

  // Build indexed BufferGeometry from lofted rings + center floor cap
  const ringLen = rings[0].length;
  const totalVerts = rings.length * ringLen + 1;
  const positions = new Float32Array(totalVerts * 3);
  let ptr = 0;
  for (const ring of rings) {
    for (const [x, y, z] of ring) {
      positions[ptr++] = x;
      positions[ptr++] = y;
      positions[ptr++] = z;
    }
  }
  const centerIdx = rings.length * ringLen;
  positions[ptr++] = (fX0 + fX1) * 0.5;
  positions[ptr++] = floorY;
  positions[ptr++] = (fZ0 + fZ1) * 0.5;

  const indices: number[] = [];
  for (let r = 0; r < rings.length - 1; r++) {
    const rowA = r * ringLen;
    const rowB = (r + 1) * ringLen;
    for (let i = 0; i < ringLen; i++) {
      const next = (i + 1) % ringLen;
      const a = rowA + i;
      const b = rowB + i;
      const c = rowA + next;
      const d = rowB + next;
      indices.push(a, b, c, b, d, c);
    }
  }

  // Close center of flat basin floor
  const lastRow = (rings.length - 1) * ringLen;
  for (let i = 0; i < ringLen; i++) {
    const next = (i + 1) % ringLen;
    indices.push(lastRow + i, centerIdx, lastRow + next);
  }

  const tubShellGeo = new THREE.BufferGeometry();
  tubShellGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  tubShellGeo.setIndex(indices);
  tubShellGeo.computeVertexNormals();

  const tubShell = new THREE.Mesh(tubShellGeo, mats.ceramicWhite);
  tubShell.castShadow = true;
  tubShell.receiveShadow = true;
  group.add(tubShell);

  // 3) Polished Chrome Circular Overflow Cap mounted flush on the sloped faucet wall (matches photo!)
  const tubCenterX = (openX0 + openX1) * 0.5;
  const ovY = H - 0.125; // 0.455 m
  const ovT = (wallTopY - ovY) / (wallTopY - wallBotY);
  const ovZ = wtZ0 + (wbZ0 - wtZ0) * ovT - Math.sin(ovT * Math.PI) * 0.009 * 0.4;
  const faucetSlopeAngle = Math.atan2(wbZ0 - wtZ0, wallTopY - wallBotY);

  const overflowGroup = new THREE.Group();
  const ovShadow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.031, 0.031, 0.004, 24),
    mats.darkMetal
  );
  ovShadow.rotation.x = Math.PI / 2;
  ovShadow.position.z = 0.001;

  const ovCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.032, 0.009, 24),
    mats.chromePolished
  );
  ovCap.rotation.x = Math.PI / 2;
  ovCap.position.z = 0.006;

  overflowGroup.add(ovShadow, ovCap);
  overflowGroup.position.set(tubCenterX, ovY, ovZ);
  overflowGroup.rotation.x = -faucetSlopeAngle;
  group.add(overflowGroup);

  // 4) Recessed Chrome Pop-Up Floor Drain Cap aligned cleanly with faucet & overflow
  const drainGroup = new THREE.Group();
  const drainRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 0.003, 24),
    mats.chromePolished
  );
  const drainCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.027, 0.007, 24),
    mats.chromeBrushed
  );
  drainCap.position.y = 0.0035;
  drainGroup.add(drainRing, drainCap);
  drainGroup.position.set(tubCenterX, floorY + 0.002, fZ0 + 0.11);
  group.add(drainGroup);

  return group;
}

/**
 * 2. Concealed Wall-Mounted Bath Mixer + Hand Shower (Composite 7-part THREE.Group)
 *    Mounted at exact Photo 2 pipe stub coordinates: X = 0.42, Y = 0.77, Z = 0.
 */
export function createBathMixer(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'BathMixer';

  // Twin circular chrome wall escutcheon rosettes (15 cm center-to-center)
  const rosGeo = new THREE.CylinderGeometry(0.032, 0.034, 0.014, 24);
  rosGeo.rotateX(Math.PI / 2);
  const rosL = new THREE.Mesh(rosGeo, mats.chromeBrushed);
  rosL.position.set(-0.075, 0, 0.007);
  const rosR = new THREE.Mesh(rosGeo, mats.chromeBrushed);
  rosR.position.set(0.075, 0, 0.007);

  // Horizontal cylindrical mixer bar body
  const bodyGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.21, 24);
  bodyGeo.rotateZ(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, mats.chromeBrushed);
  body.position.set(0, 0, 0.055);
  body.castShadow = true;

  // Connector necks from rosettes to mixer bar
  const neckGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.048, 16);
  neckGeo.rotateX(Math.PI / 2);
  const neckL = new THREE.Mesh(neckGeo, mats.chromeBrushed);
  neckL.position.set(-0.075, 0, 0.03);
  const neckR = new THREE.Mesh(neckGeo, mats.chromeBrushed);
  neckR.position.set(0.075, 0, 0.03);

  // Sleek rectangular bath spout projecting toward tub
  const spout = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.016, 0.145),
    mats.chromePolished
  );
  spout.position.set(0, -0.014, 0.12);
  spout.castShadow = true;

  // Minimalist single-lever handle on right end
  const leverHub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.021, 0.021, 0.028, 20),
    mats.chromePolished
  );
  leverHub.rotation.z = Math.PI / 2;
  leverHub.position.set(0.115, 0, 0.055);

  const leverArm = new THREE.Mesh(
    new THREE.BoxGeometry(0.01, 0.014, 0.075),
    mats.chromePolished
  );
  leverArm.position.set(0.118, 0.016, 0.088);

  // Hand shower wand & curved flexible hose (TubeGeometry)
  const holder = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.016, 0.045, 16),
    mats.chromeBrushed
  );
  holder.rotation.x = Math.PI / 2;
  holder.position.set(-0.18, 0.16, 0.022);

  const wand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013, 0.011, 0.19, 18),
    mats.chromePolished
  );
  wand.position.set(-0.18, 0.21, 0.052);
  wand.rotation.x = 0.18;

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.075, -0.015, 0.055),
    new THREE.Vector3(-0.12, -0.14, 0.065),
    new THREE.Vector3(-0.17, -0.11, 0.072),
    new THREE.Vector3(-0.18, 0.11, 0.042),
  ]);
  const hoseGeo = new THREE.TubeGeometry(hoseCurve, 24, 0.006, 10, false);
  const hose = new THREE.Mesh(hoseGeo, mats.chromeBrushed);

  g.add(rosL, rosR, neckL, neckR, body, spout, leverHub, leverArm, holder, wand, hose);
  g.position.set(
    ROOM.BATH_WATER_RED_X + ROOM.BATH_WATER_SPACING * 0.5,
    ROOM.BATH_WATER_Y,
    0.002
  );
  return g;
}

/**
 * 2b. Bathtub Water Supply Stub-Outs (red hot & blue cold 1/2" construction test plugs)
 *     Mounted on BackWallGroup (local Z = 0, protruding +Z over bathtub):
 *       - Red (hot water):  X = 0.30 m (300 mm from green-tile wall X = 0)
 *       - Blue (cold water): X = 0.45 m (150 mm center-to-center spacing)
 *       - Height: Y = 0.77 m (190 mm above 580 mm bathtub rim)
 */
export function createBathWaterOutlets(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'BathWaterOutlets';

  const redX = ROOM.BATH_WATER_RED_X; // 0.30 m
  const blueX = ROOM.BATH_WATER_RED_X + ROOM.BATH_WATER_SPACING; // 0.45 m
  const y = ROOM.BATH_WATER_Y; // 0.77 m

  const tileHoleGeo = new THREE.CylinderGeometry(0.0175, 0.0175, 0.0022, 24);
  tileHoleGeo.rotateX(Math.PI / 2);

  const innerCollarGeo = new THREE.CylinderGeometry(0.0142, 0.0148, 0.007, 20);
  innerCollarGeo.rotateX(Math.PI / 2);

  const baseFlangeGeo = new THREE.CylinderGeometry(0.0138, 0.014, 0.008, 22);
  baseFlangeGeo.rotateX(Math.PI / 2);

  const barrelLen = 0.039;
  const barrelGeo = new THREE.CylinderGeometry(0.0124, 0.0132, barrelLen, 22);
  barrelGeo.rotateX(Math.PI / 2);

  const ribGeo = new THREE.BoxGeometry(0.0018, 0.0012, barrelLen - 0.004);

  const innerCoreGeo = new THREE.CylinderGeometry(0.0092, 0.0092, 0.004, 18);
  innerCoreGeo.rotateX(Math.PI / 2);

  const tipLen = 0.0095;
  const tipArcSpan = Math.PI * 0.28;
  const tipOuterR = 0.0124;
  const tipInnerR = 0.0094;
  const tabShape = new THREE.Shape();
  tabShape.absarc(0, 0, tipOuterR, -tipArcSpan * 0.5, tipArcSpan * 0.5, false);
  tabShape.absarc(0, 0, tipInnerR, tipArcSpan * 0.5, -tipArcSpan * 0.5, true);
  tabShape.closePath();
  const tipTabGeo = new THREE.ExtrudeGeometry(tabShape, {
    depth: tipLen,
    bevelEnabled: false,
    curveSegments: 8,
  });

  const buildPlug = (x: number, mat: THREE.Material, name: string) => {
    const plug = new THREE.Group();
    plug.name = name;

    // Dark recessed circular cutout hole in porcelain tile around the wall elbow
    const hole = new THREE.Mesh(tileHoleGeo, mats.darkMetal);
    hole.position.z = 0.0011;
    hole.receiveShadow = true;
    plug.add(hole);

    // Subtle dark wall-elbow collar just inside tile hole
    const collar = new THREE.Mesh(innerCollarGeo, mats.darkMetal);
    collar.position.z = 0.0035;
    plug.add(collar);

    // Molded plastic base flange at tile face
    const flange = new THREE.Mesh(baseFlangeGeo, mat);
    flange.position.z = 0.006;
    flange.castShadow = true;
    flange.receiveShadow = true;
    plug.add(flange);

    // Tapered cylindrical plastic body (protruding ~5.6 cm total with castellated tip)
    const barrel = new THREE.Mesh(barrelGeo, mat);
    barrel.position.z = 0.008 + barrelLen * 0.5;
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    plug.add(barrel);

    // 8 axial molding ribs around barrel
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const rib = new THREE.Mesh(ribGeo, mat);
      rib.position.set(
        Math.cos(angle) * 0.0126,
        Math.sin(angle) * 0.0126,
        0.008 + barrelLen * 0.5
      );
      rib.rotation.z = angle + Math.PI / 2;
      plug.add(rib);
    }

    // Hollow recessed dark inner plug core visible between the 4 front notches
    const core = new THREE.Mesh(innerCoreGeo, mats.darkMetal);
    core.position.z = 0.008 + barrelLen - 0.001;
    plug.add(core);

    // 4 thin-walled castellated wrench-notch tabs at the front rim (matching photo)
    for (let i = 0; i < 4; i++) {
      const tab = new THREE.Mesh(tipTabGeo, mat);
      tab.position.z = 0.008 + barrelLen - 0.0005;
      tab.rotation.z = (i * Math.PI) / 2 + Math.PI / 4;
      tab.castShadow = true;
      tab.receiveShadow = true;
      plug.add(tab);
    }

    plug.position.set(x, y, 0);
    return plug;
  };

  g.add(
    buildPlug(redX, mats.pipeRed, 'BathWaterHotRed'),
    buildPlug(blueX, mats.pipeBlue, 'BathWaterColdBlue')
  );
  return g;
}

/**
 * 3. Walk-In Thermostatic Shower System & Linear Floor Drain (Composite 10-part THREE.Group)
 *    Mounted at exact Photo 2 & 3 pipe stub coordinates: X = 1.25, Y = 1.13, Z = 0.
 */
export function createShowerSystem(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ShowerSystem';

  const sx = (ROOM.SHOWER_X0 + ROOM.SHOWER_X1) * 0.5;
  const sy = 1.13;

  // Thermostatic bar mixer straddling the vertical seam at X = 1.25
  const mixerGroup = new THREE.Group();
  const rosGeo = new THREE.CylinderGeometry(0.032, 0.034, 0.014, 24);
  rosGeo.rotateX(Math.PI / 2);
  const rosL = new THREE.Mesh(rosGeo, mats.chromeBrushed);
  rosL.position.set(-0.075, 0, 0.007);
  const rosR = new THREE.Mesh(rosGeo, mats.chromeBrushed);
  rosR.position.set(0.075, 0, 0.007);

  const barGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.26, 24);
  barGeo.rotateZ(Math.PI / 2);
  const bar = new THREE.Mesh(barGeo, mats.chromeBrushed);
  bar.position.set(0, 0, 0.058);
  bar.castShadow = true;

  // Left/right knurled temperature & flow control caps
  const dialGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.036, 20);
  dialGeo.rotateZ(Math.PI / 2);
  const dialL = new THREE.Mesh(dialGeo, mats.chromePolished);
  dialL.position.set(-0.145, 0, 0.058);
  const dialR = new THREE.Mesh(dialGeo, mats.chromePolished);
  dialR.position.set(0.145, 0, 0.058);

  const neckGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.048, 16);
  neckGeo.rotateX(Math.PI / 2);
  const neckL = new THREE.Mesh(neckGeo, mats.chromeBrushed);
  neckL.position.set(-0.075, 0, 0.03);
  const neckR = new THREE.Mesh(neckGeo, mats.chromeBrushed);
  neckR.position.set(0.075, 0, 0.03);

  // Curved vertical riser pipe + overhead rainfall arm (TubeGeometry)
  const riserCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.02, 0.058),
    new THREE.Vector3(0, 0.52, 0.058),
    new THREE.Vector3(0, 1.04, 0.058),
    new THREE.Vector3(0, 1.12, 0.14),
    new THREE.Vector3(0, 1.13, 0.36),
    new THREE.Vector3(0, 1.09, 0.38),
  ]);
  const riserGeo = new THREE.TubeGeometry(riserCurve, 36, 0.011, 14, false);
  const riser = new THREE.Mesh(riserGeo, mats.chromeBrushed);
  riser.castShadow = true;

  // Wall support bracket near top of riser
  const topBracket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.06, 16),
    mats.chromeBrushed
  );
  topBracket.rotation.x = Math.PI / 2;
  topBracket.position.set(0, 0.94, 0.03);

  // Ultra-slim circular rainfall shower head (LatheGeometry)
  const headPts = [
    new THREE.Vector2(0.001, 0.016),
    new THREE.Vector2(0.022, 0.016),
    new THREE.Vector2(0.125, 0.008),
    new THREE.Vector2(0.128, 0.003),
    new THREE.Vector2(0.124, 0),
    new THREE.Vector2(0.001, 0),
  ];
  const headGeo = new THREE.LatheGeometry(headPts, 32);
  const rainHead = new THREE.Mesh(headGeo, mats.chromePolished);
  rainHead.position.set(0, 1.075, 0.38);
  rainHead.castShadow = true;

  // Sliding hand shower on riser rail
  const slider = new THREE.Mesh(
    new THREE.BoxGeometry(0.036, 0.055, 0.048),
    mats.chromeBrushed
  );
  slider.position.set(0.02, 0.38, 0.064);

  const handShower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.011, 0.21, 18),
    mats.chromePolished
  );
  handShower.position.set(0.045, 0.44, 0.105);
  handShower.rotation.x = 0.28;

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.04, -0.02, 0.058),
    new THREE.Vector3(0.11, -0.34, 0.085),
    new THREE.Vector3(0.12, -0.18, 0.11),
    new THREE.Vector3(0.045, 0.34, 0.09),
  ]);
  const hose = new THREE.Mesh(
    new THREE.TubeGeometry(hoseCurve, 28, 0.006, 10, false),
    mats.chromeBrushed
  );

  mixerGroup.add(
    rosL,
    rosR,
    neckL,
    neckR,
    bar,
    dialL,
    dialR,
    riser,
    topBracket,
    rainHead,
    slider,
    handShower,
    hose
  );
  mixerGroup.position.set(sx, sy, 0.002);
  g.add(mixerGroup);

  return g;
}

/**
 * 4. Recessed Tile-In Linear Shower Drain (щелевой трап под плитку)
 *    Center tray is inlaid with matching bathroom terrazzo floor tile surrounded by a crisp perimeter slot.
 */
export function createLinearDrain(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'LinearDrain';

  const len = ROOM.DRAIN_X1 - ROOM.DRAIN_X0;
  const w = ROOM.DRAIN_W; // 0.065 m
  const cx = (ROOM.DRAIN_X0 + ROOM.DRAIN_X1) * 0.5;
  const cz = ROOM.DRAIN_Z;

  // Ultra-slim outer brushed stainless perimeter rim (4 mm lip)
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(len + 0.008, 0.003, w + 0.008),
    mats.chromeBrushed
  );
  frame.position.set(cx, 0.0015, cz);

  // Dark recessed perimeter water drainage slot channel
  const slot = new THREE.Mesh(
    new THREE.BoxGeometry(len, 0.004, w),
    mats.darkMetal
  );
  slot.position.set(cx, 0.0022, cz);

  // Tile-in center strip cut from matching bathroom floor terrazzo tile (leaving ~7-8 mm perimeter drain slot)
  const tileW = len - 0.014;
  const tileD = w - 0.016;
  const tileGeo = new THREE.BoxGeometry(tileW, 0.0048, tileD);
  const posAttr = tileGeo.attributes.position as THREE.BufferAttribute;
  const uvAttr = tileGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = cx + posAttr.getX(i);
    const vz = cz + posAttr.getZ(i) + 0.22;
    uvAttr.setXY(i, vx / 1.2, vz / 1.2);
  }
  uvAttr.needsUpdate = true;

  const tileInsert = new THREE.Mesh(tileGeo, mats.terrazzoFloor);
  tileInsert.position.set(cx, 0.0032, cz);
  tileInsert.receiveShadow = true;

  g.add(frame, slot, tileInsert);
  return g;
}

/**
 * 5. Recessed Dual-Flush Plate for Concealed Toilet Installation (Composite 4-part THREE.Group)
 *    Mounted on Right installation ledge at X = ROOM.LEDGE_X, facing -X, centered at Z = ROOM.TOILET_Z.
 *    Toilet bowl itself is intentionally omitted.
 */
export function createInstallationFlushPlate(mats: MaterialLibrary): THREE.Group {
  const mountX = ROOM.LEDGE_X;
  const tz = ROOM.TOILET_Z;

  // Recessed Dual-Flush Plate at exact Photo 1 cutout height (Y = 0.98 m)
  const flushPlate = new THREE.Group();
  flushPlate.name = 'InstallationFlushPlate';

  const plateFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.01, 0.155, 0.24),
    mats.chromeBrushed
  );
  const btnLarge = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.088, 0.115),
    mats.chromePolished
  );
  btnLarge.position.set(-0.004, 0, -0.044);

  const btnSmall = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.088, 0.068),
    mats.chromePolished
  );
  btnSmall.position.set(-0.004, 0, 0.06);

  const btnGroove = new THREE.Mesh(
    new THREE.BoxGeometry(0.011, 0.096, 0.198),
    mats.darkMetal
  );
  btnGroove.position.set(-0.001, 0, 0.004);

  flushPlate.add(plateFrame, btnGroove, btnLarge, btnSmall);
  flushPlate.position.set(mountX - 0.005, 0.98, tz);

  return flushPlate;
}

/**
 * 6. Matte White Grouped Ladder Heated Towel Rail (110 cm tall, 3+3+3 horizontal rungs)
 *    Mounted close to the bathroom doorway on the inner face of FrontWallGroup (local Z = ROOM.D).
 */
export function createTowelWarmer(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'HeatedTowelRail';

  const w = 0.5;
  const h = 1.1; // 110 cm exact height
  const depth = 0.082; // Clean projection from tile wall to vertical collector centers
  const doorGap = 0.16; // Positioned close to the doorway jamb (ROOM.DOOR_X1)
  const xCenter = ROOM.DOOR_X1 + doorGap + w * 0.5;
  const yCenter = 1.49; // Spans Y = 0.94 .. 2.04 m (aligns cleanly with 1.20 m tile seam & 2.10 m door header)

  const railMat = mats.windowFrameWhite;

  // Two vertical cylindrical side collectors (Ø 32 mm)
  const sideBarGeo = new THREE.CylinderGeometry(0.016, 0.016, h, 20);
  const leftBar = new THREE.Mesh(sideBarGeo, railMat);
  leftBar.position.set(-w * 0.5, 0, depth);
  const rightBar = new THREE.Mesh(sideBarGeo, railMat);
  rightBar.position.set(w * 0.5, 0, depth);
  leftBar.castShadow = true;
  rightBar.castShadow = true;
  leftBar.receiveShadow = true;
  rightBar.receiveShadow = true;
  g.add(leftBar, rightBar);

  // 9 straight horizontal round crossbars (Ø 20 mm) in 3 + 3 + 3 grouped ladder rhythm
  // Normalized positions from bottom (0) to top (1) matching the user's reference photo:
  //   Bottom group (3): 0.055, 0.130, 0.215
  //   Middle group (3): 0.365, 0.455, 0.545
  //   Top group    (3): 0.745, 0.865, 0.940
  const rungFractions = [0.055, 0.13, 0.215, 0.365, 0.455, 0.545, 0.745, 0.865, 0.94];
  const rungGeo = new THREE.CylinderGeometry(0.01, 0.01, w, 16);
  rungGeo.rotateZ(Math.PI / 2);
  for (const frac of rungFractions) {
    const rung = new THREE.Mesh(rungGeo, railMat);
    rung.position.set(0, (frac - 0.5) * h, depth);
    rung.castShadow = true;
    rung.receiveShadow = true;
    g.add(rung);
  }

  // 4 round horizontal wall standoffs aligned behind the 2nd rung from bottom & 2nd rung from top
  const mountGeo = new THREE.CylinderGeometry(0.01, 0.011, depth, 14);
  mountGeo.rotateX(Math.PI / 2);
  for (const sx of [-w * 0.5, w * 0.5]) {
    for (const frac of [0.13, 0.865]) {
      const m = new THREE.Mesh(mountGeo, railMat);
      m.position.set(sx, (frac - 0.5) * h, depth * 0.5);
      m.castShadow = true;
      g.add(m);
    }
  }

  // Mount flush on inner face of FrontWallGroup (local Z = ROOM.D), projecting inward (-Z)
  g.rotation.y = Math.PI;
  g.position.set(xCenter, yCenter, ROOM.D - 0.002);
  return g;
}

/**
 * 7. Photo-Stage Clean Technical Fixtures (clean pipe rosettes + vent duct + recessed hatch,
 *    zero trash/clutter, shown when FinishMode === 'photoStage').
 */
export function createPhotoStageDetails(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'PhotoStageDetails';

  // Clean red/blue bath mixer pipe caps (Photo 2)
  const stubGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.04, 16);
  stubGeo.rotateX(Math.PI / 2);

  const bathRed = new THREE.Mesh(stubGeo, mats.pipeRed);
  bathRed.position.set(ROOM.BATH_WATER_RED_X, ROOM.BATH_WATER_Y, 0.02);
  const bathBlue = new THREE.Mesh(stubGeo, mats.pipeBlue);
  bathBlue.position.set(
    ROOM.BATH_WATER_RED_X + ROOM.BATH_WATER_SPACING,
    ROOM.BATH_WATER_Y,
    0.02
  );

  // Clean red/blue shower mixer pipe caps centered in shower zone
  const showerCx = (ROOM.SHOWER_X0 + ROOM.SHOWER_X1) * 0.5;
  const shRed = new THREE.Mesh(stubGeo, mats.pipeRed);
  shRed.position.set(showerCx - 0.075, 1.13, 0.02);
  const shBlue = new THREE.Mesh(stubGeo, mats.pipeBlue);
  shBlue.position.set(showerCx + 0.075, 1.13, 0.02);

  // Clean 3 recessed vanity plumbing outlets on the continuous protruding terrazzo wall
  const vanityHoleGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.012, 16);
  vanityHoleGeo.rotateX(Math.PI / 2);
  const vanityDrainGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.012, 18);
  vanityDrainGeo.rotateX(Math.PI / 2);

  const vanCx = (ROOM.COL_X0 + ROOM.LEDGE_X) * 0.5 + 0.1;
  const vanL = new THREE.Mesh(vanityHoleGeo, mats.darkMetal);
  vanL.position.set(vanCx - 0.1, 0.58, ROOM.COL_Z + 0.002);
  const vanR = new THREE.Mesh(vanityHoleGeo, mats.darkMetal);
  vanR.position.set(vanCx + 0.1, 0.58, ROOM.COL_Z + 0.002);
  const vanDrain = new THREE.Mesh(vanityDrainGeo, mats.darkMetal);
  vanDrain.position.set(vanCx, 0.53, ROOM.COL_Z + 0.002);

  g.add(bathRed, bathBlue, shRed, shBlue, vanL, vanR, vanDrain);
  return g;
}

/**
 * 8. Recessed Architectural Ceiling Downlights (6 crisp spots)
 */
export function createCeilingDownlights(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'CeilingDownlights';

  const zA = ROOM.D * 0.34;
  const zB = ROOM.D * 0.74;
  const positions: Array<[number, number]> = [
    [ROOM.TUB_W * 0.52, zA],
    [ROOM.TUB_W * 0.52, zB],
    [(ROOM.SHOWER_X0 + ROOM.SHOWER_X1) * 0.5, zA],
    [(ROOM.SHOWER_X0 + ROOM.SHOWER_X1) * 0.5, zB],
    [(ROOM.COL_X0 + ROOM.LEDGE_X) * 0.52, zA + 0.08],
    [(ROOM.COL_X0 + ROOM.LEDGE_X) * 0.52, zB],
  ];

  const bezelGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.008, 18);
  const baffleGeo = new THREE.CylinderGeometry(0.032, 0.034, 0.01, 16);
  const lensGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.006, 16);

  const count = positions.length;
  const bezels = new THREE.InstancedMesh(bezelGeo, mats.ceilingWhite, count);
  const baffles = new THREE.InstancedMesh(baffleGeo, mats.darkMetal, count);
  const lenses = new THREE.InstancedMesh(lensGeo, mats.emissiveSpotLed, count);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const [x, z] = positions[i];
    dummy.position.set(x, ROOM.H - 0.004, z);
    dummy.updateMatrix();
    bezels.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, ROOM.H - 0.006, z);
    dummy.updateMatrix();
    baffles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, ROOM.H - 0.008, z);
    dummy.updateMatrix();
    lenses.setMatrixAt(i, dummy.matrix);
  }
  bezels.instanceMatrix.needsUpdate = true;
  baffles.instanceMatrix.needsUpdate = true;
  lenses.instanceMatrix.needsUpdate = true;
  bezels.computeBoundingSphere();
  baffles.computeBoundingSphere();
  lenses.computeBoundingSphere();

  g.add(bezels, baffles, lenses);
  return g;
}

/**
 * 9. Custom Cabinet Above Toilet Installation (per user design render):
 *    Spans above the 1.18 m installation ledge (Y = 1.194 .. 2.68 m, Z = 0.30 .. 1.74 m, depth = 0.22 m):
 *    - Left section (Z = 0.30 .. 0.64 m): matte deep burgundy lacquer — upper closed handleless door
 *      (~44% height) + lower recessed 3-tier open shelving box (~56% height, 2 interior shelves -> 3 cubbies).
 *    - Right section (Z = 0.64 .. 1.74 m): vertical-grain warm smoked walnut veneer — 3 columns x 2 rows
 *      of flush handleless push-to-open doors with crisp 4 mm dark shadow gaps, aligned horizontally with
 *      the burgundy door/open-shelf boundary, plus matching walnut right end panel.
 */
export function createInstallationCabinet(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'InstallationCabinet';

  const frontX = ROOM.LEDGE_X; // 2.73 m (flush with installation ledge front)
  const backX = ROOM.W; // 2.95 m
  const depth = backX - frontX; // 0.22 m

  const botY = ROOM.LEDGE_H + 0.014; // 1.194 m (directly on top of ledge cap)
  const topY = ROOM.H; // 2.68 m
  const totalH = topY - botY; // 1.486 m

  const zStart = ROOM.COL_Z; // 0.30 m (flush against protruding Terrazzo wall)
  const zEnd = ROOM.D; // 1.74 m (flush against doorway wall)

  const burgW = 0.32; // Left burgundy section width (32 cm)
  const zSplit = zStart + burgW;

  const splitY = botY + totalH * 0.556; // ~2.020 m horizontal division line
  const doorThick = 0.018;
  const gap = 0.004; // 4 mm crisp shadow gap

  // Helper to scale box UVs so vertical walnut wood grain keeps uniform real-world scale & offset
  const applyVerticalWoodUVs = (
    geo: THREE.BoxGeometry,
    wZ: number,
    hY: number,
    dX: number,
    uOffset: number,
    vOffset: number
  ) => {
    const uv = geo.attributes.uv;
    const norm = geo.attributes.normal;
    const tileW = 0.72; // 1 U repeat = 72 cm horizontally
    const tileH = 1.45; // 1 V repeat = 145 cm vertically
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const u0 = uv.getX(i);
      const v0 = uv.getY(i);
      if (nx > 0.5) {
        // Front (-X) & Back (+X) faces: u runs along Z, v runs along Y (vertical grain)
        uv.setXY(i, (u0 * wZ + uOffset) / tileW, (v0 * hY + vOffset) / tileH);
      } else if (ny > 0.5) {
        // Top & Bottom edges
        uv.setXY(i, (u0 * dX + uOffset) / tileW, (v0 * wZ) / tileH);
      } else {
        // Left & Right side panels (+Z / -Z): u runs along X, v runs along Y (vertical grain)
        uv.setXY(i, (u0 * dX + uOffset) / tileW, (v0 * hY + vOffset) / tileH);
      }
    }
    uv.needsUpdate = true;
  };

  const addBox = (
    dx: number,
    dy: number,
    dz: number,
    cx: number,
    cy: number,
    cz: number,
    mat: THREE.Material,
    woodUvOffset?: { u: number; v: number }
  ) => {
    const geo = new THREE.BoxGeometry(dx, dy, dz);
    if (woodUvOffset) {
      applyVerticalWoodUVs(geo, dz, dy, dx, woodUvOffset.u, woodUvOffset.v);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  // -------------------------------------------------------------------------
  // 1. LEFT SECTION: MATTE DEEP BURGUNDY (Z = 0.30 .. 0.64 m)
  // -------------------------------------------------------------------------
  const burgZ0 = zStart;
  const burgZ1 = zSplit - gap * 0.5;
  const burgActualW = burgZ1 - burgZ0;
  const burgMidZ = (burgZ0 + burgZ1) * 0.5;

  // 1a. Upper closed burgundy compartment (Y = splitY .. topY)
  const upperDoorY0 = splitY + gap * 0.5;
  const upperDoorY1 = topY - 0.002;
  const upperDoorH = upperDoorY1 - upperDoorY0;

  // Carcass behind upper burgundy door
  addBox(
    depth - doorThick,
    upperDoorH,
    burgActualW - 0.002,
    frontX + doorThick + (depth - doorThick) * 0.5,
    (upperDoorY0 + upperDoorY1) * 0.5,
    burgMidZ,
    mats.burgundyCabinet
  );
  // Flush handleless upper burgundy door
  addBox(
    doorThick,
    upperDoorH,
    burgActualW,
    frontX + doorThick * 0.5,
    (upperDoorY0 + upperDoorY1) * 0.5,
    burgMidZ,
    mats.burgundyCabinet
  );

  // 1b. Lower recessed 3-tier open burgundy shelving box (Y = botY .. splitY)
  const openY0 = botY;
  const openY1 = splitY - gap * 0.5;
  const openH = openY1 - openY0;
  const boardT = 0.018;
  const openFrontX = frontX + 0.002; // 2 mm crisp step-in matching architectural frame
  const openDepth = backX - openFrontX;
  const openMidX = openFrontX + openDepth * 0.5;

  // Back panel inside open shelf
  addBox(
    0.016,
    openH - boardT * 2 + 0.002,
    burgActualW - boardT * 2 + 0.002,
    backX - 0.008,
    (openY0 + openY1) * 0.5,
    burgMidZ,
    mats.burgundyCabinet
  );
  // Bottom board of open shelf unit
  addBox(
    openDepth,
    boardT,
    burgActualW,
    openMidX,
    openY0 + boardT * 0.5,
    burgMidZ,
    mats.burgundyCabinet
  );
  // Top board of open shelf unit
  addBox(
    openDepth,
    boardT,
    burgActualW,
    openMidX,
    openY1 - boardT * 0.5,
    burgMidZ,
    mats.burgundyCabinet
  );
  // Left side wall (against terrazzo column)
  addBox(
    openDepth,
    openH - boardT * 2,
    boardT,
    openMidX,
    (openY0 + openY1) * 0.5,
    burgZ0 + boardT * 0.5,
    mats.burgundyCabinet
  );
  // Right side wall (next to walnut doors)
  addBox(
    openDepth,
    openH - boardT * 2,
    boardT,
    openMidX,
    (openY0 + openY1) * 0.5,
    burgZ1 - boardT * 0.5,
    mats.burgundyCabinet
  );

  // 2 interior horizontal shelves -> 3 equal open cubbies
  const innerOpenH = openH - boardT * 2;
  const shelfDepth = openDepth - 0.018;
  const shelfMidX = openFrontX + 0.002 + shelfDepth * 0.5;
  const innerOpenW = burgActualW - boardT * 2;

  for (const frac of [1 / 3, 2 / 3]) {
    const sy = openY0 + boardT + innerOpenH * frac;
    addBox(
      shelfDepth,
      boardT,
      innerOpenW,
      shelfMidX,
      sy,
      burgMidZ,
      mats.burgundyCabinet
    );
  }

  // Dark shadow-reveal divider strip between upper burgundy door & lower open box
  addBox(
    0.008,
    gap + 0.004,
    burgActualW - 0.004,
    frontX + doorThick + 0.002,
    splitY,
    burgMidZ,
    mats.darkMetal
  );

  // -------------------------------------------------------------------------
  // 2. RIGHT SECTION: 3x2 VERTICAL-GRAIN SMOKED WALNUT (Z = 0.64 .. 1.74 m)
  // -------------------------------------------------------------------------
  const woodZ0 = zSplit + gap * 0.5;
  const woodZ1 = zEnd;
  const woodNetW = woodZ1 - woodZ0;
  const carcassDepth = depth - doorThick - 0.003;

  // Recessed dark shadow-gap carcass behind the 6 walnut doors
  addBox(
    carcassDepth,
    totalH - 0.004,
    woodNetW - 0.022,
    backX - carcassDepth * 0.5,
    botY + totalH * 0.5,
    (woodZ0 + woodZ1 - 0.018) * 0.5,
    mats.darkMetal
  );

  // Matching vertical-grain walnut outer end panel at doorway side (Z = zEnd)
  const endPanelT = 0.018;
  addBox(
    depth - doorThick,
    totalH,
    endPanelT,
    frontX + doorThick + (depth - doorThick) * 0.5,
    botY + totalH * 0.5,
    woodZ1 - endPanelT * 0.5,
    mats.walnutWood,
    { u: 0.9, v: 0 }
  );

  // 3 equal vertical columns x 2 horizontal rows of flush handleless walnut doors
  const numCols = 3;
  const colW = (woodNetW - gap * (numCols - 1)) / numCols;

  const rowDefs = [
    { y0: botY, y1: splitY - gap * 0.5, vOff: 0.0 },
    { y0: splitY + gap * 0.5, y1: topY - 0.002, vOff: splitY - botY },
  ];

  for (let col = 0; col < numCols; col++) {
    const cz0 = woodZ0 + col * (colW + gap);
    const czMid = cz0 + colW * 0.5;
    // Slight grain shift per column so each door reads as an individual plank-matched panel,
    // while upper and lower doors in the same column share continuous vertical grain
    const uOff = col * (colW + 0.14);

    for (const row of rowDefs) {
      const rh = row.y1 - row.y0;
      const cyMid = (row.y0 + row.y1) * 0.5;
      addBox(
        doorThick,
        rh,
        colW,
        frontX + doorThick * 0.5,
        cyMid,
        czMid,
        mats.walnutWood,
        { u: uOff, v: row.vOff }
      );
    }
  }

  return g;
}

/**
 * 10. Wall-Hung Vanity Unit: Lauter Lea 80 (серо-зеленый п/мат)
 *     Exact catalog dimensions: Width = 80 cm, Depth = 45.5 cm, Height = 50.5 cm.
 *     Mounted flush on the exposed 105 cm Terrazzo ("камушек") wall (local Z = ROOM.COL_Z,
 *     X = 1.49 .. 2.54 m) at standard ergonomic washbasin rim height Y = 0.90 m:
 *       - Bottom of black steel frame: Y = 0.395 m
 *       - Top of cast-marble washbasin deck: Y = 0.900 m (total height = 0.505 m)
 *       - Matte black 16x16 mm square steel frame with integrated left-side towel rail loop
 *       - Handleless grey-green semi-matte upper drawer + open lower storage shelf
 *       - Seamless lofted white washbasin with subtle rear anti-splash ridge, rounded inset bowl,
 *         slotted chrome overflow, pop-up drain, and polished chrome single-lever faucet.
 */
export function createLauterLeaVanity(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'LauterLea80Vanity';

  const W = 0.8; // 80 cm nominal & washbasin width
  const D = 0.455; // 45.5 cm washbasin depth
  const H = 0.505; // 50.5 cm total vanity height (frame bottom -> basin rim top)

  const yTop = 0.9; // Washbasin deck top at 90 cm above finished floor
  const yBot = yTop - H; // 0.395 m bottom of black steel frame
  const slabH = 0.02; // 2.0 cm crisp white countertop basin rim
  const yFrameTop = yTop - slabH; // 0.880 m top of black metal frame

  // Optically centered on the 105 cm terrazzo wall (COL_X0 .. LEDGE_X) accounting for the 6.6 cm left towel bar:
  //   Left edge of towel bar: ~10.2 cm inside shower edge (COL_X0)
  //   Right edge of basin:    ~9.0 cm clear of toilet installation ledge (LEDGE_X)
  const mountX = (ROOM.COL_X0 + ROOM.LEDGE_X) * 0.5 + 0.035;
  const mountZ = ROOM.COL_Z;

  const addPart = (
    sx: number,
    sy: number,
    sz: number,
    cx: number,
    cy: number,
    cz: number,
    mat: THREE.Material
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  // -------------------------------------------------------------------------
  // 1. MATTE BLACK STEEL SQUARE-TUBE FRAME (16 x 16 mm) + LEFT SIDE TOWEL BAR
  // -------------------------------------------------------------------------
  const tube = 0.016;
  const frameW = W - 0.016; // 0.784 m -> crisp 8 mm basin overhang on left & right
  const frameD = D - 0.015; // 0.440 m -> crisp 15 mm basin overhang at front
  const frameH = yFrameTop - yBot; // 0.485 m
  const frameMidY = (yBot + yFrameTop) * 0.5;
  const halfFrameW = frameW * 0.5; // 0.392 m

  for (const side of [-1, 1] as const) {
    const sx = side * (halfFrameW - tube * 0.5);
    // Front vertical leg
    addPart(tube, frameH, tube, sx, frameMidY, frameD - tube * 0.5, mats.vanityBlackFrame);
    // Rear vertical leg (flush against terrazzo wall)
    addPart(tube, frameH, tube, sx, frameMidY, tube * 0.5, mats.vanityBlackFrame);
    // Bottom horizontal side bar
    addPart(tube, tube, frameD - tube * 2, sx, yBot + tube * 0.5, frameD * 0.5, mats.vanityBlackFrame);
    // Top horizontal side bar
    addPart(tube, tube, frameD - tube * 2, sx, yFrameTop - tube * 0.5, frameD * 0.5, mats.vanityBlackFrame);
  }

  // Rear top & bottom wall-mounting crossbars connecting left & right frames
  const innerSpan = frameW - tube * 2; // 0.752 m
  addPart(innerSpan, tube, tube, 0, yFrameTop - tube * 0.5, tube * 0.5, mats.vanityBlackFrame);
  addPart(innerSpan, tube, tube, 0, yBot + tube * 0.5, tube * 0.5, mats.vanityBlackFrame);

  // Integrated left-side (-X, shower side) matte black towel rail loop matching Lauter Lea 80 catalog
  const railProj = 0.066; // 6.6 cm outward lateral projection
  const railY = yFrameTop - tube * 0.5;
  // Front & rear horizontal stub arms
  addPart(
    railProj,
    tube,
    tube,
    -halfFrameW - railProj * 0.5,
    railY,
    frameD - tube * 0.5,
    mats.vanityBlackFrame
  );
  addPart(
    railProj,
    tube,
    tube,
    -halfFrameW - railProj * 0.5,
    railY,
    tube * 0.5,
    mats.vanityBlackFrame
  );
  // Longitudinal outer towel rail bar
  addPart(
    tube,
    tube,
    frameD,
    -halfFrameW - railProj + tube * 0.5,
    railY,
    frameD * 0.5,
    mats.vanityBlackFrame
  );

  // -------------------------------------------------------------------------
  // 2. GREY-GREEN SEMI-MATTE UPPER DRAWER & LOWER OPEN SHELF (серо-зеленый п/мат)
  // -------------------------------------------------------------------------
  const drawerW = innerSpan - 0.004; // 0.748 m with 2 mm crisp side reveal inside steel frame
  const drawerTopY = yFrameTop - 0.007; // 7 mm recessed shadow-gap finger pull under basin rim
  const drawerH = 0.285; // 28.5 cm tall sleek handleless drawer
  const drawerBotY = drawerTopY - drawerH; // 0.588 m
  const drawerMidY = (drawerBotY + drawerTopY) * 0.5;
  const frontT = 0.018;

  // Flush handleless front drawer panel
  addPart(drawerW, drawerH, frontT, 0, drawerMidY, frameD - frontT * 0.5, mats.vanitySageMatte);

  // Hollow perimeter upper cabinet carcass (left/right/rear/bottom panels so sunken washbasin bowl stays 100% open!)
  const panelT = 0.018;
  const bodyD = frameD - frontT - 0.002;
  const sideMidZ = 0.002 + bodyD * 0.5;
  // Left & right grey-green side panels behind steel frame
  addPart(panelT, drawerH, bodyD, -drawerW * 0.5 + panelT * 0.5, drawerMidY, sideMidZ, mats.vanitySageMatte);
  addPart(panelT, drawerH, bodyD, drawerW * 0.5 - panelT * 0.5, drawerMidY, sideMidZ, mats.vanitySageMatte);
  // Bottom panel of upper drawer box
  addPart(drawerW - panelT * 2, panelT, bodyD, 0, drawerBotY + panelT * 0.5, sideMidZ, mats.vanitySageMatte);
  // Back panel flush to wall (behind bowl)
  addPart(drawerW - panelT * 2, drawerH - panelT, panelT, 0, drawerMidY + panelT * 0.5, 0.002 + panelT * 0.5, mats.vanitySageMatte);

  // Recessed dark shadow-gap reveal strip along front edge above drawer (clear of bowl opening Z = 0.115..0.400)
  addPart(
    drawerW - 0.004,
    0.007,
    0.022,
    0,
    yFrameTop - 0.0035,
    frameD - frontT - 0.01,
    mats.vanityBlackFrame
  );

  // Lower open storage shelf resting directly on top of bottom horizontal black frame rails
  const shelfT = 0.018;
  const shelfBotY = yBot + tube; // 0.411 m
  const shelfW = innerSpan - 0.002; // 0.750 m
  const shelfD = frameD - 0.006; // 0.434 m (tucked slightly inside front steel posts)
  addPart(
    shelfW,
    shelfT,
    shelfD,
    0,
    shelfBotY + shelfT * 0.5,
    0.002 + shelfD * 0.5,
    mats.vanitySageMatte
  );

  // -------------------------------------------------------------------------
  // 3. SEAMLESS LOFTED CAST-MARBLE WASHBASIN (80 x 45.5 cm, Y = 0.880 .. 0.900 m)
  // -------------------------------------------------------------------------
  const halfW = W * 0.5; // 0.400 m
  const bowlX0 = -0.26;
  const bowlX1 = 0.26; // 52 cm wide rectangular bowl
  const bowlZ0 = 0.115; // 11.5 cm rear faucet deck
  const bowlZ1 = D - 0.055; // 0.400 m -> 28.5 cm deep bowl, 5.5 cm front rim
  const bowlFloorY = yTop - 0.115; // 0.785 m (11.5 cm deep interior)
  const lipR = 0.01;
  const coveR = 0.028;

  const rings: Array<Array<[number, number, number]>> = [];

  // A) Outer countertop rim underside, crisp micro-chamfered vertical lip & flat top perimeter
  rings.push(sampleRoundedRectRing(-halfW + 0.016, halfW - 0.016, 0.002, D - 0.012, 0.002, 0.002, yFrameTop));
  rings.push(sampleRoundedRectRing(-halfW, halfW, 0.0, D, 0.003, 0.003, yFrameTop));
  rings.push(sampleRoundedRectRing(-halfW, halfW, 0.0, D, 0.003, 0.003, yFrameTop + 0.002));
  rings.push(sampleRoundedRectRing(-halfW, halfW, 0.0, D, 0.003, 0.003, yTop - 0.002));
  rings.push(sampleRoundedRectRing(-halfW + 0.002, halfW - 0.002, 0.002, D - 0.002, 0.003, 0.003, yTop));

  // B) Smooth rolled inner lip curving from flat countertop deck into the washbasin bowl
  for (let s = 0; s <= 3; s++) {
    const a = (s / 3) * (Math.PI * 0.5);
    const off = lipR * Math.sin(a);
    const dy = lipR * (1 - Math.cos(a));
    rings.push(
      sampleRoundedRectRing(
        bowlX0 + off,
        bowlX1 - off,
        bowlZ0 + off,
        bowlZ1 - off,
        0.036,
        0.036,
        yTop - dy
      )
    );
  }

  // C) Gently tapered inner bowl walls
  const wallTopY = yTop - lipR;
  const wallBotY = bowlFloorY + coveR;
  const wtX0 = bowlX0 + lipR;
  const wtX1 = bowlX1 - lipR;
  const wtZ0 = bowlZ0 + lipR;
  const wtZ1 = bowlZ1 - lipR;
  const wbX0 = wtX0 + 0.018;
  const wbX1 = wtX1 - 0.018;
  const wbZ0 = wtZ0 + 0.016;
  const wbZ1 = wtZ1 - 0.022;

  for (let s = 1; s <= 3; s++) {
    const t = s / 3;
    rings.push(
      sampleRoundedRectRing(
        wtX0 + (wbX0 - wtX0) * t,
        wtX1 + (wbX1 - wtX1) * t,
        wtZ0 + (wbZ0 - wtZ0) * t,
        wtZ1 + (wbZ1 - wtZ1) * t,
        0.034 - 0.006 * t,
        0.034 - 0.006 * t,
        wallTopY + (wallBotY - wallTopY) * t
      )
    );
  }

  // D) Coved transition into flat basin floor
  for (let s = 1; s <= 3; s++) {
    const b = (s / 3) * (Math.PI * 0.5);
    const inset = coveR * (1 - Math.cos(b));
    const y = wallBotY - coveR * Math.sin(b);
    rings.push(
      sampleRoundedRectRing(
        wbX0 + inset,
        wbX1 - inset,
        wbZ0 + inset,
        wbZ1 - inset,
        0.024,
        0.024,
        y
      )
    );
  }

  // E) Inner flat floor transition ring
  const fX0 = wbX0 + coveR;
  const fX1 = wbX1 - coveR;
  const fZ0 = wbZ0 + coveR;
  const fZ1 = wbZ1 - coveR;
  rings.push(
    sampleRoundedRectRing(
      fX0 + 0.02,
      fX1 - 0.02,
      fZ0 + 0.016,
      fZ1 - 0.016,
      0.016,
      0.016,
      bowlFloorY
    )
  );

  // Assemble indexed BufferGeometry with outward/upward normals
  const ringLen = rings[0].length;
  const totalVerts = rings.length * ringLen + 1;
  const positions = new Float32Array(totalVerts * 3);
  let ptr = 0;
  for (const ring of rings) {
    for (const [x, y, z] of ring) {
      positions[ptr++] = x;
      positions[ptr++] = y;
      positions[ptr++] = z;
    }
  }
  const centerIdx = rings.length * ringLen;
  positions[ptr++] = 0;
  positions[ptr++] = bowlFloorY;
  positions[ptr++] = (fZ0 + fZ1) * 0.5;

  const indices: number[] = [];
  for (let r = 0; r < rings.length - 1; r++) {
    const rowA = r * ringLen;
    const rowB = (r + 1) * ringLen;
    for (let i = 0; i < ringLen; i++) {
      const next = (i + 1) % ringLen;
      const a = rowA + i;
      const b = rowB + i;
      const c = rowA + next;
      const d = rowB + next;
      indices.push(a, b, c, b, d, c);
    }
  }
  const lastRow = (rings.length - 1) * ringLen;
  for (let i = 0; i < ringLen; i++) {
    const next = (i + 1) % ringLen;
    indices.push(lastRow + i, centerIdx, lastRow + next);
  }

  const basinGeo = new THREE.BufferGeometry();
  basinGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  basinGeo.setIndex(indices);
  basinGeo.computeVertexNormals();

  const basinMesh = new THREE.Mesh(basinGeo, mats.ceramicWhite);
  basinMesh.castShadow = true;
  basinMesh.receiveShadow = true;
  g.add(basinMesh);

  // Subtle integrated rear anti-splash lip along the wall edge (characteristic of Lauter Lea basin)
  addPart(W - 0.002, 0.01, 0.014, 0, yTop + 0.004, 0.007, mats.ceramicWhite);

  // Slotted horizontal chrome overflow insert on rear inner wall of bowl
  const ovFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.052, 0.011, 0.004),
    mats.chromePolished
  );
  ovFrame.position.set(0, yTop - 0.044, wtZ0 + 0.008);
  const ovSlot = new THREE.Mesh(
    new THREE.BoxGeometry(0.042, 0.005, 0.005),
    mats.darkMetal
  );
  ovSlot.position.set(0, yTop - 0.044, wtZ0 + 0.009);
  g.add(ovFrame, ovSlot);

  // Pop-up click-clack basin drain centered on bowl floor
  const drainCenterZ = (fZ0 + fZ1) * 0.5;
  const drainOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 0.003, 24),
    mats.chromePolished
  );
  drainOuter.position.set(0, bowlFloorY + 0.0015, drainCenterZ);
  const drainGap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.004, 24),
    mats.darkMetal
  );
  drainGap.position.set(0, bowlFloorY + 0.002, drainCenterZ);
  const drainCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.025, 0.006, 24),
    mats.ceramicWhite
  );
  drainCap.position.set(0, bowlFloorY + 0.0045, drainCenterZ);
  g.add(drainOuter, drainGap, drainCap);

  // -------------------------------------------------------------------------
  // 4. MODERN DECK-MOUNTED POLISHED CHROME SINGLE-LEVER BASIN FAUCET
  // -------------------------------------------------------------------------
  const faucet = new THREE.Group();
  faucet.name = 'BasinFaucet';
  faucet.position.set(0, yTop, 0.062);

  // Base escutcheon collar
  const fBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.023, 0.024, 0.006, 24),
    mats.chromeBrushed
  );
  fBase.position.y = 0.003;
  fBase.castShadow = true;

  // Main cylindrical riser body
  const fBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.0195, 0.146, 24),
    mats.chromePolished
  );
  fBody.position.y = 0.079;
  fBody.castShadow = true;

  // Sleek rectangular chamfered spout angling slightly up & forward over the bowl
  const fSpout = new THREE.Mesh(
    new THREE.BoxGeometry(0.025, 0.015, 0.112),
    mats.chromePolished
  );
  fSpout.position.set(0, 0.125, 0.056);
  fSpout.rotation.x = -0.14;
  fSpout.castShadow = true;

  // Recessed aerator nozzle under spout tip
  const fAerator = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.009, 0.006, 16),
    mats.darkMetal
  );
  fAerator.position.set(0, 0.125, 0.102);

  // Cartridge cap & crisp flat rectangular single-lever handle
  const fCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.019, 0.019, 0.024, 24),
    mats.chromePolished
  );
  fCap.position.y = 0.165;
  fCap.castShadow = true;

  const fLever = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, 0.0065, 0.076),
    mats.chromePolished
  );
  fLever.position.set(0, 0.175, 0.032);
  fLever.rotation.x = -0.06;
  fLever.castShadow = true;

  faucet.add(fBase, fBody, fSpout, fAerator, fCap, fLever);
  g.add(faucet);

  g.position.set(mountX, 0, mountZ);
  return g;
}

/**
 * 10. Walk-In Shower Glass Screen — MaybahGlass 48x190 (48 cm length x 190 cm height)
 *     Mounted flush on the outer front corner of the protruding Terrazzo wall (X = ROOM.COL_X0, Z = ROOM.COL_Z),
 *     right of the linear shower drain, extending 48 cm forward along +Z to shield the Lauter Lea 80 vanity.
 *     Upper stabilizer bar anchors at 45° onto the Terrazzo wall directly above the vanity.
 */
export function createMaybahShowerScreen(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'MaybahGlassShowerScreen48x190';

  const screenLen = 0.48; // 48 cm length (extends slightly past 45.5 cm vanity for splash protection)
  const screenH = 1.9; // 190 cm height
  const glassT = 0.008; // 8 mm tempered glass
  const wallProfW = 0.018;
  const wallProfD = 0.022;
  const floorProfW = 0.016;
  const floorProfH = 0.015;
  const frontTrimW = 0.01;
  const frontTrimD = 0.007;
  const centerX = wallProfW * 0.5; // Left edge flush with Terrazzo corner X = ROOM.COL_X0

  const profMat = mats.showerProfileBronze;

  // 1. Vertical wall mounting U-channel clamped onto the Terrazzo corner face (Z = 0 .. wallProfD)
  const wallProfile = new THREE.Mesh(
    new THREE.BoxGeometry(wallProfW, screenH, wallProfD),
    profMat
  );
  wallProfile.position.set(centerX, screenH * 0.5, wallProfD * 0.5);
  wallProfile.castShadow = true;
  wallProfile.receiveShadow = true;
  g.add(wallProfile);

  // 2. Slim floor U-channel water-barrier profile along the tile seam
  const floorLen = screenLen - wallProfD;
  const floorProfile = new THREE.Mesh(
    new THREE.BoxGeometry(floorProfW, floorProfH, floorLen),
    profMat
  );
  floorProfile.position.set(centerX, floorProfH * 0.5, wallProfD + floorLen * 0.5);
  floorProfile.castShadow = true;
  floorProfile.receiveShadow = true;
  g.add(floorProfile);

  // 3. Slim metallic vertical end-cap trim on the exposed front edge
  const frontTrim = new THREE.Mesh(
    new THREE.BoxGeometry(frontTrimW, screenH, frontTrimD),
    profMat
  );
  frontTrim.position.set(centerX, screenH * 0.5, screenLen - frontTrimD * 0.5);
  frontTrim.castShadow = true;
  frontTrim.receiveShadow = true;
  g.add(frontTrim);

  // 4. Crystal-clear 8 mm tempered glass panel
  const glassH = screenH - floorProfH;
  const glassLen = screenLen - wallProfD - frontTrimD + 0.006;
  const glassPane = new THREE.Mesh(
    new THREE.BoxGeometry(glassT, glassH, glassLen),
    mats.archPartitionGlass
  );
  glassPane.position.set(
    centerX,
    floorProfH + glassH * 0.5,
    wallProfD - 0.003 + glassLen * 0.5
  );
  g.add(glassPane);

  // 5. Upper 45° stabilizer bar (штанга-держатель) anchored onto the Terrazzo wall above the vanity
  //    at Y = 1.885 m with round wall rosette and top glass clamp
  const rodY = screenH - 0.015;
  const clampZ = 0.34; // 34 cm forward along the 48 cm glass panel

  const glassClamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, 0.026, 0.032),
    profMat
  );
  glassClamp.position.set(centerX, rodY, clampZ);
  glassClamp.castShadow = true;
  g.add(glassClamp);

  // Round wall flange rosette mounted flush on the Terrazzo wall above the vanity (local Z = 0, X = +0.34)
  const wallAnchorX = 0.34;
  const wallRosette = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.01, 24),
    profMat
  );
  wallRosette.rotation.x = Math.PI / 2;
  wallRosette.position.set(wallAnchorX, rodY, 0.005);
  wallRosette.castShadow = true;
  g.add(wallRosette);

  // Straight cylindrical stabilizer bar spanning between Terrazzo wall rosette & top glass clamp
  const startPt = new THREE.Vector3(wallAnchorX, rodY, 0.008);
  const endPt = new THREE.Vector3(centerX + 0.006, rodY, clampZ);
  const rodDir = new THREE.Vector3().subVectors(endPt, startPt);
  const rodLen = rodDir.length();
  const rodMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, rodLen, 16),
    profMat
  );
  rodMesh.position.copy(startPt).addScaledVector(rodDir, 0.5);
  rodMesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    rodDir.clone().normalize()
  );
  rodMesh.castShadow = true;
  g.add(rodMesh);

  g.position.set(ROOM.COL_X0, 0, ROOM.COL_Z);
  return g;
}

/**
 * Exact arc-length parameterized L-shaped path with a true circular 90° corner bend
 * in the horizontal XZ plane at height Y (zero CatmullRom overshoot or pinch).
 */
class RoundedLPathCurve extends THREE.Curve<THREE.Vector3> {
  private readonly x0: number;
  private readonly z0: number;
  private readonly cornerX: number;
  private readonly z1: number;
  private readonly y: number;
  private readonly bendR: number;
  private readonly len1: number;
  private readonly lenArc: number;
  private readonly len2: number;
  private readonly totalLen: number;

  constructor(
    x0: number,
    z0: number,
    cornerX: number,
    z1: number,
    y: number,
    bendR: number
  ) {
    super();
    this.x0 = x0;
    this.z0 = z0;
    this.cornerX = cornerX;
    this.z1 = z1;
    this.y = y;
    this.bendR = bendR;
    this.len1 = Math.max(0.01, cornerX - bendR - x0);
    this.lenArc = (Math.PI * 0.5) * bendR;
    this.len2 = Math.max(0.01, z0 - bendR - z1);
    this.totalLen = this.len1 + this.lenArc + this.len2;
  }

  getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const s = THREE.MathUtils.clamp(t, 0, 1) * this.totalLen;
    if (s <= this.len1) {
      return optionalTarget.set(this.x0 + s, this.y, this.z0);
    }
    if (s <= this.len1 + this.lenArc) {
      const u = (s - this.len1) / this.lenArc;
      const angle = Math.PI * 0.5 * (1 - u); // PI/2 -> 0
      const cx = this.cornerX - this.bendR;
      const cz = this.z0 - this.bendR;
      return optionalTarget.set(
        cx + Math.cos(angle) * this.bendR,
        this.y,
        cz + Math.sin(angle) * this.bendR
      );
    }
    const rem = s - this.len1 - this.lenArc;
    return optionalTarget.set(this.cornerX, this.y, this.z0 - this.bendR - rem);
  }
}

/**
 * Exact arc-length parameterized U-shaped (П-образный) path with two true circular 90° bends
 * in the horizontal XZ plane at height Y:
 *   Back wall (leftX, zBackLeft) -> front-left corner -> front span (frontZ) -> front-right corner -> Terrazzo wall (rightX, zBackRight).
 */
class RoundedUPathCurve extends THREE.Curve<THREE.Vector3> {
  private readonly leftX: number;
  private readonly zBackLeft: number;
  private readonly frontZ: number;
  private readonly rightX: number;
  private readonly zBackRight: number;
  private readonly y: number;
  private readonly bendR: number;
  private readonly len1: number;
  private readonly lenArc: number;
  private readonly len2: number;
  private readonly len3: number;
  private readonly totalLen: number;

  constructor(
    leftX: number,
    zBackLeft: number,
    frontZ: number,
    rightX: number,
    zBackRight: number,
    y: number,
    bendR: number
  ) {
    super();
    this.leftX = leftX;
    this.zBackLeft = zBackLeft;
    this.frontZ = frontZ;
    this.rightX = rightX;
    this.zBackRight = zBackRight;
    this.y = y;
    this.bendR = bendR;
    this.len1 = Math.max(0.01, frontZ - bendR - zBackLeft);
    this.lenArc = Math.PI * 0.5 * bendR;
    this.len2 = Math.max(0.01, rightX - leftX - bendR * 2);
    this.len3 = Math.max(0.01, frontZ - bendR - zBackRight);
    this.totalLen = this.len1 + this.lenArc + this.len2 + this.lenArc + this.len3;
  }

  getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const s = THREE.MathUtils.clamp(t, 0, 1) * this.totalLen;
    if (s <= this.len1) {
      return optionalTarget.set(this.leftX, this.y, this.zBackLeft + s);
    }
    const s1 = s - this.len1;
    if (s1 <= this.lenArc) {
      const u = s1 / this.lenArc;
      const angle = Math.PI - u * Math.PI * 0.5; // PI -> PI/2
      const cx = this.leftX + this.bendR;
      const cz = this.frontZ - this.bendR;
      return optionalTarget.set(
        cx + Math.cos(angle) * this.bendR,
        this.y,
        cz + Math.sin(angle) * this.bendR
      );
    }
    const s2 = s1 - this.lenArc;
    if (s2 <= this.len2) {
      return optionalTarget.set(this.leftX + this.bendR + s2, this.y, this.frontZ);
    }
    const s3 = s2 - this.len2;
    if (s3 <= this.lenArc) {
      const u = s3 / this.lenArc;
      const angle = Math.PI * 0.5 * (1 - u); // PI/2 -> 0
      const cx = this.rightX - this.bendR;
      const cz = this.frontZ - this.bendR;
      return optionalTarget.set(
        cx + Math.cos(angle) * this.bendR,
        this.y,
        cz + Math.sin(angle) * this.bendR
      );
    }
    const rem = s3 - this.lenArc;
    return optionalTarget.set(this.rightX, this.y, this.frontZ - this.bendR - rem);
  }
}

/**
 * Builds a smooth double-sided pleated waterproof shower curtain panel gathered/swept to the right,
 * with denser vertical folds compressed toward the corner, subtle gravity flare along the free left edge,
 * and real-world fabric UV tiling.
 */
function createPleatedCurtainPanelGeo(
  x0: number,
  x1: number,
  yBot: number,
  yTop: number,
  baseZ: number,
  pleatCount: number,
  phaseOffset: number
): THREE.BufferGeometry {
  const segX = 72;
  const segY = 24;
  const width = x1 - x0;
  const height = yTop - yBot;

  const vertCount = (segX + 1) * (segY + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  let pIdx = 0;
  let uvIdx = 0;
  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY; // 0 = bottom hem, 1 = top hem
    const y = yBot + v * height;
    // Deep gathered accordion folds when pushed aside, softening & deepening gently toward the floor
    const foldAmp = THREE.MathUtils.lerp(0.031, 0.02, Math.pow(v, 1.25));
    const secondaryAmp = THREE.MathUtils.lerp(0.005, 0.0014, v);
    const hemFlare = (1 - v) * (1 - v);

    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX; // 0 = free left edge, 1 = gathered right edge near glass
      // Free left edge drapes casually ~4.5 cm outward toward bottom hem as if swept aside by hand
      const freeEdgeSplay = -0.045 * Math.pow(1 - u, 1.55) * Math.pow(1 - v, 0.9);
      const x = x0 + u * width + freeEdgeSplay;

      // Slightly tighter fold compression on the right (pushed against the elbow)
      const uCompressed = u + 0.14 * u * u;
      const theta = uCompressed * pleatCount * Math.PI * 2 + phaseOffset;
      const primaryWave = Math.sin(theta) * foldAmp;
      const organicWave = Math.sin(theta * 2.0 + 0.65) * secondaryAmp;
      const edgeTaper = Math.sin(u * Math.PI) * 0.18 + 0.82;
      const z =
        baseZ +
        (primaryWave + organicWave) * edgeTaper +
        hemFlare * 0.005 * Math.cos(theta * 0.5);

      positions[pIdx++] = x;
      positions[pIdx++] = y;
      positions[pIdx++] = z;

      // Tile waffle-linen fabric smoothly (~0.42 m repeat, accounting for gathered fabric fullness)
      uvs[uvIdx++] = (u * width * 2.2) / 0.42;
      uvs[uvIdx++] = (v * height) / 0.42;
    }
  }

  const indices: number[] = [];
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * (segX + 1) + ix;
      const b = a + 1;
      const c = a + (segX + 1);
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 10. Switchable Shower Curtain Rod (U-shaped 90×70 over drain + L-shaped corner from green-tile wall)
 *     with Swept-Aside Pleated Waterproof Curtain (Composite Multi-Part THREE.Group).
 *     - Subgroup `ShowerRodUShape` (default): П-образный 90×70 rod directly framing the walk-in shower
 *       & linear drain (X = 0.695 .. 1.615 m, Z = 0 .. 0.745 m, Y = 2.06 m), anchored to back wall &
 *       Terrazzo wall with a slim front-left ceiling hanger drop-rod.
 *     - Subgroup `ShowerRodLShape`: Г-образный corner rod anchored to the green small-tile wall (X = 0)
 *       at Z = 0.745 m, curving 90° in front of the glass onto the Terrazzo wall (Z = 0.225 m).
 *     - Hardware meshes tagged `showerRodPart = 'rod'` take editable finishes (Chrome / Matte Black / Matte White),
 *       while curtain meshes tagged `showerRodPart = 'curtain'` remain crisp architectural off-white textile.
 */
export function createBathShowerRod(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  g.name = 'BathCornerShowerRod';

  const rodY = 2.06;
  const rodZ = 0.745; // ~74.5 cm from back wall (4.0 cm clear in front of 70.5 cm glass edge)
  const uLeftX = ROOM.SHOWER_X0 + 0.015; // 0.695 m — aligns cleanly over 90 cm shower/drain zone (1.5 cm clear of tub)
  const cornerX = ROOM.COL_X0 + 0.035; // 1.615 m — clears glass at 1.589 m & anchors squarely on Terrazzo face
  const bendR = 0.085;
  const rodR = 0.0125; // Ø 25 mm seamless tubular rod
  const rodMat = mats.chromePolished;

  const tagRodMesh = (mesh: THREE.Mesh) => {
    mesh.userData.showerRodPart = 'rod';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  // Shared stepped architectural circular wall flange (LatheGeometry)
  const flangePts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.028, 0),
    new THREE.Vector2(0.028, 0.005),
    new THREE.Vector2(0.023, 0.01),
    new THREE.Vector2(0.0165, 0.012),
    new THREE.Vector2(0.0165, 0.034),
    new THREE.Vector2(0.014, 0.036),
    new THREE.Vector2(0.0126, 0.036),
  ];
  const flangeGeo = new THREE.LatheGeometry(flangePts, 28);

  // Shared curtain & ring geometries
  const ringMajorR = 0.0185;
  const ringTubeR = 0.0023;
  const ringCenterY = rodY + rodR - (ringMajorR - ringTubeR);
  const ringGeo = new THREE.TorusGeometry(ringMajorR, ringTubeR, 10, 24);
  const hookGeo = new THREE.CylinderGeometry(0.0018, 0.0018, 0.022, 8);
  const grommetGeo = new THREE.TorusGeometry(0.0085, 0.0022, 8, 18);

  const curtainTopY = 2.022;
  const curtainBotY = 0.032;
  const curtainX0 = 1.235;
  const curtainX1 = 1.555;
  const curtainBaseZ = rodZ + 0.005;
  const ringCount = 9;
  const ringX0 = curtainX0 + 0.012;
  const ringX1 = Math.min(curtainX1 - 0.028, cornerX - bendR - 0.004);

  const curtainGeo = createPleatedCurtainPanelGeo(
    curtainX0,
    curtainX1,
    curtainBotY,
    curtainTopY,
    curtainBaseZ,
    8.5,
    0.4
  );

  const attachSweptCurtain = (target: THREE.Group, suffix: string) => {
    const curtainMesh = new THREE.Mesh(curtainGeo, mats.showerCurtainFabric);
    curtainMesh.name = `ShowerCurtainGathered_${suffix}`;
    curtainMesh.userData.showerRodPart = 'curtain';
    curtainMesh.castShadow = true;
    curtainMesh.receiveShadow = true;
    target.add(curtainMesh);

    for (let i = 0; i < ringCount; i++) {
      const frac = ringCount > 1 ? i / (ringCount - 1) : 0.5;
      const bunchedFrac = Math.pow(frac, 0.88);
      const rx = ringX0 + bunchedFrac * (ringX1 - ringX0);

      const ring = tagRodMesh(new THREE.Mesh(ringGeo, rodMat));
      ring.rotation.y = Math.PI / 2;
      ring.position.set(rx, ringCenterY, rodZ);
      target.add(ring);

      const hook = tagRodMesh(new THREE.Mesh(hookGeo, rodMat));
      hook.position.set(rx, ringCenterY - ringMajorR - 0.009, (rodZ + curtainBaseZ) * 0.5);
      target.add(hook);

      const grommet = tagRodMesh(new THREE.Mesh(grommetGeo, rodMat));
      grommet.position.set(rx, curtainTopY - 0.015, curtainBaseZ);
      target.add(grommet);
    }
  };

  // =========================================================================
  // VARIANT A (DEFAULT): П-ОБРАЗНЫЙ КАРНИЗ 90×70 ПОД ТРАП
  // =========================================================================
  const uGroup = new THREE.Group();
  uGroup.name = 'ShowerRodUShape';

  const uCurve = new RoundedUPathCurve(
    uLeftX,
    0.008,
    rodZ,
    cornerX,
    ROOM.COL_Z + 0.008,
    rodY,
    bendR
  );
  const uTubeMesh = tagRodMesh(
    new THREE.Mesh(new THREE.TubeGeometry(uCurve, 84, rodR, 18, false), rodMat)
  );
  uTubeMesh.name = 'ShowerRodUTube';
  uGroup.add(uTubeMesh);

  // Back wall flange (left leg, Z = 0, facing +Z)
  const flangeUBack = tagRodMesh(new THREE.Mesh(flangeGeo, rodMat));
  flangeUBack.rotation.x = Math.PI / 2;
  flangeUBack.position.set(uLeftX, rodY, 0.001);
  uGroup.add(flangeUBack);

  // Terrazzo wall flange (right leg, Z = ROOM.COL_Z, facing +Z)
  const flangeUTerrazzo = tagRodMesh(new THREE.Mesh(flangeGeo, rodMat));
  flangeUTerrazzo.rotation.x = Math.PI / 2;
  flangeUTerrazzo.position.set(cornerX, rodY, ROOM.COL_Z + 0.001);
  uGroup.add(flangeUTerrazzo);

  // Slim vertical ceiling hanger drop-rod at front-left elbow midpoint (real-world anti-sag support)
  const dropX = uLeftX + bendR - bendR * Math.SQRT1_2;
  const dropZ = rodZ - bendR + bendR * Math.SQRT1_2;
  const dropH = ROOM.H - rodY;

  const dropRod = tagRodMesh(
    new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, dropH, 16), rodMat)
  );
  dropRod.position.set(dropX, rodY + dropH * 0.5, dropZ);
  uGroup.add(dropRod);

  const dropClamp = tagRodMesh(
    new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.0155, 0.024, 18), rodMat)
  );
  dropClamp.position.set(dropX, rodY + 0.008, dropZ);
  uGroup.add(dropClamp);

  const ceilingRosettePts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.022, 0),
    new THREE.Vector2(0.022, 0.005),
    new THREE.Vector2(0.016, 0.01),
    new THREE.Vector2(0.01, 0.012),
    new THREE.Vector2(0.01, 0.026),
    new THREE.Vector2(0.0062, 0.026),
  ];
  const ceilingRosette = tagRodMesh(
    new THREE.Mesh(new THREE.LatheGeometry(ceilingRosettePts, 24), rodMat)
  );
  ceilingRosette.rotation.x = Math.PI; // Flange flat against ceiling, collar pointing down
  ceilingRosette.position.set(dropX, ROOM.H - 0.001, dropZ);
  uGroup.add(ceilingRosette);

  attachSweptCurtain(uGroup, 'U');
  g.add(uGroup);

  // =========================================================================
  // VARIANT B: УГЛОВОЙ Г-ОБРАЗНЫЙ КАРНИЗ ОТ СТЕНЫ С МЕЛКОЙ ПЛИТКОЙ
  // =========================================================================
  const lGroup = new THREE.Group();
  lGroup.name = 'ShowerRodLShape';
  lGroup.visible = false;

  const lCurve = new RoundedLPathCurve(
    0.008,
    rodZ,
    cornerX,
    ROOM.COL_Z + 0.008,
    rodY,
    bendR
  );
  const lTubeMesh = tagRodMesh(
    new THREE.Mesh(new THREE.TubeGeometry(lCurve, 64, rodR, 18, false), rodMat)
  );
  lTubeMesh.name = 'ShowerRodLTube';
  lGroup.add(lTubeMesh);

  // Wall Flange 1: Green-tile wall (X = 0, facing +X)
  const flangeLGreenWall = tagRodMesh(new THREE.Mesh(flangeGeo, rodMat));
  flangeLGreenWall.rotation.z = -Math.PI / 2;
  flangeLGreenWall.position.set(0.002, rodY, rodZ);
  lGroup.add(flangeLGreenWall);

  // Wall Flange 2: Terrazzo wall above glass screen (Z = ROOM.COL_Z, facing +Z)
  const flangeLTerrazzo = tagRodMesh(new THREE.Mesh(flangeGeo, rodMat));
  flangeLTerrazzo.rotation.x = Math.PI / 2;
  flangeLTerrazzo.position.set(cornerX, rodY, ROOM.COL_Z + 0.001);
  lGroup.add(flangeLTerrazzo);

  attachSweptCurtain(lGroup, 'L');
  g.add(lGroup);

  g.userData.activeSubgroup = uGroup;
  return g;
}




