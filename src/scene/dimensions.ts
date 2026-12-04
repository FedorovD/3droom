import okovangoSwatchUrl from '../assets/textures/tulesna_okovango.png';
import saguaroSwatchUrl from '../assets/textures/tulesna_saguaro.png';

export type CameraPresetId =
  | 'apartment'
  | 'plan'
  | 'entry'
  | 'bathroom'
  | 'bathtub'
  | 'toilet'
  | 'living'
  | 'bedroom'
  | 'balcony';

export type ViewMode = 'cutaway' | 'interior';
export type LightingMode = 'daylight' | 'warm3000' | 'cozy2700';
export type FloorFinishId = 'okovango' | 'saguaro' | 'screed';
export type DimensionMode = 'off' | 'basic' | 'detailed';

export interface FloorFinishOption {
  id: FloorFinishId;
  label: string;
  shortLabel: string;
  subtitle: string;
  swatchSrc?: string;
  swatchColor: string;
  /** Real-world single laminate plank dimensions (meters) & unique board count */
  plankWidthM?: number;
  plankLengthM?: number;
  uniquePlanks?: number;
  /** Real-life calibrated mean sRGB [r, g, b] measured from sample boards in the apartment */
  targetRgb?: [number, number, number];
  grainContrast?: number;
  seed?: number;
  roughness?: number;
  bumpScale?: number;
  ready: boolean;
}

export const FLOOR_FINISHES: FloorFinishOption[] = [
  {
    id: 'okovango',
    label: 'Tulesna Selene LF501-10',
    shortLabel: 'Окованго',
    subtitle: 'Окованго · 14 досок · к окну',
    swatchSrc: okovangoSwatchUrl,
    swatchColor: '#917f70',
    plankWidthM: 0.193,
    plankLengthM: 1.38,
    uniquePlanks: 14,
    targetRgb: [145, 127, 112],
    grainContrast: 0.92,
    seed: 50110,
    roughness: 0.96,
    bumpScale: 0.0015,
    ready: true,
  },
  {
    id: 'saguaro',
    label: 'Tulesna Selene 12 LF502-09',
    shortLabel: 'Сагуаро',
    subtitle: 'Сагуаро · 14 досок · к окну',
    swatchSrc: saguaroSwatchUrl,
    swatchColor: '#7c736a',
    plankWidthM: 0.193,
    plankLengthM: 1.38,
    uniquePlanks: 14,
    targetRgb: [124, 115, 106],
    grainContrast: 1.04,
    seed: 50209,
    roughness: 0.96,
    bumpScale: 0.0016,
    ready: true,
  },
  {
    id: 'screed',
    label: 'Стяжка',
    shortLabel: 'Стяжка',
    subtitle: 'Черновой пол · без покрытия',
    swatchColor: '#8c8a85',
    ready: true,
  },
];

export interface CameraPreset {
  id: CameraPresetId;
  label: string;
  shortKey: string;
  position: [number, number, number];
  target: [number, number, number];
  preferredViewMode: ViewMode;
  fov: number;
}

/**
 * Local bathroom coordinates (meters), refined from handwritten site measurements:
 *   Length (local X): 680 (tub) + 910 (shower/entry) + 1170 (pier to South wall) = 2.76 m
 *   Width  (local Z): 1.64 m interior (450 + 1180 printed; + 120 mm West wall = 1.76 m ≈ 177 cm)
 *   Protruding Terrazzo wall: 1.07 m long (1070) x 0.275 m deep (leaving 1.365 m = 1365 clear width)
 *
 * Mounted inside the apartment at position (APT.X7, 0, APT.Z1) with rotation.y = -Math.PI / 2:
 *   local +X (0..2.76) -> world +Z (1.55..4.31, North to South along East wall)
 *   local +Z (0..1.64) -> world -X (10.08..8.44, East to West)
 */
