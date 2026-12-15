import type { MenuCategory, MenuItem, DiningTable } from '../types/mow';

const DB_NAME = 'mow_os_offline_db';
const DB_VERSION = 1;

export interface OfflineQueuedOp {
  id: string;
  type: 'create_order';
  payload: Record<string, unknown>;
  createdAt: string;
  status: 'queued' | 'failed';
  error?: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cache')) {
        db.createObjectStore('cache', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('queue')) {
        db.createObjectStore('queue', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheMenuData(data: { categories: MenuCategory[]; items: MenuItem[]; tables: DiningTable[] }): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction('cache', 'readwrite');
    tx.objectStore('cache').put({ key: 'pos_bootstrap', data, updatedAt: new Date().toISOString() });
  } catch {
    // Ignore IDB failures in restricted environments
  }
}

export async function getCachedMenuData(): Promise<{ categories: MenuCategory[]; items: MenuItem[]; tables: DiningTable[] } | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction('cache', 'readonly');
      const req = tx.objectStore('cache').get('pos_bootstrap');
      req.onsuccess = () => resolve(req.result?.data ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function enqueueOfflineOp(op: OfflineQueuedOp): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('queue', 'readwrite');
    tx.objectStore('queue').put(op);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getQueuedOfflineOps(): Promise<OfflineQueuedOp[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction('queue', 'readonly');
      const req = tx.objectStore('queue').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function removeQueuedOfflineOp(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction('queue', 'readwrite');
    tx.objectStore('queue').delete(id);
    tx.oncomplete = () => resolve();
  });
}
