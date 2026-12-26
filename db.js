// 책별 데이터(제목, 표지, 녹음, 단어)를 기기 안 IndexedDB에 저장한다.
const STORE = 'books';
let db;

const done = req => new Promise((ok, fail) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});

export async function open() {
  const req = indexedDB.open('ort', 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
  db = await done(req);
  navigator.storage?.persist?.();
}

export const all = () => done(db.transaction(STORE).objectStore(STORE).getAll());

export function put(record) {
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(record);
  return new Promise((ok, fail) => {
    tx.oncomplete = ok;
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
