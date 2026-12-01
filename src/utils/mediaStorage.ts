import type { ReferenceCollectionId } from '../types/study';

const DB_NAME = 'ms-trader-study-desk-media';
const STORE_NAME = 'lecture-files';
const DB_VERSION = 1;

export interface StoredLectureMediaRecord {
  key: string;
  recordScope?: 'lecture' | 'reference';
  collectionId?: ReferenceCollectionId;
  lectureNumber: number;
  kind: 'video' | 'pdf' | 'image';
  name: string;
  relativePath?: string;
  orderIndex?: number;
  blob: Blob;
}

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLectureMediaToIndexedDb(
  lectureNumber: number,
  payload: {
    videoFile?: File | null;
    videoFiles?: File[];
    pdfFile?: File | null;
    topicImageFiles?: File[];
  },
): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;

  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    const videosToStore =
      payload.videoFiles && payload.videoFiles.length > 0
        ? payload.videoFiles
        : payload.videoFile
          ? [payload.videoFile]
          : [];
    const imagesToStore = payload.topicImageFiles ?? [];

    const existingRecords = await new Promise<StoredLectureMediaRecord[]>(
      (resolve) => {
        const req = store.getAll();
        req.onsuccess = () =>
          resolve((req.result as StoredLectureMediaRecord[]) ?? []);
        req.onerror = () => resolve([]);
      },
    );

    const lectureRecords = existingRecords.filter(
      (rec) =>
        rec.recordScope !== 'reference' && rec.lectureNumber === lectureNumber,
    );

    const incomingVideoNames = new Set(
      videosToStore.map((f) => f.name.toLowerCase()),
    );
    const incomingImageNames = new Set(
      imagesToStore.map((f) => f.name.toLowerCase()),
    );

    // Clean up legacy numbered/singular keys that collide with incoming filenames
    // while preserving non-colliding existing images and recordings (no duplicates, no accidental wipe).
    let maxExistingVidIdx = -1;
    let maxExistingImgIdx = -1;
    for (const rec of lectureRecords) {
      if (rec.kind === 'video') {
        maxExistingVidIdx = Math.max(maxExistingVidIdx, rec.orderIndex ?? 0);
        if (
          videosToStore.length > 0 &&
          incomingVideoNames.has(rec.name.toLowerCase()) &&
          rec.key !== `L${lectureNumber}:video:${rec.name.toLowerCase()}`
        ) {
          store.delete(rec.key);
        }
      } else if (rec.kind === 'image') {
        maxExistingImgIdx = Math.max(maxExistingImgIdx, rec.orderIndex ?? 0);
        if (
          imagesToStore.length > 0 &&
          incomingImageNames.has(rec.name.toLowerCase()) &&
          rec.key !== `L${lectureNumber}:image:${rec.name.toLowerCase()}`
        ) {
          store.delete(rec.key);
        }
      } else if (rec.kind === 'pdf' && payload.pdfFile) {
        if (rec.key !== `L${lectureNumber}:pdf`) {
          store.delete(rec.key);
        }
      }
    }

    videosToStore.forEach((vidFile, idx) => {
      const lowerName = vidFile.name.toLowerCase();
      const relPath =
        (vidFile as File & { webkitRelativePath?: string }).webkitRelativePath ||
        vidFile.name;
      const existingSame = lectureRecords.find(
        (r) => r.kind === 'video' && r.name.toLowerCase() === lowerName,
      );
      store.put({
        key: `L${lectureNumber}:video:${lowerName}`,
        recordScope: 'lecture',
        lectureNumber,
        kind: 'video',
        name: vidFile.name,
        relativePath: relPath,
        orderIndex: existingSame?.orderIndex ?? maxExistingVidIdx + 1 + idx,
        blob: vidFile,
      } satisfies StoredLectureMediaRecord);
    });

    if (payload.pdfFile) {
      const relPath =
        (payload.pdfFile as File & { webkitRelativePath?: string })
          .webkitRelativePath || payload.pdfFile.name;
      store.put({
        key: `L${lectureNumber}:pdf`,
        recordScope: 'lecture',
        lectureNumber,
        kind: 'pdf',
        name: payload.pdfFile.name,
        relativePath: relPath,
        blob: payload.pdfFile,
      } satisfies StoredLectureMediaRecord);
    }

    imagesToStore.forEach((imgFile, idx) => {
      const lowerName = imgFile.name.toLowerCase();
      const relPath =
        (imgFile as File & { webkitRelativePath?: string }).webkitRelativePath ||
        imgFile.name;
      const existingSame = lectureRecords.find(
        (r) => r.kind === 'image' && r.name.toLowerCase() === lowerName,
      );
      store.put({
        key: `L${lectureNumber}:image:${lowerName}`,
        recordScope: 'lecture',
        lectureNumber,
        kind: 'image',
        name: imgFile.name,
        relativePath: relPath,
        orderIndex: existingSame?.orderIndex ?? maxExistingImgIdx + 1 + idx,
        blob: imgFile,
      } satisfies StoredLectureMediaRecord);
    });

    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore IDB errors gracefully
  } finally {
    db.close();
  }
}

