import * as THREE from 'three';
import { DEMO_NAVIGATION_ADAPTER, SceneNavigationAdapter } from './apartmentPlan';
import { buildApartmentShell } from './buildApartmentShell';
import { DesignConfig } from './designCatalog';
import {
  APT,
  BATH_WORLD_CENTER,
  CameraPresetId,
  DimensionMode,
  FloorFinishId,
  LightingMode,
  ROOM,
  ViewMode,
} from './dimensions';
import {
  applyObjectEdits,
  indexEditableObjects,
  markEditable,
  ObjectEditsCallbacks,
  ObjectEditsMap,
} from './editableObjects';
import { disposeVariantModelGroup } from './variantModels';
import { createObjectVariantMaterialCache } from './objectCatalog';
import {
  applyWorldBoxUVs,
  createBathShowerRod,
  createBathWaterOutlets,
  createBathtubAssembly,
  createCeilingDownlights,
  createInstallationCabinet,
  createInstallationFlushPlate,
  createLauterLeaVanity,
  createLinearDrain,
  createMaybahShowerScreen,
  createTowelWarmer,
} from './fixtures';
import { createMaterialLibrary, MaterialLibrary } from './textures';
import {
  buildDemoWallSegments,
  createWallHoverVisualizer,
  WallHoverVisualizer,
} from './wallHoverDimensions';
import { createElectricalSystem, ElectricalSystemHandle } from './electricalSystem';
import { createWallPaintSystem, WallPaintSystemHandle } from './wallPaintSystem';

export interface BathroomSceneController {
  scene: THREE.Scene;
  materials: MaterialLibrary;
  navigation: SceneNavigationAdapter;
  wallHover: WallHoverVisualizer;
  wallPaint: WallPaintSystemHandle;
  electrical: ElectricalSystemHandle;
  setPointLightsEnabled: (enabled: boolean) => void;
  setLightingMode: (mode: LightingMode) => void;
  setFloorFinish: (finishId: FloorFinishId) => void;
  setDesignConfig: (config: DesignConfig) => void;
  setDimensionMode: (mode: DimensionMode) => void;
  setObjectEdits: (edits: ObjectEditsMap, callbacks?: ObjectEditsCallbacks) => void;
  getEditableObjects: (id: string) => THREE.Object3D[];
  updateCutaway: (
    viewMode: ViewMode,
    cameraPos: THREE.Vector3,
    activePreset: string
  ) => boolean;
  updateBalconyDoor: (
    walkMode: boolean,
    cameraPos: THREE.Vector3,
    dt: number,
    instant: boolean
  ) => boolean;
  dispose: () => void;
}

const _bathCenterVec = new THREE.Vector3(...BATH_WORLD_CENTER);

