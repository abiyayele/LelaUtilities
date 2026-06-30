// IndexedDB-backed queue for readings captured offline.
// Entries are submitted automatically when connectivity returns.

const DB_NAME = "lela-offline";
const STORE = "pending-readings";
const DB_VERSION = 1;

export interface PendingReading {
  id: string; // reading token (used as key)
  value: string;
  imageBase64: string | null;
  imageMimeType: string;
  lat: number | null;
  lng: number | null;
  queuedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueue(reading: PendingReading): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(reading);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function dequeue(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listQueued(): Promise<PendingReading[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result as PendingReading[]);
    req.onerror = () => reject(req.error);
  });
}

export async function flushQueue(): Promise<{ flushed: number; failed: number }> {
  const pending = await listQueued();
  let flushed = 0;
  let failed = 0;

  for (const item of pending) {
    try {
      const res = await fetch("/api/submit-reading", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: item.id,
          value: item.value,
          imageBase64: item.imageBase64,
          imageMimeType: item.imageMimeType,
          lat: item.lat,
          lng: item.lng,
        }),
      });
      if (res.ok || res.status === 409) {
        // 409 = already submitted (e.g. duplicate flush) — still remove from queue
        await dequeue(item.id);
        flushed++;
      } else {
        failed++;
      }
    } catch {
      failed++;
    }
  }

  return { flushed, failed };
}
