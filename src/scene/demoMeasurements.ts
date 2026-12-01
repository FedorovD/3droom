import { APT, APT_CENTER, BATH_WORLD_CENTER, ROOM } from './dimensions';
import { rebuildDemoWalkColliders } from './walkCollision';
import { syncDemoNavigationBounds } from './apartmentPlan';

export type DemoMeasurementRoomId = 'bedroom' | 'entry' | 'living' | 'kitchen';

export interface DemoMeasurements {
  // Комната и гардеробная
  bedWidth: number;
  bedDepth: number;
  closetDepth: number;
  closetWallW: number;
  bedDoorPierN: number;
  bedDoorW: number;

  // Прихожая и вход
  vestLeftPier: number;
  archWidth: number;
  archDepth: number;
  vestRightPier: number;
  entryPierL: number;
  entryDoorW: number;
  entryPierR: number;

  // Гостиная
  livNorthWall: number;
  archToBathStub: number;
  livWidth: number;
  livWinW: number;
  balcDoorW: number;

  // Кухня и общие параметры
  kitWinPierL: number;
  kitWinW: number;
  ceilingH: number;
}

export type DemoMeasurementKey = keyof DemoMeasurements;

export interface DemoMeasurementFieldSpec {
  key: DemoMeasurementKey;
  room: DemoMeasurementRoomId;
  label: string;
  min: number;
  max: number;
  step: number;
  /** Optional dynamic secondary readout shown under the label (e.g., remaining pier/passage) */
  getNote?: (m: DemoMeasurements) => string;
}

export interface DemoMeasurementGroup {
  id: DemoMeasurementRoomId;
  label: string;
  shortLabel: string;
}

export const DEMO_MEASUREMENT_GROUPS: DemoMeasurementGroup[] = [
  { id: 'bedroom', label: 'Комната и гардеробная', shortLabel: 'Комната' },
  { id: 'entry', label: 'Прихожая и вход', shortLabel: 'Прихожая' },
  { id: 'living', label: 'Гостиная', shortLabel: 'Гостиная' },
  { id: 'kitchen', label: 'Кухня и высота', shortLabel: 'Кухня' },
];

export const DEFAULT_DEMO_MEASUREMENTS: DemoMeasurements = {
  bedWidth: 3.32,
  bedDepth: 3.9,
  closetDepth: 1.59,
  closetWallW: 2.45,
  bedDoorPierN: 0.75,
  bedDoorW: 0.9,

  vestLeftPier: 1.11,
  archWidth: 1.0,
  archDepth: 0.425,
  vestRightPier: 0.43,
  entryPierL: 0.2,
  entryDoorW: 0.96,
  entryPierR: 0.29,

  livNorthWall: 3.71,
  archToBathStub: 0.28,
  livWidth: 3.83,
  livWinW: 1.01,
  balcDoorW: 1.1,

  kitWinPierL: 0.65,
  kitWinW: 1.3,
  ceilingH: 2.92,
};

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function formatMetersValue(v: number): string {
  const r = round3(v);
  // Keep 3 decimals only if millimeter half-cm precision is non-zero (e.g., 0.425)
  const scaled = Math.round(r * 1000);
  if (scaled % 10 !== 0) {
    return r.toFixed(3);
  }
  return r.toFixed(2);
}