export async function loadAllPersistedMediaFromIndexedDb(): Promise<
  Map<
    number,
    {
      video?: { name: string; url: string };
      recordings: Array<{ id: string; name: string; url: string; relativePath?: string }>;
      pdf?: { name: string; url: string };
      topicImages: Array<{ name: string; url: string; path?: string }>;
    }
  >
> {
  const result = new Map<
    number,
    {
      video?: { name: string; url: string };
      recordings: Array<{ id: string; name: string; url: string; relativePath?: string }>;
      pdf?: { name: string; url: string };
      topicImages: Array<{ name: string; url: string; path?: string }>;
    }
  >();

  const db = await openMediaDb();
  if (!db) return result;

  try {
    const records = await new Promise<StoredLectureMediaRecord[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () =>
        resolve((req.result as StoredLectureMediaRecord[]) ?? []);
      req.onerror = () => resolve([]);
    });

    const imagesByLec = new Map<
      number,
      Map<string, { name: string; url: string; path?: string; orderIndex: number }>
    >();
    const videosByLec = new Map<
      number,
      Map<
        string,
        { id: string; name: string; url: string; relativePath?: string; orderIndex: number }
      >
    >();

    for (const rec of records) {
      if (rec.recordScope === 'reference' || rec.key.startsWith('REF:')) {
        continue;
      }
      if (!rec.blob || rec.blob.size === 0) continue;
      const entry = result.get(rec.lectureNumber) ?? {
        recordings: [],
        topicImages: [],
      };
      const url = URL.createObjectURL(rec.blob);
      const lowerName = rec.name.toLowerCase();
      if (rec.kind === 'video') {
        const map = videosByLec.get(rec.lectureNumber) ?? new Map();
        map.set(lowerName, {
          id: `L${String(rec.lectureNumber).padStart(2, '0')}-REC-${map.size + 1}`,
          name: rec.name,
          url,
          relativePath: rec.relativePath ?? rec.name,
          orderIndex: rec.orderIndex ?? 0,
        });
        videosByLec.set(rec.lectureNumber, map);
      } else if (rec.kind === 'pdf') {
        entry.pdf = { name: rec.name, url };
      } else if (rec.kind === 'image') {
        const map = imagesByLec.get(rec.lectureNumber) ?? new Map();
        map.set(lowerName, {
          name: rec.name,
          url,
          path: rec.relativePath ?? rec.name,
          orderIndex: rec.orderIndex ?? 0,
        });
        imagesByLec.set(rec.lectureNumber, map);
      }
      result.set(rec.lectureNumber, entry);
    }

    for (const [lecNum, vidMap] of videosByLec.entries()) {
      const vids = Array.from(vidMap.values()).sort(
        (a, b) => a.orderIndex - b.orderIndex,
      );
      const entry = result.get(lecNum) ?? { recordings: [], topicImages: [] };
      entry.recordings = vids.map(({ name, url, relativePath }, idx) => ({
        id: `L${String(lecNum).padStart(2, '0')}-REC-${idx + 1}`,
        name,
        url,
        relativePath,
      }));
      entry.video = entry.recordings[0]
        ? { name: entry.recordings[0].name, url: entry.recordings[0].url }
        : undefined;
      result.set(lecNum, entry);
    }

    for (const [lecNum, imgMap] of imagesByLec.entries()) {
      const imgs = Array.from(imgMap.values()).sort((a, b) => {
        if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
        return a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      });
      const entry = result.get(lecNum) ?? { recordings: [], topicImages: [] };
      entry.topicImages = imgs.map(({ name, url, path }) => ({ name, url, path }));
      result.set(lecNum, entry);
    }
  } catch {
    // Ignore IDB errors gracefully
  } finally {
    db.close();
  }

  return result;
}

