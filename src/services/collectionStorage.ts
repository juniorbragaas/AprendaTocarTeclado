import type { SavedSongRecord } from '../types/midi';

const DB_NAME = 'midi-studio-collection-db';
const DB_VERSION = 1;
const STORE_NAME = 'songs';
const FALLBACK_KEY = 'midi-studio-collection-fallback-v1';

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Erro ao abrir IndexedDB'));
  });
}

function readLocalFallback(): SavedSongRecord[] {
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalFallback(records: SavedSongRecord[]): void {
  try {
    window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(records));
  } catch {
    // Storage quota exceeded
  }
}

export async function listSavedSongs(): Promise<SavedSongRecord[]> {
  if (!isIndexedDbAvailable()) {
    return readLocalFallback().sort((a, b) => b.updatedAt - a.updatedAt);
  }

  try {
    const db = await openDatabase();
    return await new Promise<SavedSongRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as SavedSongRecord[]) || [];
        rows.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return readLocalFallback().sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

export async function saveSongRecord(record: SavedSongRecord): Promise<SavedSongRecord> {
  if (!isIndexedDbAvailable()) {
    const all = readLocalFallback().filter((item) => item.id !== record.id);
    all.unshift(record);
    writeLocalFallback(all);
    return record;
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
    return record;
  } catch {
    const all = readLocalFallback().filter((item) => item.id !== record.id);
    all.unshift(record);
    writeLocalFallback(all);
    return record;
  }
}

export async function renameSongRecord(id: string, newName: string): Promise<SavedSongRecord | null> {
  const trimmed = newName.trim();
  if (!trimmed) return null;

  const songs = await listSavedSongs();
  const target = songs.find((s) => s.id === id);
  if (!target) return null;

  const updated: SavedSongRecord = {
    ...target,
    name: trimmed,
    updatedAt: Date.now(),
  };

  return saveSongRecord(updated);
}

export async function deleteSongRecord(id: string): Promise<void> {
  if (!isIndexedDbAvailable()) {
    const all = readLocalFallback().filter((item) => item.id !== id);
    writeLocalFallback(all);
    return;
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    const all = readLocalFallback().filter((item) => item.id !== id);
    writeLocalFallback(all);
  }
}
