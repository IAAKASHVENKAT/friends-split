// Where the data lives: Firestore when configured, otherwise this browser (demo mode).
import { firebaseConfig } from "./config.js";

const CDN = "https://www.gstatic.com/firebasejs/13.4.0";

export const isConfigured = !Object.values(firebaseConfig).some(
  (v) => !v || String(v).startsWith("PASTE_")
);

export async function createStore(groupId) {
  return isConfigured ? firestoreStore(groupId) : localStore();
}

async function firestoreStore(groupId) {
  const { initializeApp } = await import(`${CDN}/firebase-app.js`);
  const fs = await import(`${CDN}/firebase-firestore.js`);
  const db = fs.getFirestore(initializeApp(firebaseConfig));
  const col = fs.collection(db, "groups", groupId, "entries");

  return {
    // Fires immediately, then again whenever ANY friend changes something.
    subscribe(onData, onError) {
      return fs.onSnapshot(
        col,
        { includeMetadataChanges: true },
        (snap) =>
          onData(snap.docs.map((d) => ({ ...d.data(), id: d.id })), {
            pending: snap.metadata.hasPendingWrites,
            offline: snap.metadata.fromCache,
          }),
        onError
      );
    },
    add: (data) => fs.addDoc(col, data),
    update: (id, data) => fs.updateDoc(fs.doc(col, id), data),
    remove: (id) => fs.deleteDoc(fs.doc(col, id)),
  };
}

function localStore() {
  const KEY = "split-demo-entries";
  let memory = [];
  let listener = () => {};
  const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || memory; } catch { return memory; }
  };
  const write = (list) => {
    memory = list;
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage blocked */ }
    listener(list, {});
  };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  return {
    subscribe(onData) {
      listener = onData;
      onData(read(), {});
      window.addEventListener("storage", () => onData(read(), {}));
    },
    add: async (data) => write([...read(), { ...data, id: newId() }]),
    update: async (id, data) =>
      write(read().map((e) => (e.id === id ? { ...e, ...data } : e))),
    remove: async (id) => write(read().filter((e) => e.id !== id)),
  };
}
