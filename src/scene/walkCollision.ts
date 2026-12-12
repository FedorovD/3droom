import * as THREE from 'three';
import { APT, CameraPresetId, ROOM } from './dimensions';

export interface ColliderBox {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export const PLAYER_RADIUS = 0.22; // Narrow enough for 76 cm bathroom doorway & 85 cm bedroom doorway
export const PLAYER_EYE_HEIGHT = 1.67; // Eye level (~167 cm) for a ~178 cm tall person

const ET = APT.EXT_T;

/**
 * Bathroom local (lx, lz) -> Apartment world (wx, wz):
 *   wx = APT.X7 - lz   (10.62 - lz)
 *   wz = APT.Z1 + lx   (1.55 + lx)
 */
function bathLocalBox(lx0: number, lx1: number, lz0: number, lz1: number): ColliderBox {
  const wxA = APT.X7 - lz0;
  const wxB = APT.X7 - lz1;
  const wzA = APT.Z1 + lx0;
  const wzB = APT.Z1 + lx1;
  return {
    x0: Math.min(wxA, wxB),
    x1: Math.max(wxA, wxB),
    z0: Math.min(wzA, wzB),
    z1: Math.max(wzA, wzB),
  };
}

function buildDemoWalkColliders(): ColliderBox[] {
  const et = APT.EXT_T;
  const vt = APT.VEST_T;
  const bwt = ROOM.WALL_T;
  return [
    // --- 1. EXTERIOR PERIMETER WALLS ---
    // North wall of Bedroom + Living Room
    { x0: APT.X0 - et, x1: APT.X_HALL_W, z0: APT.Z0 - vt, z1: APT.Z1 },
    // Entry Vestibule West exterior wall
    { x0: APT.X_HALL_W - vt, x1: APT.X_HALL_W, z0: APT.Z0 - vt, z1: APT.Z1 },
    // Entry Vestibule North exterior wall
    { x0: APT.X_HALL_W, x1: APT.X_VEST_E + vt, z0: APT.Z0 - vt, z1: APT.Z0 },
    // Entry Vestibule East exterior wall (incl. closed front door)
    { x0: APT.X_VEST_E, x1: APT.X_VEST_E + vt, z0: APT.Z0 - vt, z1: APT.Z1 },
    // Entry Archway left pier
    { x0: APT.X_HALL_W, x1: APT.X_ARCH_L, z0: APT.Z_ARCH_N, z1: APT.Z1 },
    // Entry Archway right pier + structural backing behind Bathroom North wall
    { x0: APT.X_ARCH_R, x1: APT.X7 + et, z0: APT.Z_ARCH_N, z1: APT.Z1 },
    // West exterior wall (Bedroom)
    { x0: APT.X0 - et, x1: APT.X0, z0: APT.Z1, z1: APT.Z2 + et },
    // East exterior wall (Bathroom + Kitchen)
    { x0: APT.X7, x1: APT.X7 + et, z0: APT.Z1, z1: APT.Z2 + et },
    // South exterior wall split around the operable balcony door leaf
    { x0: APT.X0 - et, x1: APT.BALC_DOOR_X0 + 0.31, z0: APT.Z2, z1: APT.Z2 + et },
    { x0: APT.BALC_DOOR_X1 - 0.06, x1: APT.X7 + et, z0: APT.Z2, z1: APT.Z2 + et },
    // Exterior balcony wrought-iron railing bounds
    { x0: APT.WIN_LIV_X0 - 0.34, x1: APT.WIN_LIV_X0 - 0.25, z0: APT.Z2 + et, z1: APT.Z2 + et + APT.BALC_DEPTH },
    { x0: APT.BALC_DOOR_X1 + 0.23, x1: APT.BALC_DOOR_X1 + 0.32, z0: APT.Z2 + et, z1: APT.Z2 + et + APT.BALC_DEPTH },
    { x0: APT.WIN_LIV_X0 - 0.34, x1: APT.BALC_DOOR_X1 + 0.32, z0: APT.Z2 + et + APT.BALC_DEPTH - 0.05, z1: APT.Z2 + et + APT.BALC_DEPTH + 0.1 },

    // --- 2. INTERIOR PARTITIONS ---
    // Bedroom / Living Room wall
    { x0: APT.X1, x1: APT.X2, z0: APT.Z1, z1: APT.BED_DOOR_Z0 },
    { x0: APT.X1, x1: APT.X2, z0: APT.BED_DOOR_Z1, z1: APT.Z2 },

    // Bedroom walk-in closet partition
    {
      x0: APT.X0,
      x1: APT.BED_CLOSET_X1,
      z0: APT.BED_CLOSET_Z - APT.THIN_T * 0.5,
      z1: APT.BED_CLOSET_Z + APT.THIN_T * 0.5,
    },

    // Living Room / Kitchen dividing wall
    { x0: APT.X3, x1: APT.X4, z0: APT.Z_HALL_CLOSET_N, z1: APT.Z_KIT_PORTAL_N },
    { x0: APT.X3, x1: APT.X4, z0: APT.Z_KIT_PORTAL_S, z1: APT.Z2 },
    // Arched copper/glass partition fixed sidelights
    { x0: APT.X3 + 0.03, x1: APT.X4 - 0.03, z0: APT.Z_KIT_PORTAL_N, z1: APT.Z_KIT_PORTAL_N + 0.5 },
    { x0: APT.X3 + 0.03, x1: APT.X4 - 0.03, z0: APT.Z_KIT_PORTAL_S - 0.5, z1: APT.Z_KIT_PORTAL_S },

    // Horizontal divider wall between Washing Machine niche & Kitchen fridge alcove
    { x0: APT.X4, x1: APT.X5, z0: APT.Z_HALL_S, z1: APT.Z_HALL_S + APT.NICHE_DIVIDER_T },

    // --- 3. BATHROOM WALLS & MAJOR FIXTURES ---
    // Bathroom West doorway wall
    bathLocalBox(0, ROOM.DOOR_X0, ROOM.D, ROOM.D + bwt),
    bathLocalBox(ROOM.DOOR_X1, ROOM.W, ROOM.D, ROOM.D + bwt),
    // Bathroom South wall separating Bathroom & Kitchen
    bathLocalBox(ROOM.W, ROOM.W + (APT.Z_KIT_N - APT.Z_BATH_S), 0, ROOM.D + bwt),

    // Bathtub footprint
    bathLocalBox(0, ROOM.TUB_W, 0, ROOM.D),
    // Protruding continuous Terrazzo wall
    bathLocalBox(ROOM.COL_X0, ROOM.W, 0, ROOM.COL_Z),
    // Walk-in shower screen
    bathLocalBox(ROOM.COL_X0 - 0.01, ROOM.COL_X0 + 0.025, ROOM.COL_Z, ROOM.COL_Z + 0.48),
    // Wall-hung vanity
    bathLocalBox(
      (ROOM.COL_X0 + ROOM.LEDGE_X) * 0.5 + 0.035 - 0.4,
      (ROOM.COL_X0 + ROOM.LEDGE_X) * 0.5 + 0.035 + 0.4,
      ROOM.COL_Z,
      ROOM.COL_Z + 0.455
    ),
    // Toilet installation ledge & cabinet
    bathLocalBox(ROOM.LEDGE_X, ROOM.W, ROOM.COL_Z, ROOM.D),
  ];
}

/**
 * Exact 2D architectural collision map matching buildApartmentShell.ts & buildBathroom.ts.
 * Leaves all doorways cleanly passable while preventing clipping through walls and fixtures.
 */
export const WALK_COLLIDERS: ColliderBox[] = buildDemoWalkColliders();

export function rebuildDemoWalkColliders(): void {
  const next = buildDemoWalkColliders();
  WALK_COLLIDERS.splice(0, WALK_COLLIDERS.length, ...next);
}

/**
 * Resolves circle-vs-AABB collisions on the XZ plane with smooth wall sliding.
 */
export function resolveWalkCollision(
  x: number,
  z: number,
  radius = PLAYER_RADIUS
): { x: number; z: number; collided: boolean } {
  let px = THREE.MathUtils.clamp(x, APT.X0 + radius, APT.X7 - radius);
  let pz = THREE.MathUtils.clamp(
    z,
    APT.Z0 + radius,
    APT.Z2 + ET + APT.BALC_DEPTH - radius
  );
  let collided = px !== x || pz !== z;

  // Allow up to four passes in tight corners and doorways.
  for (let pass = 0; pass < 4; pass++) {
    const startX = px;
    const startZ = pz;
    for (let i = 0; i < WALK_COLLIDERS.length; i++) {
      const b = WALK_COLLIDERS[i];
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
          // Center somehow inside box — push out along shallowest axis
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
}

/**
 * Checks if a world XZ point lies inside the apartment interior footprint.
 */
export function isInsideApartment(x: number, z: number): boolean {
  // Entry vestibule protrusion
  if (x >= APT.X_HALL_W + 0.1 && x <= APT.X_VEST_E - 0.1 && z >= APT.Z0 + 0.1 && z <= APT.Z1) {
    return true;
  }
  // Walkable exterior balcony
  if (
    x >= APT.WIN_LIV_X0 - 0.2 &&
    x <= APT.BALC_DOOR_X1 + 0.2 &&
    z >= APT.Z2 &&
    z <= APT.Z2 + ET + APT.BALC_DEPTH - 0.1
  ) {
    return true;
  }
  // Main apartment rectangle
  return x >= APT.X0 + 0.1 && x <= APT.X7 - 0.1 && z >= APT.Z1 + 0.1 && z <= APT.Z2 - 0.1;
}

/**
 * Returns the Russian architectural room name for a given world (x, z) position.
 */
export function getRoomNameAt(x: number, z: number): string {
  if (z > APT.Z2 + 0.1) {
    return 'Балкон';
  }
  if (x < APT.X1 + 0.06) {
    if (z > APT.BED_CLOSET_Z) {
      return 'Гардеробная';
    }
    return 'Спальня';
  }
  if (x >= APT.X5 + 0.06 && z >= APT.Z1 && z <= APT.Z_BATH_S + 0.06) {
    return 'Санузел';
  }
  if (x >= APT.X3 + 0.06 && z > APT.Z_HALL_S + APT.NICHE_DIVIDER_T * 0.5) {
    return 'Кухня';
  }
  if (z < APT.Z1 || (x >= APT.X_ARCH_L - 0.1 && z <= APT.Z_HALL_S + APT.NICHE_DIVIDER_T * 0.5)) {
    return 'Прихожая';
  }
  return 'Гостиная';
}

/**
 * Computes a comfortable eye-level starting pose (position, yaw, pitch) when entering Walk Mode.
 */
export function getInitialWalkPose(
  cameraPos: THREE.Vector3,
  cameraTarget: THREE.Vector3,
  activePreset: CameraPresetId
): { x: number; z: number; yaw: number; pitch: number } {
  // If user is already inside the apartment at reasonable height, drop smoothly right where they are
  if (cameraPos.y >= 0.4 && cameraPos.y <= APT.H - 0.15 && isInsideApartment(cameraPos.x, cameraPos.z)) {
    const resolved = resolveWalkCollision(cameraPos.x, cameraPos.z);
    const dx = cameraTarget.x - cameraPos.x;
    const dy = cameraTarget.y - PLAYER_EYE_HEIGHT;
    const dz = cameraTarget.z - cameraPos.z;
    const horiz = Math.hypot(dx, dz) || 1;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = THREE.MathUtils.clamp(Math.atan2(dy, horiz), -0.5, 0.5);
    return { x: resolved.x, z: resolved.z, yaw, pitch };
  }

  // If user was inspecting the Bathroom cutaway, spawn just inside the Hallway facing the Bathroom doorway
  if (activePreset === 'bathroom') {
    return {
      x: APT.X5 - 0.42,
      z: APT.Z1 + (ROOM.DOOR_X0 + ROOM.DOOR_X1) * 0.5,
      yaw: -Math.PI / 2, // Facing East (+X) directly into the Bathroom
      pitch: -0.06,
    };
  }

  // Default spawn: Entry Hallway just inside the archway, looking South-West into the apartment
  return {
    x: 7.42,
    z: 2.15,
    yaw: Math.atan2(-(5.0 - 7.42), -(4.5 - 2.15)),
    pitch: -0.04,
  };
}
