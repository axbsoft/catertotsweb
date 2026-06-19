
import { initializeApp } from "firebase/app";
import { getAuth, setPersistence, indexedDBLocalPersistence, browserLocalPersistence } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyDwtAez-imCmtUqxuTymj_x45c9ac1ZTdM",
  authDomain: "cater-tots.firebaseapp.com",
  projectId: "cater-tots",
  storageBucket: "cater-tots.firebasestorage.app",
  messagingSenderId: "65270929380",
  appId: "1:65270929380:web:5f3e66eb931284011359f1",
  measurementId: "G-MPJVYEPQPH"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Persist the session across app closes / relaunches (especially the installed PWA
// on iOS). Prefer IndexedDB, fall back to localStorage — without this an installed
// PWA can drop the session when the app is closed.
setPersistence(auth, indexedDBLocalPersistence).catch(() =>
  setPersistence(auth, browserLocalPersistence).catch(() => {})
);
export const db = getFirestore(app);
export const storage = getStorage(app);