export const DEMO_MEASUREMENT_FIELDS: DemoMeasurementFieldSpec[] = [
  // Комната и гардеробная
  {
    key: 'bedWidth',
    room: 'bedroom',
    label: 'Ширина комнаты',
    min: 2.2,
    max: 5.0,
    step: 0.01,
    getNote: (m) => {
      const passage = Math.max(0.55, round3(m.bedWidth - m.closetWallW));
      return `проход в гардероб ${formatMetersValue(passage)} м`;
    },
  },
  {
    key: 'bedDepth',
    room: 'bedroom',
    label: 'Глубина до гардеробной',
    min: 2.6,
    max: 5.5,
    step: 0.01,
    getNote: (m) => `общая глубина ${formatMetersValue(m.bedDepth + 0.1 + m.closetDepth)} м`,
  },
  {
    key: 'closetDepth',
    room: 'bedroom',
    label: 'Ширина гардеробной',
    min: 0.8,
    max: 3.0,
    step: 0.01,
  },
  {
    key: 'closetWallW',
    room: 'bedroom',
    label: 'Перегородка гардеробной',
    min: 1.0,
    max: 4.2,
    step: 0.01,
  },
  {
    key: 'bedDoorPierN',
    room: 'bedroom',
    label: 'Простенок до двери',
    min: 0.15,
    max: 2.5,
    step: 0.01,
  },
  {
    key: 'bedDoorW',
    room: 'bedroom',
    label: 'Коробка двери комнаты',
    min: 0.65,
    max: 1.3,
    step: 0.01,
  },

  // Прихожая и вход
  {
    key: 'vestLeftPier',
    room: 'entry',
    label: 'Глубина ниши прихожей',
    min: 0.3,
    max: 2.5,
    step: 0.01,
    getNote: (m) => {
      const totalW = round3(m.vestLeftPier + m.archWidth + Math.max(m.vestRightPier, m.archToBathStub + 0.05));
      return `ширина прихожей ${formatMetersValue(totalW)} м`;
    },
  },
  {
    key: 'archWidth',
    room: 'entry',
    label: 'Ширина входной арки',
    min: 0.7,
    max: 1.8,
    step: 0.01,
  },
  {
    key: 'archDepth',
    room: 'entry',
    label: 'Глубина входной арки',
    min: 0.12,
    max: 0.9,
    step: 0.005,
  },
  {
    key: 'vestRightPier',
    room: 'entry',
    label: 'Простенок справа от арки',
    min: 0.15,
    max: 1.5,
    step: 0.01,
  },
  {
    key: 'entryPierL',
    room: 'entry',
    label: 'Простенок слева от двери',
    min: 0.05,
    max: 1.2,
    step: 0.01,
  },
  {
    key: 'entryDoorW',
    room: 'entry',
    label: 'Входная дверь',
    min: 0.75,
    max: 1.3,
    step: 0.01,
    getNote: (m) => {
      const wall = round3(m.entryPierL + m.entryDoorW + m.entryPierR);
      return `стена двери ${formatMetersValue(wall)} м`;
    },
  },
  {
    key: 'entryPierR',
    room: 'entry',
    label: 'Простенок справа от двери',
    min: 0.05,
    max: 1.2,
    step: 0.01,
  },

  // Гостиная
  {
    key: 'livNorthWall',
    room: 'living',
    label: 'Восточная стена до арки',
    min: 2.2,
    max: 5.5,
    step: 0.01,
  },
  {
    key: 'archToBathStub',
    room: 'living',
    label: 'Простенок от арки до санузла',
    min: 0.05,
    max: 1.5,
    step: 0.01,
  },
  {
    key: 'livWidth',
    room: 'living',
    label: 'Ширина гостиной (до кухни)',
    min: 2.6,
    max: 5.2,
    step: 0.01,
    getNote: (m) => {
      const rightPier = Math.max(0.12, round3(m.livWidth - (0.18 + m.livWinW + 0.3 + m.balcDoorW)));
      return `правый простенок ${formatMetersValue(rightPier)} м`;
    },
  },
  {
    key: 'livWinW',
    room: 'living',
    label: 'Окно гостиной',
    min: 0.6,
    max: 2.0,
    step: 0.01,
  },
  {
    key: 'balcDoorW',
    room: 'living',
    label: 'Балконный блок',
    min: 0.7,
    max: 1.8,
    step: 0.01,
  },

  // Кухня и общие параметры
  {
    key: 'kitWinPierL',
    room: 'kitchen',
    label: 'Простенок слева от окна кухни',
    min: 0.15,
    max: 1.8,
    step: 0.01,
  },
  {
    key: 'kitWinW',
    room: 'kitchen',
    label: 'Окно кухни',
    min: 0.6,
    max: 2.2,
    step: 0.01,
    getNote: () => {
      const rightPier = Math.max(0.12, round3(APT.X7 - APT.WIN_KIT_X1));
      return `правый простенок ${formatMetersValue(rightPier)} м`;
    },
  },
  {
    key: 'ceilingH',
    room: 'kitchen',
    label: 'Высота потолков',
    min: 2.3,
    max: 3.8,
    step: 0.01,
  },
];

const FIELD_MAP = new Map<DemoMeasurementKey, DemoMeasurementFieldSpec>(
  DEMO_MEASUREMENT_FIELDS.map((f) => [f.key, f])
);

export function sanitizeDemoMeasurements(
  input?: Partial<Record<string, unknown>> | null
): DemoMeasurements {
  const out: DemoMeasurements = { ...DEFAULT_DEMO_MEASUREMENTS };
  if (!input || typeof input !== 'object') return out;

  for (const field of DEMO_MEASUREMENT_FIELDS) {
    const raw = input[field.key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const clamped = Math.max(field.min, Math.min(field.max, raw));
      out[field.key] = round3(clamped);
    }
  }

  // Enforce geometric cross-constraints so walls never invert or collapse doorways
  const maxClosetW = round3(Math.max(1.0, out.bedWidth - 0.55));
  if (out.closetWallW > maxClosetW) out.closetWallW = maxClosetW;

  const maxBedDoorEnd = round3(out.bedDepth - 0.25);
  if (out.bedDoorPierN + out.bedDoorW > maxBedDoorEnd) {
    out.bedDoorPierN = round3(Math.max(0.15, maxBedDoorEnd - out.bedDoorW));
  }

  // Keep living width within available span before bathroom wall (leave >= 0.65 m fridge/washer alcove)
  const archAndBathSpan = out.livNorthWall + out.archWidth + out.archToBathStub;
  const maxLivWidth = round3(Math.max(2.6, archAndBathSpan - APT.INT_T - 0.65));
  if (out.livWidth > maxLivWidth) out.livWidth = maxLivWidth;

  return out;
}

