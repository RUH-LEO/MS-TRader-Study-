const DB_NAME = 'ms-trader-study-desk-media';
const STORE_NAME = 'lecture-files';
const DB_VERSION = 1;

export interface StoredLectureMediaRecord {
  key: string;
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

    if (
      videosToStore.length > 0 ||
      (payload.topicImageFiles && payload.topicImageFiles.length > 0)
    ) {
      const allKeysReq = store.getAllKeys();
      await new Promise<void>((resolve) => {
        allKeysReq.onsuccess = () => {
          const imgPrefix = `L${lectureNumber}:image:`;
          const vidPrefix = `L${lectureNumber}:video`;
          for (const k of allKeysReq.result) {
            if (typeof k !== 'string') continue;
            if (
              payload.topicImageFiles &&
              payload.topicImageFiles.length > 0 &&
              k.startsWith(imgPrefix)
            ) {
              store.delete(k);
            }
            if (videosToStore.length > 0 && k.startsWith(vidPrefix)) {
              store.delete(k);
            }
          }
          resolve();
        };
        allKeysReq.onerror = () => resolve();
      });
    }

    videosToStore.forEach((vidFile, idx) => {
      const relPath =
        (vidFile as File & { webkitRelativePath?: string }).webkitRelativePath ||
        vidFile.name;
      store.put({
        key:
          idx === 0 && videosToStore.length === 1
            ? `L${lectureNumber}:video`
            : `L${lectureNumber}:video:${String(idx).padStart(3, '0')}:${vidFile.name}`,
        lectureNumber,
        kind: 'video',
        name: vidFile.name,
        relativePath: relPath,
        orderIndex: idx,
        blob: vidFile,
      } satisfies StoredLectureMediaRecord);
    });

    if (payload.pdfFile) {
      store.put({
        key: `L${lectureNumber}:pdf`,
        lectureNumber,
        kind: 'pdf',
        name: payload.pdfFile.name,
        blob: payload.pdfFile,
      } satisfies StoredLectureMediaRecord);
    }

    if (payload.topicImageFiles && payload.topicImageFiles.length > 0) {
      payload.topicImageFiles.forEach((imgFile, idx) => {
        const relPath =
          (imgFile as File & { webkitRelativePath?: string }).webkitRelativePath ||
          imgFile.name;
        store.put({
          key: `L${lectureNumber}:image:${String(idx).padStart(4, '0')}:${imgFile.name}`,
          lectureNumber,
          kind: 'image',
          name: imgFile.name,
          relativePath: relPath,
          orderIndex: idx,
          blob: imgFile,
        } satisfies StoredLectureMediaRecord);
      });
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
      Array<{ name: string; url: string; path?: string; orderIndex: number }>
    >();
    const videosByLec = new Map<
      number,
      Array<{ id: string; name: string; url: string; relativePath?: string; orderIndex: number }>
    >();

    for (const rec of records) {
      const entry = result.get(rec.lectureNumber) ?? {
        recordings: [],
        topicImages: [],
      };
      const url = URL.createObjectURL(rec.blob);
      if (rec.kind === 'video') {
        const list = videosByLec.get(rec.lectureNumber) ?? [];
        list.push({
          id: `L${String(rec.lectureNumber).padStart(2, '0')}-REC-${list.length + 1}`,
          name: rec.name,
          url,
          relativePath: rec.relativePath ?? rec.name,
          orderIndex: rec.orderIndex ?? 0,
        });
        videosByLec.set(rec.lectureNumber, list);
      } else if (rec.kind === 'pdf') {
        entry.pdf = { name: rec.name, url };
      } else if (rec.kind === 'image') {
        const list = imagesByLec.get(rec.lectureNumber) ?? [];
        list.push({
          name: rec.name,
          url,
          path: rec.relativePath ?? rec.name,
          orderIndex: rec.orderIndex ?? 0,
        });
        imagesByLec.set(rec.lectureNumber, list);
      }
      result.set(rec.lectureNumber, entry);
    }

    for (const [lecNum, vids] of videosByLec.entries()) {
      vids.sort((a, b) => a.orderIndex - b.orderIndex);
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

    for (const [lecNum, imgs] of imagesByLec.entries()) {
      imgs.sort((a, b) => a.orderIndex - b.orderIndex);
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