export const ROOM = {
  W: 2.82, // 2.65 m clear to toilet installation tile + 0.17 m installation ledge depth
  D: 1.64,
  H: 2.92,
  WALL_T: 0.12, // 120 mm partition wall per handwritten plan

  TILE_W: 0.6,
  TILE_H: 1.2,

  TUB_W: 0.68, // 680 mm handwritten
  TUB_L: 1.64, // Full bathroom width
  TUB_H: 0.58,
  TUB_RIM_W: 0.06,

  // Bathtub water supply stub-outs on BackWallGroup (local Z = 0, measured from green-tile wall X = 0):
  // Red (hot) at 300 mm from wall, 150 mm center-to-center -> Blue (cold) at 450 mm
  BATH_WATER_RED_X: 0.3,
  BATH_WATER_SPACING: 0.15,
  BATH_WATER_Y: 0.77,

  NICHE_X0: 0.16,
  NICHE_X1: 0.56,
  NICHE_Y0: 1.06,
  NICHE_Y1: 1.66,
  NICHE_DEPTH: 0.14,

  SHOWER_X0: 0.68,
  SHOWER_X1: 1.58, // 0.90 m walk-in shower / drain zone from bathtub to Terrazzo box (68 + 90 + 101 sink wall + 17 ledge = 276 cm)
  DRAIN_X0: 0.74,
  DRAIN_X1: 1.52,
  DRAIN_Z: 0.09,
  DRAIN_W: 0.065,

  COL_X0: 1.58, // Exposed Terrazzo sink box starts at 1.58 m (LEDGE_X 2.65 - 1.58 = exact 1.07 m = 107 cm sink wall!)
  COL_X1: 2.06,
  COL_Z: 0.225, // 22.5 cm depth of protruding Terrazzo box where the washbasin vanity mounts (leaves 141.5 cm clear width)

  LEDGE_DEPTH: 0.17, // 17 cm toilet installation ledge & upper cabinet depth
  LEDGE_X: 2.65, // 2.82 - 0.17 = 2.65 (East: 68 + 90 + 107 = 265; West: 68.5 + 80 + 116.5 = 265!)
  LEDGE_H: 1.18,
  TOILET_Z: 1.28, // Shifted right toward doorway wall (36 cm from corner Z = 1.64)

  DOOR_X0: 0.685, // 68.5 cm pier at bathtub corner (with 80 cm door -> 1.485; 2.65 - 1.485 = exact 116.5 cm towel-warmer wall!)
  DOOR_X1: 1.485, // 0.80 m doorway frame width (1.165 m pier to toilet installation tile face at LEDGE_X = 2.65)
  DOOR_H: 2.1,
};

/**
 * Full apartment architectural coordinates (meters), updated to exact handwritten measurements:
 *   +X = West -> East (0.00 to 10.12 m interior)
 *   +Z = North -> South (-0.325 to 7.05 m interior; main depth Z2 - Z1 = 5.50 m = 3900 + 100 + 1500)
 *   +Y = Floor -> Ceiling (0.00 to 2.92 m)
 */
