import { httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { functions, storage } from '../firebase';
import {
  CustomCatalogItem,
  resolveGlbModelUrls,
  updateCustomCatalogItem,
} from './customCatalog';
import {
  fetchGlbBufferFromUrls,
  getCachedGlbBuffer,
  hasGlbInFirebase,
  isValidGlbBuffer,
  notifyGlbSyncedToCloud,
  setCachedGlbBuffer,
  uploadGlbToFirebase,
} from './glbCloudStore';

export const FIREBASE_STORAGE_GLB_URL_REGEX =
  /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[a-zA-Z0-9._-]+\/o\/[a-zA-Z0-9._%-]+\.glb\?[a-zA-Z0-9_=&-]+$/;

const GCS_STORAGE_GLB_URL_REGEX =
  /^https:\/\/storage\.googleapis\.com\/[a-zA-Z0-9._:/%-]+\.glb$/;

const CLOUD_FUNCTION_NAME = 'uploadGlbToStorage';
const RETRY_COOLDOWN_MS = 90_000;
const MAX_BG_RETRIES = 3;

export type GlbCloudSyncChannel =
  | 'cloud_function'
  | 'firebase_storage'
  | 'firestore_chunks'
  | 'already_synced';

export interface GlbBackgroundSyncResult {
  item: CustomCatalogItem;
  ok: boolean;
  via?: GlbCloudSyncChannel;
  alreadySynced?: boolean;
  error?: string;
}

interface UploadGlbCallableRequest {
  itemId: string;
  modelId: string;
  sourceUrl?: string;
  storagePath: string;
  title: string;
  type: string;
  glbBase64?: string;
}

interface UploadGlbCallableResponse {
  firebaseUrl?: string;
  downloadUrl?: string;
  url?: string;
  storagePath?: string;
}

export function isFirebaseStorageGlbUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    trimmed.length <= 600 &&
    (FIREBASE_STORAGE_GLB_URL_REGEX.test(trimmed) || GCS_STORAGE_GLB_URL_REGEX.test(trimmed))
  );
}

function getOptionalHttpFunctionUrl(): string | null {
  const raw =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_GLB_UPLOAD_FUNCTION_URL === 'string'
      ? import.meta.env.VITE_GLB_UPLOAD_FUNCTION_URL.trim()
      : '';
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function extractStableFirebaseUrl(data: UploadGlbCallableResponse | null | undefined): string | null {
  if (!data || typeof data !== 'object') return null;
  const candidates = [data.firebaseUrl, data.downloadUrl, data.url];
  for (const candidate of candidates) {
    if (isFirebaseStorageGlbUrl(candidate)) {
      return candidate!.trim();
    }
  }
  return null;
}

let cloudFunctionUnavailableThisSession = false;
let firebaseStorageUnavailableThisSession = false;

/**
 * Triggers the Firebase Cloud Function `uploadGlbToStorage` (either via Firebase Callable Functions
 * or an explicit `VITE_GLB_UPLOAD_FUNCTION_URL` HTTPS endpoint) to persist the GLB in Firebase Storage
 * and return its permanent download URL.
 */
async function invokeCloudFunctionUpload(
  item: CustomCatalogItem,
  modelId: string,
  publicSourceUrl?: string,
  localGlbBuffer?: ArrayBuffer | null
): Promise<string | null> {
  if (cloudFunctionUnavailableThisSession) return null;

  const storagePath = `glbModels/${modelId}.glb`;
  const payload: UploadGlbCallableRequest = {
    itemId: item.id,
    modelId,
    storagePath,
    title: item.title,
    type: item.type,
    ...(publicSourceUrl ? { sourceUrl: publicSourceUrl } : {}),
  };

  // Attach base64 payload only if no public HTTPS source URL exists and the GLB fits comfortably in JSON (< 6 MB)
  if (!publicSourceUrl && localGlbBuffer && localGlbBuffer.byteLength <= 6_000_000) {
    payload.glbBase64 = arrayBufferToBase64(localGlbBuffer);
  }

  const customHttpUrl = getOptionalHttpFunctionUrl();
  if (customHttpUrl) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 35_000);
      try {
        const resp = await fetch(customHttpUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (!resp.ok) {
          if (resp.status === 404 || resp.status === 501) {
            cloudFunctionUnavailableThisSession = true;
          }
          return null;
        }
        const json = (await resp.json().catch(() => null)) as UploadGlbCallableResponse | null;
        return extractStableFirebaseUrl(json);
      } finally {
        window.clearTimeout(timer);
      }
    } catch {
      return null;
    }
  }

  try {
    const callable = httpsCallable<UploadGlbCallableRequest, UploadGlbCallableResponse>(
      functions,
      CLOUD_FUNCTION_NAME,
      { timeout: 45_000 }
    );
    const result = await callable(payload);
    return extractStableFirebaseUrl(result.data);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (
      /not-found|unimplemented|internal|cors|failed to fetch|network/i.test(`${code} ${msg}`)
    ) {
      cloudFunctionUnavailableThisSession = true;
    }
    return null;
  }
}

