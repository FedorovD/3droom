import { Bytes, deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore/lite';
import { db, handleFirestoreError, OperationType } from '../firebase';

const GLB_COLLECTION = 'glbModels';
const GLB_CHUNKS_SUBCOLLECTION = 'chunks';
const GLB_MODEL_ID_REGEX = /^[a-zA-Z0-9._-]{1,120}$/;

/** 650 KB per Firestore doc (well below Firestore's 1 MiB document limit with zero Base64 overhead) */
export const GLB_CLOUD_CHUNK_SIZE = 650_000;
export const GLB_CLOUD_MAX_CHUNKS = 24;
export const GLB_CLOUD_MAX_BYTES = GLB_CLOUD_CHUNK_SIZE * GLB_CLOUD_MAX_CHUNKS; // 15.6 MB

const IDB_NAME = 'apt3d_glb_cache_v1';
const IDB_STORE = 'models';
const IDB_VERSION = 1;

interface CachedGlbRecord {
  modelId: string;
  buffer: ArrayBuffer;
  savedAt: number;
}

const syncListeners = new Set<(modelId: string) => void>();
const inFlightDownloads = new Map<string, Promise<ArrayBuffer | null>>();
const inFlightUploads = new Map<string, Promise<void>>();
const queuedBgUploads = new Set<string>();

export function subscribeGlbCloudSynced(listener: (modelId: string) => void): () => void {
  syncListeners.add(listener);
  return () => {
    syncListeners.delete(listener);
  };
}

export function notifyGlbSyncedToCloud(modelId: string): void {
  for (const listener of syncListeners) {
    try {
      listener(modelId);
    } catch {
      // ignore subscriber errors
    }
  }
}

/**
 * Validates the binary glTF 2.0 ("glTF" = 0x46546C67) header so HTML proxy pages or truncated
 * responses can never be cached in IndexedDB or uploaded to Firebase.
 */
export function isValidGlbBuffer(buffer: ArrayBuffer | null | undefined): buffer is ArrayBuffer {
  if (!buffer || buffer.byteLength < 20) return false;
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  return magic === 0x46546c67 && version >= 1 && version <= 3;
}

function openGlbCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(IDB_STORE)) {
          idb.createObjectStore(IDB_STORE, { keyPath: 'modelId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedGlbBuffer(modelId: string): Promise<ArrayBuffer | null> {
  if (!GLB_MODEL_ID_REGEX.test(modelId)) return null;
  const idb = await openGlbCacheDb();
  if (!idb) return null;

  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(modelId);
      req.onsuccess = () => {
        const rec = req.result as CachedGlbRecord | undefined;
        if (rec?.buffer instanceof ArrayBuffer && isValidGlbBuffer(rec.buffer)) {
          // Return a detached copy so Three.js / worker parsing never mutates the cached buffer
          resolve(rec.buffer.slice(0));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setCachedGlbBuffer(modelId: string, buffer: ArrayBuffer): Promise<void> {
  if (!GLB_MODEL_ID_REGEX.test(modelId) || !isValidGlbBuffer(buffer)) return;
  const idb = await openGlbCacheDb();
  if (!idb) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const record: CachedGlbRecord = {
        modelId,
        buffer: buffer.slice(0),
        savedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteCachedGlbBuffer(modelId: string): Promise<void> {
  if (!GLB_MODEL_ID_REGEX.test(modelId)) return;
  const idb = await openGlbCacheDb();
  if (!idb) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(modelId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Fetches raw GLB bytes from the ordered list of candidate URLs (Express proxy or direct HTTPS),
 * verifying the binary glTF header so HTML interstitial pages are rejected cleanly.
 */
export async function fetchGlbBufferFromUrls(
  urls: string[],
  timeoutMs = 25_000
): Promise<ArrayBuffer> {
  let lastError: unknown = null;
  for (const url of urls) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!response.ok) {
        lastError = new Error(`HTTP ${response.status} при загрузке GLB (${url})`);
        continue;
      }
      const buffer = await response.arrayBuffer();
      if (!isValidGlbBuffer(buffer)) {
        lastError = new Error('Сервер вернул некорректный ответ вместо бинарного GLB-файла.');
        continue;
      }
      return buffer;
    } catch (err) {
      lastError = err;
    } finally {
      window.clearTimeout(timer);
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Не удалось скачать GLB-файл с сервера Furniture 3D.');
}

/**
 * Checks whether a complete (`status === 'ready'`) cloud mirror exists in Firestore for `modelId`.
 */
export async function hasGlbInFirebase(modelId: string): Promise<boolean> {
  if (!GLB_MODEL_ID_REGEX.test(modelId)) return false;
  const metaPath = `${GLB_COLLECTION}/${modelId}`;
  try {
    const snap = await getDoc(doc(db, GLB_COLLECTION, modelId));
    if (!snap.exists()) return false;
    const data = snap.data() as Record<string, unknown>;
    return (
      data.status === 'ready' &&
      typeof data.chunkCount === 'number' &&
      data.chunkCount >= 1 &&
      data.chunkCount <= GLB_CLOUD_MAX_CHUNKS
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, metaPath);
  }
}

/**
 * Uploads a validated GLB binary into Firestore as native Bytes chunks (`<= 650 KB` each)
 * using an atomic manifest protocol (`uploading` -> chunks -> `ready`).
 */
export async function uploadGlbToFirebase(
  modelId: string,
  buffer: ArrayBuffer
): Promise<void> {
  if (!GLB_MODEL_ID_REGEX.test(modelId)) {
    throw new Error('Некорректный идентификатор GLB-модели для сохранения в Firebase.');
  }
  if (!isValidGlbBuffer(buffer)) {
    throw new Error('Файл не является корректной бинарной 3D-моделью GLB.');
  }
  if (buffer.byteLength > GLB_CLOUD_MAX_BYTES) {
    throw new Error(
      `Размер GLB (${(buffer.byteLength / 1_048_576).toFixed(1)} МБ) превышает облачный лимит ${(GLB_CLOUD_MAX_BYTES / 1_048_576).toFixed(1)} МБ.`
    );
  }

  const existingUpload = inFlightUploads.get(modelId);
  if (existingUpload) return existingUpload;

  const task = (async () => {
    const bytes = new Uint8Array(buffer);
    const byteLength = bytes.byteLength;
    const chunkCount = Math.ceil(byteLength / GLB_CLOUD_CHUNK_SIZE);
    if (chunkCount < 1 || chunkCount > GLB_CLOUD_MAX_CHUNKS) {
      throw new Error('Превышено максимальное число фрагментов для загрузки в Firebase.');
    }

    const metaRef = doc(db, GLB_COLLECTION, modelId);
    const metaPath = `${GLB_COLLECTION}/${modelId}`;

    // Step 1: Create/reset manifest in 'uploading' state so readers never assemble partial data
    try {
      await setDoc(metaRef, {
        modelId,
        status: 'uploading',
        chunkCount,
        byteLength,
        chunkSize: GLB_CLOUD_CHUNK_SIZE,
        updatedAt: Date.now(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, metaPath);
    }

    // Step 2: Upload binary chunks (concurrency 3)
    const uploadConcurrency = 3;
    for (let start = 0; start < chunkCount; start += uploadConcurrency) {
      const batch: Promise<void>[] = [];
      for (let i = start; i < Math.min(chunkCount, start + uploadConcurrency); i++) {
        const sliceStart = i * GLB_CLOUD_CHUNK_SIZE;
        const sliceEnd = Math.min(byteLength, sliceStart + GLB_CLOUD_CHUNK_SIZE);
        const slice = bytes.subarray(sliceStart, sliceEnd);
        const chunkRef = doc(db, GLB_COLLECTION, modelId, GLB_CHUNKS_SUBCOLLECTION, String(i));
        const chunkPath = `${GLB_COLLECTION}/${modelId}/${GLB_CHUNKS_SUBCOLLECTION}/${i}`;

        batch.push(
          setDoc(chunkRef, {
            modelId,
            index: i,
            data: Bytes.fromUint8Array(slice),
          }).catch((error) => {
            handleFirestoreError(error, OperationType.WRITE, chunkPath);
          })
        );
      }
      await Promise.all(batch);
    }

    // Step 3: Commit manifest to 'ready'
    try {
      await setDoc(metaRef, {
        modelId,
        status: 'ready',
        chunkCount,
        byteLength,
        chunkSize: GLB_CLOUD_CHUNK_SIZE,
        updatedAt: Date.now(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, metaPath);
    }

    await setCachedGlbBuffer(modelId, buffer);
    notifyGlbSyncedToCloud(modelId);
  })();

  inFlightUploads.set(modelId, task);
  try {
    await task;
  } finally {
    inFlightUploads.delete(modelId);
  }
}

/**
 * Downloads a cloud-mirrored GLB from Firestore chunks, verifies integrity, caches locally in
 * IndexedDB, and returns a fresh ArrayBuffer (or null if not yet uploaded).
 */
export async function downloadGlbFromFirebase(modelId: string): Promise<ArrayBuffer | null> {
  if (!GLB_MODEL_ID_REGEX.test(modelId)) return null;

  const existingDownload = inFlightDownloads.get(modelId);
  if (existingDownload) {
    const shared = await existingDownload;
    return shared ? shared.slice(0) : null;
  }

  const task = (async (): Promise<ArrayBuffer | null> => {
    const metaRef = doc(db, GLB_COLLECTION, modelId);
    const metaPath = `${GLB_COLLECTION}/${modelId}`;

    let metaSnap;
    try {
      metaSnap = await getDoc(metaRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, metaPath);
    }

    if (!metaSnap.exists()) return null;
    const meta = metaSnap.data() as Record<string, unknown>;
    if (meta.status !== 'ready') return null;

    const chunkCount = typeof meta.chunkCount === 'number' ? Math.round(meta.chunkCount) : 0;
    const expectedByteLength =
      typeof meta.byteLength === 'number' ? Math.round(meta.byteLength) : 0;
    if (
      chunkCount < 1 ||
      chunkCount > GLB_CLOUD_MAX_CHUNKS ||
      expectedByteLength < 20 ||
      expectedByteLength > GLB_CLOUD_MAX_BYTES
    ) {
      return null;
    }

    const chunkArrays: Uint8Array[] = new Array(chunkCount);
    const downloadConcurrency = 6;

    for (let start = 0; start < chunkCount; start += downloadConcurrency) {
      const batch: Promise<void>[] = [];
      for (let i = start; i < Math.min(chunkCount, start + downloadConcurrency); i++) {
        const chunkRef = doc(db, GLB_COLLECTION, modelId, GLB_CHUNKS_SUBCOLLECTION, String(i));
        const chunkPath = `${GLB_COLLECTION}/${modelId}/${GLB_CHUNKS_SUBCOLLECTION}/${i}`;

        batch.push(
          getDoc(chunkRef)
            .catch((error) => {
              handleFirestoreError(error, OperationType.GET, chunkPath);
            })
            .then((chunkSnap) => {
              if (!chunkSnap.exists()) {
                throw new Error(`Фрагмент ${i} GLB-модели отсутствует в Firebase.`);
              }
              const rawData = chunkSnap.data()?.data;
              if (rawData instanceof Bytes) {
                chunkArrays[i] = rawData.toUint8Array();
              } else if (
                rawData &&
                typeof (rawData as { toUint8Array?: unknown }).toUint8Array === 'function'
              ) {
                chunkArrays[i] = (rawData as { toUint8Array: () => Uint8Array }).toUint8Array();
              } else if (rawData instanceof Uint8Array) {
                chunkArrays[i] = rawData;
              } else {
                throw new Error(`Повреждённый фрагмент ${i} GLB-модели в Firebase.`);
              }
            })
        );
      }
      await Promise.all(batch);
    }

    const assembled = new Uint8Array(expectedByteLength);
    let offset = 0;
    for (let i = 0; i < chunkCount; i++) {
      const part = chunkArrays[i];
      if (!part || offset + part.byteLength > expectedByteLength) {
        return null;
      }
      assembled.set(part, offset);
      offset += part.byteLength;
    }

    if (offset !== expectedByteLength || !isValidGlbBuffer(assembled.buffer)) {
      return null;
    }

    await setCachedGlbBuffer(modelId, assembled.buffer);
    return assembled.buffer;
  })();

  inFlightDownloads.set(modelId, task);
  try {
    const result = await task;
    return result ? result.slice(0) : null;
  } finally {
    inFlightDownloads.delete(modelId);
  }
}

/**
 * Best-effort cleanup of a deleted model's cloud chunks + manifest + IndexedDB cache.
 */
export async function deleteGlbFromFirebase(modelId: string): Promise<void> {
  if (!GLB_MODEL_ID_REGEX.test(modelId)) return;
  await deleteCachedGlbBuffer(modelId);

  const metaRef = doc(db, GLB_COLLECTION, modelId);
  try {
    const snap = await getDoc(metaRef);
    if (!snap.exists()) return;
    const chunkCount =
      typeof snap.data()?.chunkCount === 'number'
        ? Math.min(GLB_CLOUD_MAX_CHUNKS, Math.max(0, Math.round(snap.data().chunkCount)))
        : 0;
    for (let i = 0; i < chunkCount; i++) {
      await deleteDoc(
        doc(db, GLB_COLLECTION, modelId, GLB_CHUNKS_SUBCOLLECTION, String(i))
      ).catch(() => {});
    }
    await deleteDoc(metaRef).catch(() => {});
  } catch {
    // Non-fatal cleanup
  }
}

/**
 * Queues a deduplicated fire-and-forget cloud mirror upload for a GLB buffer that was loaded
 * locally or from the personal Furniture 3D server, making it permanently available offline.
 */
export function queueBackgroundGlbCloudUpload(modelId: string, buffer: ArrayBuffer): void {
  if (!GLB_MODEL_ID_REGEX.test(modelId)) return;
  if (!isValidGlbBuffer(buffer) || buffer.byteLength > GLB_CLOUD_MAX_BYTES) return;
  if (queuedBgUploads.has(modelId) || inFlightUploads.has(modelId)) return;

  queuedBgUploads.add(modelId);
  const copy = buffer.slice(0);
  void (async () => {
    try {
      const alreadyThere = await hasGlbInFirebase(modelId).catch(() => false);
      if (alreadyThere) {
        notifyGlbSyncedToCloud(modelId);
        return;
      }
      await uploadGlbToFirebase(modelId, copy);
    } catch {
      // Allow future retries if offline or transient Firestore failure
      queuedBgUploads.delete(modelId);
    }
  })();
}