export function getDemoMeasurementField(key: DemoMeasurementKey): DemoMeasurementFieldSpec {
  return FIELD_MAP.get(key)!;
}

export function countModifiedDemoMeasurements(m: DemoMeasurements): number {
  let count = 0;
  for (const field of DEMO_MEASUREMENT_FIELDS) {
    if (Math.abs(m[field.key] - DEFAULT_DEMO_MEASUREMENTS[field.key]) > 0.0005) {
      count += 1;
    }
  }
  return count;
}

export function computeDemoAreaM2(m: DemoMeasurements): number {
  const totalDepth = m.bedDepth + APT.THIN_T + m.closetDepth;
  const bedArea = m.bedWidth * m.bedDepth;
  const closetArea = m.bedWidth * m.closetDepth;
  const livTotalW = m.livNorthWall + m.archWidth + m.archToBathStub;
  const bathArea = ROOM.W * ROOM.D;
  const kitDepth = Math.max(1.2, APT.Z1 + totalDepth - APT.Z_KIT_N);
  const kitW = Math.max(1.5, APT.X7 - APT.X4);
  const kitArea = kitW * kitDepth;
  const livArea = m.livWidth * totalDepth + Math.max(0, livTotalW - m.livWidth) * (APT.Z_HALL_S - APT.Z1);
  const vestDepth = m.entryPierL + m.entryDoorW + m.entryPierR;
  const vestW = m.vestLeftPier + m.archWidth + Math.max(m.vestRightPier, m.archToBathStub + 0.05);
  const vestArea = vestW * vestDepth + m.archWidth * m.archDepth;
  return Number((bedArea + closetArea + livArea + kitArea + bathArea + vestArea).toFixed(1));
}

export function getDemoMeasurementsSignature(m: DemoMeasurements): string {
  return DEMO_MEASUREMENT_FIELDS.map((f) => `${f.key}=${round3(m[f.key])}`).join('|');
}

/**
 * Applies user-edited Demo measurements directly to the shared APT & ROOM
 * architectural coordinate tables, and refreshes walk colliders + nav bounds.
 */
