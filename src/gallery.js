// Your pictures: images you add as wallpapers, kept in this browser's IndexedDB. They never leave the
// device. Each record holds a resized copy (at most 2200 px on the long side) and a small thumbnail.
const DB = 'cubelet-v4';
const STORE = 'bg';

let opening = null;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const gallery = {
  all: () => run('readonly', (s) => s.getAll()),
  get: (id) => run('readonly', (s) => s.get(id)),
  put: (rec) => run('readwrite', (s) => s.put(rec)),
  delete: (id) => run('readwrite', (s) => s.delete(id)),
};

// A gallery record from an image file.
export async function makePicture(blob, name) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('not an image this browser can open'));
      i.src = url;
    });
    const fit = (max) => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.88));
    };
    return {
      id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: name || 'Picture',
      blob: await fit(2200),
      thumb: await fit(320),
      addedAt: Date.now(),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