export async function saveReferenceCollectionMediaToIndexedDb(
  collectionId: ReferenceCollectionId,
  payload: {
    imageFiles?: File[];
    pdfFiles?: File[];
  },
): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;

  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    const existingRecords = await new Promise<StoredLectureMediaRecord[]>(
      (resolve) => {
        const req = store.getAll();
        req.onsuccess = () =>
          resolve((req.result as StoredLectureMediaRecord[]) ?? []);
        req.onerror = () => resolve([]);
      },
    );

    const colRecords = existingRecords.filter(
      (r) => r.recordScope === 'reference' && r.collectionId === collectionId,
    );
    let maxIdx = colRecords.reduce(
      (max, r) => Math.max(max, r.orderIndex ?? 0),
      -1,
    );

    const storeFile = (file: File, kind: 'image' | 'pdf') => {
      const lower = file.name.toLowerCase();
      const relPath =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name;
      const existing = colRecords.find(
        (r) => r.kind === kind && r.name.toLowerCase() === lower,
      );
      const orderIndex = existing?.orderIndex ?? ++maxIdx;
      store.put({
        key: `REF:${collectionId}:${kind}:${lower}`,
        recordScope: 'reference',
        collectionId,
        lectureNumber: 0,
        kind,
        name: file.name,
        relativePath: relPath,
        orderIndex,
        blob: file,
      } satisfies StoredLectureMediaRecord);
    };

    for (const img of payload.imageFiles ?? []) {
      storeFile(img, 'image');
    }
    for (const pdf of payload.pdfFiles ?? []) {
      storeFile(pdf, 'pdf');
    }

    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore IDB errors gracefully
  } finally {
    db.close();
  }
}

export async function loadAllPersistedReferenceMediaFromIndexedDb(): Promise<
  Map<
    ReferenceCollectionId,
    Array<{
      name: string;
      relativePath: string;
      kind: 'image' | 'pdf';
      url: string;
    }>
  >
> {
  const result = new Map<
    ReferenceCollectionId,
    Array<{
      name: string;
      relativePath: string;
      kind: 'image' | 'pdf';
      url: string;
    }>
  >();

  const db = await openMediaDb();
  if (!db) return result;

  try {
    const records = await new Promise<StoredLectureMediaRecord[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () =>
        resolve((req.result as StoredLectureMediaRecord[]) ?? []);
      req.onerror = () => resolve([]);
    });

    const grouped = new Map<
      ReferenceCollectionId,
      Array<{
        name: string;
        relativePath: string;
        kind: 'image' | 'pdf';
        url: string;
        orderIndex: number;
      }>
    >();

    for (const rec of records) {
      if (rec.recordScope !== 'reference' || !rec.collectionId) continue;
      if (!rec.blob || rec.blob.size === 0) continue;
      if (rec.kind !== 'image' && rec.kind !== 'pdf') continue;
      const list = grouped.get(rec.collectionId) ?? [];
      list.push({
        name: rec.name,
        relativePath: rec.relativePath ?? rec.name,
        kind: rec.kind,
        url: URL.createObjectURL(rec.blob),
        orderIndex: rec.orderIndex ?? 0,
      });
      grouped.set(rec.collectionId, list);
    }

    for (const [colId, items] of grouped.entries()) {
      items.sort((a, b) => {
        if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
        return a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      });
      result.set(
        colId,
        items.map(({ name, relativePath, kind, url }) => ({
          name,
          relativePath,
          kind,
          url,
        })),
      );
    }
  } catch {
    // Ignore IDB errors gracefully
  } finally {
    db.close();
  }

  return result;
}

