import { initializeApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import {
  getAuth,
  browserLocalPersistence,
  setPersistence,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  onSnapshot,
  setDoc,
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyA62YEDEaXl5OfHl-HL14lJNEnw5_bI4iE",
  authDomain: "study-quiz-ca807.firebaseapp.com",
  projectId: "study-quiz-ca807",
  storageBucket: "study-quiz-ca807.firebasestorage.app",
  messagingSenderId: "387036508339",
  appId: "1:387036508339:web:c43bf7651c9f422c2c00c6",
});
const auth = getAuth(app);
await setPersistence(auth, browserLocalPersistence);
const google = new GoogleAuthProvider();
google.setCustomParameters({ prompt: "select_account" });
export const observe = (callback) => onAuthStateChanged(auth, callback);
export const login = () => signInWithPopup(auth, google);
export const logout = () => signOut(auth);
let db;
export function attempts(uid) {
  db ??= initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  });
  const ref = collection(db, "users", uid, "attempts");
  return {
    watch(receive, fail) {
      return onSnapshot(
        ref,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (auth.currentUser?.uid !== uid) return;
          const changes = snapshot
            .docChanges()
            .filter((c) => c.type !== "removed")
            .map(({ doc }) => ({ ...doc.data(), key: doc.id }));
          receive(changes, !snapshot.metadata.fromCache);
        },
        fail,
      );
    },
    async put({ key, ...data }) {
      if (auth.currentUser?.uid !== uid) throw Error("account changed");
      await setDoc(doc(ref, key), data);
    },
  };
}