export const APT = {
  H: ROOM.H, // 2.92 m finished ceiling height
  EXT_T: 0.5, // Thick 50 cm Stalinist brick exterior walls (deep ~32 cm interior window reveals)
  INT_T: 0.12, // Standard interior partitions (120 mm)
  NICHE_DIVIDER_T: 0.12, // 120 mm thinner partition wall between Fridge & Washing Machine niches
  THIN_T: 0.1, // 100 mm wardrobe/closet partition in Bedroom

  // X milestones (West -> East)
  X0: -0.02, // Bedroom West exterior inner face (X1 - X0 = 3.32 m = 3320 mm measured width)
  X1: 3.3, // Bedroom East inner face
  X2: 3.42, // Living Room West inner face (3.30 + 0.12)
  X_HALL_W: 6.02, // Entry Vestibule West inner wall (1110 mm left pier to X_ARCH_L 7.13; interior width 2540 mm: 6.02 .. 8.56)
  X3: 7.25, // Living Room East inner face (3.42 + 3.83 = 7.25; exact 383 cm measured Living Room width to washing-machine partition!)
  X4: 7.37, // Kitchen West inner face (7.25 + 0.12)
  X5: 8.41, // Bathroom West outer wall / Fridge & Washing Machine niche East inner face (X_ARCH_R 8.13 + 0.28 = 8.41)
  X6: 8.53, // Bathroom West inner doorway face (8.41 + 0.12 = 8.53; 120 mm wall)
  X7: 10.17, // East exterior inner face (X6 8.53 + 1.64 Bathroom width = 10.17)

  // Z milestones (North -> South)
  Z0: -0.325, // Entry Vestibule North inner face (1450 mm depth + 425 mm archway wall = 1.875 m North of Z1)
  Z1: 1.55, // Main North exterior inner face (Bedroom, Living Room, Bathroom North wall)
  Z_HALL_CLOSET_N: 3.02, // North edge of washing-machine niche on X3..X4 partition (78 cm depth: 3.02 .. 3.80)
  Z_HALL_S: 3.8, // North face of 12 cm divider wall (3.80..3.92): 76.5 cm from bathroom door jamb 3.035, 78 cm from X4 edge 3.02
  Z_BATH_S: 4.37, // Bathroom South structural inner wall (1.55 + 2.82 = 4.37; installation tile face at 4.20)
  Z_KIT_N: 4.51, // Kitchen North inner face under bathroom (4.37 + 0.14 wall; 59 cm fridge alcove from 3.92)
  Z_KIT_PORTAL_N: 4.69, // Top of Kitchen–Living Room rounded archway (167 cm wall from Z_HALL_CLOSET_N 3.02 -> 4.69)
  Z_KIT_PORTAL_S: 6.82, // Bottom of Kitchen–Living Room rounded archway (2.13 m clear width, 32 cm stub to Z2 = 7.14)
  Z2: 7.14, // South exterior inner face (1.55 + 5.59 = 7.14; exact 559 cm measured Living Room length!)

  // Bedroom walk-in closet partition (3900 upper, 1590 closet depth, 2450 partition + 870 passage = 3320)
  BED_CLOSET_W: 2.45, // Measured 2450 mm partition length from X0 (-0.02) to BED_CLOSET_X1 (2.43)
  BED_CLOSET_X1: 2.43, // World X end of closet partition (X0 + BED_CLOSET_W = 2.43; leaves 870 mm passage to X1 = 3.30)
  BED_CLOSET_Z: 5.5, // 1.55 + 3.90 + 0.05 = 5.50

  // Bedroom doorway on partition X1..X2 (750 mm from North wall Z1 = 1.55, 900 mm door frame width -> exact 3800 mm TV wall to SW riser box at Z2 - 0.14 = 7.00)
  BED_DOOR_Z0: 2.3,
  BED_DOOR_Z1: 3.2,
  LIV_RISER_W: 0.18, // Living Room SW vertical heating pipe riser box width along X (18 cm wide; leaves 14 cm flat pier to window reveal)
  LIV_RISER_D: 0.14, // Living Room SW vertical heating pipe riser box depth along Z (14 cm; front face at Z2 - 0.14 = 7.00 -> exact 380 cm TV wall)
  LIV_SE_RISER_W: 0.305, // Living Room SE vertical pipe riser box width along X (30.5 cm to archway partition wall X3)
  LIV_SE_RISER_D: 0.13, // Living Room SE vertical pipe riser box depth along Z (13 cm projection into room from South wall Z2)

  // Exterior windows & doors
  // 1) Bedroom West exterior wall: TWO windows separated by a 320 mm masonry pier (per plan!)
  //    Window 1 (North / right when facing West): Z = 1.90 .. 2.90 (1000 mm)
  //    Window 2 (South / left when facing West, with white heating radiator underneath): Z = 3.22 .. 4.22 (1000 mm)
  WIN_BED1_Z0: 1.9,
  WIN_BED1_Z1: 2.9,
  WIN_BED2_Z0: 3.22,
  WIN_BED2_Z1: 4.22,
  WIN_SILL_Y: 0.85,
  WIN_TOP_Y: 2.72, // Tall Stalinist window/balcony opening top (20 cm finished header below 2.92 m suspended ceiling)

  // 2) Living Room South window + balcony door (X2 = 3.42 .. X3 = 7.25 = 383 cm total:
  //    32 (18 SW riser + 14 flat pier) + 101 window + 30 pilaster + 110 balcony door + 79.5 flat wall + 30.5 SE pipe box = 383 cm)
  WIN_LIV_X0: 3.74, // X2 (3.42) + 0.18 SW pipe riser box + 0.14 flat window pier (32 cm total from TV wall)
  WIN_LIV_X1: 4.75, // 3.74 + 1.01 = 4.75 (leaves exact 30 cm pilaster pier to BALC_DOOR_X0 = 5.05)
  BALC_DOOR_X0: 5.05, // 4.75 + 0.30 = 5.05 (30 cm fluted pilaster pier between window & balcony opening)
  BALC_DOOR_X1: 6.15, // 5.05 + 1.10 = 6.15 (110 cm balcony opening; 79.5 cm flat wall to SE riser box + 30.5 cm box = 110 cm to X3 7.25)
  BALC_DEPTH: 1.15,

  // 3) Kitchen South window (65 left pier + 130 window + 85 right pier = 280 cm)
  WIN_KIT_X0: 8.02, // X4 (7.37) + 0.65
  WIN_KIT_X1: 9.32, // 8.02 + 1.30 = 9.32 (10.17 - 9.32 = 0.85 m right pier!)

  // 4) Entry Vestibule (Room 2 — measured archway: 1000 mm wide x 425 mm deep; Living side: 3710 + 1000 + 280 to bath)
  //    Bottom piers inside vestibule: 1110 mm (left) + 1000 mm (archway) + 430 mm (right) = 2540 mm
  //    East entry door wall: 200 mm (left pier facing door) + 960 mm (entry door) + 290 mm (right pier) = 1450 mm
  VEST_T: 0.2, // 200 mm Entry Vestibule West/North/East walls per CAD plan
  X_VEST_E: 8.56, // Inner East wall of Entry Vestibule (6.02 + 2.54 = 8.56)
  X_ARCH_L: 7.13, // Left archway jamb (X2 3.42 + 3.71 = 7.13; 6.02 + 1.11 inside vestibule)
  X_ARCH_R: 8.13, // Right archway jamb (7.13 + 1.00 = 8.13; X5 8.41 - 8.13 = 0.28 m stub to bathroom wall)
  ARCH_H: 2.26, // Rectangular archway header height
  Z_ARCH_N: 1.125, // Inner (North) face of 425 mm deep archway wall (1.55 - 0.425 = 1.125)
  ENTRY_DOOR_Z0: -0.125, // Front entry door North/left jamb (-0.325 + 0.20 = -0.125)
  ENTRY_DOOR_Z1: 0.835, // Front entry door South/right jamb (-0.125 + 0.96 = 0.835; 290 mm to Z_ARCH_N = 1.125)
  ENTRY_DOOR_H: 2.1,
};