export function applyDemoMeasurements(raw: Partial<DemoMeasurements> | null | undefined): DemoMeasurements {
  const m = sanitizeDemoMeasurements(raw);

  // 1. Ceiling height & vertical opening safety clamps
  ROOM.H = m.ceilingH;
  APT.H = m.ceilingH;
  APT.WIN_TOP_Y = round3(Math.min(2.72, m.ceilingH - 0.2));
  APT.ARCH_H = round3(Math.min(2.26, m.ceilingH - 0.25));
  APT.ENTRY_DOOR_H = round3(Math.min(2.1, m.ceilingH - 0.25));

  // 2. Bedroom & Walk-in Closet (anchored on X1 = 3.30, Z1 = 1.55)
  APT.X0 = round3(APT.X1 - m.bedWidth);
  APT.BED_CLOSET_W = m.closetWallW;
  APT.BED_CLOSET_X1 = round3(APT.X0 + m.closetWallW);
  APT.BED_CLOSET_Z = round3(APT.Z1 + m.bedDepth + APT.THIN_T * 0.5);
  APT.Z2 = round3(APT.BED_CLOSET_Z + APT.THIN_T * 0.5 + m.closetDepth);

  // Bedroom doorway on partition X1..X2
  APT.BED_DOOR_Z0 = round3(APT.Z1 + m.bedDoorPierN);
  APT.BED_DOOR_Z1 = round3(Math.min(APT.BED_CLOSET_Z - 0.2, APT.BED_DOOR_Z0 + m.bedDoorW));

  // Keep Bedroom West windows cleanly inside Z1 .. BED_CLOSET_Z - 0.20
  const maxBedWinZ = round3(APT.BED_CLOSET_Z - APT.THIN_T * 0.5 - 0.18);
  APT.WIN_BED1_Z0 = round3(Math.min(1.9, maxBedWinZ - 2.32));
  APT.WIN_BED1_Z1 = round3(APT.WIN_BED1_Z0 + 1.0);
  APT.WIN_BED2_Z0 = round3(APT.WIN_BED1_Z1 + 0.32);
  APT.WIN_BED2_Z1 = round3(Math.min(maxBedWinZ, APT.WIN_BED2_Z0 + 1.0));

  // 3. Living Room North Wall, Entry Archway, Vestibule & Bathroom X-chain
  APT.X_ARCH_L = round3(APT.X2 + m.livNorthWall);
  APT.X_ARCH_R = round3(APT.X_ARCH_L + m.archWidth);
  APT.X_HALL_W = round3(APT.X_ARCH_L - m.vestLeftPier);
  APT.X5 = round3(APT.X_ARCH_R + m.archToBathStub);
  APT.X6 = round3(APT.X5 + APT.INT_T);
  APT.X7 = round3(APT.X6 + ROOM.D);
  APT.X_VEST_E = round3(Math.max(APT.X_ARCH_R + m.vestRightPier, APT.X5 + 0.05));

  // Entry Vestibule Z-chain (arch depth + door piers + entry door)
  APT.Z_ARCH_N = round3(APT.Z1 - m.archDepth);
  const vestDepth = round3(m.entryPierL + m.entryDoorW + m.entryPierR);
  APT.Z0 = round3(APT.Z_ARCH_N - vestDepth);
  APT.ENTRY_DOOR_Z0 = round3(APT.Z0 + m.entryPierL);
  APT.ENTRY_DOOR_Z1 = round3(APT.ENTRY_DOOR_Z0 + m.entryDoorW);

  // 4. Living Room / Kitchen partition & South openings
  APT.X3 = round3(APT.X2 + m.livWidth);
  APT.X4 = round3(APT.X3 + APT.INT_T);

  // Living Room South window & balcony door (keep clear flat wall gap past SW riser box & exact SE wall)
  const livInnerSpan = APT.X3 - APT.X2;
  const pilaster = 0.3;
  const seSideTarget = round3(0.795 + APT.LIV_SE_RISER_W); // 1.10 m measured East side (79.5 wall + 30.5 SE box)
  const minLeftPier = round3(APT.LIV_RISER_W + 0.08); // Always keep clear wall gap between SW riser box & window reveal
  const maxCombinedOpenings = Math.max(1.3, livInnerSpan - minLeftPier - pilaster - 0.14);
  const combined = m.livWinW + m.balcDoorW;
  const scale = combined > maxCombinedOpenings ? maxCombinedOpenings / combined : 1;
  const effLivWinW = round3(m.livWinW * scale);
  const effBalcDoorW = round3(m.balcDoorW * scale);
  const freePierSpan = Math.max(0, livInnerSpan - effLivWinW - pilaster - effBalcDoorW);
  const rawLeftPier = round3(freePierSpan - seSideTarget);
  const leftPier = round3(
    rawLeftPier >= minLeftPier
      ? Math.min(0.65, rawLeftPier)
      : Math.max(minLeftPier, Math.min(freePierSpan - 0.14, freePierSpan * 0.35))
  );

  APT.WIN_LIV_X0 = round3(APT.X2 + leftPier);
  APT.WIN_LIV_X1 = round3(APT.WIN_LIV_X0 + effLivWinW);
  APT.BALC_DOOR_X0 = round3(APT.WIN_LIV_X1 + pilaster);
  APT.BALC_DOOR_X1 = round3(Math.min(APT.X3 - 0.12, APT.BALC_DOOR_X0 + effBalcDoorW));

  // Kitchen South portal & window
  APT.Z_KIT_PORTAL_S = round3(Math.max(APT.Z_KIT_PORTAL_N + 1.15, APT.Z2 - 0.32));
  const maxKitX0 = round3(Math.max(APT.X4 + 0.12, APT.X7 - 0.72));
  APT.WIN_KIT_X0 = round3(Math.min(maxKitX0, APT.X4 + m.kitWinPierL));
  APT.WIN_KIT_X1 = round3(Math.min(APT.X7 - 0.12, APT.WIN_KIT_X0 + m.kitWinW));

  // 5. Update cached centers, walk colliders & navigation adapter bounds
  APT_CENTER[0] = round3((APT.X0 + APT.X7) * 0.5);
  APT_CENTER[1] = 1.0;
  APT_CENTER[2] = round3((APT.Z0 + APT.Z2) * 0.5);

  BATH_WORLD_CENTER[0] = round3((APT.X6 + APT.X7) * 0.5);
  BATH_WORLD_CENTER[1] = round3(ROOM.H * 0.44);
  BATH_WORLD_CENTER[2] = round3((APT.Z1 + APT.Z_BATH_S) * 0.5);

  rebuildDemoWalkColliders();
  syncDemoNavigationBounds(computeDemoAreaM2(m));

  return m;
}
