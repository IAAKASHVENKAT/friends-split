// 1) Your friends. "id" is what gets saved in the database, so don't change ids
//    after you start adding entries. Names can be changed any time.
export const PEOPLE = [
  { id: "a", name: "Aakash" },
  { id: "v", name: "Vyomika" },
  { id: "p", name: "Pranathi" },
  { id: "h", name: "Hamsika" },
  { id: "x", name: "X" },
];

// Ticked by default in "Who all"
export const DEFAULT_SHARERS = ["a", "v", "p", "h"];

// 2) Paste the values from Firebase console > Project settings > Your apps.
//    While these still say PASTE_..., the site runs in demo mode (saved only in your browser).
export const firebaseConfig = {
  apiKey: "AIzaSyANvJpoq6qR5IGItAN3vFzXYvLU7DCR-dE",
  authDomain: "friends-split-3278f.firebaseapp.com",
  projectId: "friends-split-3278f",
  storageBucket: "friends-split-3278f.firebasestorage.app",
  messagingSenderId: "133256735177",
  appId: "1:133256735177:web:4c066668f1cbfebed4a018"
};