// Center of the whole apartment
export const APT_CENTER: [number, number, number] = [5.08, 1.0, 3.74];

// Center of the Bathroom in apartment world coordinates
export const BATH_WORLD_CENTER: [number, number, number] = [
  (APT.X6 + APT.X7) * 0.5, // 9.30
  ROOM.H * 0.44,
  (APT.Z1 + APT.Z_BATH_S) * 0.5, // 2.93
];

export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'apartment',
    label: 'Квартира 3/4',
    shortKey: '1',
    position: [6.0, 8.4, 13.4],
    target: [5.04, 0.85, 3.75],
    preferredViewMode: 'cutaway',
    fov: 40,
  },
  {
    id: 'plan',
    label: 'План сверху',
    shortKey: '2',
    position: [5.04, 13.4, 4.25],
    target: [5.04, 0.1, 3.8],
    preferredViewMode: 'cutaway',
    fov: 38,
  },
  {
    id: 'entry',
    label: 'Прихожая',
    shortKey: '3',
    position: [7.52, 1.48, 2.38],
    target: [7.32, 1.22, 0.36],
    preferredViewMode: 'interior',
    fov: 58,
  },
  {
    id: 'bathroom',
    label: 'Санузел 3/4',
    shortKey: '4',
    position: [6.1, 3.25, 4.95],
    target: [9.26, 1.08, 2.9],
    preferredViewMode: 'cutaway',
    fov: 42,
  },
  {
    id: 'bathtub',
    label: 'Ванна',
    shortKey: '5',
    position: [8.64, 1.4, 3.3],
    target: [9.82, 1.12, 2.1],
    preferredViewMode: 'interior',
    fov: 56,
  },
  {
    id: 'toilet',
    label: 'Санузел → вход',
    shortKey: '6',
    position: [9.72, 1.46, 2.75],
    target: [8.3, 1.05, 3.65],
    preferredViewMode: 'interior',
    fov: 56,
  },
  {
    id: 'living',
    label: 'Гостиная и кухня',
    shortKey: '7',
    position: [4.55, 1.58, 2.45],
    target: [6.45, 1.34, 6.95],
    preferredViewMode: 'interior',
    fov: 56,
  },
  {
    id: 'bedroom',
    label: 'Комната',
    shortKey: '8',
    position: [2.72, 1.54, 3.15],
    target: [-1.2, 1.48, 3.06],
    preferredViewMode: 'interior',
    fov: 56,
  },
  {
    id: 'balcony',
    label: 'Балкон',
    shortKey: '9',
    position: [4.95, 1.48, 12.5],
    target: [4.95, 1.15, 7.6],
    preferredViewMode: 'interior',
    fov: 44,
  },
];
