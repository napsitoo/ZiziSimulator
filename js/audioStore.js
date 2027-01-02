// Persistent custom dance audio store (IndexedDB + optional ./audio/manifest.json)

const DB_NAME = 'ZiziSimulatorAudioDB';
const STORE_NAME = 'danceTracks';

function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class CustomAudioStore {
  constructor() {
    this.urls = new Map();       // trackId -> objectURL or ./audio/... URL
    this.names = new Map();      // trackId -> display filename
    this.sources = new Map();    // trackId -> 'local' | 'folder'
  }

  async loadAll() {
    // 1. Check optional ./audio/manifest.json (zero 404s because manifest.json exists!)
    try {
      const res = await fetch('./audio/manifest.json', { cache: 'no-cache' });
      if (res.ok) {
        const manifest = await res.json();
        if (manifest && typeof manifest === 'object') {
          for (const [id, filename] of Object.entries(manifest)) {
            if (typeof filename === 'string' && filename.trim()) {
              this.urls.set(id, `./audio/${filename.trim()}`);
              this.names.set(id, filename.trim());
              this.sources.set(id, 'folder');
            }
          }
        }
      }
    } catch {}

    // 2. Load browser-persisted drag-and-drop audio files (override folder defaults if set)
    try {
      const db = await openDB();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          for (const rec of req.result || []) {
            if (rec && rec.id && rec.blob) {
              const url = URL.createObjectURL(rec.blob);
              this.urls.set(rec.id, url);
              this.names.set(rec.id, rec.name || 'Son perso');
              this.sources.set(rec.id, 'local');
            }
          }
          resolve();
        };
        req.onerror = () => resolve();
      });
    } catch {}
  }

  validateAudioFile(file) {
    if (!file) return 'Aucun fichier sélectionné.';
    const validExt = /\.(mp3|wav|m4a|ogg|aac|flac|webm)$/i.test(file.name);
    const validMime = file.type && file.type.startsWith('audio/');
    if (!validExt && !validMime) {
      return 'Ce fichier n’est pas un audio. Choisis un .mp3, .wav, .m4a ou .ogg.';
    }
    if (file.size > 25 * 1024 * 1024) {
      return 'Fichier trop lourd (maximum 25 Mo). Choisis un extrait plus court.';
    }
    return null;
  }

  async saveTrackFile(trackId, file) {
    const err = this.validateAudioFile(file);
    if (err) throw new Error(err);

    const prevUrl = this.urls.get(trackId);
    if (prevUrl && this.sources.get(trackId) === 'local') {
      URL.revokeObjectURL(prevUrl);
    }

    const url = URL.createObjectURL(file);
    this.urls.set(trackId, url);
    this.names.set(trackId, file.name);
    this.sources.set(trackId, 'local');

    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({ id: trackId, name: file.name, blob: file });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {}

    return { url, name: file.name };
  }

  async removeTrack(trackId) {
    const prevUrl = this.urls.get(trackId);
    if (prevUrl && this.sources.get(trackId) === 'local') {
      URL.revokeObjectURL(prevUrl);
    }
    this.urls.delete(trackId);
    this.names.delete(trackId);
    this.sources.delete(trackId);

    try {
      const db = await openDB();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(trackId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {}
  }

  getTrackUrl(trackId) {
    return this.urls.get(trackId) || null;
  }

  getTrackName(trackId) {
    return this.names.get(trackId) || null;
  }
}
