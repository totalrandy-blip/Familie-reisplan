// Firebase project settings. These values are safe to publish: access is
// controlled by the Firestore security rules (firestore.rules), not by this key.
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyALCllmBGPtZtwd_GJ3u5oQhV6gDZ9R1dA",
  authDomain: "lissabon-reisassistent.firebaseapp.com",
  projectId: "lissabon-reisassistent",
  storageBucket: "lissabon-reisassistent.firebasestorage.app",
  messagingSenderId: "897901032653",
  appId: "1:897901032653:web:9db19bf8385d7d7f736584"
};

// Reisassistent (nu: Tiago) João (Claude via onze Cloudflare Worker, zie worker/joao-worker.js).
// Uitzetten: zet recaptchaKey op "PLAK". Het model kies je in de Worker (variabele MODEL).
window.AI_SETTINGS = {
  recaptchaKey: "6LeVqkUuAAAAAODsF8NhpL5U9ntoB4fEnRfSkJG9",
  workerUrl: "https://joao.randolph-haaze.workers.dev"
};