/**
 * Fallback direct Firebase Storage upload when Cloud Functions are not yet deployed,
 * returning the exact same stable Firebase Storage download URL.
 */
async function uploadGlbDirectToFirebaseStorage(
  modelId: string,
  buffer: ArrayBuffer
): Promise<string | null> {
  if (firebaseStorageUnavailableThisSession || !isValidGlbBuffer(buffer)) return null;
  try {
    const objectRef = storageRef(storage, `glbModels/${modelId}.glb`);
    await uploadBytes(objectRef, new Uint8Array(buffer), {
      contentType: 'model/gltf-binary',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    const downloadUrl = await getDownloadURL(objectRef);
    return isFirebaseStorageGlbUrl(downloadUrl) ? downloadUrl : null;
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (
      /unauthorized|unauthenticated|bucket-not-found|project-not-found|unknown|retry-limit-exceeded/i.test(
        code
      )
    ) {
      firebaseStorageUnavailableThisSession = true;
    }
    return null;
  }
}

const itemUpdateListeners = new Set<(item: CustomCatalogItem) => void>();
const activeStateListeners = new Set<(activeItemIds: ReadonlySet<string>) => void>();

export function subscribeCatalogItemCloudUpdated(
  listener: (updatedItem: CustomCatalogItem) => void
): () => void {
  itemUpdateListeners.add(listener);
  return () => {
    itemUpdateListeners.delete(listener);
  };
}

function notifyCatalogItemCloudUpdated(updatedItem: CustomCatalogItem): void {
  for (const listener of itemUpdateListeners) {
    try {
      listener(updatedItem);
    } catch {
      // ignore subscriber error
    }
  }
}

const activeSyncItemIds = new Set<string>();
const pendingQueue: CustomCatalogItem[] = [];
const queuedKeys = new Set<string>();
const attemptHistory = new Map<string, { attempts: number; lastAttemptAt: number }>();
const completedKeys = new Set<string>();
let queueRunning = false;

function notifyActiveSyncState(): void {
  const snapshot = new Set(activeSyncItemIds);
  for (const listener of activeStateListeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore
    }
  }
}

export function subscribeGlbBackgroundSyncState(
  listener: (activeItemIds: ReadonlySet<string>) => void
): () => void {
  activeStateListeners.add(listener);
  listener(new Set(activeSyncItemIds));
  return () => {
    activeStateListeners.delete(listener);
  };
}

/**
 * Full cloud-sync pipeline for a single catalog GLB item:
 * 1. Triggers Cloud Function `uploadGlbToStorage` -> Firebase Storage -> updates `spec.modelUrl` with stable Firebase URL.
 * 2. Falls back to direct Firebase Storage SDK upload if Cloud Function isn't deployed yet -> updates `spec.modelUrl`.
 * 3. Falls back to Firestore binary chunk mirror (`glbModels/{modelId}`) if Storage isn't activated on the project.
 */
export async function syncCatalogModelWithCloudFunction(
  item: CustomCatalogItem,
  options?: { forceRetryUnavailable?: boolean }
): Promise<GlbBackgroundSyncResult> {
  if (options?.forceRetryUnavailable) {
    cloudFunctionUnavailableThisSession = false;
    firebaseStorageUnavailableThisSession = false;
  }

  const spec = item.spec;
  const modelId = spec?.modelId?.trim();
  if (!spec || !modelId) {
    return {
      item,
      ok: false,
      error: 'У этого предмета нет GLB-модели для синхронизации с Firebase.',
    };
  }

  // Already has a stable Firebase Storage URL
  if (isFirebaseStorageGlbUrl(spec.modelUrl)) {
    if (!spec.glbStoredInCloud) {
      const updated: CustomCatalogItem = {
        ...item,
        spec: { ...spec, glbStoredInCloud: true },
        updatedAt: Date.now(),
      };
      await updateCustomCatalogItem(updated);
      notifyCatalogItemCloudUpdated(updated);
      notifyGlbSyncedToCloud(modelId);
      return { item: updated, ok: true, via: 'already_synced', alreadySynced: true };
    }
    return { item, ok: true, via: 'already_synced', alreadySynced: true };
  }

  const candidateUrls = resolveGlbModelUrls(spec);
  const publicHttpsUrl = candidateUrls.find((u) => /^https:\/\//i.test(u));

  // Step 1: Try Cloud Function directly with public source URL (zero extra browser download if server is reachable)
  if (publicHttpsUrl) {
    const fnUrl = await invokeCloudFunctionUpload(item, modelId, publicHttpsUrl, null);
    if (fnUrl) {
      const updated: CustomCatalogItem = {
        ...item,
        spec: { ...spec, modelUrl: fnUrl, glbStoredInCloud: true },
        updatedAt: Date.now(),
      };
      await updateCustomCatalogItem(updated);
      notifyCatalogItemCloudUpdated(updated);
      notifyGlbSyncedToCloud(modelId);
      return { item: updated, ok: true, via: 'cloud_function' };
    }
  }

  // Obtain binary GLB locally (IndexedDB cache first, then local server / proxy)
  let glbBuffer: ArrayBuffer | null = null;
  try {
    glbBuffer = await getCachedGlbBuffer(modelId);
  } catch {
    glbBuffer = null;
  }

  let fetchErr: unknown = null;
  if (!glbBuffer && candidateUrls.length > 0) {
    try {
      glbBuffer = await fetchGlbBufferFromUrls(candidateUrls);
      void setCachedGlbBuffer(modelId, glbBuffer);
    } catch (err) {
      fetchErr = err;
    }
  }

  // If no public HTTPS URL was available earlier, try Cloud Function with inline base64 GLB payload
  if (!publicHttpsUrl && glbBuffer) {
    const fnUrl = await invokeCloudFunctionUpload(item, modelId, undefined, glbBuffer);
    if (fnUrl) {
      const updated: CustomCatalogItem = {
        ...item,
        spec: { ...spec, modelUrl: fnUrl, glbStoredInCloud: true },
        updatedAt: Date.now(),
      };
      await updateCustomCatalogItem(updated);
      notifyCatalogItemCloudUpdated(updated);
      notifyGlbSyncedToCloud(modelId);
      return { item: updated, ok: true, via: 'cloud_function' };
    }
  }

  // Step 2: Direct Firebase Storage SDK upload -> stable Firebase Storage download URL
  if (glbBuffer) {
    const storageUrl = await uploadGlbDirectToFirebaseStorage(modelId, glbBuffer);
    if (storageUrl) {
      const updated: CustomCatalogItem = {
        ...item,
        spec: { ...spec, modelUrl: storageUrl, glbStoredInCloud: true },
        updatedAt: Date.now(),
      };
      await updateCustomCatalogItem(updated);
      notifyCatalogItemCloudUpdated(updated);
      notifyGlbSyncedToCloud(modelId);
      return { item: updated, ok: true, via: 'firebase_storage' };
    }
  }

  // Step 3: Resilient Firestore binary chunk mirror fallback (works on Starter Tier without Blaze/Storage)
  try {
    const alreadyInFirestore = await hasGlbInFirebase(modelId);
    if (alreadyInFirestore) {
      const updated: CustomCatalogItem = spec.glbStoredInCloud
        ? item
        : {
            ...item,
            spec: { ...spec, glbStoredInCloud: true },
            updatedAt: Date.now(),
          };
      if (!spec.glbStoredInCloud) {
        await updateCustomCatalogItem(updated);
        notifyCatalogItemCloudUpdated(updated);
        notifyGlbSyncedToCloud(modelId);
      }
      return {
        item: updated,
        ok: true,
        via: 'already_synced',
        alreadySynced: true,
      };
    }

    if (!glbBuffer) {
      const msg = fetchErr instanceof Error ? fetchErr.message : '';
      return {
        item,
        ok: false,
        error:
          /failed to fetch|network|abort|http 5|http 404/i.test(msg) || !msg
            ? `Не удалось скачать GLB «${item.title}» с локального сервера — включите Furniture 3D / Tailscale Funnel на один раз и повторите.`
            : msg,
      };
    }

    await uploadGlbToFirebase(modelId, glbBuffer);
    const updated: CustomCatalogItem = {
      ...item,
      spec: { ...spec, glbStoredInCloud: true },
      updatedAt: Date.now(),
    };
    await updateCustomCatalogItem(updated);
    notifyCatalogItemCloudUpdated(updated);
    return { item: updated, ok: true, via: 'firestore_chunks' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      item,
      ok: false,
      error: msg || `Не удалось сохранить GLB «${item.title}» в Firebase.`,
    };
  }
}

async function processBackgroundQueue(): Promise<void> {
  if (queueRunning) return;
  queueRunning = true;
  try {
    while (pendingQueue.length > 0) {
      const nextItem = pendingQueue.shift();
      if (!nextItem?.spec?.modelId) continue;
      const key = `${nextItem.id}:${nextItem.spec.modelId}`;
      queuedKeys.delete(key);

      if (completedKeys.has(key)) continue;

      activeSyncItemIds.add(nextItem.id);
      notifyActiveSyncState();

      const prevHist = attemptHistory.get(key) ?? { attempts: 0, lastAttemptAt: 0 };
      attemptHistory.set(key, {
        attempts: prevHist.attempts + 1,
        lastAttemptAt: Date.now(),
      });

      try {
        const result = await syncCatalogModelWithCloudFunction(nextItem);
        if (result.ok) {
          completedKeys.add(key);
        }
      } catch {
        // Non-fatal background sync failure; respects retry cooldown
      } finally {
        activeSyncItemIds.delete(nextItem.id);
        notifyActiveSyncState();
      }
    }
  } finally {
    queueRunning = false;
  }
}

/**
 * Background detector: inspects catalog items whenever models are loaded or newly added,
 * detects any GLB model missing a stable Firebase URL (or cloud mirror), and queues
 * an automatic non-blocking Cloud Function / Firebase Storage / Firestore upload.
 */
export function detectAndSyncCatalogModelsInBackground(items: CustomCatalogItem[]): void {
  const now = Date.now();
  let enqueuedAny = false;

  for (const item of items) {
    const spec = item.spec;
    if (item.status !== 'synced' || !spec?.modelId) continue;

    // Already permanently stored on Firebase Storage with stable URL
    if (isFirebaseStorageGlbUrl(spec.modelUrl) && spec.glbStoredInCloud) {
      continue;
    }

    // If already mirrored in Firestore chunks and neither Cloud Function nor Storage is enabled
    // on this project, avoid redundant network calls in the background.
    if (
      spec.glbStoredInCloud &&
      cloudFunctionUnavailableThisSession &&
      firebaseStorageUnavailableThisSession
    ) {
      continue;
    }

    const key = `${item.id}:${spec.modelId}`;
    if (completedKeys.has(key) || queuedKeys.has(key) || activeSyncItemIds.has(item.id)) {
      continue;
    }

    const hist = attemptHistory.get(key);
    if (hist) {
      if (hist.attempts >= MAX_BG_RETRIES) continue;
      if (now - hist.lastAttemptAt < RETRY_COOLDOWN_MS) continue;
    }

    queuedKeys.add(key);
    pendingQueue.push(item);
    enqueuedAny = true;
  }

  if (enqueuedAny) {
    void processBackgroundQueue();
  }
}

/**
 * Starts a lightweight browser lifecycle monitor (online / visibilitychange) so newly added
 * models that couldn't sync while offline are automatically picked up when connectivity returns.
 */
export function startGlbBackgroundSyncMonitor(
  getLatestItems: () => CustomCatalogItem[]
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleWake = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    // Allow retries on reconnect
    for (const [key, hist] of attemptHistory.entries()) {
      if (hist.attempts < MAX_BG_RETRIES) {
        attemptHistory.set(key, { attempts: hist.attempts, lastAttemptAt: 0 });
      }
    }
    detectAndSyncCatalogModelsInBackground(getLatestItems());
  };

  window.addEventListener('online', handleWake);
  document.addEventListener('visibilitychange', handleWake);

  return () => {
    window.removeEventListener('online', handleWake);
    document.removeEventListener('visibilitychange', handleWake);
  };
}