/** Create a world-UV concrete box mesh centered at (cx, cy, cz) with size (sx, sy, sz) */
function makeConcreteBox(
  sx: number,
  sy: number,
  sz: number,
  cx: number,
  cy: number,
  cz: number,
  mat: THREE.Material,
  tileU = 1.2,
  tileV = 1.2
) {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  applyWorldBoxUVs(geo, cx, cy, cz, tileU, tileV);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(cx, cy, cz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildBathroomScene(
  anisotropy: number,
  isSoftwareGl: boolean,
  onAssetLoaded?: () => void
): BathroomSceneController {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b1e1d);
  scene.fog = new THREE.FogExp2(0x1b1e1d, 0.018);

  const mats = createMaterialLibrary(anisotropy, isSoftwareGl);

  // =========================================================================
  // 1. DEMO FLOORPLAN SHELL (White Plastered Walls & Floor)
  // =========================================================================
  const apartmentShell = buildApartmentShell(mats, anisotropy, onAssetLoaded);
  scene.add(apartmentShell.group);

  // =========================================================================
  // 2. EXISTING FINISHED BATHROOM (Mounted in exact North-East corner per PDF plan!)
  //    Position (APT.X7 = 10.62, 0, APT.Z1 = 1.55), rotation.y = -Math.PI / 2:
  //      - Green vertical tile wall + bathtub -> North wall (Z = 1.55)
  //      - Niche + walk-in shower + terrazzo column -> East wall (X = 10.62)
  //      - Toilet installation ledge -> South wall (Z = 4.50, bordering Kitchen 3)
  //      - Doorway wall -> West wall (X = 8.88, opening into Entry Hallway 2)
  // =========================================================================
  const root = new THREE.Group();
  root.name = 'BathroomRoot';
  root.position.set(APT.X7, 0, APT.Z1);
  root.rotation.y = -Math.PI / 2;
  scene.add(root);

  // =========================================================================
  // BATHROOM FLOOR: Terrazzo Porcelain Tiles (60 x 60 cm grid) + Doorway Threshold Extension
  //   Per site photo: terrazzo floor tile continues all the way through the 12 cm doorway opening
  //   right up to the outer hallway wall face (local Z = ROOM.D + ROOM.WALL_T = world APT.X5),
  //   with a tile joint ~6 cm inside the bathroom doorway edge (~18 cm strip from hallway seam).
  // =========================================================================
  const floorTileUvOffsetZ = 0.22; // Places 60 cm tile seam at local Z = 1.58 (6 cm inside ROOM.D = 1.64, 18 cm from outer seam 1.76)
  const floorGeo = new THREE.BoxGeometry(ROOM.W, 0.04, ROOM.D);
  applyWorldBoxUVs(floorGeo, ROOM.W * 0.5, -0.02, ROOM.D * 0.5 + floorTileUvOffsetZ, 1.2, 1.2);
  const floorMesh = new THREE.Mesh(floorGeo, mats.terrazzoFloor);
  floorMesh.position.set(ROOM.W * 0.5, -0.02, ROOM.D * 0.5);
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  // Seamless terrazzo floor continuation inside the bathroom doorway opening (flush with outer hallway wall face)
  const doorTileW = ROOM.DOOR_X1 - ROOM.DOOR_X0 + 0.02;
  const doorTileD = ROOM.WALL_T;
  const doorTileCx = (ROOM.DOOR_X0 + ROOM.DOOR_X1) * 0.5;
  const doorTileCz = ROOM.D + doorTileD * 0.5;
  const doorFloorGeo = new THREE.BoxGeometry(doorTileW, 0.04, doorTileD);
  applyWorldBoxUVs(doorFloorGeo, doorTileCx, -0.02, doorTileCz + floorTileUvOffsetZ, 1.2, 1.2);
  const doorFloorMesh = new THREE.Mesh(doorFloorGeo, mats.terrazzoFloor);
  doorFloorMesh.position.set(doorTileCx, -0.02, doorTileCz);
  doorFloorMesh.receiveShadow = true;
  root.add(doorFloorMesh);

  // Crisp 2.5 mm floor expansion joint right at the hallway-side edge of the doorway (world X = APT.X5)
  const doorJoint = new THREE.Mesh(
    new THREE.BoxGeometry(ROOM.DOOR_X1 - ROOM.DOOR_X0, 0.0015, 0.0025),
    mats.darkMetal
  );
  doorJoint.position.set(doorTileCx, 0.0008, ROOM.D + ROOM.WALL_T - 0.001);
  root.add(doorJoint);

  // Subtle terrazzo shower-zone perimeter metal trim line (Photo 5)
  const trimLine = new THREE.Mesh(
    new THREE.BoxGeometry(0.006, 0.0025, ROOM.D - ROOM.COL_Z),
    mats.chromeBrushed
  );
  trimLine.position.set(
    ROOM.COL_X0,
    0.0012,
    ROOM.COL_Z + (ROOM.D - ROOM.COL_Z) * 0.5
  );
  root.add(trimLine);

  // Recessed stainless linear shower drain along back wall
  const linearDrain = markEditable(createLinearDrain(mats), 'bath_drain', 'Линейный трап', 'xz');
  root.add(linearDrain);

  // Built-in Bathtub Assembly (along North wall after rotation)
  const bathtub = markEditable(createBathtubAssembly(mats), 'bath_tub', 'Ванна', 'xz');
  root.add(bathtub);

  // =========================================================================
  // BATHROOM WALL 1: BACK WALL (local Z = 0 -> World East exterior wall)
  // =========================================================================
  const backWallGroup = new THREE.Group();
  backWallGroup.name = 'BackWallGroup';
  root.add(backWallGroup);

  const wt = ROOM.WALL_T;
  const nx0 = ROOM.NICHE_X0;
  const nx1 = ROOM.NICHE_X1;
  const ny0 = ROOM.NICHE_Y0;
  const ny1 = ROOM.NICHE_Y1;
  const nd = ROOM.NICHE_DEPTH;

  backWallGroup.add(
    makeConcreteBox(
      ROOM.COL_X0,
      ny0,
      wt,
      ROOM.COL_X0 * 0.5,
      ny0 * 0.5,
      -wt * 0.5,
      mats.concreteDarkWall
    )
  );
  backWallGroup.add(
    makeConcreteBox(
      ROOM.COL_X0,
      ROOM.H - ny1,
      wt,
      ROOM.COL_X0 * 0.5,
      ny1 + (ROOM.H - ny1) * 0.5,
      -wt * 0.5,
      mats.concreteDarkWall
    )
  );
  backWallGroup.add(
    makeConcreteBox(
      nx0,
      ny1 - ny0,
      wt,
      nx0 * 0.5,
      (ny0 + ny1) * 0.5,
      -wt * 0.5,
      mats.concreteDarkWall
    )
  );
  backWallGroup.add(
    makeConcreteBox(
      ROOM.COL_X0 - nx1,
      ny1 - ny0,
      wt,
      nx1 + (ROOM.COL_X0 - nx1) * 0.5,
      (ny0 + ny1) * 0.5,
      -wt * 0.5,
      mats.concreteDarkWall
    )
  );

  // Recessed Niche Interior
  const nicheBack = makeConcreteBox(
    nx1 - nx0 + 0.04,
    ny1 - ny0 + 0.04,
    0.04,
    (nx0 + nx1) * 0.5,
    (ny0 + ny1) * 0.5,
    -nd - 0.02,
    mats.concreteDarkUnseamed
  );
  const nicheBottom = makeConcreteBox(
    nx1 - nx0,
    0.016,
    nd,
    (nx0 + nx1) * 0.5,
    ny0 + 0.008,
    -nd * 0.5,
    mats.concreteDarkUnseamed
  );
  const nicheTop = makeConcreteBox(
    nx1 - nx0,
    0.016,
    nd,
    (nx0 + nx1) * 0.5,
    ny1 - 0.008,
    -nd * 0.5,
    mats.concreteDarkUnseamed
  );
  const nicheLeft = makeConcreteBox(
    0.016,
    ny1 - ny0,
    nd,
    nx0 + 0.008,
    (ny0 + ny1) * 0.5,
    -nd * 0.5,
    mats.concreteDarkUnseamed
  );
  const nicheRight = makeConcreteBox(
    0.016,
    ny1 - ny0,
    nd,
    nx1 - 0.008,
    (ny0 + ny1) * 0.5,
    -nd * 0.5,
    mats.concreteDarkUnseamed
  );
  // Horizontal concrete divider shelf inside the recessed niche (per updated photo!)
  const nicheShelf = makeConcreteBox(
    nx1 - nx0 - 0.02,
    0.022,
    nd - 0.008,
    (nx0 + nx1) * 0.5,
    ny0 + (ny1 - ny0) * 0.42,
    -nd * 0.5 - 0.002,
    mats.concreteDarkUnseamed
  );
  backWallGroup.add(
    nicheBack,
    nicheBottom,
    nicheTop,
    nicheLeft,
    nicheRight,
    nicheShelf
  );

  // Hidden warm LED cove strip inside niche
  const nicheLedStrip = new THREE.Mesh(
    new THREE.BoxGeometry(nx1 - nx0 - 0.04, 0.008, 0.012),
    mats.emissiveWarmLed
  );
  nicheLedStrip.position.set((nx0 + nx1) * 0.5, ny1 - 0.02, -0.025);
  backWallGroup.add(nicheLedStrip);

  // Continuous Full-Height Protruding Terrazzo Wall (local X = COL_X0 .. ROOM.W, Z = -wt .. COL_Z)
  // Two flush terrazzo tile courses side-by-side (1070 mm total length per handwritten plan)
  const colDepthTotal = ROOM.COL_Z + wt;
  const colSplitX = ROOM.COL_X0 + (ROOM.W - ROOM.COL_X0) * 0.46;

  const colLeftW = colSplitX - ROOM.COL_X0; // 0.50 m
  const colLeftGeo = new THREE.BoxGeometry(colLeftW, ROOM.H, colDepthTotal);
  applyWorldBoxUVs(
    colLeftGeo,
    ROOM.COL_X0 + colLeftW * 0.5,
    ROOM.H * 0.5,
    ROOM.COL_Z - colDepthTotal * 0.5,
    0.6,
    1.2
  );
  const terrazzoLeftMesh = new THREE.Mesh(colLeftGeo, mats.terrazzoColumn);
  terrazzoLeftMesh.position.set(
    ROOM.COL_X0 + colLeftW * 0.5,
    ROOM.H * 0.5,
    ROOM.COL_Z - colDepthTotal * 0.5
  );
  terrazzoLeftMesh.castShadow = true;
  terrazzoLeftMesh.receiveShadow = true;

  const colRightW = ROOM.W - colSplitX; // 0.60 m
  const colRightGeo = new THREE.BoxGeometry(colRightW, ROOM.H, colDepthTotal);
  applyWorldBoxUVs(
    colRightGeo,
    colSplitX + colRightW * 0.5,
    ROOM.H * 0.5,
    ROOM.COL_Z - colDepthTotal * 0.5,
    0.6,
    1.2
  );
  const terrazzoRightMesh = new THREE.Mesh(colRightGeo, mats.terrazzoColumn);
  terrazzoRightMesh.position.set(
    colSplitX + colRightW * 0.5,
    ROOM.H * 0.5,
    ROOM.COL_Z - colDepthTotal * 0.5
  );
  terrazzoRightMesh.castShadow = true;
  terrazzoRightMesh.receiveShadow = true;

  backWallGroup.add(terrazzoLeftMesh, terrazzoRightMesh);

  // Bathtub water supply stub-outs: red (hot) at 300 mm from green-tile wall, blue (cold) at 450 mm (150 mm c/c)
  const bathWaterOutlets = createBathWaterOutlets(mats);
  backWallGroup.add(bathWaterOutlets);

  // Wall-hung Lauter Lea 80 vanity (80 x 45.5 x 50.5 cm, grey-green semi-matte) on Terrazzo wall at Y = 90 cm
  const vanityUnit = markEditable(createLauterLeaVanity(mats), 'bath_vanity', 'Тумба Lauter Lea 80', 'xyz');
  backWallGroup.add(vanityUnit);

  // Walk-in shower glass screen MaybahGlass 48x190 mounted on Terrazzo corner right of linear shower drain
  const showerScreen = markEditable(
    createMaybahShowerScreen(mats),
    'bath_shower_screen',
    'Душевая стенка MaybahGlass 48×190',
    'xyz'
  );
  backWallGroup.add(showerScreen);

  // Switchable shower curtain rod (П-образный 90×70 over drain by default, switchable to Г-образный) + swept-aside curtain
  const showerRod = markEditable(
    createBathShowerRod(mats),
    'bath_shower_rod',
    'Карниз со шторкой (душ)',
    'xyz'
  );
  backWallGroup.add(showerRod);

  // =========================================================================
  // BATHROOM WALL 2: LEFT WALL (local X = 0 -> World North exterior wall, Green Subway Tiles!)
  // =========================================================================
  const leftWallGroup = new THREE.Group();
  leftWallGroup.name = 'LeftWallGroup';
  root.add(leftWallGroup);

  const leftShell = new THREE.Mesh(
    new THREE.BoxGeometry(wt, ROOM.H, ROOM.D + wt * 2),
    mats.aptWhiteWall
  );
  leftShell.position.set(-wt * 0.5, ROOM.H * 0.5, ROOM.D * 0.5);
  leftShell.receiveShadow = true;
  leftWallGroup.add(leftShell);

  const greenH = ROOM.H - ROOM.TUB_H;
  const greenGeo = new THREE.PlaneGeometry(ROOM.D, greenH);
  const greenMesh = new THREE.Mesh(greenGeo, mats.greenSubway);
  greenMesh.rotation.y = Math.PI / 2;
  greenMesh.position.set(0.003, ROOM.TUB_H + greenH * 0.5, ROOM.D * 0.5);
  greenMesh.receiveShadow = true;
  leftWallGroup.add(greenMesh);

  // =========================================================================
  // BATHROOM WALL 3: RIGHT WALL (local X = 2.95 -> World South Kitchen-side wall, Toilet Ledge)
  // =========================================================================
  const rightWallGroup = new THREE.Group();
  rightWallGroup.name = 'RightWallGroup';
  root.add(rightWallGroup);

  // Structural partition wall between Bathroom & Kitchen (14 cm, flush with APT.Z_KIT_N = 4.45 m!)
  const southWallT = APT.Z_KIT_N - APT.Z_BATH_S;
  const rightShell = new THREE.Mesh(
    new THREE.BoxGeometry(southWallT, ROOM.H, ROOM.D + wt * 2),
    [
      mats.aptWhiteWall,
      mats.aptWhiteWall,
      mats.aptWallCutCap,
      mats.aptWhiteWall,
      mats.aptWhiteWall,
      mats.aptWhiteWall,
    ]
  );
  rightShell.position.set(ROOM.W + southWallT * 0.5, ROOM.H * 0.5, ROOM.D * 0.5);
  rightShell.castShadow = true;
  rightShell.receiveShadow = true;
  rightWallGroup.add(rightShell);

  // Toilet installation ledge starts cleanly flush against the protruding Terrazzo wall (Z = COL_Z .. D)
  const ledgeLenZ = ROOM.D - ROOM.COL_Z;
  const ledgeMidZ = ROOM.COL_Z + ledgeLenZ * 0.5;

  const ledgeMesh = makeConcreteBox(
    ROOM.LEDGE_DEPTH,
    ROOM.LEDGE_H,
    ledgeLenZ,
    ROOM.LEDGE_X + ROOM.LEDGE_DEPTH * 0.5,
    ROOM.LEDGE_H * 0.5,
    ledgeMidZ,
    mats.concreteWall
  );
  rightWallGroup.add(ledgeMesh);

  const ledgeTop = makeConcreteBox(
    ROOM.LEDGE_DEPTH + 0.006,
    0.014,
    ledgeLenZ,
    ROOM.LEDGE_X + ROOM.LEDGE_DEPTH * 0.5 - 0.002,
    ROOM.LEDGE_H + 0.007,
    ledgeMidZ,
    mats.concreteUnseamed
  );
  rightWallGroup.add(ledgeTop);

  const rightUpperH = ROOM.H - ROOM.LEDGE_H;

  const rightUpperPlaster = new THREE.Mesh(
    new THREE.PlaneGeometry(ledgeLenZ, rightUpperH),
    mats.finishedUpperWall
  );
  rightUpperPlaster.rotation.y = -Math.PI / 2;
  rightUpperPlaster.position.set(
    ROOM.W - 0.002,
    ROOM.LEDGE_H + rightUpperH * 0.5,
    ledgeMidZ
  );
  rightUpperPlaster.receiveShadow = true;
  rightWallGroup.add(rightUpperPlaster);

  // Custom burgundy open-shelf + 3x2 vertical walnut cabinet above toilet installation
  const installationCabinet = markEditable(
    createInstallationCabinet(mats),
    'bath_cabinet',
    'Шкаф над инсталляцией',
    'xyz'
  );
  rightWallGroup.add(installationCabinet);

  const flushPlate = markEditable(
    createInstallationFlushPlate(mats),
    'bath_flush_plate',
    'Кнопка инсталляции',
    'xyz'
  );
  rightWallGroup.add(flushPlate);

  // =========================================================================
  // BATHROOM WALL 4: FRONT / DOORWAY WALL (local Z = 1.74 -> World West Hallway-side wall!)
  //   Inner face: warm-grey 60x120 concrete tiles. Outer face (Hallway/Kitchen): clean white plaster!
  // =========================================================================
  const frontWallGroup = new THREE.Group();
  frontWallGroup.name = 'FrontWallGroup';
  root.add(frontWallGroup);

  const innerThick = wt * 0.55;
  const outerThick = wt - innerThick;

  // Inner concrete-tiled half
  frontWallGroup.add(
    makeConcreteBox(
      ROOM.DOOR_X0,
      ROOM.H,
      innerThick,
      ROOM.DOOR_X0 * 0.5,
      ROOM.H * 0.5,
      ROOM.D + innerThick * 0.5,
      mats.concreteWall
    )
  );
  const headerH = ROOM.H - ROOM.DOOR_H;
  frontWallGroup.add(
    makeConcreteBox(
      ROOM.DOOR_X1 - ROOM.DOOR_X0,
      headerH,
      innerThick,
      (ROOM.DOOR_X0 + ROOM.DOOR_X1) * 0.5,
      ROOM.DOOR_H + headerH * 0.5,
      ROOM.D + innerThick * 0.5,
      mats.concreteWall
    )
  );
  const rightPierW = ROOM.W - ROOM.DOOR_X1;
  frontWallGroup.add(
    makeConcreteBox(
      rightPierW,
      ROOM.H,
      innerThick,
      ROOM.DOOR_X1 + rightPierW * 0.5,
      ROOM.H * 0.5,
      ROOM.D + innerThick * 0.5,
      mats.concreteWall
    )
  );

  // Outer white-plastered half facing Entry Hallway (2) & Kitchen (3) fridge alcove!
  const outerWallMats = [
    mats.aptWhiteWall,
    mats.aptWhiteWall,
    mats.aptWallCutCap,
    mats.aptWhiteWall,
    mats.aptWhiteWall,
    mats.aptWhiteWall,
  ];
  const makeOuterFace = (w: number, h: number, cx: number, cy: number) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, outerThick),
      outerWallMats
    );
    m.position.set(cx, cy, ROOM.D + innerThick + outerThick * 0.5);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };
  frontWallGroup.add(
    makeOuterFace(ROOM.DOOR_X0, ROOM.H, ROOM.DOOR_X0 * 0.5, ROOM.H * 0.5),
    makeOuterFace(
      ROOM.DOOR_X1 - ROOM.DOOR_X0,
      headerH,
      (ROOM.DOOR_X0 + ROOM.DOOR_X1) * 0.5,
      ROOM.DOOR_H + headerH * 0.5
    ),
    makeOuterFace(
      rightPierW,
      ROOM.H,
      ROOM.DOOR_X1 + rightPierW * 0.5,
      ROOM.H * 0.5
    )
  );

  // Slim architectural aluminum concealed door jamb
  const jambL = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, ROOM.DOOR_H, wt + 0.008),
    mats.darkMetal
  );
  jambL.position.set(ROOM.DOOR_X0 + 0.011, ROOM.DOOR_H * 0.5, ROOM.D + wt * 0.5);
  const jambR = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, ROOM.DOOR_H, wt + 0.008),
    mats.darkMetal
  );
  jambR.position.set(ROOM.DOOR_X1 - 0.011, ROOM.DOOR_H * 0.5, ROOM.D + wt * 0.5);
  const jambTop = new THREE.Mesh(
    new THREE.BoxGeometry(ROOM.DOOR_X1 - ROOM.DOOR_X0, 0.022, wt + 0.008),
    mats.darkMetal
  );
  jambTop.position.set(
    (ROOM.DOOR_X0 + ROOM.DOOR_X1) * 0.5,
    ROOM.DOOR_H - 0.011,
    ROOM.D + wt * 0.5
  );
  frontWallGroup.add(jambL, jambR, jambTop);

  // Heated Towel Rail mounted on right-hand side immediately as you enter the bathroom!
  const towelWarmer = markEditable(
    createTowelWarmer(mats),
    'bath_towel_warmer',
    'Полотенцесушитель',
    'xyz'
  );
  frontWallGroup.add(towelWarmer);

  // =========================================================================
  // BATHROOM CEILING + RECESSED ARCHITECTURAL DOWNLIGHTS
  // =========================================================================
  const ceilingGroup = new THREE.Group();
  ceilingGroup.name = 'BathroomCeilingGroup';

  const ceilingMesh = new THREE.Mesh(
    new THREE.BoxGeometry(ROOM.W + wt * 2, 0.08, ROOM.D + wt * 2),
    mats.ceilingWhite
  );
  ceilingMesh.position.set(ROOM.W * 0.5, ROOM.H + 0.04, ROOM.D * 0.5);
  ceilingMesh.receiveShadow = true;
  ceilingGroup.add(ceilingMesh);

  const downlights = createCeilingDownlights(mats);
  ceilingGroup.add(downlights);
  root.add(ceilingGroup);

  // =========================================================================
  // LIGHTING RIG: PHYSICALLY CALIBRATED DAYLIGHT / 3000K EVENING / 2700K COZY RIG
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0xd9e7f5, 0x726a62, 0.62);
  hemiLight.position.set(5.3, 8.0, 3.8);
  scene.add(hemiLight);

  // Directional Sun / Twilight Key Light covering the entire apartment (1024px cached shadow map)
  const keyLight = new THREE.DirectionalLight(0xfff4e2, 1.55);
  keyLight.position.set(2.4, 9.2, 12.6);
  keyLight.target.position.set(5.1, 0.4, 4.3);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 28;
  keyLight.shadow.camera.left = -7.8;
  keyLight.shadow.camera.right = 7.8;
  keyLight.shadow.camera.top = 6.8;
  keyLight.shadow.camera.bottom = -6.8;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.03;
  scene.add(keyLight, keyLight.target);

  // Primary room overhead / window-bounce PointLights (physical decay = 2.0)
  const bathroomLight = new THREE.PointLight(0xfff8ee, 2.3, 5.2, 2.0);
  bathroomLight.position.set(1.22, ROOM.H - 0.28, 0.88);
  root.add(bathroomLight);

  const livingHallLight = new THREE.PointLight(0xeef3f8, 1.45, 7.8, 2.0);
  livingHallLight.position.set(5.18, APT.H - 0.28, 4.35);
  scene.add(livingHallLight);

  const bedroomLight = new THREE.PointLight(0xeaf1f8, 1.35, 6.4, 2.0);
  bedroomLight.position.set(1.72, APT.H - 0.28, 3.6);
  scene.add(bedroomLight);

  const kitchenLight = new THREE.PointLight(0xf5f4ef, 1.25, 5.8, 2.0);
  kitchenLight.position.set(8.88, APT.H - 0.28, 5.55);
  scene.add(kitchenLight);

  const entryLight = new THREE.PointLight(0xf4efe6, 1.55, 4.9, 2.0);
  entryLight.position.set(
    (APT.X_HALL_W + APT.X_VEST_E) * 0.5,
    APT.H - 0.26,
    (APT.Z0 + APT.Z_ARCH_N) * 0.5
  );
  scene.add(entryLight);

  // Local architectural evening accent pools (OFF in Daylight, glowing warmly in 3000K & 2700K)
  // 1) Living Room floor lamp + curtain cove warm wash
  const livingAccentLight = new THREE.PointLight(0xffc988, 0, 5.4, 2.0);
  livingAccentLight.position.set(6.05, 1.92, 3.45);
  scene.add(livingAccentLight);

  // 2) Kitchen dining pendant warm downward pool directly over the Ø86 round table (8.26, 6.18)
  const diningPendantLight = new THREE.PointLight(0xffc886, 0, 4.3, 2.0);
  diningPendantLight.position.set(8.26, 1.84, 6.18);
  scene.add(diningPendantLight);

  // 3) Bedroom bedside sconces & lamps warm glow washing headboard wall & paint
  const bedroomAccentLight = new THREE.PointLight(0xffc580, 0, 4.6, 2.0);
  bedroomAccentLight.position.set(1.24, 1.45, 4.86);
  scene.add(bedroomAccentLight);

  // =========================================================================
  // STATE CONTROLLERS
  // =========================================================================

  const pointLights = [
    bathroomLight, livingHallLight, bedroomLight, kitchenLight, entryLight,
    livingAccentLight, diningPendantLight, bedroomAccentLight,
  ];
  let pointLightsEnabled = true;
  const setPointLightsEnabled = (enabled: boolean) => {
    pointLightsEnabled = enabled;
    for (const light of pointLights) light.visible = enabled && light.intensity > 0;
  };

  const setLightingMode = (mode: LightingMode) => {
    const bg = scene.background as THREE.Color;
    if (mode === 'daylight') {
      // Natural 5200K afternoon sun + crisp daylight sky bounce (overhead lamps off/neutral)
      hemiLight.color.setHex(0xd9e7f5);
      hemiLight.groundColor.setHex(0x726a62);
      hemiLight.intensity = 0.62;

      keyLight.color.setHex(0xfff4e2);
      keyLight.intensity = 1.55;

      bathroomLight.color.setHex(0xfff8ee);
      bathroomLight.intensity = 2.3;
      livingHallLight.color.setHex(0xeef3f8);
      livingHallLight.intensity = 1.45;
      bedroomLight.color.setHex(0xeaf1f8);
      bedroomLight.intensity = 1.35;
      kitchenLight.color.setHex(0xf5f4ef);
      kitchenLight.intensity = 1.25;
      entryLight.color.setHex(0xf4efe6);
      entryLight.intensity = 1.55;

      livingAccentLight.intensity = 0;
      diningPendantLight.intensity = 0;
      bedroomAccentLight.intensity = 0;

      mats.emissiveWarmLed.emissive.setHex(0xffdfad);
      mats.emissiveWarmLed.emissiveIntensity = 0.55;
      mats.emissiveSpotLed.emissive.setHex(0xfff7ea);
      mats.emissiveSpotLed.emissiveIntensity = 0.75;
      mats.lampShadeEmissive.emissive.setHex(0xffd396);
      mats.lampShadeEmissive.emissiveIntensity = 0.06;

      bg.setHex(0x1b1e1d);
      (scene.fog as THREE.FogExp2).color.setHex(0x1b1e1d);
    } else if (mode === 'warm3000') {
      // Real 3000K Evening Interior (full overhead 3000K + warm sconces/pendant + cool blue-hour dusk outside)
      hemiLight.color.setHex(0x475975);
      hemiLight.groundColor.setHex(0x3e3228);
      hemiLight.intensity = 0.24;

      keyLight.color.setHex(0x7890b4);
      keyLight.intensity = 0.24;

      bathroomLight.color.setHex(0xffd6a3);
      bathroomLight.intensity = 2.65;
      livingHallLight.color.setHex(0xffd29c);
      livingHallLight.intensity = 2.75;
      bedroomLight.color.setHex(0xffd098);
      bedroomLight.intensity = 2.2;
      kitchenLight.color.setHex(0xffd39e);
      kitchenLight.intensity = 2.15;
      entryLight.color.setHex(0xffd29c);
      entryLight.intensity = 1.85;

      livingAccentLight.color.setHex(0xffc988);
      livingAccentLight.intensity = 1.45;
      diningPendantLight.color.setHex(0xffc886);
      diningPendantLight.intensity = 1.65;
      bedroomAccentLight.color.setHex(0xffc580);
      bedroomAccentLight.intensity = 1.35;

      mats.emissiveWarmLed.emissive.setHex(0xffcf91);
      mats.emissiveWarmLed.emissiveIntensity = 3.1;
      mats.emissiveSpotLed.emissive.setHex(0xffe1b5);
      mats.emissiveSpotLed.emissiveIntensity = 3.0;
      mats.lampShadeEmissive.emissive.setHex(0xffd194);
      mats.lampShadeEmissive.emissiveIntensity = 1.8;

      bg.setHex(0x101316);
      (scene.fog as THREE.FogExp2).color.setHex(0x101316);
    } else {
      // Cozy 2700K Accent Night (overhead ceiling spots dimmed — pendant, sconces, floor lamp & LED coves shine!)
      hemiLight.color.setHex(0x2a3548);
      hemiLight.groundColor.setHex(0x30251c);
      hemiLight.intensity = 0.14;

      keyLight.color.setHex(0x566c90);
      keyLight.intensity = 0.12;

      bathroomLight.color.setHex(0xffc27e);
      bathroomLight.intensity = 1.35;
      livingHallLight.color.setHex(0xffbe78);
      livingHallLight.intensity = 0.72;
      bedroomLight.color.setHex(0xffbc74);
      bedroomLight.intensity = 0.52;
      kitchenLight.color.setHex(0xffbe78);
      kitchenLight.intensity = 0.55;
      entryLight.color.setHex(0xffc27e);
      entryLight.intensity = 1.05;

      livingAccentLight.color.setHex(0xffba6e);
      livingAccentLight.intensity = 2.45;
      diningPendantLight.color.setHex(0xffb96c);
      diningPendantLight.intensity = 2.45;
      bedroomAccentLight.color.setHex(0xffb668);
      bedroomAccentLight.intensity = 2.2;

      mats.emissiveWarmLed.emissive.setHex(0xffb968);
      mats.emissiveWarmLed.emissiveIntensity = 3.6;
      mats.emissiveSpotLed.emissive.setHex(0xffd29b);
      mats.emissiveSpotLed.emissiveIntensity = 0.22;
      mats.lampShadeEmissive.emissive.setHex(0xffbe72);
      mats.lampShadeEmissive.emissiveIntensity = 2.55;

      bg.setHex(0x0c0e11);
      (scene.fog as THREE.FogExp2).color.setHex(0x0c0e11);
    }
    setPointLightsEnabled(pointLightsEnabled);
    apartmentShell.setLightingMode(mode);
  };

  const setDimensionMode = (mode: DimensionMode) => {
    apartmentShell.setDimensionMode(mode);
  };

  /**
   * Unified Smart Cutaway across Full Apartment + Detailed Bathroom.
   * Returns true ONLY when at least one wall/ceiling visibility changed, enabling cached shadow maps.
   */
  const updateCutaway = (
    viewMode: ViewMode,
    cameraPos: THREE.Vector3,
    activePreset: CameraPresetId
  ): boolean => {
    let changed = apartmentShell.updateCutaway(viewMode, cameraPos, activePreset);

    const setVis = (obj: THREE.Object3D, vis: boolean) => {
      if (obj.visible !== vis) {
        obj.visible = vis;
        changed = true;
      }
    };

    if (viewMode === 'interior') {
      setVis(ceilingGroup, true);
      setVis(frontWallGroup, true);
      setVis(backWallGroup, true);
      setVis(leftWallGroup, true);
      setVis(rightWallGroup, true);
      return changed;
    }

    setVis(ceilingGroup, false);

    const isTopPlan = activePreset === 'plan' || cameraPos.y > 10.5;
    if (isTopPlan) {
      setVis(frontWallGroup, true);
      setVis(backWallGroup, true);
      setVis(leftWallGroup, true);
      setVis(rightWallGroup, true);
      return changed;
    }

    const distToBath = cameraPos.distanceTo(_bathCenterVec);
    const bathCloseFocus = activePreset === 'bathroom' || distToBath < 5.8;

    if (bathCloseFocus) {
      // Peel back bathroom walls blocking camera's sightline into the bathroom
      // World mapping: frontWallGroup = West (X=8.88), backWallGroup = East (X=10.62),
      //                leftWallGroup = North (Z=1.55), rightWallGroup = South (Z=4.50)
      setVis(frontWallGroup, cameraPos.x >= APT.X6 - 0.08);
      setVis(backWallGroup, cameraPos.x <= APT.X7 + 0.08);
      setVis(leftWallGroup, cameraPos.z >= APT.Z1 - 0.08);
      setVis(rightWallGroup, cameraPos.z <= APT.Z_BATH_S + 0.08);
    } else {
      // Full apartment cutaway: keep internal bathroom partitions visible so the room layout reads clearly,
      // only peeling away exterior East/North faces if camera orbits behind the apartment
      setVis(frontWallGroup, true);
      setVis(rightWallGroup, true);
      setVis(backWallGroup, cameraPos.x <= APT.X7 + 0.25);
      setVis(leftWallGroup, cameraPos.z >= APT.Z0 - 0.25);
    }

    return changed;
  };

  setLightingMode('daylight');

  const placedItemsGroup = new THREE.Group();
  placedItemsGroup.name = 'PlacedCustomItems';
  scene.add(placedItemsGroup);

  // Freeze static architectural scene-graph matrices once after assembly (zero per-frame matrix work!)
  scene.updateMatrixWorld(true);
  const editableIndex = indexEditableObjects(scene);
  const variantMatCache = createObjectVariantMaterialCache(anisotropy);
  scene.traverse((obj) => {
    if (!(obj as THREE.Sprite).isSprite && obj !== placedItemsGroup) {
      obj.matrixAutoUpdate = false;
    }
  });

  // Real-time 3D hover wall dimension visualizer & interactive per-wall paint roller system
  const demoWallSegments = buildDemoWallSegments({
    north: apartmentShell.cutawayGroups.north,
    south: apartmentShell.cutawayGroups.south,
    west: apartmentShell.cutawayGroups.west,
    east: apartmentShell.cutawayGroups.east,
    balcony: apartmentShell.cutawayGroups.balcony,
    bathNorth: leftWallGroup,
    bathSouth: rightWallGroup,
    bathEast: backWallGroup,
    bathWest: frontWallGroup,
  });

  const wallHover = createWallHoverVisualizer(demoWallSegments, anisotropy);
  scene.add(wallHover.group);
  wallHover.hitGroup.updateMatrixWorld(true);

  const wallPaint = createWallPaintSystem(demoWallSegments, anisotropy);
  scene.add(wallPaint.group);
  wallPaint.group.updateMatrixWorld(true);

  const electrical = createElectricalSystem(demoWallSegments, anisotropy);
  scene.add(electrical.group);
  electrical.group.updateMatrixWorld(true);

  let sceneDisposed = false;

  const setDesignConfigWithPaints = (config: DesignConfig) => {
    apartmentShell.setDesignConfig(config);
    wallPaint.setCommittedPaints(config.wallPaints ?? {});
    electrical.setItems(config.electricalItems ?? []);
  };

  const setObjectEdits = (edits: ObjectEditsMap, callbacks?: ObjectEditsCallbacks) => {
    applyObjectEdits(editableIndex, edits, variantMatCache, placedItemsGroup, {
      ...callbacks,
      isDisposed: () => sceneDisposed || Boolean(callbacks?.isDisposed?.()),
    });

    // Hide bare red/blue construction plugs while a bath mixer is mounted directly onto the outlets
    const outletWorldX = APT.X7;
    const outletWorldY = ROOM.BATH_WATER_Y - 0.055;
    const outletWorldZ = APT.Z1 + ROOM.BATH_WATER_RED_X + ROOM.BATH_WATER_SPACING * 0.5;
    let mixerMountedOnOutlets = false;
    for (const edit of Object.values(edits)) {
      if (edit.deleted || edit.variant !== 'bath_lauter_velvet_21ck6696c' || !edit.offset) continue;
      const dx = edit.offset[0] - outletWorldX;
      const dy = edit.offset[1] - outletWorldY;
      const dz = edit.offset[2] - outletWorldZ;
      if (Math.hypot(dx, dy, dz) < 0.18) {
        mixerMountedOnOutlets = true;
        break;
      }
    }
    bathWaterOutlets.visible = !mixerMountedOnOutlets;
  };

  const getEditableObjects = (id: string): THREE.Object3D[] => {
    return editableIndex.get(id) ?? [];
  };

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
    apartmentShell.dispose();
    mats.dispose();
    scene.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        (obj as THREE.InstancedMesh).dispose();
      }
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
    navigation: DEMO_NAVIGATION_ADAPTER,
    wallHover,
    wallPaint,
    electrical,
    setLightingMode,
    setPointLightsEnabled,
    setFloorFinish: apartmentShell.setFloorFinish,
    setDesignConfig: setDesignConfigWithPaints,
    setDimensionMode,
    setObjectEdits,
    getEditableObjects,
    updateCutaway: (viewMode, cameraPos, activePreset) => {
      const changed = updateCutaway(viewMode, cameraPos, activePreset as CameraPresetId);
      const paintChanged = wallPaint.syncCutawayVisibility();
      const elecChanged = electrical.syncCutawayVisibility();
      return changed || paintChanged || elecChanged;
    },
    updateBalconyDoor: apartmentShell.updateBalconyDoor,
    dispose,
  };
}
