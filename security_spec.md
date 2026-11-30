# Security Specification — Shared 3D Apartment Scenes

## 1. Data Invariants
1. **No PII**: `/sharedScenes/{shareId}` stores strictly non-personal 3D scene configuration (finishes, furniture enums, numeric 3D coordinates, camera pose). No email, phone, user profile, or token data is ever stored.
2. **Immutable Snapshots**: Once a snapshot is created at `/sharedScenes/{shareId}`, it can NEVER be updated or deleted (`allow update, delete: if false;`).
3. **No Enumeration (Anti-Scraping)**: `allow list: if false;` on `/sharedScenes` prevents scraping or enumerating shared links. Only direct `get` by exact 8–16 character alphanumeric `shareId` is permitted.
4. **Strict Schema & Bounds (Anti-DoW / Anti-Shadow-Fields)**:
   - Top-level keys must strictly equal `['version', 'createdAt', 'state', 'camera']`.
   - `version` must equal `1`.
   - `createdAt` must equal `request.time` (server timestamp).
   - `state` and `state.designConfig` allowlist exact keys, enum values, booleans, and string length limits (`<= 32`).
   - `state.objectEdits` is a map strictly capped at `<= 120` entries.
   - `camera` allows only optional `orbit` (exact keys `position` [3 numbers], `target` [3 numbers], `fov` [20..90]) and optional `walk` (exact keys `x`, `z`, `yaw`, `pitch` within architectural bounds).
5. **Path Hardening**: `shareId` must match `^[a-zA-Z0-9]{8,16}$` (rejects short guessable IDs, oversized strings, or path-poisoning characters).
6. **Global Default Deny**: `match /{document=**} { allow read, write: if false; }` is the first rule block.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Shadow Field Injection (Top-Level)**: `{ version: 1, createdAt: serverTimestamp, state: validState, camera: {}, isAdmin: true }`
2. **Shadow Field Injection (Nested designConfig)**: `state.designConfig` contains extra key `role: 'admin'`.
3. **ID Poisoning (Too Short / Invalid Chars)**: `create` at `/sharedScenes/ab` or `/sharedScenes/bad$id!`.
4. **ID Poisoning (Oversized ID)**: `create` at `/sharedScenes/` + 200-char string.
5. **Timestamp Forgery**: `createdAt` set to a client-supplied past/future Timestamp instead of `request.time`.
6. **Schema Version Tampering**: `version: 2` or `version: "1"`.
7. **Denial-of-Wallet Oversized String**: `state.activePreset` set to a 50KB string.
8. **Invalid Enum Injection**: `state.lightingMode: "malicious_mode"` or `state.viewMode: "xray"`.
9. **Oversized ObjectEdits Map**: `state.objectEdits` containing > 120 entries.
10. **Camera FOV / Array Tampering**: `camera.orbit.fov: 999` or `camera.orbit.position` with 4 elements or non-numeric entries.
11. **Immutable Snapshot Overwrite / Deletion**: `update` or `delete` on an existing `/sharedScenes/{shareId}` document.
12. **Collection Enumeration Attack**: `list` query on `/sharedScenes` (`getDocs(collection(db, 'sharedScenes'))`).

## 3. Cloud GLB Binary Mirror (`/glbModels/{modelId}` & `/glbModels/{modelId}/chunks/{chunkIndex}`)
- **No PII**: Stores only binary 3D GLB mesh chunks and non-personal metadata (`modelId`, `status`, `chunkCount`, `byteLength`, `chunkSize`, `updatedAt`).
- **No Enumeration**: `allow list: if false;` on both `/glbModels` and `/glbModels/{modelId}/chunks`. Clients fetch by exact `modelId` and numeric chunk indices `0..chunkCount-1`.
- **Master Gate & Bounds**:
  - `modelId` strictly validated (`^[a-zA-Z0-9._-]+$`, 1..120 chars).
  - `chunkCount` capped at `1..24`, `byteLength` capped at `20..16000000`, `chunkSize` capped at `1..750000`.
  - Chunk documents require `chunkIndex` matching `^[0-9]{1,2}$`, `data is bytes && data.size() >= 1 && data.size() <= 750000`, `string(index) == chunkIndex`, and parent `/glbModels/{modelId}` existence with `index < parent.chunkCount`.
- **Adversarial Payloads Blocked**:
  - Orphaned chunk creation without an existing parent `/glbModels/{modelId}` document.
  - Out-of-bounds chunk index (`index >= parent.chunkCount` or `index >= 24`).
  - Oversized binary chunk (`data.size() > 750000`) or shadow keys on metadata/chunk documents.
  - Collection listing on `/glbModels` or `/glbModels/{modelId}/chunks`.
- **Stable Firebase Storage URLs (`CustomCatalogItem.spec.modelUrl`)**:
  - Allows verified Firebase Storage GLB download URLs matching `^https://firebasestorage\.googleapis\.com/v0/b/[a-zA-Z0-9._\-]+/o/[a-zA-Z0-9._%\-]+\.glb\?[a-zA-Z0-9_=&\-]+$` (<= 600 chars) alongside existing relative/HTTPS `.glb` URLs, while rejecting non-GLB paths, `javascript:` URLs, or arbitrary query strings on untrusted hosts.

