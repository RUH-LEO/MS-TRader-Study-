import type { DrawingChange, ManualDrawing } from './chartDrawings';

const table = 'drawings';
let connection: Promise<IDBDatabase> | undefined;
const changeBus = new EventTarget();
let channel: BroadcastChannel | undefined;
function sharedChannel() {
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    try { channel = new BroadcastChannel('ms-study-manual-drawings-v1'); } catch { /* Local updates still work. */ }
  }
  return channel;
}

function database(): Promise<IDBDatabase> {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ms-study-manual-drawings', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(table, { keyPath: ['symbol', 'id'] }).createIndex('symbol', 'symbol');
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { connection = undefined; throw error; });
  }
  return connection;
}

export async function loadDrawings(symbol: string): Promise<ManualDrawing[]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction(table).objectStore(table).index('symbol').getAll(symbol);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Compare the previous record inside the same transaction. An old undo stack
// must never undo a different panel's subsequent edit or resurrect a deletion.
export async function saveDrawingChanges(symbol: string, changes: readonly DrawingChange[]): Promise<void> {
  if (!changes.length) return;
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(table, 'readwrite');
    const store = tx.objectStore(table);
    let conflict = false;
    for (const { before, after } of changes) {
      const record = after ?? before!;
      const key = [symbol, record.id];
      const request = store.get(key);
      request.onsuccess = () => {
        if (conflict) return;
        if (JSON.stringify(request.result ?? null) !== JSON.stringify(before)) {
          conflict = true;
          tx.abort();
          return;
        }
        if (after) store.put(after);
        else store.delete(key);
      };
    }
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(conflict ? Error('Another panel edited this drawing. The current version has been reloaded.') : tx.error ?? Error('Storage write failed.'));
    tx.onerror = () => reject(tx.error ?? Error('Storage write failed.'));
  });
  changeBus.dispatchEvent(new CustomEvent('drawings', { detail: symbol }));
  sharedChannel()?.postMessage(symbol);
}

export function watchDrawings(symbol: string, refresh: () => void) {
  const local = (event: Event) => { if ((event as CustomEvent).detail === symbol) refresh(); };
  const remote = (event: MessageEvent) => { if (event.data === symbol) refresh(); };
  const broadcast = sharedChannel();
  changeBus.addEventListener('drawings', local);
  broadcast?.addEventListener('message', remote);
  return () => {
    changeBus.removeEventListener('drawings', local);
    broadcast?.removeEventListener('message', remote);
  };
}
